import test from 'node:test';
import assert from 'node:assert/strict';
import { comparablePrice, latestShopPrices } from '../../public/touch/model/price.js';

const gram = { id: 4, name: 'Gramm', name_plural: 'Gramm' };

test('small units are priced per kilogram and litre, so that shops can be compared', () =>
{
	assert.deepEqual(comparablePrice(6.78 / 522, gram), { price: 6.78 / 522 * 1000, unit: 'kg' });
	assert.deepEqual(comparablePrice(0.002, { name: 'Mililiter' }), { price: 2, unit: 'l' });
	assert.deepEqual(comparablePrice(13, { name: 'kg' }), { price: 13, unit: 'kg' });
	assert.deepEqual(comparablePrice(1.5, { name: 'Stück', name_plural: 'Stücke' }), { price: 1.5, unit: 'Stück' });
});

test('each shop counts with its newest price, the cheapest comes first', () =>
{
	const history = [
		{ date: '2026-03-01', price: 0.015, shopping_location: { id: 1, name: 'Lidl' } },
		{ date: '2026-02-01', price: 0.011, shopping_location: { id: 1, name: 'Lidl' } },
		{ date: '2026-01-01', price: 0.012, shopping_location: { id: 2, name: 'Sutter' } },
		{ date: '2026-01-01', price: 0.02, shopping_location: null }
	];
	assert.deepEqual(latestShopPrices(history, gram), [
		{ shop: 'Sutter', date: '2026-01-01', price: 12, unit: 'kg' },
		{ shop: 'Lidl', date: '2026-03-01', price: 15, unit: 'kg' }
	]);
});
