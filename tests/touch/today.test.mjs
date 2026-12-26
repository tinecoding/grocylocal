import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTodos, splitMissing, todoDueText, trackedTime } from '../../public/touch/model/today.js';
import { completeTodo, reopenTodo } from '../../public/touch/actions.js';
import { createT } from '../../public/touch/i18n.js';

const today = '2026-12-26';
const task = (id, due_date, overrides = {}) => ({ id, name: 'T' + id, due_date, done: 0, assigned_to_user: null, ...overrides });
const chore = (id, next, overrides = {}) => ({ id, chore_id: id, chore_name: 'C' + id, next_estimated_execution_time: next, track_date_only: 1, next_execution_assigned_user: null, ...overrides });
const build = (tasks, chores = []) => buildTodos({ tasks, chores, today, taskDays: 5, choreDays: 5 });

test('overdue and soon due entries are merged by date, undated tasks come last', () =>
{
	const todos = build(
		[task(1, null), task(2, '2026-12-25'), task(3, '2026-12-31'), task(4, '2027-01-01')],
		[chore(1, '2026-12-21 23:59:59'), chore(2, '2026-12-26 08:00:00'), chore(3, '2027-01-02 23:59:59')]);
	assert.deepEqual(todos.map(t => [t.key, t.daysLeft]), [['chore-1', -5], ['task-2', -1], ['chore-2', 0], ['task-3', 5], ['task-1', null]]);
});

test('chores without schedule are left out', () =>
{
	assert.deepEqual(build([], [chore(1, '2999-12-31 23:59:59'), chore(2, null)]), []);
});

test('the assigned person is shown', () =>
{
	const [first, second] = build([task(1, today, { assigned_to_user: { display_name: 'Kim' } })], [chore(2, today + ' 10:00:00', { next_execution_assigned_user: { display_name: 'Alex' } })]);
	assert.deepEqual([first.assignee, second.assignee].sort(), ['Alex', 'Kim']);
});

test('chores that consume a product are marked', () =>
{
	const todos = buildTodos({ tasks: [], chores: [chore(1, today), chore(2, today)], choreSettings: [{ id: 1, consume_product_on_execution: 0 }, { id: 2, consume_product_on_execution: 1 }], today, taskDays: 5, choreDays: 5 });
	assert.deepEqual(todos.map(t => t.consumes), [false, true]);
});

test('todoDueText', () =>
{
	const t = createT('de');
	const text = daysLeft => todoDueText({ daysLeft }, t);
	assert.deepEqual([-3, -1, 0, 1, 4, null].map(text), ['3 Tage überfällig', 'Gestern fällig', 'Heute', 'Morgen', 'In 4 Tagen', 'Ohne Termin']);
});

test('trackedTime is local and has no time for date only chores', () =>
{
	const now = new Date(2026, 11, 26, 7, 5, 9);
	assert.equal(trackedTime(now, true), '2026-12-26');
	assert.equal(trackedTime(now, false), '2026-12-26 07:05:09');
});

test('missing products are split by whether they are already on a list', () =>
{
	const items = [{ id: 1, missingAmount: 2 }, { id: 2, missingAmount: 1 }, { id: 3, missingAmount: 0 }];
	const { open, listed } = splitMissing(items, [{ product_id: 2 }, { product_id: null }]);
	assert.deepEqual([open.map(i => i.id), listed.map(i => i.id)], [[1], [2]]);
});

const now = new Date(2026, 11, 26, 7, 5, 9);

function fakeApi(nextAfterUndo)
{
	const calls = [];
	return {
		calls,
		get: async path => { calls.push(['GET', path]); return { next_estimated_execution_time: nextAfterUndo }; },
		put: async (path, body) => { calls.push(['PUT', path, body]); },
		post: async (path, body) => { calls.push(['POST', path, body]); return path.includes('execute') ? { id: 42 } : null; }
	};
}

test('a task is completed and reopened', async () =>
{
	const api = fakeApi();
	const todo = { kind: 'task', id: 3 };
	await reopenTodo(api, todo, await completeTodo(api, todo, now));
	assert.deepEqual(api.calls, [['POST', '/tasks/3/complete', { done_time: '2026-12-26 07:05:09' }], ['POST', '/tasks/3/undo', undefined]]);
});

const choreTodo = { kind: 'chore', id: 8, dateOnly: true, dueTime: '2026-12-21 23:59:59' };

test('a chore is tracked and undone', async () =>
{
	const api = fakeApi('2026-12-21 23:59:59');
	await reopenTodo(api, choreTodo, await completeTodo(api, choreTodo, now));
	assert.deepEqual(api.calls, [
		['POST', '/chores/8/execute', { tracked_time: '2026-12-26', skipped: false }],
		['POST', '/chores/executions/42/undo', undefined],
		['GET', '/chores/8']
	]);
});

test('undoing a chore restores its date when Grocy calculates another one', async () =>
{
	const api = fakeApi('2026-12-28 23:59:59');
	await reopenTodo(api, choreTodo, 42);
	assert.deepEqual(api.calls.at(-1), ['PUT', '/objects/chores/8', { rescheduled_date: '2026-12-21 23:59:59' }]);
});
