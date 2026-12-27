import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProducts, childCandidates, filterProducts, missingConversions, parentCandidates } from '../../public/touch/model/products.js';

const product = (id, name, extra = {}) => ({ id, name, active: 1, parent_product_id: null, product_group_id: null, qu_id_stock: 1, ...extra });
const products = [
	product(1, 'Butter'),
	product(2, 'Kerrygold', { parent_product_id: 1 }),
	product(3, 'Butter Milsani'),
	product(4, 'Äpfel', { product_group_id: 5, location_id: 1 }),
	product(5, 'Milch'),
	product(6, 'H-Milch', { parent_product_id: 5, active: 0 }),
	product(7, 'Altes', { active: 0 })
];
const items = buildProducts({ products, groups: [{ id: 5, name: 'Obst' }], locations: [{ id: 1, name: 'Keller' }] });
const names = list => list.map(item => item.name);
const byId = id => items.find(item => item.id === id);

test('products know their parent and sub products, inactive ones are not listed', () =>
{
	assert.deepEqual(names(items), ['Äpfel', 'Butter', 'Butter Milsani', 'Kerrygold', 'Milch']);
	assert.equal(byId(2).parent.name, 'Butter');
	assert.deepEqual(names(byId(1).children), ['Kerrygold']);
	assert.deepEqual(names(byId(5).children), ['H-Milch']);
});

test('search covers name, parent and group, filters separate the roles', () =>
{
	assert.deepEqual(names(filterProducts(items, { search: 'butter', filter: 'all' })), ['Butter', 'Butter Milsani', 'Kerrygold']);
	assert.deepEqual(names(filterProducts(items, { search: 'obst', filter: 'all' })), ['Äpfel']);
	assert.deepEqual(names(filterProducts(items, { search: 'apfel', filter: 'all' })), ['Äpfel']);
	assert.deepEqual(names(filterProducts(items, { search: '', filter: 'parents' })), ['Butter', 'Milch']);
	assert.deepEqual(names(filterProducts(items, { search: '', filter: 'single' })), ['Äpfel', 'Butter Milsani']);
});

test('products without group can be filtered in addition to the role', () =>
{
	assert.deepEqual(names(filterProducts(items, { search: '', filter: 'single', noGroup: true })), ['Butter Milsani']);
	assert.equal(byId(4).group.name, 'Obst');
	assert.equal(byId(4).location.name, 'Keller');
});

test('only products without sub products can become one, chosen ones stay visible', () =>
{
	assert.deepEqual(names(childCandidates(items, byId(1), '', [])), ['Äpfel', 'Butter Milsani']);
	assert.deepEqual(names(childCandidates(items, byId(5), 'butter', [])), ['Butter Milsani', 'Kerrygold']);
	assert.deepEqual(names(childCandidates(items, byId(1), 'apf', [3])), ['Äpfel', 'Butter Milsani']);
});

test('only products without parent can become a parent, likely ones first', () =>
{
	assert.deepEqual(names(parentCandidates(items, byId(3), '')), ['Butter', 'Milch', 'Äpfel']);
	assert.deepEqual(names(parentCandidates(items, byId(2), '')), ['Milch', 'Äpfel', 'Butter Milsani']);
	assert.deepEqual(names(parentCandidates(items, byId(3), 'mil')), ['Milch']);
});

test('missing conversions between stock units are found', async () =>
{
	const parent = { product: product(1, 'P', { qu_id_stock: 9 }) };
	const children = [1, 2, 3, 9].map(unit => ({ id: unit + 10, product: product(unit + 10, 'K' + unit, { qu_id_stock: unit }) }));
	const answers = {
		'/objects/quantity_unit_conversions': [{ product_id: null, from_qu_id: 1, to_qu_id: 9, factor: 2 }],
		resolved: [{ product_id: 12, from_qu_id: 2, to_qu_id: 9, factor: 3 }, { product_id: 13, from_qu_id: 7, to_qu_id: 9, factor: 3 }]
	};
	const api = { get: async path => answers[path] ?? answers.resolved };
	assert.deepEqual((await missingConversions(api, children.map(child => ({ child, parent })))).map(child => child.id), [13]);
	const silent = { get: () => assert.fail('no request needed') };
	assert.deepEqual(await missingConversions(silent, [{ child: children[3], parent }]), []);
});
