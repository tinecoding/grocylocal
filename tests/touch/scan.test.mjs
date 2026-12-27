import test from 'node:test';
import assert from 'node:assert/strict';
import { barcodeVariants, buildScanItem, choosePurchaseUnit, lastPrice, parseWeightCode, shiftDate } from '../../public/touch/model/scan.js';
import { defaultDueDate } from '../../public/touch/model/stock.js';
import { createProduct, lookupBarcode } from '../../public/touch/actions.js';

const pack = { id: 3, name: 'Pack' };
const gram = { id: 4, name: 'Gramm' };

test('a UPC code is also searched in its longer form and vice versa', () =>
{
	assert.deepEqual(barcodeVariants('012345678905'), ['012345678905', '0012345678905']);
	assert.deepEqual(barcodeVariants('0012345678905'), ['0012345678905', '012345678905']);
	assert.deepEqual(barcodeVariants('3017620422003'), ['3017620422003']);
	assert.deepEqual(barcodeVariants('40123455'), ['40123455']);
});

const details = (overrides = {}) => ({ product: { qu_id_stock: 4, qu_id_purchase: 3 }, quantity_unit_stock: gram, default_quantity_unit_purchase: pack, ...overrides });
const toGram = { from_qu_id: 3, to_qu_id: 4, factor: 500 };

test('purchases use the unit of the barcode, else of the product, else the stock unit', () =>
{
	const units = [pack, gram];
	assert.deepEqual(choosePurchaseUnit({ details: details(), barcode: { qu_id: 3, amount: 2 }, conversions: [toGram], units }), { unit: pack, factor: 500, amount: 2 });
	assert.deepEqual(choosePurchaseUnit({ details: details(), barcode: { qu_id: 4, amount: 550 }, conversions: [toGram], units }), { unit: gram, factor: 1, amount: 550 });
	assert.deepEqual(choosePurchaseUnit({ details: details(), barcode: { qu_id: null, amount: '' }, conversions: [toGram], units }), { unit: pack, factor: 500, amount: 1 });
	// The amount of a barcode means nothing in another unit
	assert.deepEqual(choosePurchaseUnit({ details: details(), barcode: { qu_id: 3, amount: 2 }, conversions: [], units }), { unit: gram, factor: 1, amount: 1 });
	assert.deepEqual(choosePurchaseUnit({ details: details(), barcode: null, conversions: [], units }), { unit: gram, factor: 1, amount: 1 });
});

test('the last price is given for the price unit and missing prices are not zero', () =>
{
	const priced = { last_price: 0.004, quantity_unit_price: pack, qu_conversion_factor_price_to_stock: 500, quantity_unit_stock: gram };
	assert.deepEqual(lastPrice(priced), { price: 2, unit: pack });
	assert.deepEqual(lastPrice({ ...priced, qu_conversion_factor_price_to_stock: null }), { price: 0.004, unit: gram });
	assert.equal(lastPrice({ ...priced, last_price: null }), null);
	assert.equal(lastPrice({ ...priced, last_price: 0 }), null);
});

test('dates are shifted by days and months without skipping a month', () =>
{
	assert.equal(shiftDate('2026-12-31', { days: 1 }), '2027-01-01');
	assert.equal(shiftDate('2027-01-31', { months: 1 }), '2027-02-28');
	assert.equal(shiftDate('2026-12-26', { days: -1 }), '2026-12-25');
});

test('a freezer has its own due days', () =>
{
	const product = { default_best_before_days: 14, default_best_before_days_after_freezing: 180 };
	const freezer = { is_freezer: 1 };
	assert.equal(defaultDueDate(product, '2026-12-01', { is_freezer: 0 }), '2026-12-15');
	assert.equal(defaultDueDate(product, '2026-12-01', freezer), '2027-05-30');
	assert.equal(defaultDueDate({ ...product, default_best_before_days_after_freezing: -1 }, '2026-12-01', freezer), '2999-12-31');
	assert.equal(defaultDueDate({ ...product, default_best_before_days_after_freezing: 0 }, '2026-12-01', freezer), '2026-12-15');
});

test('the scanned item knows its stock and due date', () =>
{
	const base = { product: { id: 7, name: 'Reis', picture_file_name: null, due_type: 1, active: 1 }, stock_amount: 2, stock_amount_opened: 0, stock_amount_aggregated: 5, is_aggregated_amount: 0, next_due_date: '2026-12-24', quantity_unit_stock: pack };
	const item = buildScanItem(base, { today: '2026-12-26', dueSoonDays: 5 });
	assert.deepEqual([item.name, item.amount, item.daysLeft, item.status, item.canBook], ['Reis', 2, -2, 'overdue', true]);
	assert.equal(buildScanItem({ ...base, is_aggregated_amount: 1 }, { today: '2026-12-26', dueSoonDays: 5 }).amount, 5);
	assert.equal(buildScanItem({ ...base, next_due_date: '2999-12-31' }, { today: '2026-12-26', dueSoonDays: 5 }).daysLeft, null);
	assert.equal(buildScanItem({ ...base, stock_amount: 0 }, { today: '2026-12-26', dueSoonDays: 5 }).status, 'none');
	assert.equal(buildScanItem({ ...base, product: { ...base.product, no_own_stock: 1 } }, { today: '2026-12-26', dueSoonDays: 5 }).canBook, false);
});

function fakeApi(answers)
{
	const calls = [];
	const answer = method => async (path, body) =>
	{
		calls.push([method, decodeURIComponent(path), body]);
		const found = Object.entries(answers).find(([key]) => decodeURIComponent(path).startsWith(key));
		const value = typeof found?.[1] === 'function' ? found[1](body) : found?.[1];
		if (value instanceof Error)
		{
			throw value;
		}
		return value ?? null;
	};
	return { calls, get: answer('GET'), post: answer('POST'), putFile: answer('FILE') };
}

test('a known barcode leads to its product without asking the internet', async () =>
{
	const api = fakeApi({ '/objects/product_barcodes': [{ product_id: 7, barcode: '4000', qu_id: 3 }], '/stock/products/7': details(), '/objects/quantity_unit_conversions_resolved': [toGram] });
	const result = await lookupBarcode(api, '4000');
	assert.equal(result.kind, 'product');
	assert.equal(result.barcode.qu_id, 3);
	assert.deepEqual(result.conversions, [toGram]);
	assert.ok(!api.calls.some(([, path]) => path.includes('external-lookup')));
});

test('stored conversions are used before Grocy has to calculate them', async () =>
{
	const barcode = [{ product_id: 7, barcode: '4000', qu_id: 3 }];
	const direct = fakeApi({ '/objects/product_barcodes': barcode, '/stock/products/7': details(), '/objects/quantity_unit_conversions?': [toGram] });
	assert.deepEqual((await lookupBarcode(direct, '4000')).conversions, [toGram]);
	assert.ok(!direct.calls.some(([, path]) => path.includes('_resolved')));

	const calculated = fakeApi({ '/objects/product_barcodes': barcode, '/stock/products/7': details(), '/objects/quantity_unit_conversions?': [], '/objects/quantity_unit_conversions_resolved': [toGram] });
	assert.deepEqual((await lookupBarcode(calculated, '4000')).conversions, [toGram]);

	const blank = fakeApi({ '/objects/product_barcodes': [{ product_id: 7, barcode: '4000', qu_id: '' }], '/stock/products/7': details({ product: { qu_id_stock: 4, qu_id_purchase: 4 } }) });
	assert.deepEqual((await lookupBarcode(blank, '4000')).conversions, []);
	assert.ok(!blank.calls.some(([, path]) => path.includes('conversions')));
});

test('codes Grocy printed itself carry the product id', async () =>
{
	const api = fakeApi({ '/stock/products/12': details(), '/objects/quantity_unit_conversions_resolved': [] });
	assert.equal((await lookupBarcode(api, 'grcy:p:12:abc')).kind, 'product');
});

test('an unknown barcode is searched in the external database', async () =>
{
	const api = fakeApi({ '/objects/product_barcodes': [], '/stock/barcodes/external-lookup/3017620422003': { name: 'Nutella', __image_url: 'https://x/y.jpg' } });
	assert.deepEqual(await lookupBarcode(api, '3017620422003'), { kind: 'unknown', code: '3017620422003', name: 'Nutella', imageUrl: 'https://x/y.jpg', lookupFailed: false });
	// Must not create anything yet
	assert.ok(!api.calls.some(([method, path]) => method !== 'GET' || path.includes('add=')));
});

test('a failing search and codes without number still allow entering the product', async () =>
{
	const failing = fakeApi({ '/objects/product_barcodes': [], '/stock/barcodes': new Error('offline') });
	assert.deepEqual(await lookupBarcode(failing, '3017620422003'), { kind: 'unknown', code: '3017620422003', name: '', imageUrl: null, lookupFailed: true });
	const text = fakeApi({ '/objects/product_barcodes': [] });
	assert.equal((await lookupBarcode(text, 'https://a.b/c')).kind, 'unknown');
	assert.ok(!text.calls.some(([, path]) => path.includes('external-lookup')));
});

const draft = { name: 'Nutella', location_id: 10, qu_id_stock: 2, qu_id_purchase: 2, qu_id_consume: 2, qu_id_price: 2, product_group_id: null, default_best_before_days: -1 };

test('a product is created with its barcode', async () =>
{
	const api = fakeApi({ '/objects/products': { created_object_id: 400 }, '/objects/product_barcodes': {} });
	assert.equal(await createProduct(api, { code: '3017', fields: draft, progress: {} }), 400);
	assert.deepEqual(api.calls, [
		['POST', '/objects/products', draft],
		['POST', '/objects/product_barcodes', { product_id: 400, barcode: '3017', qu_id: 2, amount: 1 }]
	]);
});

test('a retry after a failed barcode does not create the product twice', async () =>
{
	let fail = true;
	const api = fakeApi({ '/objects/products': { created_object_id: 400 }, '/objects/product_barcodes': () => fail ? new Error('no') : {} });
	const progress = {};
	await assert.rejects(createProduct(api, { code: '3017', fields: draft, progress }));
	fail = false;
	assert.equal(await createProduct(api, { code: '3017', fields: draft, progress }), 400);
	assert.equal(api.calls.filter(([, path]) => path === '/objects/products').length, 1);
});

test('a picture that cannot be stored does not prevent the product', async () =>
{
	const picture = { fileName: '3017.jpg', blob: {} };
	const bad = fakeApi({ '/files': new Error('no'), '/objects/products': { created_object_id: 400 } });
	await createProduct(bad, { code: '3017', fields: draft, picture, progress: {} });
	assert.equal(bad.calls[1][2].picture_file_name, undefined);
	const good = fakeApi({ '/objects/products': { created_object_id: 400 } });
	await createProduct(good, { code: '3017', fields: draft, picture, progress: {} });
	assert.equal(good.calls[0][1], '/files/productpictures/MzAxNy5qcGc=');
	assert.equal(good.calls[1][2].picture_file_name, '3017.jpg');
});

test('the weight is read from codes of packed meat, its check digit is not part of the article', () =>
{
	assert.deepEqual(parseWeightCode('2821897005224'), { article: '282189', grams: 522 });
	assert.deepEqual(parseWeightCode('2816952012576'), { article: '281695', grams: 1257 });
	// Other shop codes, a wrong check digit of the weight or of the code and an empty weight
	for (const code of ['2100092002574', '2821898005223', '2821897005225', '2800000000004', '4005500339205', '20123451'])
	{
		assert.equal(parseWeightCode(code), null);
	}
});

test('a weight is used when the product is kept by weight', () =>
{
	const gram = { id: 4, name: 'Gramm' };
	const pack = { id: 2, name: 'Piece' };
	const choose = stockUnit => choosePurchaseUnit({
		details: { product: { qu_id_purchase: stockUnit.id }, quantity_unit_stock: stockUnit }, barcode: { qu_id: 2, amount: 1 },
		conversions: [{ from_qu_id: 2, to_qu_id: 4, factor: 512 }], units: [gram, pack], grams: 731
	});
	assert.deepEqual(choose(gram), { unit: gram, factor: 1, amount: 731 });
	assert.deepEqual(choose({ id: 5, name: 'Kilogramm' }).amount, 0.731);
	assert.deepEqual(choose(pack), { unit: pack, factor: 1, amount: 1 });
});

test('another pack of the same article is recognized with its own weight', async () =>
{
	const api = {
		get: async path =>
		{
			if (path.startsWith('/objects/product_barcodes'))
			{
				return decodeURIComponent(path).includes('barcode~282189')
					? [{ id: 1, product_id: 9, barcode: '2821897005224', qu_id: 4 }, { id: 2, product_id: 8, barcode: '4282189000000', qu_id: 4 }]
					: [];
			}
			return { product: { id: 9, qu_id_stock: 4, qu_id_purchase: 4 } };
		}
	};
	// 1257 g with the check digit that belongs to it
	const result = await lookupBarcode(api, '2821892012579');
	assert.equal(result.kind, 'product');
	assert.equal(result.details.product.id, 9);
	assert.equal(result.grams, 1257);
});
