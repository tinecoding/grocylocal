import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createT, errorText, grocyErrors, texts } from '../../public/touch/i18n.js';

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

test('errors of Grocy are shown in the language of the user', () =>
{
	const message = 'Amount to be consumed cannot be > current unopened stock amount (if supplied, at the desired location)';
	assert.equal(errorText({ message, status: 400 }, createT('de')), 'So viel ist nicht im Vorrat.');
	assert.equal(errorText({ message, status: 400 }, createT('en')), 'There is not that much in stock.');
	assert.equal(errorText({ message: 'Permission missing: STOCK_EDIT', status: 403 }, createT('de')), 'Dafür fehlt dir in Grocy die Berechtigung.');
	assert.equal(errorText({ message: 'SQLSTATE[23000]: Integrity constraint violation: 19 UNIQUE constraint failed: products.name', status: 400 }, createT('de')), 'Das gibt es in Grocy schon.');
	assert.equal(errorText({ message: 'Something new', status: 400 }, createT('de')), 'Grocy meldet einen Fehler: Something new');
	assert.equal(errorText({ message: '', status: 0 }, createT('de')), 'Keine Verbindung zu Grocy.');
});

test('every translated error has a text and still exists in Grocy', () =>
{
	const root = new URL('../../', import.meta.url);
	const sources = ['services/', 'controllers/Api/', 'controllers/Users/']
		.flatMap(folder => readdirSync(new URL(folder, root)).filter(name => name.endsWith('.php')).map(name => readFileSync(new URL(folder + name, root), 'utf8')))
		.join('\n').replaceAll("\\'", "'");
	for (const [message, key] of grocyErrors)
	{
		assert.ok(texts.de[key], key);
		// Raised by the database
		assert.ok(message === 'UNIQUE constraint failed' || sources.includes(message), message);
	}
});
