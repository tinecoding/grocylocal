import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCleanup } from '../../public/touch/model/cleanup.js';
import { dropDueDates, dropDueDatesForAll } from '../../public/touch/actions.js';

const entry = (id, amount, date, overrides = {}) => ({ id, amount, best_before_date: date, price: 1, location_id: 2, shopping_location_id: null, purchased_date: '2026-01-01', note: 'x', open: 0, ...overrides });

// Merges equal entries after every edit like Grocy does
function fakeGrocy(entries, { failFor, defaultDays = 7 } = {})
{
	const calls = [];
	return {
		calls,
		entries,
		get: async path => path.startsWith('/objects/products/') ? { default_best_before_days: defaultDays } : entries.map(e => ({ ...e })),
		put: async (path, body) =>
		{
			calls.push([path, body]);
			if (failFor && path.endsWith(failFor))
			{
				throw new Error('no');
			}
			if (path.startsWith('/stock/entry/'))
			{
				Object.assign(entries.find(e => String(e.id) === path.split('/').pop()), body, { open: body.open ? 1 : 0 });
				const same = e => JSON.stringify({ ...e, id: 0, amount: 0 });
				for (let i = entries.length - 1; i > 0; i--)
				{
					const twin = entries.findIndex((e, j) => j < i && same(e) === same(entries[i]));
					if (twin >= 0)
					{
						entries[i].amount += entries[twin].amount;
						entries.splice(twin, 1);
						i = entries.length;
					}
				}
			}
		}
	};
}

test('every entry loses its date, the total amount stays the same although entries are merged', async () =>
{
	const api = fakeGrocy([entry(1, 2, '2026-12-20'), entry(2, 3, '2026-12-21'), entry(3, 4, '2026-12-22'), entry(4, 1, '2026-12-22', { open: 1 }), entry(5, 7, '2999-12-31')]);
	await dropDueDates(api, 13);
	assert.ok(api.entries.every(e => e.best_before_date === '2999-12-31'));
	assert.equal(api.entries.reduce((sum, e) => sum + e.amount, 0), 17);
	assert.equal(api.entries.find(e => e.open === 1).amount, 1);
	assert.deepEqual(api.calls[0], ['/objects/products/13', { default_best_before_days: -1 }]);
});

test('all other values of an entry are sent back unchanged', async () =>
{
	const api = fakeGrocy([entry(1, 2.5, '2026-12-20', { open: 1 })]);
	await dropDueDates(api, 13);
	assert.deepEqual(api.calls[1], ['/stock/entry/1', { amount: 2.5, price: 1, location_id: 2, shopping_location_id: null, purchased_date: '2026-01-01', note: 'x', open: true, best_before_date: '2999-12-31' }]);
});

test('it stops when Grocy does not apply the change', async () =>
{
	const api = { get: async path => path.startsWith('/objects/') ? { default_best_before_days: -1 } : [entry(1, 2, '2026-12-20')], put: async () => null };
	await assert.rejects(dropDueDates(api, 13));
});

test('an interrupted product keeps its date and is quick to repeat', async () =>
{
	const interrupted = fakeGrocy([entry(1, 2, '2026-12-20')], { failFor: '/objects/products/13' });
	await assert.rejects(dropDueDates(interrupted, 13));
	assert.equal(interrupted.entries[0].best_before_date, '2026-12-20');

	const repeated = fakeGrocy([entry(1, 2, '2026-12-20')], { defaultDays: -1 });
	await dropDueDates(repeated, 13);
	assert.deepEqual(repeated.calls.map(([path]) => path), ['/stock/entry/1']);
});

test('one failing product does not stop the others', async () =>
{
	const api = fakeGrocy([], { failFor: '/2' });
	const progress = [];
	const failed = await dropDueDatesForAll(api, [1, 2, 3], done => progress.push(done));
	assert.deepEqual(failed.map(f => [f.id, f.error.message]), [[2, 'no']]);
	assert.deepEqual(progress, [1, 2, 3]);
	assert.equal(api.calls.length, 3);
});

test('buildCleanup groups dated products', () =>
{
	const item = (id, groupId, daysLeft, ownAmount = 1) => ({ id, groupId, daysLeft, ownAmount });
	const items = [item(1, 2, -5), item(2, null, -1), item(3, 1, -1), item(4, 1, 20), item(5, 1, null), item(6, 1, -3, 0)];
	const groups = [{ id: 1, name: 'Bad' }, { id: 2, name: 'Küche' }];
	const ids = sections => sections.map(s => [s.name, s.items.map(i => i.id)]);
	assert.deepEqual(ids(buildCleanup({ items, groups, onlyOverdue: true })), [['Bad', [3]], ['Küche', [1]], [null, [2]]]);
	assert.deepEqual(ids(buildCleanup({ items, groups, onlyOverdue: false })), [['Bad', [3, 4]], ['Küche', [1]], [null, [2]]]);
});
