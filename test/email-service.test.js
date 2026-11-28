const test = require('node:test');
const assert = require('node:assert/strict');
const { splitEmailList, addRequiredRecipient } = require('../src/email-service');

const REQUIRED = 'bourguignon@metreur-jaugeur.eu';

test('splitEmailList découpe, nettoie et dédoublonne', () => {
  assert.deepEqual(splitEmailList('a@x.fr, b@y.com; a@x.fr  invalide'), ['a@x.fr', 'b@y.com']);
  assert.deepEqual(splitEmailList(['a@x.fr', 'c@z.org;d@z.org']), ['a@x.fr', 'c@z.org', 'd@z.org']);
  assert.deepEqual(splitEmailList(null), []);
  assert.deepEqual(splitEmailList(''), []);
});

test('splitEmailList extrait l’adresse entre chevrons', () => {
  assert.deepEqual(splitEmailList('<jean@x.fr>'), ['jean@x.fr']);
});

test('addRequiredRecipient ajoute le destinataire obligatoire une seule fois', () => {
  assert.deepEqual(addRequiredRecipient('a@x.fr'), ['a@x.fr', REQUIRED]);
  assert.deepEqual(addRequiredRecipient([REQUIRED.toUpperCase()]), [REQUIRED.toUpperCase()]);
  assert.deepEqual(addRequiredRecipient(''), [REQUIRED]);
});
