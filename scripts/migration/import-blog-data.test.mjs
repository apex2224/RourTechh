import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { loadAndValidateExport } from './import-blog-data.mjs';

const temporaryDirectories = [];

after(async () => {
  await Promise.all(
    temporaryDirectories.map((directory) =>
      rm(directory, { recursive: true, force: true }),
    ),
  );
});

function hash(value) {
  return createHash('sha256').update(value).digest('hex');
}

function makeWebpHeader() {
  const bytes = Buffer.alloc(12);
  bytes.write('RIFF', 0, 'ascii');
  bytes.writeUInt32LE(4, 4);
  bytes.write('WEBP', 8, 'ascii');
  return bytes;
}

async function writeExport({ articleDocuments, imageDocuments }) {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), 'rourtech-blog-import-'),
  );
  temporaryDirectories.push(directory);
  const articleText = JSON.stringify({
    format: 'rourtech-firestore-json-v1',
    projectId: 'ourtech-f58d4',
    databaseId: 'default',
    collection: 'articles',
    documents: articleDocuments,
  });
  const imageText = JSON.stringify({
    format: 'rourtech-firestore-json-v1',
    projectId: 'ourtech-f58d4',
    databaseId: 'default',
    collection: 'articleImages',
    documents: imageDocuments,
  });
  await writeFile(path.join(directory, 'articles.json'), articleText);
  await writeFile(path.join(directory, 'articleImages.json'), imageText);
  const manifest = {
    format: 'rourtech-firestore-export-manifest-v1',
    projectId: 'ourtech-f58d4',
    databaseId: 'default',
    collections: [
      {
        collection: 'articles',
        documentCount: articleDocuments.length,
        file: 'articles.json',
        sha256: hash(articleText),
      },
      {
        collection: 'articleImages',
        documentCount: imageDocuments.length,
        file: 'articleImages.json',
        sha256: hash(imageText),
      },
    ],
  };
  await writeFile(
    path.join(directory, 'manifest.json'),
    JSON.stringify(manifest),
  );
  return directory;
}

function makeArticle(documentId = 'article-1') {
  return {
    documentId,
    fields: {
      id: documentId,
      slug: 'test-article',
      title: 'Test Article',
      seoTitle: 'Test Article',
      seoDescription: '',
      category: 'Technology',
      tags: ['test'],
      author: { name: 'Author', role: 'Editor', avatar: '' },
      featuredImage: `firestore-image:${documentId}`,
      publishDate: '2026-01-01',
      readTime: '4 min',
      excerpt: 'A test excerpt',
      content: 'Test content',
      status: 'published',
    },
  };
}

function makeImage(documentId = 'article-1') {
  const bytes = makeWebpHeader();
  return {
    documentId,
    fields: {
      contentType: 'image/webp',
      imageData: bytes.toString('base64'),
      byteLength: bytes.byteLength,
    },
  };
}

test('validates article/image export checksums, counts, and references', async () => {
  const inputDir = await writeExport({
    articleDocuments: [makeArticle()],
    imageDocuments: [makeImage()],
  });

  const result = await loadAndValidateExport(inputDir);
  assert.deepEqual(result.stats, {
    articles: 1,
    images: 1,
    totalImageBytes: 12,
    orphanImages: 0,
  });
});

test('rejects duplicate article slugs before any database connection', async () => {
  const inputDir = await writeExport({
    articleDocuments: [
      makeArticle('article-1'),
      makeArticle('article-2'),
    ],
    imageDocuments: [makeImage()],
  });

  await assert.rejects(
    loadAndValidateExport(inputDir),
    /duplicate slugs/,
  );
});

test('rejects articles whose stored image document is missing', async () => {
  const inputDir = await writeExport({
    articleDocuments: [makeArticle()],
    imageDocuments: [],
  });

  await assert.rejects(
    loadAndValidateExport(inputDir),
    /article image references/,
  );
});

test('rejects image documents that cannot be linked to an article', async () => {
  const inputDir = await writeExport({
    articleDocuments: [makeArticle()],
    imageDocuments: [makeImage('orphan-image')],
  });

  await assert.rejects(
    loadAndValidateExport(inputDir),
    /image documents do not match an article ID/,
  );
});

test('rejects modified export files when their manifest checksum differs', async () => {
  const inputDir = await writeExport({
    articleDocuments: [makeArticle()],
    imageDocuments: [makeImage()],
  });
  await writeFile(
    path.join(inputDir, 'articles.json'),
    JSON.stringify({ collection: 'articles', documents: [] }),
  );

  await assert.rejects(
    loadAndValidateExport(inputDir),
    /checksum verification failed/,
  );
});
