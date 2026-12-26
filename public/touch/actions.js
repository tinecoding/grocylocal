import { NEVER_EXPIRES } from './model/format.js';
import { trackedTime } from './model/today.js';

const transactionOf = bookings => ({ transactionId: bookings[0].transaction_id });

export async function consume(api, productId, amount)
{
	return transactionOf(await api.post(`/stock/products/${productId}/consume`, {
		amount, transaction_type: 'consume', spoiled: false, allow_subproduct_substitution: true
	}));
}

export async function open(api, productId, amount)
{
	return transactionOf(await api.post(`/stock/products/${productId}/open`, { amount, allow_subproduct_substitution: true }));
}

export async function purchase(api, productId, { amount, dueDate, locationId })
{
	return transactionOf(await api.post(`/stock/products/${productId}/add`, {
		amount, transaction_type: 'purchase', best_before_date: dueDate, location_id: locationId
	}));
}

export function undo(api, transactionId)
{
	return api.post(`/stock/transactions/${transactionId}/undo`);
}

// Grocy's own endpoint raises the amount of an existing entry, but drops its note and leaves it marked as done
export async function addToList(api, productId, amount, listId)
{
	const entries = await api.get('/objects/shopping_list');
	const existing = entries.find(entry => entry.product_id === productId && entry.shopping_list_id === listId);

	if (existing)
	{
		return api.put(`/objects/shopping_list/${existing.id}`, { amount: existing.done === 1 ? amount : existing.amount + amount, done: 0 });
	}

	return api.post('/stock/shoppinglist/add-product', { product_id: productId, product_amount: amount, list_id: listId });
}

export async function storeListItem(api, entry, purchaseData)
{
	const { transactionId } = await purchase(api, entry.product_id, purchaseData);

	try
	{
		await api.del(`/objects/shopping_list/${entry.id}`);
		return { transactionId, removeError: null };
	}
	catch (removeError)
	{
		return { transactionId, removeError };
	}
}

export function restoreListItem(api, { product_id, note, amount, qu_id, shopping_list_id, done })
{
	return api.post('/objects/shopping_list', { product_id, note, amount, qu_id, shopping_list_id, done });
}

// Repeated taps get the promise of the running call instead of starting a second one
export function once(fn)
{
	let running = null;

	return (...args) =>
	{
		running ??= Promise.resolve(fn(...args)).finally(() => { running = null; });
		return running;
	};
}

// Returns what reopenTodo needs to take it back
export async function completeTodo(api, todo, now)
{
	if (todo.kind === 'task')
	{
		await api.post(`/tasks/${todo.id}/complete`, { done_time: trackedTime(now, false) });
		return null;
	}

	const execution = await api.post(`/chores/${todo.id}/execute`, { tracked_time: trackedTime(now, todo.dateOnly), skipped: false });
	return execution.id;
}

export async function reopenTodo(api, todo, executionId)
{
	if (todo.kind === 'task')
	{
		await api.post(`/tasks/${todo.id}/undo`);
		return;
	}

	await api.post(`/chores/executions/${executionId}/undo`);

	// Grocy still counts undone executions when it calculates weekly chores and forgets manual rescheduling
	const { next_estimated_execution_time: dueTime } = await api.get(`/chores/${todo.id}`);
	if (dueTime !== todo.dueTime)
	{
		await api.put(`/objects/chores/${todo.id}`, { rescheduled_date: todo.dueTime });
	}
}

// Removes the due date from everything in stock and from future purchases.
// Grocy merges equal entries after each edit, so the entries are read again every time. For the same
// reason its undo would lose stock here and must not be offered.
// The product comes first: when interrupted, it still has a date and stays in the cleanup list.
export async function dropDueDates(api, productId)
{
	// Saving a product takes Grocy seconds on small devices
	const product = await api.get(`/objects/products/${productId}`);
	if (product.default_best_before_days !== -1)
	{
		await api.put(`/objects/products/${productId}`, { default_best_before_days: -1 });
	}

	const edited = new Set();

	for (;;)
	{
		const entries = await api.get(`/stock/products/${productId}/entries`);
		const entry = entries.find(candidate => candidate.best_before_date !== NEVER_EXPIRES);
		if (!entry)
		{
			break;
		}
		if (edited.has(entry.id))
		{
			throw new Error(`Stock entry ${entry.id} was not changed`);
		}

		edited.add(entry.id);
		const { amount, price, location_id, shopping_location_id, purchased_date, note, open: isOpen } = entry;
		await api.put(`/stock/entry/${entry.id}`, {
			amount, price, location_id, shopping_location_id, purchased_date, note, open: isOpen === 1, best_before_date: NEVER_EXPIRES
		});
	}
}

export async function dropDueDatesForAll(api, productIds, onProgress)
{
	const failed = [];

	for (const [index, id] of productIds.entries())
	{
		try
		{
			await dropDueDates(api, id);
		}
		catch (error)
		{
			failed.push({ id, error });
		}
		onProgress(index + 1);
	}

	return failed;
}
