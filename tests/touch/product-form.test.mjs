import test from 'node:test';
import assert from 'node:assert/strict';
import { buildForm, checkForm, conversionRows, diffForm, newForm, newProduct } from '../../public/touch/model/product-form.js';

const [piece, pack, gram, kilo] = [2, 3, 8, 13];
const product = {
	id: 5, name: 'Butter', product_group_id: null, location_id: 1, default_best_before_days: 30, default_best_before_days_after_open: 0,
	min_stock_amount: 0, qu_id_stock: piece, qu_id_purchase: piece, qu_id_consume: gram, qu_id_price: piece
};
const direct = [
	{ id: 1, product_id: 5, from_qu_id: gram, to_qu_id: piece, factor: 0.004 },
	{ id: 2, product_id: 5, from_qu_id: piece, to_qu_id: gram, factor: 250 },
	{ id: 3, product_id: 6, from_qu_id: piece, to_qu_id: pack, factor: 9 },
	{ id: 4, product_id: null, from_qu_id: kilo, to_qu_id: gram, factor: 1000 }
];
const form = changes => ({ ...buildForm(product, direct, 'de'), ...changes });
const diff = changes => diffForm(product, direct, form(changes), 'de');

test('every conversion is shown once with a number of at least one', () =>
{
	assert.deepEqual(conversionRows(product, direct, 'de'), [{ id: 2, from: piece, to: gram, text: '250' }]);
	assert.deepEqual(conversionRows(product, [direct[0]], 'de'), [{ id: 1, from: piece, to: gram, text: '250', inverted: true }]);
	const equal = [{ id: 7, product_id: 5, from_qu_id: gram, to_qu_id: piece, factor: 1 }, { id: 8, product_id: 5, from_qu_id: piece, to_qu_id: gram, factor: 1 }];
	assert.equal(conversionRows(product, equal, 'de')[0].from, piece);
});

test('an untouched form changes nothing', () =>
{
	assert.deepEqual(diff({}), { changes: {}, added: [], changed: [], removed: [] });
	assert.equal(checkForm(product, direct, form({})).valid, true);
	const odd = { ...product, name: 'Butter ', min_stock_amount: 0.123456, default_best_before_days_after_open: null };
	assert.deepEqual(diffForm(odd, direct, buildForm(odd, direct, 'de'), 'de').changes, {});
});

test('only changed fields are sent', () =>
{
	assert.deepEqual(diff({ name: ' Süßrahmbutter ', groupId: 4, dueMode: 'never', openDays: '10', minStock: '1,5' }).changes, {
		name: 'Süßrahmbutter', product_group_id: 4, default_best_before_days: -1, default_best_before_days_after_open: 10, min_stock_amount: 1.5
	});
	assert.deepEqual(diff({ dueMode: 'none' }).changes, { default_best_before_days: 0 });
	assert.deepEqual(diff({ dueDays: '14' }).changes, { default_best_before_days: 14 });
});

test('conversions are added, changed and removed', () =>
{
	assert.deepEqual(diff({ conversions: [{ id: 2, from: piece, to: gram, text: '200' }] }).changed, [{ id: 2, before: { factor: 250 }, after: { factor: 200 } }]);
	assert.deepEqual(diff({ conversions: [{ id: 2, from: piece, to: gram, text: '250' }, { from: pack, to: piece, text: '4' }] }).added, [{ product_id: 5, from_qu_id: pack, to_qu_id: piece, factor: 4 }]);
	assert.deepEqual(diff({ conversions: [] }).removed, [{ id: 2, product_id: 5, from_qu_id: piece, to_qu_id: gram, factor: 250 }]);
});

test('a removed and newly entered conversion is changed instead', () =>
{
	const { added, changed, removed } = diff({ conversions: [{ from: gram, to: piece, text: '0,005' }] });
	assert.deepEqual([added, removed], [[], []]);
	assert.deepEqual(changed, [{ id: 2, before: { factor: 250 }, after: { factor: 200 } }]);
});

test('an inverted row is stored in its own direction', () =>
{
	const only = [direct[0]];
	const values = { ...buildForm(product, only, 'de'), conversions: [{ id: 1, from: piece, to: gram, text: '200', inverted: true }] };
	assert.deepEqual(diffForm(product, only, values, 'de').changed, [{ id: 1, before: { factor: 0.004 }, after: { factor: 0.005 } }]);
});

test('missing conversions are found, general and chained ones count', () =>
{
	assert.deepEqual(checkForm(product, direct, form({ purchaseId: kilo })).missing, []);
	assert.deepEqual(checkForm(product, direct, form({ purchaseId: pack })), { valid: false, missing: [pack], errors: [] });
	assert.deepEqual(checkForm(product, direct, form({ conversions: [] })).missing, [gram]);
});

test('invalid input is reported', () =>
{
	const errors = changes => checkForm(product, direct, form(changes)).errors;
	assert.deepEqual(errors({ name: ' ' }), ['name']);
	assert.deepEqual(errors({ dueDays: '' }), ['dueDays']);
	assert.deepEqual(errors({ dueDays: '0' }), ['dueDays']);
	assert.deepEqual(errors({ dueMode: 'never', dueDays: '' }), []);
	assert.deepEqual(errors({ openDays: '1,5' }), ['openDays']);
	assert.deepEqual(errors({ minStock: 'x' }), ['minStock']);
	assert.deepEqual(errors({ openDays: '', minStock: '' }), []);
	assert.deepEqual(errors({ conversions: [{ id: 2, from: piece, to: gram, text: '' }] }), ['conversions']);
	assert.deepEqual(errors({ locationId: null }), ['locationId']);
});

test('a new product uses the presets and one unit for everything', () =>
{
	const settings = { product_presets_location_id: '3', product_presets_qu_id: '-1', product_presets_product_group_id: 4, product_presets_default_due_days: '-1' };
	const values = newForm({ settings, locations: [{ id: 1 }, { id: 3 }], groups: [{ id: 4 }], units: [{ id: piece }], locale: 'de' });
	assert.deepEqual([values.locationId, values.groupId, values.stockId, values.dueMode], [3, 4, piece, 'never']);
	assert.deepEqual(newProduct({ ...values, name: 'Neu ' }), {
		name: 'Neu', product_group_id: 4, location_id: 3, default_best_before_days: -1, default_best_before_days_after_open: 0, min_stock_amount: 0,
		qu_id_stock: piece, qu_id_purchase: piece, qu_id_consume: piece, qu_id_price: piece
	});
});
