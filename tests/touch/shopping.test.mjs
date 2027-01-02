import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShoppingList, dayText, findProduct, pickList, suggestProducts } from '../../public/touch/model/shopping.js';

const products = [
	{ id: 1, name: 'Tomaten', active: 1, product_group_id: 2, qu_id_stock: 3 },
	{ id: 2, name: 'Brötchen', active: 1, product_group_id: 1, qu_id_stock: 3 },
	{ id: 3, name: 'Altes Brot', active: 0, product_group_id: 1, qu_id_stock: 3 },
	{ id: 4, name: 'Seife', active: 1, product_group_id: null, qu_id_stock: 3 },
	{ id: 5, name: 'Brot', active: 1, product_group_id: 1, qu_id_stock: 3 }
];
const groups = [{ id: 2, name: '02 Gemüse' }, { id: 1, name: '01 Bäcker' }];
const units = [{ id: 3, name: 'Packung', name_plural: 'Packungen' }, { id: 5, name: 'Gramm', name_plural: 'Gramm' }];
const conversions = [{ product_id: 1, from_qu_id: 3, to_qu_id: 5, factor: 1000 }];

const item = (id, overrides = {}) => ({ id, product_id: null, note: null, amount: 1, shopping_list_id: 1, done: 0, qu_id: null, ...overrides });
const build = items => buildShoppingList({ items, products, groups, units, conversions, listId: 1 });

test('items are grouped by product group, items without group come last', () =>
{
	const { sections } = build([item(1, { note: 'Snacks' }), item(2, { product_id: 1 }), item(3, { product_id: 2 }), item(4, { product_id: 4 })]);
	assert.deepEqual(sections.map(s => [s.name, s.items.map(i => i.title)]), [['01 Bäcker', ['Brötchen']], ['02 Gemüse', ['Tomaten']], [null, ['Seife', 'Snacks']]]);
});

test('unknown products do not break the list', () =>
{
	const { sections } = build([item(7, { product_id: 99 }), item(8, { product_id: 99, note: 'Notiz' }), item(9)]);
	assert.deepEqual(sections[0].items.map(i => [i.title, i.productId]), [['#7', null], ['#9', null], ['Notiz', null]]);
});

test('done items and other lists are separated', () =>
{
	const { sections, done } = build([item(1, { note: 'a', done: 1 }), item(2, { note: 'b' }), item(3, { note: 'c', shopping_list_id: 2 })]);
	assert.deepEqual(sections.flatMap(s => s.items.map(i => i.title)), ['b']);
	assert.deepEqual(done.map(i => i.title), ['a']);
});

test('sorted by date, items are grouped by the day they were added, newest first', () =>
{
	const items = [
		item(1, { note: 'alt', row_created_timestamp: '2026-12-17 08:51:19' }),
		item(2, { note: 'früh', row_created_timestamp: '2026-12-30 08:00:00' }),
		item(3, { product_id: 1, row_created_timestamp: '2026-12-30 09:00:00' }),
		item(4, { note: 'a', row_created_timestamp: '2026-12-30 08:00:00' }),
		item(5, { note: 'ohne', row_created_timestamp: null }),
		item(6, { note: 'x', done: 1, row_created_timestamp: '2026-12-01 08:00:00' }),
		item(7, { note: 'y', done: 1, row_created_timestamp: '2026-12-02 08:00:00' })
	];
	const { sections, done } = buildShoppingList({ items, products, groups, units, conversions, listId: 1, sort: 'date' });
	assert.deepEqual(sections.map(s => [s.name, s.items.map(i => i.title)]), [['2026-12-30', ['Tomaten', 'a', 'früh']], ['2026-12-17', ['alt']], [null, ['ohne']]]);
	assert.deepEqual(done.map(i => i.title), ['y', 'x']);
});

test('days are named', () =>
{
	const now = new Date(2027, 0, 1, 0, 30);
	const text = day => dayText(day, key => key, 'de', now);
	assert.deepEqual(['2027-01-01', '2026-12-31', '2026-12-30'].map(text), ['shopping.today', 'shopping.yesterday', 'Mittwoch, 30. Dezember']);
});

test('amounts are shown in the unit of the entry', () =>
{
	const [first] = build([item(1, { product_id: 1, amount: 0.5, qu_id: 5 })]).sections[0].items;
	assert.deepEqual([first.amount, first.displayAmount, first.unit.name], [0.5, 500, 'Gramm']);
	const [second] = build([item(1, { product_id: 2, amount: 2, qu_id: 5 })]).sections[0].items;
	assert.deepEqual([second.displayAmount, second.unit.name], [2, 'Packung']);
	const [free] = build([item(1, { note: 'x' })]).sections[0].items;
	assert.equal(free.unit, undefined);
});

test('the note of a product entry is kept next to its name', () =>
{
	const [first] = build([item(1, { product_id: 1, note: 'reif' })]).sections[0].items;
	assert.deepEqual([first.title, first.note], ['Tomaten', 'reif']);
	const [free] = build([item(1, { note: 'Snacks' })]).sections[0].items;
	assert.deepEqual([free.title, free.note], ['Snacks', null]);
});

test('suggestions ignore inactive products, accents and case, best matches first', () =>
{
	assert.deepEqual(suggestProducts(products, 'bro').map(p => p.name), ['Brot', 'Brötchen']);
	assert.deepEqual(suggestProducts(products, 'TOM').map(p => p.name), ['Tomaten']);
	assert.deepEqual(suggestProducts(products, '  '), []);
	assert.equal(suggestProducts(products, 'e', 1).length, 1);
});

test('findProduct needs the full name', () =>
{
	assert.equal(findProduct(products, ' brot ').id, 5);
	assert.equal(findProduct(products, 'bro'), undefined);
	assert.equal(findProduct(products, 'Altes Brot'), undefined);
});

test('pickList falls back to the first list when the chosen one is gone', () =>
{
	const lists = [{ id: 1 }, { id: 4 }];
	assert.equal(pickList(lists, 4).id, 4);
	assert.equal(pickList(lists, 77).id, 1);
});
