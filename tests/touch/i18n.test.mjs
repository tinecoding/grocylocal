import test from 'node:test';
import assert from 'node:assert/strict';
import { createT, texts } from '../../public/touch/i18n.js';

test('German variants use German, other languages fall back to English', () =>
{
	assert.equal(createT('de')('nav.stock'), 'Vorrat');
	assert.equal(createT('de_AT')('nav.stock'), 'Vorrat');
	assert.equal(createT('fr')('nav.stock'), 'Stock');
});

test('every key exists in German and English', () =>
{
	assert.deepEqual(Object.keys(texts.de).sort(), Object.keys(texts.en).sort());
});

test('placeholders are replaced', () =>
{
	assert.equal(createT('de')('due.inDays', { days: 3 }), 'Läuft in 3 Tagen ab');
});
