const test = require('node:test');
const assert = require('node:assert/strict');
const { createMeasuresPdf, createMeasureSlipPdf } = require('../src/pdf-service');

const measure = {
  id: 1,
  date: '2026-03-15',
  client: 'Client Test',
  bateau: 'Péniche “Été”',
  port_depart: 'Rouen',
  port_arrivee: 'Le Havre',
  tonnage: '123,4567',
  prix: 99.5,
  marchandises: ['Sable', 'Gravier'],
};

const asText = (pdf) => Buffer.from(pdf).toString('latin1');

test('createMeasuresPdf produit un PDF valide', () => {
  const text = asText(createMeasuresPdf([measure, { ...measure, id: 2 }]));
  assert.ok(text.startsWith('%PDF-'));
  assert.match(text, /%%EOF\s*$/);
  assert.match(text, /\/Type \/Catalog/);
});

test('createMeasuresPdf gère une liste vide', () => {
  assert.ok(asText(createMeasuresPdf([])).startsWith('%PDF-'));
});

test('createMeasureSlipPdf produit un PDF d’une page sans photo', () => {
  const text = asText(createMeasureSlipPdf(measure));
  assert.ok(text.startsWith('%PDF-'));
  assert.match(text, /\/Count 1\b/);
});
