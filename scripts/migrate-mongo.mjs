import { AzureCliCredential } from '@azure/identity';
import { BSON, MongoClient } from 'mongodb';
import { pathToFileURL } from 'node:url';

const DB_NAME = 'parcelscrub';
const SCOPE = 'https://ossrdbms-aad.database.windows.net/.default';
const BATCH_BYTES = 8 * 1024 * 1024;
const BATCH_DOCUMENTS = 250;
const BSON_OPTIONS = { promoteValues: false, promoteLongs: false, bsonRegExp: true };
const SERIALIZE_OPTIONS = { ignoreUndefined: false, serializeFunctions: false };
const COLLECTION_OPTIONS = new Set(['validator', 'validationLevel', 'validationAction', 'collation', 'indexOptionDefaults', 'statsEnabled']);
const INDEX_OPTIONS = new Set([
  'v', 'key', 'name', 'ns', 'unique', 'sparse', 'hidden', 'background',
  'partialFilterExpression', 'collation', 'weights', 'default_language', 'language_override', 'textIndexVersion', 'storageEngine',
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sameBson(left, right) {
  return BSON.serialize(left, SERIALIZE_OPTIONS).equals(BSON.serialize(right, SERIALIZE_OPTIONS));
}

function indexForCreate(index) {
  const { ns, ...spec } = index;
  const entries = Object.entries(spec.key);
  const textAt = entries.findIndex(([field]) => field === '_fts');
  if (textAt !== -1 || Object.hasOwn(spec.key, '_ftsx')) {
    // listIndexes exposes the internal text key; createIndexes needs the fields from weights.
    const next = entries[textAt + 1];
    assert(textAt !== -1 && entries[textAt][1] === 'text' && next?.[0] === '_ftsx' && numericValue(next[1]) === 1,
      `Unsupported internal text index key for ${index.name}`);
    assert(spec.weights && typeof spec.weights === 'object' && !Array.isArray(spec.weights) && Object.keys(spec.weights).length,
      `Missing text index weights for ${index.name}`);
    const fields = Object.keys(spec.weights);
    const otherFields = entries.filter(([field]) => field !== '_fts' && field !== '_ftsx').map(([field]) => field);
    assert(fields.every((field) => !field.includes('$**') && !otherFields.includes(field) && field !== '_fts' && field !== '_ftsx'),
      `Unsupported text index weights for ${index.name}`);
    spec.key = Object.fromEntries([
      ...entries.slice(0, textAt),
      ...fields.map((field) => [field, 'text']),
      ...entries.slice(textAt + 2),
    ]);
  }
  return spec;
}

function numericValue(value) {
  return value instanceof BSON.Int32 || value instanceof BSON.Double ? value.value : value;
}

async function catalog(db) {
  const collections = await db.listCollections({}, { nameOnly: false, ...BSON_OPTIONS }).toArray();
  collections.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const result = [];
  for (const collection of collections) {
    assert(collection.type === 'collection' && !collection.name.startsWith('system.'),
      `Unsupported namespace ${collection.name}: only ordinary collections are supported`);
    const options = collection.options ?? {};
    for (const option of Object.keys(options)) {
      assert(COLLECTION_OPTIONS.has(option), `Unsupported collection option ${collection.name}.${option}`);
    }
    if (Object.hasOwn(options, 'statsEnabled')) {
      assert(typeof options.statsEnabled === 'boolean', `Invalid statsEnabled for ${collection.name}`);
    }
    if (Object.hasOwn(options, 'collation')) {
      const collation = options.collation;
      assert(collation && typeof collation === 'object' && !Array.isArray(collation) &&
        Object.keys(collation).length === 1 && collation.locale === 'simple',
      `Unsupported collection collation for ${collection.name}`);
    }
    const indexes = await db.collection(collection.name).listIndexes(BSON_OPTIONS).toArray();
    indexes.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    assert(indexes.some((index) => index.name === '_id_'), `Missing _id index on ${collection.name}`);
    for (const index of indexes) {
      assert(!Object.hasOwn(index, 'expireAfterSeconds'),
        `Source or destination TTL index exists: ${collection.name}.${index.name}`);
      for (const option of Object.keys(index)) {
        assert(INDEX_OPTIONS.has(option), `Unsupported index option ${collection.name}.${index.name}.${option}`);
      }
      assert(index.key && typeof index.key === 'object' && typeof index.name === 'string',
        `Invalid index specification on ${collection.name}`);
      if (Object.hasOwn(index, 'storageEngine')) {
        const engine = index.storageEngine;
        assert(engine && typeof engine === 'object' && !Array.isArray(engine) &&
          Object.keys(engine).length === 1 && typeof engine.enableOrderedIndex === 'boolean',
        `Unsupported storageEngine for ${collection.name}.${index.name}`);
      }
      for (const [field, rawDirection] of Object.entries(index.key)) {
        const direction = numericValue(rawDirection);
        assert(!field.includes('$**') && (direction === 1 || direction === -1 || direction === 'text'),
          `Unsupported index key ${collection.name}.${index.name}.${field}`);
      }
      indexForCreate(index);
    }
    result.push({ name: collection.name, type: collection.type, options, indexes });
  }
  return result;
}

function compareCatalog(expected, actual, label) {
  assert(expected.length === actual.length, `${label}: collection count differs`);
  for (let i = 0; i < expected.length; i++) {
    const a = expected[i];
    const b = actual[i];
    assert(a.name === b.name && a.type === b.type, `${label}: collection names or types differ`);
    assert(sameBson(a.options, b.options), `${label}: collection options differ for ${a.name}`);
    assert(a.indexes.length === b.indexes.length, `${label}: index count differs for ${a.name}`);
    for (let j = 0; j < a.indexes.length; j++) {
      assert(sameBson(a.indexes[j], b.indexes[j]), `${label}: index differs for ${a.name}.${a.indexes[j].name}`);
    }
  }
}

function decodeLosslessly(raw, collection) {
  const document = BSON.deserialize(raw, BSON_OPTIONS);
  assert(Object.hasOwn(document, '_id'), `Document without _id in ${collection}`);
  assert(BSON.serialize(document, SERIALIZE_OPTIONS).equals(raw),
    `BSON cannot be round-tripped losslessly in ${collection}`);
  return document;
}

function scan(db, name) {
  return db.collection(name).find({}, { raw: true }).sort({ _id: 1 });
}

async function copyCollection(source, destination, name) {
  let batch = [];
  let bytes = 0;
  let count = 0;
  const flush = async () => {
    if (!batch.length) return;
    await destination.collection(name).insertMany(batch, {
      ordered: true, bypassDocumentValidation: true, forceServerObjectId: true,
      writeConcern: { w: 'majority' }, ...SERIALIZE_OPTIONS,
    });
    batch = [];
    bytes = 0;
  };
  for await (const raw of scan(source, name)) {
    const doc = decodeLosslessly(raw, name);
    if (batch.length && (bytes + raw.length > BATCH_BYTES || batch.length >= BATCH_DOCUMENTS)) await flush();
    batch.push(doc);
    bytes += raw.length;
    count++;
  }
  await flush();
  return count;
}

async function compareData(source, destination, name) {
  const a = scan(source, name);
  const b = scan(destination, name);
  let count = 0;
  try {
    while (true) {
      const left = await a.next();
      const right = await b.next();
      if (left === null || right === null) {
        assert(left === null && right === null, `Document count differs for ${name}`);
        return count;
      }
      assert(left.equals(right), `BSON data differs for ${name} at document ${count + 1}`);
      count++;
    }
  } finally {
    await Promise.all([a.close(), b.close()]);
  }
}

// Both databases must be exclusively quiesced until cutover.
export async function migrate(source, destination, { confirmNoSeparateSearchIndexes = false, log = console.log } = {}) {
  assert(confirmNoSeparateSearchIndexes,
    'Operator must independently confirm that the source has no separate search indexes');
  const initial = await catalog(source);
  assert(initial.length > 0, 'Source database has no collections');
  assert((await destination.listCollections({}, { nameOnly: false }).toArray()).length === 0,
    'Destination database must be empty');
  for (const collection of initial) {
    const id = collection.indexes.find((index) => index.name === '_id_');
    await destination.command({
      create: collection.name, ...collection.options, idIndex: indexForCreate(id), writeConcern: { w: 'majority' },
    });
    const count = await copyCollection(source, destination, collection.name);
    const indexes = collection.indexes.filter((index) => index.name !== '_id_').map(indexForCreate);
    if (indexes.length) await destination.command({
      createIndexes: collection.name, indexes, writeConcern: { w: 'majority' },
    });
    log(`Copied ${collection.name}: ${count} documents`);
  }
  compareCatalog(initial, await catalog(source), 'Source metadata changed');
  compareCatalog(initial, await catalog(destination), 'Destination metadata mismatch');
  for (const collection of initial) {
    const count = await compareData(source, destination, collection.name);
    log(`Verified ${collection.name}: ${count} documents`);
  }
  compareCatalog(initial, await catalog(source), 'Source metadata changed');
  compareCatalog(initial, await catalog(destination), 'Destination metadata mismatch');
}

export function endpoint(value) {
  const match = /^([a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+):([0-9]{1,5})$/i.exec(value ?? '');
  assert(match && match[1].toLowerCase().endsWith('.mongocluster.cosmos.azure.com') && Number(match[2]) > 0 && Number(match[2]) <= 65535,
    'Endpoints must be TLS DNS host:port under .mongocluster.cosmos.azure.com (not an SRV URI or IP address)');
  return `${match[1].toLowerCase()}:${Number(match[2])}`;
}

export function client(address, credential) {
  return new MongoClient(`mongodb://${address}/?tls=true&directConnection=true&authMechanism=MONGODB-OIDC&authSource=%24external&retryWrites=false`, {
    readConcern: { level: 'majority' },
    authMechanismProperties: {
      ALLOWED_HOSTS: [address.split(':')[0]],
      OIDC_CALLBACK: async () => {
        const token = await credential.getToken(SCOPE);
        assert(token && token.expiresOnTimestamp > Date.now(), 'Azure CLI did not provide a valid token');
        return { accessToken: token.token, expiresInSeconds: Math.floor((token.expiresOnTimestamp - Date.now()) / 1000) };
      },
    },
  });
}

async function main(args) {
  assert(args.length === 6 && args[0] === '--source' && args[2] === '--destination' &&
    args[4] === '--confirm-quiesced' && args[5] === '--confirm-no-separate-search-indexes',
    'Usage: node scripts\\migrate-mongo.mjs --source HOST:PORT --destination HOST:PORT --confirm-quiesced --confirm-no-separate-search-indexes');
  const sourceAddress = endpoint(args[1]);
  const destinationAddress = endpoint(args[3]);
  assert(sourceAddress !== destinationAddress, 'Source and destination endpoints must differ');
  const credential = new AzureCliCredential();
  const source = client(sourceAddress, credential);
  const destination = client(destinationAddress, credential);
  try {
    await source.connect();
    await destination.connect();
    await migrate(source.db(DB_NAME), destination.db(DB_NAME), { confirmNoSeparateSearchIndexes: true });
    console.log('Verified BSON, collection options and ordinary indexes. Separate search indexes were not checked; operator confirmation is required.');
    console.log('Keep both databases quiesced until cutover; restore recorded TTL indexes only after validation.');
  } finally {
    await Promise.all([source.close(), destination.close()]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(`Migration failed: ${error.message}`);
    process.exitCode = 1;
  });
}
