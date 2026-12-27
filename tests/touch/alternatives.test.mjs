import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAlternatives } from '../../public/touch/model/alternatives.js';
import { filterRecipes, buildRecipes, planBookings } from '../../public/touch/model/recipes.js';
import { addAlternative } from '../../public/touch/actions.js';

const products = [
	{ id: 1, name: 'Schweinefilet', qu_id_stock: 4, active: 1, parent_product_id: null },
	{ id: 2, name: 'Hähnchenbrustfilet', qu_id_stock: 4, active: 1, parent_product_id: null },
	{ id: 3, name: 'Tofu', qu_id_stock: 3, active: 1, parent_product_id: null }
];
const position = (more = {}) => ({
	recipe_id: 1, recipe_pos_id: 10, child_recipe_id: 1, product_id: 1, product_name: 'Schweinefilet', recipe_amount: 500, stock_amount: 0,
	need_fulfilled: 0, amount_on_shopping_list: 0, qu_id: 5, only_check_single_unit_in_stock: 0, due_score: 0, ...more
});
const alternatives = [{ id: 7, recipe_pos_id: 10, product_id: 2, factor: 1 }, { id: 8, recipe_pos_id: 10, product_id: 3, factor: 0.004 }];
const apply = (own, more = {}) => applyAlternatives({ positions: [own], alternatives, products, stock: [], shoppingList: [], choices: {}, ...more })[0];

test('an ingredient that is missing is replaced by one that is there', () =>
{
	const result = apply(position(), { stock: [{ product_id: 2, amount_aggregated: 600 }] });
	assert.deepEqual([result.product_id, result.product_name, result.recipe_amount, result.stock_amount, result.need_fulfilled, result.qu_id], [2, 'Hähnchenbrustfilet', 500, 600, 1, 4]);
	assert.deepEqual(result.options.map(option => [option.name, option.enough]), [['Schweinefilet', false], ['Hähnchenbrustfilet', true], ['Tofu', false]]);
});

test('the original stays when it is there or when nothing is enough', () =>
{
	assert.equal(apply(position({ stock_amount: 500, need_fulfilled: 1 }), { stock: [{ product_id: 2, amount_aggregated: 600 }] }).product_id, 1);
	assert.equal(apply(position({ stock_amount: 200 }), { stock: [{ product_id: 2, amount_aggregated: 300 }] }).product_id, 1);
});

test('a choice wins, its amount is in its own unit and what is listed is not ordered again', () =>
{
	const result = apply(position({ stock_amount: 500, need_fulfilled: 1 }), { choices: { 10: 3 }, shoppingList: [{ product_id: 3, amount: 1 }, { product_id: 3, amount: 0.5 }] });
	assert.deepEqual([result.product_id, result.recipe_amount, result.qu_id, result.need_fulfilled, result.amount_on_shopping_list], [3, 2, 3, 0, 1.5]);
	assert.equal(apply(position(), { choices: { 10: 1 }, stock: [{ product_id: 2, amount_aggregated: 600 }] }).product_id, 1);
	assert.equal(apply(position({ stock_amount: 500, need_fulfilled: 1 }), { choices: { 10: 99 } }).product_id, 1);
});

test('any stock is enough when the ingredient is only checked for that', () =>
{
	const result = apply(position({ only_check_single_unit_in_stock: 1, recipe_amount: 1 }), { stock: [{ product_id: 2, amount_aggregated: 5 }] });
	assert.deepEqual([result.product_id, result.recipe_amount, result.qu_id], [2, 1, 5]);
});

test('ingredients without alternatives and deactivated products are left alone', () =>
{
	const own = position({ recipe_pos_id: 11 });
	assert.equal(apply(own), own);
	const inactive = apply(position(), { products: products.map(product => ({ ...product, active: product.id === 1 ? 1 : 0 })), stock: [{ product_id: 2, amount_aggregated: 600 }] });
	assert.deepEqual([inactive.product_id, inactive.options], [1, undefined]);
});

test('the chosen product is booked, the recipe is still found by the original one', () =>
{
	const positions = [apply(position(), { stock: [{ product_id: 2, amount_aggregated: 600 }] })];
	assert.deepEqual(planBookings(positions, { products, stock: [{ product_id: 2, amount: 600, best_before_date: '2027-01-01' }], conversions: [] }), [{ productId: 2, amount: 500 }]);
	const items = buildRecipes({ recipes: [{ id: 1, name: 'Pfanne', type: 'normal', desired_servings: 2, base_servings: 2 }], positions });
	assert.equal(items[0].status, 'ready');
	assert.equal(filterRecipes(items, { search: 'schweine', filter: 'all' }).length, 1);
});

test('an alternative is stored with its amount per amount of the original', async () =>
{
	const calls = [];
	await addAlternative({ post: async (...call) => calls.push(call) }, { recipePosId: 10, productId: 3, factor: 0.004 });
	assert.deepEqual(calls, [['/objects/recipes_pos_alternatives', { recipe_pos_id: 10, product_id: 3, factor: 0.004 }]]);
});
