import { toDays, toIsoDate } from './format.js';

const NEVER = '2999-12-31';

export function buildTodos({ tasks, chores, choreSettings = [], today, taskDays, choreDays })
{
	const consuming = new Set(choreSettings.filter(chore => chore.consume_product_on_execution === 1).map(chore => chore.id));
	const daysUntil = date => toDays(date.slice(0, 10)) - toDays(today);

	const taskTodos = tasks.map(task => ({
		key: 'task-' + task.id,
		kind: 'task',
		id: task.id,
		title: task.name,
		assignee: task.assigned_to_user?.display_name ?? null,
		daysLeft: task.due_date ? daysUntil(task.due_date) : null,
		consumes: false
	})).filter(todo => todo.daysLeft === null || todo.daysLeft <= taskDays);

	const choreTodos = chores
		.filter(chore => chore.next_estimated_execution_time && !chore.next_estimated_execution_time.startsWith(NEVER))
		.map(chore => ({
			key: 'chore-' + chore.chore_id,
			kind: 'chore',
			id: chore.chore_id,
			title: chore.chore_name,
			assignee: chore.next_execution_assigned_user?.display_name ?? null,
			daysLeft: daysUntil(chore.next_estimated_execution_time),
			dueTime: chore.next_estimated_execution_time,
			dateOnly: chore.track_date_only === 1,
			consumes: consuming.has(chore.chore_id)
		}))
		.filter(todo => todo.daysLeft <= choreDays);

	return [...taskTodos, ...choreTodos].sort((a, b) =>
		(a.daysLeft === null) - (b.daysLeft === null) || a.daysLeft - b.daysLeft || a.title.localeCompare(b.title, 'de'));
}

export function todoDueText({ daysLeft }, t)
{
	if (daysLeft === null)
	{
		return t('todo.undated');
	}
	if (daysLeft < 0)
	{
		return daysLeft === -1 ? t('todo.overdueYesterday') : t('todo.overdueDays', { days: -daysLeft });
	}
	if (daysLeft <= 1)
	{
		return t(daysLeft === 0 ? 'todo.today' : 'todo.tomorrow');
	}
	return t('todo.inDays', { days: daysLeft });
}

export function trackedTime(now, dateOnly)
{
	const pad = number => String(number).padStart(2, '0');
	return toIsoDate(now) + (dateOnly ? '' : ` ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`);
}

export function splitMissing(items, shoppingList)
{
	const listedIds = new Set(shoppingList.map(entry => entry.product_id));
	const missing = items.filter(item => item.missingAmount > 0);
	return { open: missing.filter(item => !listedIds.has(item.id)), listed: missing.filter(item => listedIds.has(item.id)) };
}
