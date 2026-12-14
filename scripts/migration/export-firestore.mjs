import { createHash } from 'node:crypto';
import { access, mkdir, open, rename } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applicationDefault, initializeApp } from 'firebase-admin/app';
import {
  DocumentReference,
  FieldPath,
  GeoPoint,
  getFirestore,
  Timestamp,
} from 'firebase-admin/firestore';

const PROJECT_ID = 'ourtech-f58d4';
const DATABASE_ID = 'default';
const COLLECTIONS = [
  'articles',
  'articleImages',
  'inquiries',
  'sitePageSeo',
  'cmsMetadata',
];
const PAGE_SIZE = 500;
const REPOSITORY_ROOT = path.resolve(
  fileURLToPath(new URL('../../', import.meta.url)),
);

function usage() {
  console.log(`Firestore export for ${PROJECT_ID}/${DATABASE_ID}

Commands:
  node scripts/migration/export-firestore.mjs --preflight
      Check credentials and list top-level collection names. Reads no documents.

  node scripts/migration/export-firestore.mjs --export --confirm-read-cost
      Export the five approved collections to private local JSON files.

Options:
  --output-dir <path>  Choose the final output directory (must be outside this repo)
  --help               Show this help

The export reads documents and may incur Firestore read charges. It is not a
point-in-time snapshot. GOOGLE_APPLICATION_CREDENTIALS or Application Default
Credentials must grant read access to the named Firestore database.
`);
}

function parseArgs(args) {
  let mode;
  let outputDir;
  let confirmReadCost = false;

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--preflight' || arg === '--export') {
      if (mode) {
        throw new Error('Choose exactly one mode: --preflight or --export.');
      }
      mode = arg.slice(2);
    } else if (arg === '--confirm-read-cost') {
      confirmReadCost = true;
    } else if (arg === '--output-dir') {
      const value = args[index + 1];
      if (!value || value.startsWith('--')) {
        throw new Error('--output-dir requires a directory path.');
      }
      outputDir = value;
      index += 1;
    } else if (arg === '--help' || arg === '-h') {
      return { help: true };
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }

  if (!mode) {
    throw new Error('Choose --preflight or --export.');
  }
  if (mode === 'export' && !confirmReadCost) {
    throw new Error(
      'Export stopped: pass --confirm-read-cost only after approving Firestore reads.',
    );
  }
  if (mode === 'preflight' && (confirmReadCost || outputDir)) {
    throw new Error('--confirm-read-cost and --output-dir are only for --export.');
  }

  return { mode, outputDir };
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

function getOutputDirectory(requestedPath) {
  const localData = process.env.LOCALAPPDATA || path.join(homedir(), 'AppData', 'Local');
  const timestamp = new Date().toISOString().replaceAll(':', '-');
  const outputDir = path.resolve(
    requestedPath ||
      path.join(
        localData,
        'RourTech',
        'migration-exports',
        PROJECT_ID,
        timestamp,
      ),
  );

  if (isWithinRepository(outputDir)) {
    throw new Error('Export output must be outside the Git repository.');
  }

  return outputDir;
}

function encodeFirestoreValue(value) {
  if (value instanceof Timestamp) {
    return {
      $firestoreType: 'timestamp',
      seconds: value.seconds,
      nanoseconds: value.nanoseconds,
    };
  }
  if (value instanceof GeoPoint) {
    return {
      $firestoreType: 'geoPoint',
      latitude: value.latitude,
      longitude: value.longitude,
    };
  }
  if (value instanceof DocumentReference) {
    return { $firestoreType: 'documentReference', path: value.path };
  }
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return {
      $firestoreType: 'bytes',
      base64: Buffer.from(value).toString('base64'),
    };
  }
  if (typeof value === 'bigint') {
    return { $firestoreType: 'integer', value: value.toString() };
  }
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return { $firestoreType: 'number', value: String(value) };
  }
  if (typeof value === 'number' && Object.is(value, -0)) {
    return { $firestoreType: 'number', value: '-0' };
  }
  if (Array.isArray(value)) {
    return value.map(encodeFirestoreValue);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        encodeFirestoreValue(child),
      ]),
    );
  }
  return value;
}

function createFirestore() {
  const app = initializeApp({
    credential: applicationDefault(),
    projectId: PROJECT_ID,
  });
  return { app, firestore: getFirestore(app, DATABASE_ID) };
}

async function listCollections(firestore) {
  const collectionRefs = await firestore.listCollections();
  return collectionRefs.map((collection) => collection.id).sort();
}

async function runPreflight(firestore) {
  const discovered = await listCollections(firestore);
  const unexpected = discovered.filter(
    (name) => !COLLECTIONS.includes(name),
  );

  console.log(
    JSON.stringify(
      {
        status: 'connected',
        projectId: PROJECT_ID,
        databaseId: DATABASE_ID,
        documentReadsPerformed: false,
        expectedCollections: COLLECTIONS,
        discoveredCollections: discovered,
        unexpectedCollections: unexpected,
        note: unexpected.length
          ? 'Review unexpected collections before exporting; export mode will refuse them.'
          : 'Top-level collection metadata checked; no document contents were read.',
      },
      null,
      2,
    ),
  );
}

async function writeCollection(firestore, collectionName, stagingDir) {
  const filePath = path.join(stagingDir, `${collectionName}.json`);
  const file = await open(filePath, 'wx', 0o600);
  const hash = createHash('sha256');
  let byteLength = 0;
  let documentCount = 0;
  let firstDocument = true;

  async function writeChunk(chunk) {
    hash.update(chunk);
    byteLength += Buffer.byteLength(chunk);
    await file.writeFile(chunk);
  }

  try {
    await writeChunk(
      `${JSON.stringify({
        format: 'rourtech-firestore-json-v1',
        projectId: PROJECT_ID,
        databaseId: DATABASE_ID,
        collection: collectionName,
      }).slice(0, -1)},"documents":[`,
    );

    const collection = firestore.collection(collectionName);
    let query = collection
      .orderBy(FieldPath.documentId())
      .limit(PAGE_SIZE);

    while (true) {
      const page = await query.get();

      for (const document of page.docs) {
        const record = JSON.stringify({
          documentId: document.id,
          fields: encodeFirestoreValue(document.data()),
        });
        await writeChunk(`${firstDocument ? '' : ','}${record}`);
        firstDocument = false;
        documentCount += 1;
      }

      if (page.size < PAGE_SIZE) {
        break;
      }

      query = collection
        .orderBy(FieldPath.documentId())
        .startAfter(page.docs[page.docs.length - 1])
        .limit(PAGE_SIZE);
    }

    await writeChunk(']}');
    await file.sync();
  } finally {
    await file.close();
  }

  return {
    collection: collectionName,
    documentCount,
    file: path.basename(filePath),
    byteLength,
    sha256: hash.digest('hex'),
  };
}

async function runExport(firestore, requestedOutputDir) {
  const outputDir = getOutputDirectory(requestedOutputDir);
  const stagingDir = `${outputDir}.partial`;
  for (const candidate of [outputDir, stagingDir]) {
    try {
      await access(candidate);
      throw new Error(`Output path already exists: ${candidate}`);
    } catch (error) {
      if (error.code !== 'ENOENT') {
        throw error;
      }
    }
  }

  const discovered = await listCollections(firestore);
  const unexpected = discovered.filter(
    (name) => !COLLECTIONS.includes(name),
  );
  if (unexpected.length > 0) {
    throw new Error(
      `Unexpected top-level collections found (${unexpected.join(', ')}). ` +
        'Review the export scope before reading documents.',
    );
  }

  await mkdir(path.dirname(outputDir), { recursive: true });
  await mkdir(stagingDir);

  const startedAt = new Date().toISOString();
  const collections = [];
  try {
    for (const collectionName of COLLECTIONS) {
      collections.push(
        await writeCollection(firestore, collectionName, stagingDir),
      );
    }

    const manifest = {
      format: 'rourtech-firestore-export-manifest-v1',
      projectId: PROJECT_ID,
      databaseId: DATABASE_ID,
      startedAt,
      completedAt: new Date().toISOString(),
      consistency: 'collection reads are paginated; this is not a point-in-time snapshot',
      subcollectionsIncluded: false,
      collections,
    };
    const manifestFile = await open(
      path.join(stagingDir, 'manifest.json'),
      'wx',
      0o600,
    );
    try {
      await manifestFile.writeFile(`${JSON.stringify(manifest, null, 2)}\n`);
      await manifestFile.sync();
    } finally {
      await manifestFile.close();
    }

    await rename(stagingDir, outputDir);
    console.log(
      JSON.stringify(
        {
          status: 'completed',
          outputDir,
          collections,
          manifest: 'manifest.json',
          warning:
            'The export includes only the five approved top-level collections. ' +
            'Nested subcollections are not included.',
        },
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(`Export failed. Partial output, if any, remains at: ${stagingDir}`);
    throw error;
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    usage();
    return;
  }

  const { app, firestore } = createFirestore();
  try {
    if (options.mode === 'preflight') {
      await runPreflight(firestore);
    } else {
      await runExport(firestore, options.outputDir);
    }
  } finally {
    await app.delete();
  }
}

main().catch((error) => {
  console.error(`Firestore export error: ${error.message}`);
  process.exitCode = 1;
});
