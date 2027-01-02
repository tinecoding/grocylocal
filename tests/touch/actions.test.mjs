import test from 'node:test';
import assert from 'node:assert/strict';
import { addToList, assignListItem, assignParents, changeProducts, consume, loadPurchaseHelp, once, open, purchase, restoreListItem, saveProduct, storeListItem, transfer, undo, undoAll, undoPurchase } from '../../public/touch/actions.js';

function fakeApi(responses = {})
{
	const calls = [];
	const handler = method => async (path, body) =>
	{
		calls.push([method, path, body]);
		const response = responses[`${method} ${path}`] ?? [{ transaction_id: 'abc' }];
		if (response instanceof Error)
		{
			throw response;
		}
		return response;
	};
	return { calls, get: handler('GET'), post: handler('POST'), put: handler('PUT'), del: handler('DELETE') };
}

const stockItem = { id: 7, ownAmount: 2, ownUnopened: 2, product: { id: 7, active: 1, qu_id_stock: 1 } };

test('consume and open post the amount and return the transaction', async () =>
{
	const api = fakeApi();
	assert.deepEqual(await consume(api, stockItem, 2), { transactions: ['abc'] });
	await open(api, stockItem, 1);
	assert.deepEqual(api.calls, [
		['POST', '/stock/products/7/consume', { amount: 2, transaction_type: 'consume', spoiled: false, allow_subproduct_substitution: true }],
		['POST', '/stock/products/7/open', { amount: 1, allow_subproduct_substitution: true }]
	]);
});

const children = 'GET /objects/products?query%5B%5D=parent_product_id%3D7';
const familyApi = (extra = {}) => fakeApi({
	[children]: [
		{ id: 8, active: 1, parent_product_id: 7, qu_id_stock: 1 },
		{ id: 9, active: 1, parent_product_id: 7, qu_id_stock: 1, disable_open: 1 },
		{ id: 10, active: 1, parent_product_id: 7, qu_id_stock: 1 }
	],
	'GET /stock': [
		{ product_id: 7, amount: 2, amount_opened: 1, best_before_date: '2027-01-01' },
		{ product_id: 8, amount: 3, amount_opened: 2, best_before_date: '2027-01-02' },
		{ product_id: 9, amount: 1, amount_opened: 0, best_before_date: '2027-01-03' },
		{ product_id: 10, amount: 5, amount_opened: 0, best_before_date: '2027-01-04' }
	],
	'POST /stock/products/7/consume': [{ transaction_id: 't7' }],
	'POST /stock/products/8/consume': [{ transaction_id: 't8' }],
	'POST /stock/products/7/open': [{ transaction_id: 'o7' }],
	'POST /stock/products/8/open': [{ transaction_id: 'o8' }],
	'POST /stock/products/10/open': [{ transaction_id: 'o10' }],
	...extra
});
const posts = api => api.calls.filter(([method]) => method === 'POST').map(([, path, body]) => [path, body?.amount]);

test('consume books sub products themselves when the own stock is not enough', async () =>
{
	const api = familyApi();
	assert.deepEqual(await consume(api, stockItem, 4), { transactions: ['t8', 't7'] });
	assert.deepEqual(posts(api), [['/stock/products/7/consume', 2], ['/stock/products/8/consume', 2]]);
	assert.equal(api.calls.at(-1)[2].exact_amount, true);
});

test('conversions of sub products are only calculated when Grocy has no direct one', async () =>
{
	const direct = [
		{ product_id: null, from_qu_id: 1, to_qu_id: 2, factor: 0.5 },
		{ product_id: 8, from_qu_id: 1, to_qu_id: 2, factor: 0.004 }
	];
	const setup = (conversions, id) => familyApi({
		[children]: [{ id, active: 1, parent_product_id: 7, qu_id_stock: 2 }],
		'GET /objects/quantity_unit_conversions': conversions
	});
	const calculations = api => api.calls.filter(([, path]) => path.startsWith('/objects/quantity_unit_conversions_resolved')).length;

	const own = setup(direct, 8);
	await consume(own, stockItem, 252);
	assert.deepEqual(posts(own), [['/stock/products/7/consume', 2], ['/stock/products/8/consume', 1]]);
	const general = setup(direct, 10);
	await consume(general, stockItem, 4);
	assert.deepEqual(posts(general)[1], ['/stock/products/10/consume', 1]);
	assert.equal(calculations(own) + calculations(general), 0);

	const unclear = setup([{ product_id: 10, from_qu_id: 3, to_qu_id: 2, factor: 9 }, ...direct], 10);
	await consume(unclear, stockItem, 4);
	assert.equal(calculations(unclear), 1);
});

test('open skips opened stock and sub products which cannot be opened', async () =>
{
	const api = familyApi();
	assert.deepEqual(await open(api, { ...stockItem, ownUnopened: 1 }, 4), { transactions: ['o10', 'o8', 'o7'] });
	assert.deepEqual(posts(api), [['/stock/products/7/open', 1], ['/stock/products/8/open', 1], ['/stock/products/10/open', 2]]);
});

test('nothing is booked partially: a failing booking takes the others back, too little stock is left to Grocy', async () =>
{
	const failing = familyApi({ 'POST /stock/products/8/consume': new Error('no') });
	await assert.rejects(consume(failing, stockItem, 4), /no/);
	assert.deepEqual(posts(failing).at(-1), ['/stock/transactions/t7/undo', undefined]);

	const short = familyApi();
	await consume(short, stockItem, 99);
	assert.deepEqual(posts(short), [['/stock/products/7/consume', 99]]);
});

test('undoAll takes back every transaction in the given order', async () =>
{
	const api = fakeApi();
	await undoAll(api, ['b', 'a']);
	assert.deepEqual(posts(api).map(([path]) => path), ['/stock/transactions/b/undo', '/stock/transactions/a/undo']);
});

const purchaseApi = entries => fakeApi({
	'GET /stock/transactions/abc': [{ stock_id: 's1', amount: 2 }],
	'GET /stock/products/7/entries': entries
});
const stockEntry = (id, amount, extra = {}) => ({
	id, stock_id: 's1', amount, price: 1.5, location_id: 2, shopping_location_id: null, purchased_date: '2026-12-26', note: 'x', open: 0, best_before_date: '2027-01-01', ...extra
});

test('undoing a purchase uses the undo of Grocy when the entry holds nothing else', async () =>
{
	for (const entries of [[stockEntry(1, 2), stockEntry(2, 9, { stock_id: 's2' })], [stockEntry(1, 1)], []])
	{
		const api = purchaseApi(entries);
		await undoPurchase(api, 7, 'abc');
		assert.deepEqual(posts(api), [['/stock/transactions/abc/undo', undefined]]);
	}
});

test('undoing a purchase which Grocy merged with another one only takes its own amount', async () =>
{
	const api = purchaseApi([stockEntry(1, 3, { open: 1 }), stockEntry(2, 5)]);
	await undoPurchase(api, 7, 'abc');
	assert.deepEqual(posts(api), []);
	const { id, stock_id, ...unchanged } = stockEntry(2, 5);
	assert.deepEqual(api.calls.at(-1), ['PUT', '/stock/entry/2', { ...unchanged, amount: 3, open: false }]);
});

test('undoing a merged purchase spread over several entries never deletes the rest', async () =>
{
	const api = purchaseApi([stockEntry(1, 1, { open: 1 }), stockEntry(2, 2)]);
	await undoPurchase(api, 7, 'abc');
	assert.deepEqual(api.calls.at(-1), ['POST', '/stock/products/7/consume', { amount: 2, transaction_type: 'consume', spoiled: false, exact_amount: true, stock_entry_id: 's1' }]);
});

test('purchase posts date and location', async () =>
{
	const api = fakeApi();
	assert.deepEqual(await purchase(api, 7, { amount: 1, dueDate: '2027-01-01', locationId: 2 }), { transactionId: 'abc' });
	assert.deepEqual(api.calls[0], ['POST', '/stock/products/7/add', { amount: 1, transaction_type: 'purchase', best_before_date: '2027-01-01', location_id: 2 }]);
});

test('the total price is stored per unit together with the shop', async () =>
{
	const api = fakeApi();
	await purchase(api, 7, { amount: 522, dueDate: '2027-01-01', locationId: 2, total: 6.78, shopId: 3 });
	assert.deepEqual(api.calls[0][2], { amount: 522, transaction_type: 'purchase', best_before_date: '2027-01-01', location_id: 2, price: 0.01298850575, shopping_location_id: 3 });
});

test('an empty shop of a barcode does not hide the shop of the last purchase', async () =>
{
	const api = fakeApi({ 'GET /objects/shopping_locations': [], 'GET /stock/products/7/price-history': [] });
	const suggest = async (barcodeShop, details) => (await loadPurchaseHelp(api, 7, details, barcodeShop)).shopId;
	// Grocy stores a field that was left empty as empty text
	assert.equal(await suggest('', { last_shopping_location_id: 3 }), 3);
	assert.equal(await suggest(null, { last_shopping_location_id: '', default_shopping_location_id: 2 }), 2);
	assert.equal(await suggest(1, { last_shopping_location_id: 3 }), 1);
	assert.equal(await suggest('', { last_shopping_location_id: null, default_shopping_location_id: '' }), null);
});

test('undo posts to the transaction', async () =>
{
	const api = fakeApi();
	await undo(api, 'abc');
	assert.deepEqual(api.calls, [['POST', '/stock/transactions/abc/undo', undefined]]);
});

test('addToList adds a new product', async () =>
{
	const api = fakeApi({ 'GET /objects/shopping_list': [{ id: 9, product_id: 7, shopping_list_id: 2, amount: 1, done: 0 }] });
	await addToList(api, 7, 2, 1);
	assert.deepEqual(api.calls[1], ['POST', '/stock/shoppinglist/add-product', { product_id: 7, product_amount: 2, list_id: 1 }]);
});

test('addToList raises an open entry and reopens a done one, both keep their note', async () =>
{
	const list = done => ({ 'GET /objects/shopping_list': [{ id: 9, product_id: 7, shopping_list_id: 1, amount: 3, done, note: 'reif' }] });
	const opened = fakeApi(list(0));
	await addToList(opened, 7, 2, 1);
	assert.deepEqual(opened.calls[1], ['PUT', '/objects/shopping_list/9', { amount: 5, done: 0 }]);
	const done = fakeApi(list(1));
	await addToList(done, 7, 2, 1);
	const { row_created_timestamp, ...changes } = done.calls[1][2];
	assert.deepEqual(changes, { amount: 2, done: 0 });
	assert.match(row_created_timestamp, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
});

test('once ignores calls while one is running and works again afterwards, also after a failure', async () =>
{
	let runs = 0;
	let settle;
	const guarded = once(() => { runs++; return new Promise((resolve, reject) => { settle = { resolve, reject }; }); });
	const first = guarded();
	const second = guarded();
	assert.equal(runs, 1);
	settle.reject(new Error('x'));
	await assert.rejects(first);
	await assert.rejects(second);
	const third = guarded();
	assert.equal(runs, 2);
	settle.resolve('ok');
	assert.equal(await third, 'ok');
});

const entry = { id: 5, product_id: 7, note: 'reif', amount: 2, qu_id: 3, shopping_list_id: 1, done: 1, row_created_timestamp: 'x' };

test('storing a list item books it and removes the entry', async () =>
{
	const api = fakeApi();
	assert.deepEqual(await storeListItem(api, entry, { amount: 2, dueDate: '2027-01-01', locationId: 2 }), { transactionId: 'abc', removeError: null });
	assert.deepEqual(api.calls.map(c => c.slice(0, 2)), [['POST', '/stock/products/7/add'], ['DELETE', '/objects/shopping_list/5']]);
});

test('a failing booking keeps the entry, a failing removal is reported after the booking', async () =>
{
	const booking = fakeApi({ 'POST /stock/products/7/add': new Error('no') });
	await assert.rejects(storeListItem(booking, entry, { amount: 2, dueDate: '2027-01-01', locationId: 2 }));
	assert.equal(booking.calls.length, 1);

	const failure = new Error('locked');
	const removal = fakeApi({ 'DELETE /objects/shopping_list/5': failure });
	assert.deepEqual(await storeListItem(removal, entry, { amount: 2, dueDate: '2027-01-01', locationId: 2 }), { transactionId: 'abc', removeError: failure });
});

test('restoreListItem recreates the entry without its old id', async () =>
{
	const api = fakeApi();
	await restoreListItem(api, entry);
	assert.deepEqual(api.calls[0], ['POST', '/objects/shopping_list', { product_id: 7, note: 'reif', amount: 2, qu_id: 3, shopping_list_id: 1, done: 1, row_created_timestamp: 'x' }]);
});

const textEntry = { id: 5, product_id: null, note: 'Butter', amount: 1, qu_id: null, shopping_list_id: 1, done: 0, row_created_timestamp: 'x' };
const butter = { id: 9, name: 'Butter Milsani', qu_id_purchase: 3 };

test('assigning turns a text into a product, remembers the name and can be undone', async () =>
{
	const api = fakeApi();
	const undoAssign = await assignListItem(api, textEntry, butter, [textEntry, { id: 6, product_id: 9, shopping_list_id: 2, done: 0 }]);
	assert.deepEqual(api.calls, [
		['PUT', '/homeassistant/names', { name: 'Butter', product_id: 9 }],
		['PUT', '/objects/shopping_list/5', { product_id: 9, note: null, qu_id: 3 }]
	]);

	api.calls.length = 0;
	await undoAssign();
	assert.deepEqual(api.calls, [
		['PUT', '/homeassistant/names', { name: 'Butter', product_id: null }],
		['POST', '/objects/shopping_list', { note: 'Butter', amount: 1, shopping_list_id: 1, done: 0, row_created_timestamp: 'x' }],
		['DELETE', '/objects/shopping_list/5', undefined]
	]);
});

test('assigning to a product that is already listed keeps one entry', async () =>
{
	const api = fakeApi();
	const listed = { id: 6, product_id: 9, shopping_list_id: 1, amount: 4, done: 1, row_created_timestamp: 'old' };
	const undoAssign = await assignListItem(api, textEntry, butter, [textEntry, listed]);
	assert.deepEqual(api.calls.slice(1), [
		['PUT', '/objects/shopping_list/6', { done: 0, amount: 1, row_created_timestamp: 'x' }],
		['DELETE', '/objects/shopping_list/5', undefined]
	]);

	api.calls.length = 0;
	await undoAssign();
	assert.deepEqual(api.calls.slice(1), [
		['POST', '/objects/shopping_list', { note: 'Butter', amount: 1, shopping_list_id: 1, done: 0, row_created_timestamp: 'x' }],
		['PUT', '/objects/shopping_list/6', { done: 1, amount: 4, row_created_timestamp: 'old' }]
	]);
});

const changeA = { product: { id: 3, parent_product_id: null, min_stock_amount: 2 }, parentId: 1 };
const changeB = { product: { id: 4, parent_product_id: 8, min_stock_amount: 0 }, parentId: 1 };

test('assigning a parent can be undone including the minimum stock', async () =>
{
	const api = fakeApi();
	const undoAssign = await assignParents(api, [changeA, changeB]);
	assert.deepEqual(api.calls, [
		['PUT', '/objects/products/3', { parent_product_id: 1 }],
		['PUT', '/objects/products/4', { parent_product_id: 1 }]
	]);

	api.calls.length = 0;
	await undoAssign();
	assert.deepEqual(api.calls, [
		['PUT', '/objects/products/4', { parent_product_id: 8, min_stock_amount: 0 }],
		['PUT', '/objects/products/3', { parent_product_id: null, min_stock_amount: 2 }]
	]);
});

test('assigning parents is all or nothing', async () =>
{
	const api = fakeApi({ 'PUT /objects/products/4': new Error('nein') });
	await assert.rejects(assignParents(api, [changeA, changeB]), /nein/);
	assert.deepEqual(api.calls.at(-1), ['PUT', '/objects/products/3', { parent_product_id: null, min_stock_amount: 2 }]);
});

const save = {
	product: { id: 5, name: 'Alt', qu_id_purchase: 2 },
	changes: { name: 'Neu', qu_id_purchase: 3 },
	added: [{ product_id: 5, from_qu_id: 3, to_qu_id: 2, factor: 4 }],
	changed: [{ id: 2, before: { factor: 250 }, after: { factor: 200 } }],
	removed: [{ id: 9, product_id: 5, from_qu_id: 7, to_qu_id: 2, factor: 6 }]
};

test('conversions exist before the product needs them, undoing goes backwards', async () =>
{
	const api = fakeApi({ 'POST /objects/quantity_unit_conversions': { created_object_id: '30' } });
	const undoSave = await saveProduct(api, save);
	assert.deepEqual(api.calls.map(([method, path]) => `${method} ${path}`), [
		'POST /objects/quantity_unit_conversions', 'PUT /objects/quantity_unit_conversions/2', 'PUT /objects/products/5', 'DELETE /objects/quantity_unit_conversions/9'
	]);

	api.calls.length = 0;
	await undoSave();
	assert.deepEqual(api.calls, [
		['POST', '/objects/quantity_unit_conversions', { product_id: 5, from_qu_id: 7, to_qu_id: 2, factor: 6 }],
		['PUT', '/objects/products/5', { name: 'Alt', qu_id_purchase: 2 }],
		['PUT', '/objects/quantity_unit_conversions/2', { factor: 250 }],
		['DELETE', '/objects/quantity_unit_conversions/30', undefined]
	]);
});

test('a failed save takes back what was already stored', async () =>
{
	const api = fakeApi({ 'POST /objects/quantity_unit_conversions': { created_object_id: '30' }, 'PUT /objects/products/5': new Error('nein') });
	await assert.rejects(saveProduct(api, save), /nein/);
	assert.deepEqual(api.calls.slice(-2).map(([method, path]) => `${method} ${path}`), ['PUT /objects/quantity_unit_conversions/2', 'DELETE /objects/quantity_unit_conversions/30']);
});

test('without changes nothing is sent', async () =>
{
	const api = fakeApi();
	await saveProduct(api, { product: save.product, changes: {}, added: [], changed: [], removed: [] });
	assert.deepEqual(api.calls, []);
});

const several = [
	{ id: 1, name: 'A', product_group_id: null, location_id: 2 },
	{ id: 2, name: 'B', product_group_id: 7, location_id: 2 },
	{ id: 3, name: 'C', product_group_id: 5, location_id: 9 }
];

test('several products are changed one by one, equal ones are skipped', async () =>
{
	const api = fakeApi();
	const steps = [];
	const { changed, failed, undo } = await changeProducts(api, several, { product_group_id: 7, location_id: 2 }, (done, count) => steps.push([done, count]));
	assert.deepEqual(api.calls, [
		['PUT', '/objects/products/1', { product_group_id: 7 }],
		['PUT', '/objects/products/3', { product_group_id: 7, location_id: 2 }]
	]);
	assert.deepEqual([changed, failed, steps], [2, [], [[1, 2], [2, 2]]]);

	api.calls.length = 0;
	const back = [];
	await undo((done, count) => back.push([done, count]));
	assert.deepEqual(api.calls, [
		['PUT', '/objects/products/3', { product_group_id: 5, location_id: 9 }],
		['PUT', '/objects/products/1', { product_group_id: null }]
	]);
	assert.deepEqual(back, [[1, 2], [2, 2]]);
});

test('a product that cannot be changed does not stop the others', async () =>
{
	const api = fakeApi({ 'PUT /objects/products/1': new Error('nein') });
	const { changed, failed, undo } = await changeProducts(api, several, { product_group_id: 7 }, () => {});
	assert.deepEqual([changed, failed.map(({ product, error }) => [product.name, error.message])], [1, [['A', 'nein']]]);
	api.calls.length = 0;
	await undo(() => {});
	assert.deepEqual(api.calls.map(([, path]) => path), ['/objects/products/3']);
});

const cellar = { id: 5, ownAmount: 2, ownUnopened: 2 };

test('consuming and moving name the location', async () =>
{
	const api = fakeApi();
	await consume(api, stockItem, 2, cellar);
	assert.deepEqual(await transfer(api, 7, 3, 5, 6), { transactions: ['abc'] });
	assert.deepEqual(api.calls.map(call => call[2]), [
		{ amount: 2, transaction_type: 'consume', spoiled: false, allow_subproduct_substitution: true, location_id: 5 },
		{ amount: 3, location_id_from: 5, location_id_to: 6 }
	]);
});

test('sub products are only taken from the chosen location', async () =>
{
	const api = familyApi({ 'GET /objects/stock?query%5B%5D=location_id%3D5': [
		{ product_id: 7, amount: 1, open: 0, best_before_date: '2027-01-01' }, { product_id: 8, amount: 1, open: 1, best_before_date: '2027-03-01' },
		{ product_id: 8, amount: 2, open: 0, best_before_date: '2027-05-01' }, { product_id: 10, amount: 1, open: 0, best_before_date: '2027-04-01' }
	] });
	await consume(api, stockItem, 5, { ...cellar, ownAmount: 1 });
	assert.deepEqual(posts(api), [['/stock/products/7/consume', 1], ['/stock/products/8/consume', 3], ['/stock/products/10/consume', 1]]);
	assert.ok(!api.calls.some(([, path]) => path === '/stock'));
});

const openedRow = { transaction_id: 'o', transaction_type: 'product-opened', product_id: 7, stock_id: 's', location_id: 5, amount: 1 };

test('an opened pack goes on to the chosen location', async () =>
{
	const api = fakeApi({ 'POST /stock/products/7/open': [openedRow], 'POST /stock/products/7/transfer': [{ transaction_id: 'm' }] });
	assert.deepEqual(await open(api, stockItem, 1, { place: cellar, to: 2 }), { transactions: ['m', 'o'] });
	assert.deepEqual(api.calls[1][2], { amount: 1, location_id_from: 5, location_id_to: 2, stock_entry_id: 's' });
});

test('a pack Grocy moved itself is only moved again when it has to go elsewhere', async () =>
{
	const moved = [openedRow, { ...openedRow, transaction_type: 'transfer_from', amount: -1 }, { ...openedRow, transaction_type: 'transfer_to', location_id: 2 }];
	const api = fakeApi({ 'POST /stock/products/7/open': moved });
	await open(api, stockItem, 1, { place: cellar, to: 2 });
	assert.equal(api.calls.length, 1);
	await open(api, stockItem, 1, { place: cellar, to: 3 });
	assert.deepEqual(api.calls[2][2], { amount: 1, location_id_from: 2, location_id_to: 3, stock_entry_id: 's' });
});

test('opening is undone when the pack cannot be moved', async () =>
{
	const api = fakeApi({ 'POST /stock/products/7/open': [openedRow], 'POST /stock/products/7/transfer': new Error('no') });
	await assert.rejects(open(api, stockItem, 1, { place: cellar, to: 2 }), /no/);
	assert.equal(api.calls.at(-1)[1], '/stock/transactions/o/undo');
});
