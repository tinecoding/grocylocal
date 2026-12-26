import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConversions } from '../../public/touch/model/conversions.js';

const products = [{ id: 1, qu_id_stock: 3 }, { id: 2, qu_id_stock: 3 }];
const own = { product_id: 1, from_qu_id: 3, to_qu_id: 5, factor: 1000 };
const general = { product_id: null, from_qu_id: 3, to_qu_id: 5, factor: 500 };

async function load(items, direct)
{
	const paths = [];
	const api = { get: async path => { paths.push(path); return [{ product_id: 9, from_qu_id: 3, to_qu_id: 5, factor: 7 }]; } };
	return { found: await loadConversions(api, { items, products, direct }), paths };
}

test('items in the stock unit and notes need nothing', async () =>
{
	assert.deepEqual(await load([{ product_id: 1, qu_id: 3 }, { product_id: null, qu_id: null }, { product_id: 1, qu_id: null }], [own]), { found: [], paths: [] });
});

test('the own conversion of a product wins over the general one', async () =>
{
	assert.deepEqual(await load([{ product_id: 1, qu_id: 5 }], [general, own]), { found: [own], paths: [] });
});

test('the general conversion is used for products without own ones', async () =>
{
	assert.deepEqual(await load([{ product_id: 2, qu_id: 5 }], [general, own]), { found: [{ ...general, product_id: 2 }], paths: [] });
});

test('Grocy calculates the rest in a single request', async () =>
{
	const { found, paths } = await load([{ product_id: 1, qu_id: 6 }, { product_id: 1, qu_id: 7 }, { product_id: 2, qu_id: 7 }], [own, { ...general, to_qu_id: 6 }]);
	assert.deepEqual(paths.map(decodeURIComponent), ['/objects/quantity_unit_conversions_resolved?query[]=product_id§^1$|^2$&query[]=to_qu_id§^6$|^7$']);
	assert.equal(found.length, 1);
});
