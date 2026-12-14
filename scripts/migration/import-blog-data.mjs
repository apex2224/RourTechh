import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { createPool } from 'mysql2/promise';
import { escape } from 'mysql2';

const PROJECT_ID = 'ourtech-f58d4';
const DATABASE_ID = 'default';
const MAX_IMAGE_BYTES = 600 * 1024;
const IMAGE_PREFIXES = ['blog-image:', 'firestore-image:'];
const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPOSITORY_ROOT = path.resolve(path.dirname(SCRIPT_PATH), '../..');
const SCHEMA_PATH = path.resolve(
  REPOSITORY_ROOT,
  'db/migrations/001_blog_tables.sql',
);

function usage() {
  console.log(`Import existing blog articles and images into Hostinger MySQL.

Validate the local export without connecting to a database:
  node scripts/migration/import-blog-data.mjs --validate --input-dir "<export folder>"

Import into an already-created MySQL database:
  node scripts/migration/import-blog-data.mjs --apply --confirm-write
    --expected-database "<database name>" --input-dir "<export folder>"

Append --apply-schema to create the two blog tables if they do not exist.
Create a private SQL file for phpMyAdmin import:
  node scripts/migration/import-blog-data.mjs --prepare-sql
    --output-file "<path outside the repository>\blog-import.sql"
    --input-dir "<export folder>"

This script does not create or configure a database or change Firebase data.
It imports only articles and articleImages; inquiries and other collections are
not imported. Set DATABASE_URL or DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD.
`);
}

function parseArgs(args) {
  const options = {
    mode: null,
    inputDir: null,
    confirmWrite: false,
    applySchema: false,
    expectedDatabase: null,
    outputFile: null,
    help: false,
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (
      arg === '--validate' ||
      arg === '--apply' ||
      arg === '--prepare-sql'
    ) {
      if (options.mode) {
        throw new Error(
          'Choose exactly one mode: --validate, --apply, or --prepare-sql.',
        );
      }
      options.mode = arg.slice(2);
    } else if (arg === '--confirm-write') {
      options.confirmWrite = true;
    } else if (arg === '--apply-schema') {
      options.applySchema = true;
    } else if (
      arg === '--input-dir' ||
      arg === '--expected-database' ||
      arg === '--output-file'
    ) {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error(`${arg} requires a value.`);
      }
      if (arg === '--input-dir') options.inputDir = value;
      else if (arg === '--expected-database') options.expectedDatabase = value;
      else options.outputFile = value;
      index += 1;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (options.help) return options;
  if (!options.mode) {
    throw new Error('Choose --validate, --apply, or --prepare-sql.');
  }
  if (!options.inputDir) throw new Error('--input-dir is required.');
  if (options.mode === 'validate' && options.confirmWrite) {
    throw new Error('--confirm-write is only valid with --apply.');
  }
  if (options.mode === 'validate' && options.applySchema) {
    throw new Error('--apply-schema is only valid with --apply.');
  }
  if (options.mode === 'validate' && options.outputFile) {
    throw new Error('--output-file is only valid with --prepare-sql.');
  }
  if (options.mode === 'apply' && options.outputFile) {
    throw new Error('--output-file is only valid with --prepare-sql.');
  }
  if (options.mode === 'prepare-sql' && options.confirmWrite) {
    throw new Error('--confirm-write is only valid with --apply.');
  }
  if (options.mode === 'prepare-sql' && options.applySchema) {
    throw new Error('--apply-schema is only valid with --apply.');
  }
  if (options.mode === 'prepare-sql' && options.expectedDatabase) {
    throw new Error(
      '--expected-database is only valid with --apply.',
    );
  }
  if (options.mode === 'prepare-sql' && !options.outputFile) {
    throw new Error('--output-file is required with --prepare-sql.');
  }
  if (options.mode === 'apply' && !options.confirmWrite) {
    throw new Error('Import stopped: pass --confirm-write to write to MySQL.');
  }
  if (options.mode === 'apply' && !options.expectedDatabase) {
    throw new Error('--expected-database is required with --apply.');
  }

  return options;
}

function isWithinRepository(candidatePath) {
  const relativePath = path.relative(REPOSITORY_ROOT, candidatePath);
  return (
    relativePath === '' ||
    (!relativePath.startsWith(`..${path.sep}`) &&
      relativePath !== '..' &&
      !path.isAbsolute(relativePath))
  );
}

function assertOutsideRepository(inputDir) {
  if (isWithinRepository(inputDir)) {
    throw new Error('Export input must be outside the Git repository.');
  }
}

async function readJson(filePath) {
  let contents;
  try {
    contents = await readFile(filePath, 'utf8');
  } catch {
    throw new Error(`Required export file is missing: ${path.basename(filePath)}`);
  }
  try {
    return JSON.parse(contents);
  } catch {
    throw new Error(`Export file is not valid JSON: ${path.basename(filePath)}`);
  }
}

function sha256(contents) {
  return createHash('sha256').update(contents).digest('hex');
}

function validateArticle(record) {
  const author = record?.fields?.author;
  if (
    !record ||
    typeof record !== 'object' ||
    typeof record.documentId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(record.documentId) ||
    !record.fields ||
    typeof record.fields !== 'object' ||
    record.fields.id !== record.documentId ||
    typeof record.fields.slug !== 'string' ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(record.fields.slug) ||
    typeof record.fields.title !== 'string' ||
    record.fields.title.length === 0 ||
    record.fields.title.length > 200 ||
    typeof record.fields.seoTitle !== 'string' ||
    record.fields.seoTitle.length > 250 ||
    typeof record.fields.seoDescription !== 'string' ||
    record.fields.seoDescription.length > 500 ||
    !Array.isArray(record.fields.tags) ||
    record.fields.tags.length > 30 ||
    !record.fields.tags.every(
      (tag) => typeof tag === 'string' && tag.length <= 100,
    ) ||
    !author ||
    typeof author !== 'object' ||
    Array.isArray(author) ||
    Object.keys(author).length !== 3 ||
    typeof author.name !== 'string' ||
    typeof author.role !== 'string' ||
    typeof author.avatar !== 'string' ||
    typeof record.fields.featuredImage !== 'string' ||
    record.fields.featuredImage.length > 2048 ||
    typeof record.fields.publishDate !== 'string' ||
    typeof record.fields.readTime !== 'string' ||
    typeof record.fields.excerpt !== 'string' ||
    typeof record.fields.content !== 'string' ||
    record.fields.content.length > 100000 ||
    !['published', 'draft'].includes(record.fields.status)
  ) {
    throw new Error('An article is invalid or exceeds an allowed field limit.');
  }
  if (
    record.fields.blogType !== undefined &&
    (typeof record.fields.blogType !== 'string' ||
      record.fields.blogType.length === 0 ||
      record.fields.blogType.length > 80)
  ) {
    throw new Error('An article has an invalid blogType.');
  }
  if (
    record.fields.contentJson !== undefined &&
    (!record.fields.contentJson ||
      typeof record.fields.contentJson !== 'object' ||
      Array.isArray(record.fields.contentJson))
  ) {
    throw new Error('An article has an invalid contentJson field.');
  }
}

function validateImage(record) {
  const image = record?.fields;
  if (
    !record ||
    typeof record.documentId !== 'string' ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(record.documentId) ||
    !image ||
    image.contentType !== 'image/webp' ||
    typeof image.imageData !== 'string' ||
    image.imageData.length === 0 ||
    image.imageData.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 ||
    image.imageData.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(image.imageData) ||
    !Number.isInteger(image.byteLength) ||
    image.byteLength <= 0 ||
    image.byteLength > MAX_IMAGE_BYTES
  ) {
    throw new Error('An image is invalid or exceeds the 600 KiB limit.');
  }

  const bytes = Buffer.from(image.imageData, 'base64');
  if (
    bytes.byteLength !== image.byteLength ||
    bytes.toString('base64') !== image.imageData ||
    bytes.toString('ascii', 0, 4) !== 'RIFF' ||
    bytes.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    throw new Error('An image must contain valid WebP data.');
  }
  return bytes;
}

export async function loadAndValidateExport(inputDirValue) {
  const inputDir = path.resolve(inputDirValue);
  assertOutsideRepository(inputDir);

  const manifestPath = path.join(inputDir, 'manifest.json');
  const manifest = await readJson(manifestPath);
  if (
    manifest?.projectId !== PROJECT_ID ||
    manifest?.databaseId !== DATABASE_ID ||
    !Array.isArray(manifest.collections)
  ) {
    throw new Error('Export manifest does not match the expected Firebase project.');
  }

  const articlesEntry = manifest.collections.find(
    (entry) => entry.collection === 'articles',
  );
  const imagesEntry = manifest.collections.find(
    (entry) => entry.collection === 'articleImages',
  );
  if (!articlesEntry || !imagesEntry) {
    throw new Error('Export manifest is missing articles or articleImages.');
  }
  if (
    articlesEntry.file !== 'articles.json' ||
    imagesEntry.file !== 'articleImages.json'
  ) {
    throw new Error('Export manifest contains unexpected collection file names.');
  }

  const articlesPath = path.join(inputDir, articlesEntry.file);
  const imagesPath = path.join(inputDir, imagesEntry.file);
  const [articlesText, imagesText] = await Promise.all([
    readFile(articlesPath, 'utf8'),
    readFile(imagesPath, 'utf8'),
  ]);
  if (
    sha256(articlesText) !== articlesEntry.sha256 ||
    sha256(imagesText) !== imagesEntry.sha256
  ) {
    throw new Error('Export checksum verification failed.');
  }

  let articlesExport;
  let imagesExport;
  try {
    [articlesExport, imagesExport] = [
      JSON.parse(articlesText),
      JSON.parse(imagesText),
    ];
  } catch {
    throw new Error('Article or image export is not valid JSON.');
  }
  if (
    articlesExport?.collection !== 'articles' ||
    articlesExport?.projectId !== PROJECT_ID ||
    articlesExport?.databaseId !== DATABASE_ID ||
    imagesExport?.collection !== 'articleImages' ||
    imagesExport?.projectId !== PROJECT_ID ||
    imagesExport?.databaseId !== DATABASE_ID ||
    !Array.isArray(articlesExport.documents) ||
    !Array.isArray(imagesExport.documents) ||
    articlesExport.documents.length !== articlesEntry.documentCount ||
    imagesExport.documents.length !== imagesEntry.documentCount
  ) {
    throw new Error('Export collection counts do not match the manifest.');
  }

  const articleIds = new Set();
  const articleSlugs = new Set();
  for (const article of articlesExport.documents) {
    validateArticle(article);
    if (articleIds.has(article.documentId)) {
      throw new Error('The article export contains duplicate document IDs.');
    }
    if (articleSlugs.has(article.fields.slug)) {
      throw new Error('The article export contains duplicate slugs.');
    }
    articleIds.add(article.documentId);
    articleSlugs.add(article.fields.slug);
  }

  const imageIds = new Set();
  let totalImageBytes = 0;
  for (const image of imagesExport.documents) {
    const bytes = validateImage(image);
    if (imageIds.has(image.documentId)) {
      throw new Error('The image export contains duplicate document IDs.');
    }
    imageIds.add(image.documentId);
    totalImageBytes += bytes.byteLength;
  }

  let missingReferencedImages = 0;
  for (const article of articlesExport.documents) {
    const featuredImage = article.fields.featuredImage;
    const prefix = IMAGE_PREFIXES.find((candidate) =>
      featuredImage.startsWith(candidate),
    );
    if (prefix && !imageIds.has(featuredImage.slice(prefix.length))) {
      missingReferencedImages += 1;
    }
  }
  const orphanImages = [...imageIds].filter((id) => !articleIds.has(id)).length;
  if (orphanImages > 0) {
    throw new Error(
      `${orphanImages} image documents do not match an article ID; resolve them before import.`,
    );
  }
  if (missingReferencedImages > 0) {
    throw new Error(
      `${missingReferencedImages} article image references have no exported image document.`,
    );
  }

  return {
    articles: articlesExport.documents,
    images: imagesExport.documents,
    stats: {
      articles: articlesExport.documents.length,
      images: imagesExport.documents.length,
      totalImageBytes,
      orphanImages,
    },
  };
}

function getConnectionOptions(expectedDatabase) {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  let options;
  if (databaseUrl) {
    let url;
    try {
      url = new URL(databaseUrl);
    } catch {
      throw new Error('DATABASE_URL is not a valid MySQL URL.');
    }
    if (url.protocol !== 'mysql:') {
      throw new Error('DATABASE_URL must use the mysql:// protocol.');
    }
    options = {
      host: url.hostname,
      port: url.port ? Number(url.port) : 3306,
      database: decodeURIComponent(url.pathname.replace(/^\/+/, '')),
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
    };
  } else {
    options = {
      host: process.env.DB_HOST,
      port: process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306,
      database: process.env.DB_NAME,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD,
    };
  }

  if (
    !options.host ||
    !options.database ||
    !options.user ||
    typeof options.password !== 'string'
  ) {
    throw new Error(
      'Configure DATABASE_URL or DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASSWORD.',
    );
  }
  if (options.database !== expectedDatabase) {
    throw new Error('Configured MySQL database does not match --expected-database.');
  }

  return options;
}

function mapArticle(record) {
  const fields = record.fields;
  const featuredImage = fields.featuredImage.startsWith('firestore-image:')
    ? `blog-image:${fields.featuredImage.slice('firestore-image:'.length)}`
    : fields.featuredImage;

  return [
    fields.id,
    fields.slug,
    fields.title,
    fields.seoTitle,
    fields.seoDescription,
    fields.category,
    fields.blogType ?? null,
    JSON.stringify(fields.tags),
    JSON.stringify(fields.author),
    featuredImage,
    fields.publishDate,
    fields.readTime,
    fields.excerpt,
    fields.content,
    fields.contentJson ? JSON.stringify(fields.contentJson) : null,
    fields.status,
    fields.relatedServiceId ?? null,
    fields.relatedPostSlugs
      ? JSON.stringify(fields.relatedPostSlugs)
      : null,
  ];
}

function preparePhpMyAdminSql(exportData) {
  const statements = [
    'SET NAMES utf8mb4;',
    'SET FOREIGN_KEY_CHECKS = 1;',
    'START TRANSACTION;',
  ];

  for (const article of exportData.articles) {
    const values = mapArticle(article).map((value) =>
      value === null ? 'NULL' : escape(value),
    );
    statements.push(
      `INSERT INTO blog_articles (
        id, slug, title, seo_title, seo_description, category, blog_type,
        tags_json, author_json, featured_image, publish_date, read_time,
        excerpt, content, content_json, status, related_service_id,
        related_post_slugs_json
      ) VALUES (${values.join(', ')})
      ON DUPLICATE KEY UPDATE
        slug = VALUES(slug),
        title = VALUES(title),
        seo_title = VALUES(seo_title),
        seo_description = VALUES(seo_description),
        category = VALUES(category),
        blog_type = VALUES(blog_type),
        tags_json = VALUES(tags_json),
        author_json = VALUES(author_json),
        featured_image = VALUES(featured_image),
        publish_date = VALUES(publish_date),
        read_time = VALUES(read_time),
        excerpt = VALUES(excerpt),
        content = VALUES(content),
        content_json = VALUES(content_json),
        status = VALUES(status),
        related_service_id = VALUES(related_service_id),
        related_post_slugs_json = VALUES(related_post_slugs_json);`,
    );
  }

  for (const image of exportData.images) {
    const bytes = Buffer.from(image.fields.imageData, 'base64');
    statements.push(
      `INSERT INTO blog_article_images (
        article_id, content_type, image_data, byte_length, updated_at
      ) VALUES (
        ${escape(image.documentId)},
        ${escape(image.fields.contentType)},
        X'${bytes.toString('hex')}',
        ${image.fields.byteLength},
        UTC_TIMESTAMP(3)
      ) ON DUPLICATE KEY UPDATE
        content_type = VALUES(content_type),
        image_data = VALUES(image_data),
        byte_length = VALUES(byte_length),
        updated_at = UTC_TIMESTAMP(3);`,
    );
  }

  statements.push('COMMIT;');
  statements.push(
    `SELECT COUNT(*) AS imported_articles FROM blog_articles;`,
  );
  statements.push(
    `SELECT COUNT(*) AS imported_images FROM blog_article_images;`,
  );

  return `${statements.join('\n\n')}\n`;
}

const UPSERT_ARTICLE_SQL = `
  INSERT INTO blog_articles (
    id, slug, title, seo_title, seo_description, category, blog_type,
    tags_json, author_json, featured_image, publish_date, read_time,
    excerpt, content, content_json, status, related_service_id,
    related_post_slugs_json
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON DUPLICATE KEY UPDATE
    slug = VALUES(slug),
    title = VALUES(title),
    seo_title = VALUES(seo_title),
    seo_description = VALUES(seo_description),
    category = VALUES(category),
    blog_type = VALUES(blog_type),
    tags_json = VALUES(tags_json),
    author_json = VALUES(author_json),
    featured_image = VALUES(featured_image),
    publish_date = VALUES(publish_date),
    read_time = VALUES(read_time),
    excerpt = VALUES(excerpt),
    content = VALUES(content),
    content_json = VALUES(content_json),
    status = VALUES(status),
    related_service_id = VALUES(related_service_id),
    related_post_slugs_json = VALUES(related_post_slugs_json)
`;

async function applySchema(pool) {
  const schema = await readFile(SCHEMA_PATH, 'utf8');
  const statements = schema
    .split(';')
    .map((statement) => statement.trim())
    .filter(Boolean);
  for (const statement of statements) {
    await pool.query(statement);
  }
}

async function importExport(pool, { articles, images }) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const article of articles) {
      await connection.execute(UPSERT_ARTICLE_SQL, mapArticle(article));
    }

    for (const image of images) {
      await connection.execute(
        `INSERT INTO blog_article_images (
           article_id, content_type, image_data, byte_length, updated_at
         ) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE
           content_type = VALUES(content_type),
           image_data = VALUES(image_data),
           byte_length = VALUES(byte_length),
           updated_at = UTC_TIMESTAMP(3)`,
        [
          image.documentId,
          image.fields.contentType,
          Buffer.from(image.fields.imageData, 'base64'),
          image.fields.byteLength,
        ],
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

async function verifyImport(pool, stats) {
  const articleIds = stats.articleIds;
  const imageIds = stats.imageIds;
  const [articleRows] = articleIds.length
    ? await pool.query(
        `SELECT COUNT(*) AS count
         FROM blog_articles
         WHERE id IN (${articleIds.map(() => '?').join(', ')})`,
        articleIds,
      )
    : [[{ count: 0 }]];
  const [imageRows] = imageIds.length
    ? await pool.query(
        `SELECT COUNT(*) AS count
         FROM blog_article_images
         WHERE article_id IN (${imageIds.map(() => '?').join(', ')})`,
        imageIds,
      )
    : [[{ count: 0 }]];
  const [invalidImages] = await pool.query(
    `SELECT COUNT(*) AS count
     FROM blog_article_images
     WHERE content_type <> 'image/webp'
        OR byte_length <> OCTET_LENGTH(image_data)`,
  );

  const result = {
    databaseArticles: Number(articleRows[0].count),
    databaseImages: Number(imageRows[0].count),
    invalidImages: Number(invalidImages[0].count),
  };
  if (
    result.databaseArticles < stats.articles ||
    result.databaseImages < stats.images ||
    result.invalidImages !== 0
  ) {
    throw new Error('Post-import database verification failed.');
  }
  return result;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    usage();
    return;
  }

  const inputDir = path.resolve(options.inputDir);
  const exportData = await loadAndValidateExport(inputDir);
  if (options.mode === 'validate') {
    console.log(JSON.stringify({ status: 'valid', ...exportData.stats }, null, 2));
    return;
  }
  if (options.mode === 'prepare-sql') {
    const outputFile = path.resolve(options.outputFile);
    assertOutsideRepository(outputFile);
    await writeFile(
      outputFile,
      preparePhpMyAdminSql(exportData),
      { encoding: 'utf8', flag: 'w' },
    );
    console.log(
      JSON.stringify(
        {
          status: 'sql-ready',
          outputFile,
          imported: exportData.stats,
          note: 'Import this file through phpMyAdmin. It does not upload to Hostinger automatically.',
        },
        null,
        2,
      ),
    );
    return;
  }

  const connectionOptions = getConnectionOptions(options.expectedDatabase);
  const pool = createPool({
    ...connectionOptions,
    charset: 'utf8mb4',
    timezone: 'Z',
    waitForConnections: true,
    connectionLimit: 2,
    maxIdle: 1,
    idleTimeout: 60_000,
  });

  try {
    await pool.query('SELECT 1');
    if (options.applySchema) await applySchema(pool);
    await importExport(pool, exportData);
    const verification = await verifyImport(pool, {
      ...exportData.stats,
      articleIds: exportData.articles.map((article) => article.documentId),
      imageIds: exportData.images.map((image) => image.documentId),
    });
    console.log(
      JSON.stringify(
        {
          status: 'imported',
          database: options.expectedDatabase,
          imported: exportData.stats,
          verified: verification,
          note: 'Only articles and articleImages were imported; Firebase was not changed.',
        },
        null,
        2,
      ),
    );
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Blog import failed: ${error.message}`);
    process.exitCode = 1;
  });
}
