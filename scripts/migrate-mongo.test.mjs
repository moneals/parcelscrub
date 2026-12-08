import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { BSON, MongoClient } from 'mongodb';
import { client, endpoint, migrate } from './migrate-mongo.mjs';

const containers = [];
const clients = [];
let source;
let destination;

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8' }).trim();
}

function run(a, b, log = () => {}) {
  return migrate(a, b, { confirmNoSeparateSearchIndexes: true, log });
}

// Exercise Azure-only metadata and commands against a disposable MongoDB backend.
function azureMetadata(db, { statsEnabled = true, ordered = true, commands = [] } = {}) {
  return new Proxy(db, {
    get(target, property) {
      if (property === 'listCollections') return (...args) => ({
        toArray: async () => (await target.listCollections(...args).toArray())
          .map((entry) => ({ ...entry, options: { ...entry.options, statsEnabled } })),
      });
      if (property === 'collection') return (name) => {
        const collection = target.collection(name);
        return new Proxy(collection, {
          get(object, key) {
            if (key === 'listIndexes') return (...args) => ({
              toArray: async () => (await object.listIndexes(...args).toArray())
                .map((index) => index.name === 'value_1'
                  ? { ...index, storageEngine: { enableOrderedIndex: ordered } } : index),
            });
            const value = object[key];
            return typeof value === 'function' ? value.bind(object) : value;
          },
        });
      };
      if (property === 'command') return async (command, ...args) => {
        commands.push(command);
        const { statsEnabled: ignored, ...rest } = command;
        if (rest.indexes) {
          rest.indexes = rest.indexes.map(({ storageEngine, ...index }) => index);
        }
        return target.command(rest, ...args);
      };
      const value = target[property];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function indexMetadata(db, modify) {
  return new Proxy(db, {
    get(target, property) {
      if (property === 'collection') return (name) => {
        const collection = target.collection(name);
        return new Proxy(collection, {
          get(object, key) {
            if (key === 'listIndexes') return (...args) => ({
              toArray: async () => (await object.listIndexes(...args).toArray()).map(modify),
            });
            const value = object[key];
            return typeof value === 'function' ? value.bind(object) : value;
          },
        });
      };
      const value = target[property];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

function collectionCollation(db, collation) {
  return new Proxy(db, {
    get(target, property) {
      if (property === 'listCollections') return (...args) => ({
        toArray: async () => (await target.listCollections(...args).toArray())
          .map((entry) => ({ ...entry, options: { ...entry.options, collation } })),
      });
      const value = target[property];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

before(async () => {
  for (let i = 0; i < 2; i++) {
    const id = docker('run', '-d', '--rm', '-p', '127.0.0.1::27017', 'mongo:7', '--bind_ip_all');
    containers.push(id);
    const port = docker('port', id, '27017/tcp').match(/:(\d+)$/)?.[1];
    assert.ok(port);
    const client = new MongoClient(`mongodb://127.0.0.1:${port}/?directConnection=true`, {
      serverSelectionTimeoutMS: 10000, monitorCommands: true,
    });
    clients.push(client);
    await client.connect();
  }
  [source, destination] = clients;
});

after(async () => {
  await Promise.all(clients.map((client) => client.close()));
  for (const id of containers) docker('stop', id);
});

test('copies and verifies BSON, collection options and non-TTL indexes', async () => {
  const a = source.db('copy_test');
  const b = destination.db('copy_test');
  await a.createCollection('items', {
    validator: { value: { $type: 'string' } },
    validationAction: 'error',
  });
  const items = a.collection('items');
  await items.createIndexes([
    { key: { value: 1 }, name: 'value_unique', unique: true },
    { key: { text: 'text' }, name: 'text_index' },
  ]);
  await items.insertMany([
    { _id: 'one', value: 'a', long: BSON.Long.fromString('9223372036854775807'), double: new BSON.Double(1),
      decimal: BSON.Decimal128.fromString('1.234'), binary: new BSON.Binary(Buffer.from([0, 1, 255]), 4),
      date: new Date('2020-01-01T00:00:00Z'), regex: new BSON.BSONRegExp('abc', 'i') },
    { _id: 'two', value: 'b', nested: { list: [null, true, 'x'] } },
  ]);
  await items.insertOne({ _id: null, value: 'null-id' }, { forceServerObjectId: true });
  await a.createCollection('empty');
  const messages = [];
  await run(a, b, (message) => messages.push(message));
  assert.ok(messages.some((message) => message === 'Verified items: 3 documents'));
  const rawA = await items.find({}, { raw: true }).sort({ _id: 1 }).toArray();
  const rawB = await b.collection('items').find({}, { raw: true }).sort({ _id: 1 }).toArray();
  assert.deepEqual(rawB, rawA);
});

test('uses default simple ordering without a find collation option', async () => {
  const a = source.db('default_collation_test');
  const b = destination.db('default_collation_test');
  await a.collection('items').insertMany([{ _id: 'a' }, { _id: 'A' }, { _id: 'Å' }]);
  const finds = [];
  const record = (event) => {
    if (event.databaseName === 'default_collation_test' && event.commandName === 'find') finds.push(event.command);
  };
  source.on('commandStarted', record);
  destination.on('commandStarted', record);
  try {
    await run(a, b);
  } finally {
    source.off('commandStarted', record);
    destination.off('commandStarted', record);
  }
  assert.ok(finds.length >= 3);
  for (const command of finds) {
    assert.equal(command.sort instanceof Map ? command.sort.get('_id') : command.sort._id, 1);
    assert.equal(Object.hasOwn(command, 'collation'), false);
  }
});

test('rejects non-simple collection collations before writing the destination', async () => {
  const a = source.db('non_simple_collation_test');
  const b = destination.db('non_simple_collation_test');
  await a.createCollection('items', { collation: { locale: 'en', strength: 2 } });
  await assert.rejects(run(a, b), /Unsupported collection collation for items/);
  assert.deepEqual(await b.listCollections().toArray(), []);
});

test('allows an explicit simple collection collation but rejects extra collation settings', async () => {
  const a = source.db('simple_collation_test');
  const b = destination.db('simple_collation_test');
  await a.collection('items').insertOne({ _id: 'item' });
  await assert.rejects(run(collectionCollation(a, { locale: 'simple', strength: 2 }), b),
    /Unsupported collection collation/);
  assert.deepEqual(await b.listCollections().toArray(), []);
  await run(collectionCollation(a, { locale: 'simple' }), collectionCollation(b, { locale: 'simple' }));
});

test('translates internal compound text-index keys while retaining weights', async () => {
  const a = source.db('text_test');
  const b = destination.db('text_test');
  await a.createCollection('items');
  await a.collection('items').createIndex(
    { category: 1, title: 'text', body: 'text', created: -1 },
    { name: 'compound_text', weights: { title: 5, body: 2 } },
  );
  await a.collection('items').insertOne({ _id: 1, category: 'a', title: 'hello', body: 'world', created: 3 });
  const sourceIndex = (await a.collection('items').listIndexes().toArray()).find((index) => index.name === 'compound_text');
  assert.deepEqual(Object.keys(sourceIndex.key), ['category', '_fts', '_ftsx', 'created']);
  const commands = [];
  const destinationProxy = new Proxy(b, {
    get(target, property) {
      if (property === 'command') return (...args) => {
        commands.push(args[0]);
        return target.command(...args);
      };
      const value = target[property];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  await run(a, destinationProxy);
  const spec = commands.find((command) => command.createIndexes)?.indexes.find((index) => index.name === 'compound_text');
  assert.deepEqual(Object.keys(spec.key), ['category', ...Object.keys(sourceIndex.weights), 'created']);
  assert.equal(spec.key.title, 'text');
  assert.equal(spec.key.body, 'text');
  assert.equal(Number(spec.weights.title), 5);
  assert.equal(Number(spec.weights.body), 2);
});

test('copies and verifies Azure collection statistics and ordered-index settings', async () => {
  const a = source.db('azure_options_test');
  const b = destination.db('azure_options_test');
  await a.createCollection('items');
  await a.collection('items').createIndex({ value: 1 });
  await a.collection('items').insertOne({ _id: 1, value: 'sample' });
  const commands = [];
  await run(azureMetadata(a), azureMetadata(b, { commands }));
  assert.equal(commands.find((command) => command.create === 'items').statsEnabled, true);
  const spec = commands.find((command) => command.createIndexes)?.indexes.find((index) => index.name === 'value_1');
  assert.deepEqual(spec.storageEngine, { enableOrderedIndex: true });
});

test('fails verification if Azure destination changes an ordered-index setting', async () => {
  const a = source.db('azure_mismatch_test');
  const b = destination.db('azure_mismatch_test');
  await a.createCollection('items');
  await a.collection('items').createIndex({ value: 1 });
  await assert.rejects(run(azureMetadata(a), azureMetadata(b, { ordered: false })), /index differs/);
});

test('fails verification if Azure destination changes collection statistics', async () => {
  const a = source.db('azure_stats_mismatch_test');
  const b = destination.db('azure_stats_mismatch_test');
  await a.createCollection('items');
  await assert.rejects(run(azureMetadata(a), azureMetadata(b, { statsEnabled: false })), /collection options differ/);
});

test('rejects invalid Azure statistics configuration before any destination write', async () => {
  const a = source.db('azure_invalid_test');
  const b = destination.db('azure_invalid_test');
  await a.createCollection('items');
  await assert.rejects(run(azureMetadata(a, { statsEnabled: 'true' }), azureMetadata(b)), /Invalid statsEnabled/);
  assert.deepEqual(await b.listCollections().toArray(), []);
});

test('rejects unknown storage-engine settings and ambiguous text indexes before copying', async () => {
  const a = source.db('azure_invalid_index_test');
  const b = destination.db('azure_invalid_index_test');
  await a.createCollection('items');
  await a.collection('items').createIndex({ title: 'text' }, { name: 'text_index' });
  const unknownEngine = indexMetadata(a, (index) => index.name === 'text_index'
    ? { ...index, storageEngine: { enableOrderedIndex: true, extra: true } } : index);
  await assert.rejects(run(unknownEngine, b), /Unsupported storageEngine/);
  const missingWeights = indexMetadata(a, (index) => {
    if (index.name !== 'text_index') return index;
    const { weights, ...rest } = index;
    return rest;
  });
  await assert.rejects(run(missingWeights, b), /Missing text index weights/);
  assert.deepEqual(await b.listCollections().toArray(), []);
});

test('refuses any source TTL index before writing destination', async () => {
  const a = source.db('ttl_test');
  const b = destination.db('ttl_test');
  await a.createCollection('a');
  await a.createCollection('z');
  await a.collection('z').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  await assert.rejects(run(a, b), /TTL index exists/);
  assert.deepEqual(await b.listCollections().toArray(), []);
  assert.equal((await a.collection('z').listIndexes().toArray()).length, 2);
});

test('refuses a nonempty destination without modifying it', async () => {
  const a = source.db('occupied_test');
  const b = destination.db('occupied_test');
  await a.createCollection('source');
  await b.collection('existing').insertOne({ _id: 'keep' });
  await assert.rejects(run(a, b), /must be empty/);
  assert.deepEqual(await b.collection('existing').findOne(), { _id: 'keep' });
  assert.deepEqual((await b.listCollections().toArray()).map((entry) => entry.name), ['existing']);
});

test('detects an extra destination document instead of reporting success', async () => {
  const a = source.db('mismatch_test');
  const b = destination.db('mismatch_test');
  await a.collection('items').insertOne({ _id: 'original' });
  const mutated = new Proxy(b, {
    get(target, property) {
      if (property === 'collection') return (name) => {
        const collection = target.collection(name);
        return new Proxy(collection, {
          get(object, key) {
            if (key === 'insertMany') return async (documents, options) => {
              const result = await object.insertMany(documents, options);
              await object.insertOne({ _id: 'extra' });
              return result;
            };
            const value = object[key];
            return typeof value === 'function' ? value.bind(object) : value;
          },
        });
      };
      const value = target[property];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  await assert.rejects(run(a, mutated), /BSON data differs|Document count differs/);
});

test('requires explicit independent confirmation about separate search indexes', async () => {
  const a = source.db('search_test');
  const b = destination.db('search_test');
  await a.createCollection('items');
  await assert.rejects(migrate(a, b), /independently confirm/);
  assert.deepEqual(await b.listCollections().toArray(), []);
});

test('rejects unsupported collection options before any destination write', async () => {
  const a = source.db('capped_test');
  const b = destination.db('capped_test');
  await a.createCollection('items', { capped: true, size: 4096 });
  await assert.rejects(run(a, b), /Unsupported collection option/);
  assert.deepEqual(await b.listCollections().toArray(), []);
});

test('rejects unrecognized index types before writing destination', async () => {
  const a = source.db('unsupported_index_test');
  const b = destination.db('unsupported_index_test');
  await a.createCollection('items');
  await a.collection('items').createIndex({ value: 'hashed' });
  await assert.rejects(run(a, b), /Unsupported index key/);
  assert.deepEqual(await b.listCollections().toArray(), []);
});

test('rejects unrecognized index metadata before writing destination', async () => {
  const a = source.db('unsupported_option_test');
  const b = destination.db('unsupported_option_test');
  await a.createCollection('items');
  const unknown = indexMetadata(a, (index) => ({ ...index, newServerFeature: true }));
  await assert.rejects(run(unknown, b), /Unsupported index option/);
  assert.deepEqual(await b.listCollections().toArray(), []);
});

test('aborts on a write failure and leaves partial destination intact', async () => {
  const a = source.db('failure_test');
  const b = destination.db('failure_test');
  await a.collection('items').insertOne({ _id: 1 });
  const failing = new Proxy(b, {
    get(target, property) {
      if (property === 'collection') return (name) => {
        const collection = target.collection(name);
        return new Proxy(collection, {
          get(object, key) {
            if (key === 'insertMany') return async () => { throw new Error('injected write failure'); };
            const value = object[key];
            return typeof value === 'function' ? value.bind(object) : value;
          },
        });
      };
      const value = target[property];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  await assert.rejects(run(a, failing), /injected write failure/);
  assert.deepEqual((await b.listCollections().toArray()).map((entry) => entry.name), ['items']);
});

test('uses direct TLS and CLI OIDC without accepting unsafe endpoints', async () => {
  assert.equal(endpoint('Cluster.MongoCluster.Cosmos.Azure.Com:10260'), 'cluster.mongocluster.cosmos.azure.com:10260');
  for (const value of ['127.0.0.1:10260', 'mongodb://cluster.azure.com:10260', 'evil.azure.com:10260', 'cluster.mongocluster.cosmos.azure.com:0']) {
    assert.throws(() => endpoint(value));
  }
  let scope;
  const c = client('cluster.mongocluster.cosmos.azure.com:10260', {
    getToken: async (value) => {
      scope = value;
      return { token: 'test-token', expiresOnTimestamp: Date.now() + 60_000 };
    },
  });
  assert.equal(c.options.tls, true);
  assert.equal(c.options.directConnection, true);
  assert.equal(c.options.credentials.mechanism, 'MONGODB-OIDC');
  assert.equal(c.options.credentials.source, '$external');
  assert.deepEqual(c.options.credentials.mechanismProperties.ALLOWED_HOSTS, ['cluster.mongocluster.cosmos.azure.com']);
  const token = await c.options.credentials.mechanismProperties.OIDC_CALLBACK();
  assert.equal(token.accessToken, 'test-token');
  assert.equal(scope, 'https://ossrdbms-aad.database.windows.net/.default');
  await c.close();
});
