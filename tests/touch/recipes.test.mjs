import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIngredients, buildRecipes, cookingSteps, filterRecipes, findMixes, kitchenAmount, missingProducts, planBookings, readDescription, scaleRecipe } from '../../public/touch/model/recipes.js';
import { addMissingToList, cookRecipe, loadBookings, undoCooking } from '../../public/touch/actions.js';

const recipe = (id, name, more = {}) => ({ id, name, type: 'normal', description: null, picture_file_name: null, base_servings: 2, desired_servings: 2, product_id: null, ...more });
const position = (recipeId, productId, needed, stock, more = {}) => ({
	recipe_id: recipeId, recipe_pos_id: recipeId * 100 + productId, child_recipe_id: recipeId, product_id: productId, product_name: 'P' + productId,
	recipe_amount: needed, stock_amount: stock, need_fulfilled: stock >= needed ? 1 : 0, missing_amount: Math.max(needed - stock, 0),
	amount_on_shopping_list: 0, qu_id: 1, only_check_single_unit_in_stock: 0, due_score: 0, note: null, ingredient_group: null, recipe_variable_amount: null, ...more
});

test('recipes know how many products are missing, meal plan copies are left out', () =>
{
	const items = buildRecipes({
		recipes: [recipe(1, 'Zopf'), recipe(2, 'Auflauf'), recipe(3, 'Tee'), recipe(-4, '2026-12-26', { type: 'mealplan-day' })],
		positions: [position(1, 1, 5, 5), position(2, 1, 6, 5), position(2, 2, 1, 0)]
	});
	assert.deepEqual(items.map(item => [item.name, item.missing, item.status]), [['Zopf', 0, 'ready'], ['Auflauf', 2, 'almost'], ['Tee', 0, 'unknown']]);
});

test('recipes that use up food come first', () =>
{
	const items = buildRecipes({
		recipes: [recipe(1, 'A'), recipe(2, 'B')],
		positions: [position(1, 1, 1, 5), position(2, 2, 1, 5, { due_score: 10 })]
	});
	assert.deepEqual(items.map(item => [item.name, item.usesUp]), [['B', true], ['A', false]]);
});

test('rounding differences do not make a product missing', () =>
{
	assert.deepEqual(missingProducts([position(1, 1, 1.00005, 0.99995)]), []);
});

test('the same product twice needs the stock for both', () =>
{
	assert.deepEqual(missingProducts([position(1, 1, 3, 5), position(1, 1, 4, 5)]), [{ productId: 1, name: 'P1', amount: 2, toOrder: 2, unitId: 1, single: false }]);
});

test('what is on the shopping list does not need to be ordered again', () =>
{
	assert.equal(missingProducts([position(1, 1, 5, 1, { amount_on_shopping_list: 3 })])[0].toOrder, 1);
	assert.equal(missingProducts([position(1, 1, 5, 1, { amount_on_shopping_list: 9 })])[0].toOrder, 0);
});

test('some ingredients only need any stock, some are not checked at all', () =>
{
	assert.deepEqual(missingProducts([
		position(1, 1, 50, 1, { only_check_single_unit_in_stock: 1, need_fulfilled: 1, missing_amount: 49 }),
		position(1, 2, 50, 0, { need_fulfilled: 1, missing_amount: 0 })
	]), []);
	assert.equal(missingProducts([position(1, 3, 50, 0, { only_check_single_unit_in_stock: 1 })])[0].single, true);
});

test('recipes are found by name and by ingredient', () =>
{
	const items = buildRecipes({
		recipes: [recipe(1, 'Soße'), recipe(2, 'Gratin')],
		positions: [position(1, 1, 1, 1), position(2, 2, 1, 0, { product_name: 'Möhren' })]
	});
	const names = options => filterRecipes(items, { search: '', filter: 'all', ...options }).map(item => item.name);
	assert.deepEqual(names({ search: 'mohr' }), ['Gratin']);
	assert.deepEqual(names({ filter: 'ready' }), ['Soße']);
	assert.deepEqual(names({ filter: 'almost' }), ['Gratin']);
});

test('ingredients show the unit of the recipe', () =>
{
	const products = [{ id: 1, qu_id_stock: 1 }, { id: 2, qu_id_stock: 1 }, { id: 3, qu_id_stock: 1 }];
	const units = [{ id: 1, name: 'Liter' }, { id: 2, name: 'Esslöffel' }];
	const conversions = [{ product_id: 1, from_qu_id: 1, to_qu_id: 2, factor: 90 }];
	const [group] = buildIngredients({
		recipeId: 1, products, units, conversions, recipes: [recipe(1, 'A')],
		positions: [
			position(1, 1, 0.05, 0.01, { qu_id: 2 }),
			position(1, 2, 0.05, 1, { qu_id: 2 }),
			position(1, 3, 2, 0, { qu_id: 2, only_check_single_unit_in_stock: 1, recipe_variable_amount: '1-2' }),
			position(9, 1, 1, 1)
		]
	});
	assert.deepEqual(group.items.map(({ amount, unit, variable, missing }) => [amount, unit.name, variable, missing]), [
		[4.5, 'Esslöffel', null, true], [0.05, 'Liter', null, false], [2, 'Esslöffel', '1-2', true]
	]);
});

test('ingredients are grouped by group and included recipe', () =>
{
	const groups = buildIngredients({
		recipeId: 1, products: [], units: [], conversions: [], recipes: [recipe(1, 'A'), recipe(2, 'Teig')],
		positions: [position(1, 1, 1, 1, { child_recipe_id: 2 }), position(1, 2, 1, 1, { ingredient_group: '' }), position(1, 3, 1, 1, { ingredient_group: 'Belag' })]
	});
	assert.deepEqual(groups.map(group => [group.name, group.items.length]), [[null, 1], ['Teig', 1], ['Belag', 1]]);
});

// Just enough of a DOM tree
const text = value => ({ nodeType: 3, nodeValue: value, childNodes: [] });
const element = (name, children = [], attributes = {}) => ({ nodeType: 1, nodeName: name.toUpperCase(), childNodes: children, getAttribute: key => attributes[key] ?? null });
const p = value => element('p', [text(value)]);

test('imported recipes are split into steps and their source', () =>
{
	const description = readDescription(element('body', [
		p('## Zubereitung'), p('Möhren\n  schälen.'), p(' '), p('Kochen.'),
		element('p', [text('Original: '), element('a', [text('https://example.org/x')], { href: 'https://example.org/x' })]),
		p('Cookbook-Ordner: Möhren')
	]));
	assert.deepEqual(description, {
		blocks: [{ type: 'heading', text: 'Zubereitung' }, { type: 'text', text: 'Möhren schälen.' }, { type: 'text', text: 'Kochen.' }],
		source: 'https://example.org/x'
	});
	assert.deepEqual(cookingSteps(description.blocks), [{ type: 'text', text: 'Möhren schälen.' }, { type: 'text', text: 'Kochen.' }]);
});

test('line breaks and lists start new blocks, only the preparation is cooked', () =>
{
	const { blocks, source } = readDescription(element('body', [
		element('p', [element('strong', [text('Zutaten:')])]),
		element('ul', [element('li', [text('1/2 oz Gin')]), element('li', [p('Eis')])]),
		element('p', [element('strong', [text('Zubereitung:')]), element('br'), text('Alles '), element('b', [text('schütteln')]), text('.')])
	]));
	assert.equal(source, null);
	assert.deepEqual(blocks.map(block => block.type + ':' + block.text), ['heading:Zutaten', 'item:1/2 oz Gin', 'item:Eis', 'heading:Zubereitung', 'text:Alles schütteln.']);
	assert.deepEqual(cookingSteps(blocks).map(block => block.text), ['Alles schütteln.']);
});

test('only web addresses are used as source, scripts and styles are dropped', () =>
{
	const { blocks, source } = readDescription(element('body', [
		element('script', [text('alert(1)')]), element('p', [element('a', [text('Klick')], { href: 'javascript:alert(1)' })])
	]));
	assert.equal(source, null);
	assert.deepEqual(blocks, [{ type: 'text', text: 'Klick' }]);
});

test('without a preparation heading everything is a step', () =>
{
	const blocks = [{ type: 'heading', text: 'Teig' }, { type: 'text', text: 'Kneten.' }];
	assert.deepEqual(cookingSteps(blocks), blocks);
});

function fakeApi(responses)
{
	const calls = [];
	const handler = method => async (path, body) =>
	{
		calls.push([method, path, body]);
		const response = responses[`${method} ${path.split('?')[0]}`];
		if (response instanceof Error)
		{
			throw response;
		}
		return typeof response === 'function' ? response(path) : response ?? null;
	};
	return { calls, get: handler('GET'), post: handler('POST'), put: handler('PUT'), del: handler('DELETE') };
}

const stockRow = (productId, amount, date = '2999-12-31') => ({ product_id: productId, amount, best_before_date: date });

test('cooking takes sub products when the product itself is not enough, soonest due first', () =>
{
	const products = [{ id: 1, active: 1, qu_id_stock: 1 }, { id: 2, active: 1, qu_id_stock: 1, parent_product_id: 1 }, { id: 3, active: 1, qu_id_stock: 9, parent_product_id: 1 }, { id: 4, active: 0, qu_id_stock: 1, parent_product_id: 1 }];
	const conversions = [{ product_id: 3, from_qu_id: 1, to_qu_id: 9, factor: 0.004 }];
	const stock = [stockRow(1, 10), stockRow(2, 100, '2027-02-01'), stockRow(3, 2, '2027-01-01'), stockRow(4, 50)];
	assert.deepEqual(planBookings([position(1, 1, 75, 610)], { products, stock, conversions }), [{ productId: 1, amount: 10 }, { productId: 3, amount: 0.26 }]);
	assert.deepEqual(planBookings([position(1, 1, 700, 610)], { products, stock, conversions }), [{ productId: 1, amount: 10 }, { productId: 3, amount: 2 }, { productId: 2, amount: 100 }]);
});

test('cooking never takes more than there is, also when a product is used twice', () =>
{
	const products = [{ id: 1, active: 1, qu_id_stock: 1 }, { id: 2, active: 1, qu_id_stock: 1 }];
	assert.deepEqual(planBookings([position(1, 1, 3, 5), position(1, 1, 4, 5), position(1, 2, 1, 0), position(1, 2, 9, 9, { only_check_single_unit_in_stock: 1 })],
		{ products, stock: [stockRow(1, 5)], conversions: [] }), [{ productId: 1, amount: 5 }]);
});

test('sub products without a conversion are left alone', () =>
{
	const products = [{ id: 1, active: 1, qu_id_stock: 1 }, { id: 2, active: 1, qu_id_stock: 9, parent_product_id: 1 }];
	assert.deepEqual(planBookings([position(1, 1, 3, 5)], { products, stock: [stockRow(2, 5)], conversions: [] }), []);
});

test('the plan asks only for conversions between different units', async () =>
{
	const products = [{ id: 1, active: 1, qu_id_stock: 1 }, { id: 2, active: 1, qu_id_stock: 1, parent_product_id: 1 }, { id: 3, active: 1, qu_id_stock: 9, parent_product_id: 1 }];
	const api = fakeApi({ 'GET /stock': [stockRow(3, 2)], 'GET /objects/quantity_unit_conversions': [], 'GET /objects/quantity_unit_conversions_resolved': [{ product_id: 3, from_qu_id: 1, to_qu_id: 9, factor: 0.5 }] });
	assert.deepEqual(await loadBookings(api, [position(1, 1, 2, 4)], products), [{ productId: 3, amount: 1 }]);
	assert.equal(decodeURIComponent(api.calls[2][1]), '/objects/quantity_unit_conversions_resolved?query[]=product_id§^3$&query[]=to_qu_id§^9$');

	const simple = fakeApi({ 'GET /stock': [stockRow(2, 2)] });
	await loadBookings(simple, [position(1, 1, 2, 4)], products.slice(0, 2));
	assert.equal(simple.calls.length, 1);
});

test('cooking books every product and stores what was made', async () =>
{
	const api = fakeApi({
		'GET /recipes/1/fulfillment': { costs_per_serving: 1.5 },
		'POST /stock/products/5/consume': [{ transaction_id: 'a' }],
		'POST /stock/products/6/consume': [{ transaction_id: 'b' }],
		'POST /stock/products/79/add': [{ transaction_id: 'made', stock_id: 's1' }]
	});
	const booked = await cookRecipe(api, { id: 1, name: 'Wasser', productId: 79, servings: 4 }, [{ productId: 5, amount: 2 }, { productId: 6, amount: 3 }]);
	assert.deepEqual(booked, { transactions: ['b', 'a'], produced: { productId: 79, amount: 4, stockId: 's1' } });
	assert.deepEqual(api.calls[1], ['POST', '/stock/products/5/consume', { amount: 2, transaction_type: 'consume', spoiled: false, exact_amount: true, recipe_id: 1 }]);
	assert.deepEqual(api.calls[3], ['POST', '/stock/products/79/add', { amount: 4, transaction_type: 'self-production', price: 1.5, note: 'Wasser' }]);
});

test('Grocy cannot undo produced products, so exactly that stock entry is taken out again', async () =>
{
	const api = fakeApi({});
	await undoCooking(api, { transactions: ['b', 'a'], produced: { productId: 79, amount: 4, stockId: 's1' } });
	assert.deepEqual(api.calls, [
		['POST', '/stock/products/79/consume', { amount: 4, transaction_type: 'consume', spoiled: false, exact_amount: true, stock_entry_id: 's1' }],
		['POST', '/stock/transactions/b/undo', undefined],
		['POST', '/stock/transactions/a/undo', undefined]
	]);
});

test('a failed booking takes the earlier ones back', async () =>
{
	const api = fakeApi({ 'POST /stock/products/5/consume': [{ transaction_id: 'a' }], 'POST /stock/products/6/consume': new Error('nein') });
	await assert.rejects(cookRecipe(api, { id: 1, productId: null }, [{ productId: 5, amount: 2 }, { productId: 6, amount: 3 }]), /nein/);
	assert.equal(api.calls.at(-1)[1], '/stock/transactions/a/undo');
});

test('missing products are added in stock units, existing entries are raised', async () =>
{
	const api = fakeApi({
		'GET /objects/shopping_list': [{ id: 3, product_id: 1, shopping_list_id: 2, amount: 4, done: 0 }],
		'GET /objects/quantity_unit_conversions_resolved': [{ product_id: 3, from_qu_id: 8, to_qu_id: 1, factor: 5 }]
	});
	await addMissingToList(api, [
		{ productId: 1, toOrder: 2, single: false },
		{ productId: 3, toOrder: 2, single: true, unitId: 8 }
	], [{ id: 1, qu_id_stock: 1 }, { id: 3, qu_id_stock: 1 }], 2);
	const writes = api.calls.filter(([method]) => method !== 'GET');
	assert.deepEqual(writes, [
		['PUT', '/objects/shopping_list/3', { amount: 6, done: 0 }],
		['POST', '/stock/shoppinglist/add-product', { product_id: 3, product_amount: 10, list_id: 2 }]
	]);
});

test('amounts are rounded to what can be measured in a kitchen', () =>
{
	assert.deepEqual([18.1818, 1200.015, 4.499999, 0.05555, 1000].map(kitchenAmount), [18.2, 1200, 4.5, 0.056, 1000]);
});

test('a recipe that makes a missing ingredient is found and scaled to the needed amount', () =>
{
	const items = buildRecipes({
		recipes: [recipe(1, 'Pfanne'), recipe(2, 'Hello Paprika', { product_id: 9, base_servings: 10, desired_servings: 20 }), recipe(3, 'Kreis', { product_id: 8 }), recipe(4, 'Leer', { product_id: 7 })],
		positions: [position(1, 9, 4, 0), position(1, 8, 1, 0), position(1, 7, 1, 0), position(2, 5, 8, 3), position(2, 6, 2, 0), position(2, 4, 1, 1, { only_check_single_unit_in_stock: 1 }), position(3, 8, 1, 0)]
	});
	const byId = id => items.find(item => item.id === id);
	const mixes = findMixes(items, byId(1));
	assert.deepEqual([...mixes.keys()], [9]);
	assert.equal(findMixes(items, byId(2)).size, 0);

	const scaled = scaleRecipe(mixes.get(9), 4);
	assert.deepEqual([scaled.id, scaled.servings, ...scaled.positions.map(entry => Number(entry.recipe_amount.toFixed(6)))], [2, 4, 1.6, 0.4, 0.2]);
	assert.deepEqual(missingProducts(scaled.positions).map(product => product.productId), [6]);
	assert.deepEqual(missingProducts(scaleRecipe(mixes.get(9), 10).positions).map(product => product.productId), [5, 6]);
});
