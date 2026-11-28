const test = require('node:test');
const assert = require('node:assert/strict');
const { db, quoteIdentifier, placeholders, withTransaction } = require('../src/repository/sql-helpers');

test('quoteIdentifier échappe les backticks', () => {
  assert.equal(quoteIdentifier('mesures'), '`mesures`');
  assert.equal(quoteIdentifier('a`b'), '`a``b`');
});

test('placeholders génère autant de ? que de valeurs', () => {
  assert.equal(placeholders([1, 2, 3]), '?, ?, ?');
  assert.equal(placeholders([]), '');
  assert.equal(placeholders(), '');
});

function fakeConnection(log) {
  return {
    beginTransaction: async () => log.push('begin'),
    commit: async () => log.push('commit'),
    rollback: async () => log.push('rollback'),
    release: () => log.push('release'),
  };
}

test('withTransaction : commit si succès, rollback si erreur ou rollback manuel', async (t) => {
  const log = [];
  t.mock.method(db, 'getConnection', async () => fakeConnection(log));

  assert.equal(await withTransaction(async () => 42), 42);
  assert.deepEqual(log, ['begin', 'commit', 'release']);

  log.length = 0;
  await assert.rejects(withTransaction(async () => { throw new Error('boom'); }), /boom/);
  assert.deepEqual(log, ['begin', 'rollback', 'release']);

  log.length = 0;
  await withTransaction(async (_connection, { rollback }) => { await rollback(); });
  assert.deepEqual(log, ['begin', 'rollback', 'release']);
});
