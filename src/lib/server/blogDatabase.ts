import type { ExecuteValues, Pool, RowDataPacket } from "mysql2/promise";
import { createPool } from "mysql2/promise";
import type { BlogPost } from "@/types";
import { sortBlogPostsNewestFirst } from "@/lib/blogOrdering";
import {
  validateBlogImage,
  validateBlogPost,
  type ValidatedBlogImage,
} from "@/lib/blogValidation";
import { toHostingerBlogImageUrl } from "@/lib/blogImageReferences";

export interface BlogImageRecord {
  contentType: string;
  imageData: Buffer;
  byteLength: number;
}

export type BlogImageChange = ValidatedBlogImage;

interface ArticleRow extends RowDataPacket {
  id: string;
  slug: string;
  title: string;
  seo_title: string;
  seo_description: string;
  category: BlogPost["category"];
  blog_type: string | null;
  tags_json: string;
  author_json: string;
  featured_image: string;
  publish_date: string;
  read_time: string;
  excerpt: string;
  content: string;
  content_json: string | null;
  status: BlogPost["status"];
  related_service_id: string | null;
  related_post_slugs_json: string | null;
}

interface ImageRow extends RowDataPacket {
  content_type: string;
  image_data: Buffer;
  byte_length: number;
}

let connectionPool: Pool | undefined;

function getConnectionOptions() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    let url: URL;
    try {
      url = new URL(databaseUrl);
    } catch {
      throw new Error("DATABASE_URL is not a valid MySQL URL.");
    }

    if (url.protocol !== "mysql:") {
      throw new Error("DATABASE_URL must use the mysql:// protocol.");
    }

    const database = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    if (!database || !url.hostname || !url.username) {
      throw new Error("DATABASE_URL must include a host, database, and user.");
    }

    return {
      host: url.hostname,
      port: url.port ? Number(url.port) : 3306,
      database,
      user: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
    };
  }

  const { DB_HOST, DB_NAME, DB_USER, DB_PASSWORD } = process.env;
  if (!DB_HOST || !DB_NAME || !DB_USER || !DB_PASSWORD) {
    throw new Error(
      "Configure DATABASE_URL or all of DB_HOST, DB_NAME, DB_USER, and DB_PASSWORD.",
    );
  }

  const port = process.env.DB_PORT ? Number(process.env.DB_PORT) : 3306;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("DB_PORT must be a valid TCP port.");
  }

  return {
    host: DB_HOST,
    port,
    database: DB_NAME,
    user: DB_USER,
    password: DB_PASSWORD,
  };
}

export function getBlogDatabasePool(): Pool {
  if (!connectionPool) {
    connectionPool = createPool({
      ...getConnectionOptions(),
      charset: "utf8mb4",
      timezone: "Z",
      waitForConnections: true,
      connectionLimit: 5,
      maxIdle: 2,
      idleTimeout: 60_000,
      queueLimit: 20,
      enableKeepAlive: true,
    });
  }

  return connectionPool;
}

function parseJsonField<T>(field: string, value: string): T {
  try {
    return JSON.parse(value) as T;
  } catch {
    throw new Error(`The database contains invalid JSON in ${field}.`);
  }
}

function rowToBlogPost(row: ArticleRow): BlogPost {
  const post: BlogPost = {
    id: row.id,
    slug: row.slug,
    title: row.title,
    seoTitle: row.seo_title,
    seoDescription: row.seo_description,
    category: row.category,
    tags: parseJsonField<string[]>("tags_json", row.tags_json),
    author: parseJsonField<BlogPost["author"]>("author_json", row.author_json),
    featuredImage: toHostingerBlogImageUrl(row.featured_image),
    publishDate: row.publish_date,
    readTime: row.read_time,
    excerpt: row.excerpt,
    content: row.content,
    status: row.status,
  };

  if (row.blog_type !== null) post.blogType = row.blog_type;
  if (row.content_json !== null) {
    post.contentJson = parseJsonField<NonNullable<BlogPost["contentJson"]>>(
      "content_json",
      row.content_json,
    );
  }
  if (row.related_service_id !== null) {
    post.relatedServiceId = row.related_service_id as BlogPost["relatedServiceId"];
  }
  if (row.related_post_slugs_json !== null) {
    post.relatedPostSlugs = parseJsonField<string[]>(
      "related_post_slugs_json",
      row.related_post_slugs_json,
    );
  }

  return post;
}

const ARTICLE_COLUMNS = `
  id, slug, title, seo_title, seo_description, category, blog_type,
  tags_json, author_json, featured_image, publish_date, read_time,
  excerpt, content, content_json, status, related_service_id,
  related_post_slugs_json
`;

export async function listBlogArticles(
  publishedOnly: boolean,
  limit = 1000,
): Promise<BlogPost[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 1000);
  const statusFilter = publishedOnly ? "WHERE status = 'published'" : "";
  const [rows] = await getBlogDatabasePool().query<ArticleRow[]>(
    `SELECT ${ARTICLE_COLUMNS}
     FROM blog_articles
     ${statusFilter}
     ORDER BY publish_date DESC, id DESC
     LIMIT ?`,
    [safeLimit],
  );

  return sortBlogPostsNewestFirst(rows.map(rowToBlogPost));
}

export async function getPublishedBlogArticleBySlug(
  slug: string,
): Promise<BlogPost | null> {
  const [rows] = await getBlogDatabasePool().execute<ArticleRow[]>(
    `SELECT ${ARTICLE_COLUMNS}
     FROM blog_articles
     WHERE slug = ? AND status = 'published'
     LIMIT 1`,
    [slug],
  );

  return rows[0] ? rowToBlogPost(rows[0]) : null;
}

export async function getBlogArticleImage(
  articleId: string,
): Promise<BlogImageRecord | null> {
  const [rows] = await getBlogDatabasePool().execute<ImageRow[]>(
    `SELECT content_type, image_data, byte_length
     FROM blog_article_images
     WHERE article_id = ?
     LIMIT 1`,
    [articleId],
  );

  const image = rows[0];
  if (!image) return null;

  return {
    contentType: image.content_type,
    imageData: image.image_data,
    byteLength: image.byte_length,
  };
}

export async function isPublishedBlogArticle(articleId: string): Promise<boolean> {
  const [rows] = await getBlogDatabasePool().execute<RowDataPacket[]>(
    `SELECT 1
     FROM blog_articles
     WHERE id = ? AND status = 'published'
     LIMIT 1`,
    [articleId],
  );

  return rows.length > 0;
}

function articleValues(post: BlogPost): ExecuteValues[] {
  const validatedPost = validateBlogPost(post);
  return [
    validatedPost.id,
    validatedPost.slug,
    validatedPost.title,
    validatedPost.seoTitle,
    validatedPost.seoDescription,
    validatedPost.category,
    validatedPost.blogType ?? null,
    JSON.stringify(validatedPost.tags),
    JSON.stringify(validatedPost.author),
    toHostingerBlogImageUrl(validatedPost.featuredImage),
    validatedPost.publishDate,
    validatedPost.readTime,
    validatedPost.excerpt,
    validatedPost.content,
    validatedPost.contentJson
      ? JSON.stringify(validatedPost.contentJson)
      : null,
    validatedPost.status,
    validatedPost.relatedServiceId ?? null,
    validatedPost.relatedPostSlugs
      ? JSON.stringify(validatedPost.relatedPostSlugs)
      : null,
  ];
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

export async function saveBlogChanges(
  upserts: BlogPost[],
  deleteIds: string[],
  imageChanges: Record<string, BlogImageChange | null>,
): Promise<void> {
  const validatedPosts = upserts.map(validateBlogPost);
  const upsertIds = new Set(validatedPosts.map((post) => post.id));
  if (upsertIds.size !== validatedPosts.length) {
    throw new Error("A blog update contains duplicate article IDs.");
  }

  const deleteIdSet = new Set(deleteIds);
  if (
    deleteIdSet.size !== deleteIds.length ||
    deleteIds.some((id) => !/^[A-Za-z0-9_-]{1,128}$/.test(id)) ||
    deleteIds.some((id) => upsertIds.has(id))
  ) {
    throw new Error("A blog update contains invalid or conflicting delete IDs.");
  }

  const validatedImages = Object.fromEntries(
    Object.entries(imageChanges).map(([articleId, image]) => {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(articleId)) {
        throw new Error("A blog image update contains an invalid article ID.");
      }
      return [articleId, image === null ? null : validateBlogImage(image)];
    }),
  );

  const pool = getBlogDatabasePool();
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    for (const post of validatedPosts) {
      await connection.execute(UPSERT_ARTICLE_SQL, articleValues(post));
    }

    for (const id of deleteIds) {
      await connection.execute("DELETE FROM blog_articles WHERE id = ?", [id]);
    }

    for (const [articleId, image] of Object.entries(validatedImages)) {
      if (image === null) {
        await connection.execute(
          "DELETE FROM blog_article_images WHERE article_id = ?",
          [articleId],
        );
        continue;
      }

      const binary = Buffer.from(image.imageData, "base64");
      await connection.execute(
        `INSERT INTO blog_article_images (
           article_id, content_type, image_data, byte_length, updated_at
         ) VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3))
         ON DUPLICATE KEY UPDATE
           content_type = VALUES(content_type),
           image_data = VALUES(image_data),
           byte_length = VALUES(byte_length),
           updated_at = UTC_TIMESTAMP(3)`,
        [articleId, image.contentType, binary, image.byteLength],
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

export async function listPublishedBlogSlugs(): Promise<
  Array<{ slug: string; lastModified: string | null }>
> {
  const [rows] = await getBlogDatabasePool().query<
    Array<RowDataPacket & { slug: string; updated_at: Date | string }>
  >(
    `SELECT slug, updated_at
     FROM blog_articles
     WHERE status = 'published'
     ORDER BY publish_date DESC, id DESC
     LIMIT 1000`,
  );

  return rows.map((row) => ({
    slug: row.slug,
    lastModified:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : new Date(row.updated_at).toISOString(),
  }));
}
