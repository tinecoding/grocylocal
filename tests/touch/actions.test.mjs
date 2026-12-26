import test from 'node:test';
import assert from 'node:assert/strict';
import { addToList, consume, once, open, purchase, restoreListItem, storeListItem, undo } from '../../public/touch/actions.js';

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

test('consume and open post the amount and return the transaction', async () =>
{
	const api = fakeApi();
	assert.deepEqual(await consume(api, 7, 2), { transactionId: 'abc' });
	await open(api, 7, 1);
	assert.deepEqual(api.calls, [
		['POST', '/stock/products/7/consume', { amount: 2, transaction_type: 'consume', spoiled: false, allow_subproduct_substitution: true }],
		['POST', '/stock/products/7/open', { amount: 1, allow_subproduct_substitution: true }]
	]);
});

test('purchase posts date and location', async () =>
{
	const api = fakeApi();
	assert.deepEqual(await purchase(api, 7, { amount: 1, dueDate: '2027-01-01', locationId: 2 }), { transactionId: 'abc' });
	assert.deepEqual(api.calls[0], ['POST', '/stock/products/7/add', { amount: 1, transaction_type: 'purchase', best_before_date: '2027-01-01', location_id: 2 }]);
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
	assert.deepEqual(done.calls[1], ['PUT', '/objects/shopping_list/9', { amount: 2, done: 0 }]);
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
	assert.deepEqual(api.calls[0], ['POST', '/objects/shopping_list', { product_id: 7, note: 'reif', amount: 2, qu_id: 3, shopping_list_id: 1, done: 1 }]);
});
