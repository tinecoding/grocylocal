import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStockItems, defaultDueDate, dueText, filterStock, placesText } from '../../public/touch/model/stock.js';
import { createT } from '../../public/touch/i18n.js';

const today = '2026-12-26';
const units = [{ id: 3, name: 'Packung', name_plural: 'Packungen' }];
const locations = [{ id: 2, name: 'Kühlschrank' }, { id: 5, name: 'Keller' }];

function product(id, name, overrides = {})
{
	return {
		id, name, active: 1, hide_on_stock_overview: 0, qu_id_stock: 3, location_id: 2, product_group_id: 1, picture_file_name: null,
		due_type: 1, quick_consume_amount: 1, quick_open_amount: 1, enable_tare_weight_handling: 0, disable_open: 0, ...overrides
	};
}

function row(id, date, overrides = {})
{
	return { product_id: id, amount: 2, amount_aggregated: 2, amount_opened: 0, amount_opened_aggregated: 0, is_aggregated_amount: 0, best_before_date: date, ...overrides };
}

function build(products, stock, missing = [])
{
	return buildStockItems({ stock, products, missing, units, locations, today, dueSoonDays: 5 });
}

const single = (date, productOverrides = {}, rowOverrides = {}) => build([product(1, 'A', productOverrides)], [row(1, date, rowOverrides)])[0];

test('status depends on date and due type', () =>
{
	assert.equal(single('2026-12-25').status, 'overdue');
	assert.equal(single('2026-12-25', { due_type: 2 }).status, 'expired');
	assert.deepEqual([single(today).status, single(today).daysLeft], ['soon', 0]);
	assert.equal(single('2026-12-31').status, 'soon');
	assert.equal(single('2027-01-01').status, 'ok');
	assert.deepEqual([single('2999-12-31').status, single('2999-12-31').daysLeft], ['none', null]);
});

test('days are calendar days across a clock change', () =>
{
	const [item] = buildStockItems({ stock: [row(1, '2027-03-29')], products: [product(1, 'A')], missing: [], units, locations, today: '2027-03-27', dueSoonDays: 5 });
	assert.equal(item.daysLeft, 2);
});

test('missing product without stock row appears with amount 0', () =>
{
	const [item] = build([product(4, 'Milch')], [], [{ id: 4, amount_missing: 4 }]);
	assert.deepEqual([item.amount, item.missingAmount, item.status, item.unit], [0, 4, 'none', units[0]]);
});

test('missing product with some stock appears once', () =>
{
	const items = build([product(4, 'Milch')], [row(4, today)], [{ id: 4, amount_missing: 1 }]);
	assert.equal(items.length, 1);
	assert.deepEqual([items[0].amount, items[0].missingAmount], [2, 1]);
});

test('hidden and unknown products are left out', () =>
{
	assert.deepEqual(build([product(1, 'A', { hide_on_stock_overview: 1 })], [row(1, today), row(99, today)], [{ id: 98, amount_missing: 1 }]), []);
});

test('booking and opening limits', () =>
{
	assert.equal(single(today).canBook, true);
	assert.equal(single(today).canOpen, true);
	assert.equal(single(today, { enable_tare_weight_handling: 1 }).canBook, false);
	assert.equal(single(today, { disable_open: 1 }).canOpen, false);
	assert.equal(single(today, {}, { amount_opened: 2, amount_opened_aggregated: 2 }).canOpen, false);
});

test('parent products show the aggregated amount', () =>
{
	assert.equal(single(today, {}, { is_aggregated_amount: 1, amount: 0, amount_aggregated: 5 }).amount, 5);
	const family = single(today, {}, { is_aggregated_amount: 1, amount: 3, amount_opened: 1, amount_aggregated: 5 });
	assert.deepEqual([family.ownAmount, family.ownUnopened], [3, 2]);
});

test('dated products come first by date, then by name in German order', () =>
{
	const items = build(
		[product(1, 'Zucker'), product(2, 'Äpfel'), product(3, 'Joghurt'), product(4, 'Butter'), product(5, 'Milch')],
		[row(1, '2999-12-31'), row(2, '2999-12-31'), row(3, '2026-12-28'), row(4, '2026-12-27')],
		[{ id: 5, amount_missing: 1 }]);
	assert.deepEqual(items.map(i => i.name), ['Butter', 'Joghurt', 'Äpfel', 'Zucker', 'Milch']);
});

test('filters combine', () =>
{
	const items = build(
		[product(1, 'Müsli'), product(2, 'Milch', { location_id: 5 }), product(3, 'Brot')],
		[row(1, '2027-06-01'), row(2, today)],
		[{ id: 3, amount_missing: 1 }]);
	const names = options => filterStock(items, { search: '', filter: 'all', locationId: null, ...options }).map(i => i.name);
	assert.deepEqual(names({ search: 'mu' }), ['Müsli']);
	assert.deepEqual(names({ search: ' MIL ' }), ['Milch']);
	assert.deepEqual(names({ filter: 'due' }), ['Milch']);
	assert.deepEqual(names({ filter: 'missing' }), ['Brot']);
	assert.deepEqual(names({ locationId: 2 }), ['Müsli', 'Brot']);
	assert.deepEqual(names({ locationId: 2, filter: 'due' }), []);
});

test('locations come from the stock entries, the default location is only the fallback', () =>
{
	const items = buildStockItems({
		stock: [row(1, today), row(2, today)],
		products: [product(1, 'A'), product(2, 'B'), product(3, 'C')],
		missing: [{ id: 3, amount_missing: 1 }],
		entries: [{ product_id: 1, location_id: 5 }, { product_id: 1, location_id: 5 }, { product_id: 2, location_id: 5 }, { product_id: 2, location_id: 2 }],
		units, locations, today, dueSoonDays: 5
	});
	assert.deepEqual(items.map(i => i.locations.map(l => l.name)), [['Keller'], ['Keller', 'Kühlschrank'], ['Kühlschrank']]);
	assert.deepEqual(filterStock(items, { search: '', filter: 'all', locationId: 5 }).map(i => i.name), ['A', 'B']);
});

test('dueText says it in words', () =>
{
	const t = createT('de');
	const text = (...args) => dueText(single(...args), t, 'de');
	assert.equal(text('2026-12-25'), 'Gestern fällig');
	assert.equal(text('2026-12-20', { due_type: 2 }), '6 Tage abgelaufen');
	assert.equal(text(today), 'Läuft heute ab');
	assert.equal(text('2026-12-27'), 'Läuft morgen ab');
	assert.equal(text('2026-12-29'), 'Läuft in 3 Tagen ab');
	assert.equal(text('2027-06-01'), 'Bis 1.6.2027');
	assert.equal(text('2999-12-31'), 'Unbegrenzt haltbar');
	assert.equal(dueText(build([product(4, 'M')], [], [{ id: 4, amount_missing: 1 }])[0], t, 'de'), 'Nicht vorrätig');
});

test('defaultDueDate follows the product setting', () =>
{
	assert.equal(defaultDueDate({ default_best_before_days: -1 }, today), '2999-12-31');
	assert.equal(defaultDueDate({ default_best_before_days: 0 }, today), null);
	assert.equal(defaultDueDate({ default_best_before_days: 7 }, today), '2027-01-02');
});

const milk = (overrides = {}) => buildStockItems({
	stock: [row(1, today, { amount: 17, amount_aggregated: 17, amount_opened: 2 }), row(9, today, { is_aggregated_amount: 1, amount: 0, amount_aggregated: 21, amount_opened_aggregated: 2 })],
	products: [product(1, 'H-Milch', { parent_product_id: 9, move_on_open: 1, default_consume_location_id: 2 }), product(2, 'Andere', { parent_product_id: 9, qu_id_stock: 4 }), product(9, 'Milch')],
	missing: [], units, today, dueSoonDays: 5,
	locations: [{ id: 2, name: 'Kühlschrank' }, { id: 5, name: 'Keller' }, { id: 6, name: 'Küche' }],
	entries: [
		{ product_id: 1, location_id: 5, amount: 9, open: 0 }, { product_id: 1, location_id: 5, amount: 3, open: 0 },
		{ product_id: 1, location_id: 6, amount: 2, open: 0 }, { product_id: 1, location_id: 6, amount: 1, open: 1 },
		{ product_id: 1, location_id: 2, amount: 2, open: 1 }, { product_id: 2, location_id: 6, amount: 4, open: 0 }
	],
	...overrides
});

test('amounts are given for each place, the largest first', () =>
{
	const item = milk().find(entry => entry.id === 1);
	assert.deepEqual(item.places.map(place => [place.name, place.amount, place.opened, place.ownUnopened]), [['Keller', 12, 0, 12], ['Küche', 3, 1, 2], ['Kühlschrank', 2, 2, 0]]);
	assert.equal(placesText(item, createT('de'), 'de'), 'Keller 12, Küche 3 (1 offen), Kühlschrank 2 offen');
	assert.deepEqual([item.consumeFrom, item.openTo], [2, 2]);
	assert.equal(placesText(single(today), createT('de'), 'de'), 'Kühlschrank');
});

test('a parent product adds up the places of its sub products', () =>
{
	const parent = milk().find(entry => entry.id === 9);
	assert.deepEqual(parent.places.map(place => [place.name, place.amount, place.ownAmount]), [['Keller', 12, 0], ['Küche', 7, 0], ['Kühlschrank', 2, 0]]);
	assert.deepEqual([parent.placesKnown, parent.children.map(child => child.id)], [true, [1, 2]]);
	assert.equal(filterStock(milk(), { search: '', filter: 'all', locationId: 5 }).length, 2);
});

test('amounts are converted like Grocy does or left out when they do not fit', () =>
{
	const conversions = [{ product_id: null, from_qu_id: 4, to_qu_id: 3, factor: 9 }, { product_id: 2, from_qu_id: 4, to_qu_id: 3, factor: 0.5 }];
	const wrong = milk({ conversions }).find(entry => entry.id === 9);
	assert.equal(wrong.places.find(place => place.id === 6).amount, 5);
	assert.equal(wrong.placesKnown, false);
	assert.equal(placesText(wrong, createT('de'), 'de'), 'Keller, Küche, Kühlschrank');
});
