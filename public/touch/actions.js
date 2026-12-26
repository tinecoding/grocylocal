import { NEVER_EXPIRES } from './model/format.js';
import { calculateConversions } from './model/conversions.js';
import { planBookings, subProducts } from './model/recipes.js';
import { barcodeVariants } from './model/scan.js';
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

const where = condition => `?query%5B%5D=${encodeURIComponent(condition)}`;

export async function loadScannedProduct(api, productId, barcode = null)
{
	const details = await api.get(`/stock/products/${productId}`);
	const { qu_id_stock: stockUnitId, qu_id_purchase: purchaseUnitId } = details.product;
	const unitIds = [barcode?.qu_id, purchaseUnitId].filter(id => id && id !== stockUnitId);
	const query = where(`product_id=${productId}`);
	let conversions = [];
	if (unitIds.length > 0)
	{
		conversions = await api.get('/objects/quantity_unit_conversions' + query) ?? [];
		if (!unitIds.every(id => conversions.some(entry => entry.from_qu_id === id && entry.to_qu_id === stockUnitId)))
		{
			// Calculated conversions take Grocy seconds
			conversions = await api.get('/objects/quantity_unit_conversions_resolved' + query);
		}
	}
	return { kind: 'product', barcode, details, conversions };
}

export async function lookupBarcode(api, code)
{
	// Codes printed by Grocy, like "grcy:p:12"
	const ownCode = /^grcy:p:(\d+)/i.exec(code);
	if (ownCode)
	{
		return loadScannedProduct(api, Number(ownCode[1]));
	}

	for (const variant of barcodeVariants(code))
	{
		const found = await api.get('/objects/product_barcodes' + where(`barcode=${variant}`));
		// Grocy cuts search values at special characters
		const barcode = found?.find(entry => entry.barcode.toLowerCase() === variant.toLowerCase());
		if (barcode)
		{
			return loadScannedProduct(api, barcode.product_id, barcode);
		}
	}

	const unknown = { kind: 'unknown', code, name: '', imageUrl: null, lookupFailed: false };
	if (!/^\d{8,14}$/.test(code))
	{
		return unknown;
	}

	try
	{
		const found = await api.get(`/stock/barcodes/external-lookup/${code}`);
		return { ...unknown, name: found?.name ?? '', imageUrl: found?.__image_url || null };
	}
	catch (error)
	{
		return { ...unknown, lookupFailed: true };
	}
}

export function linkBarcode(api, productId, code, unitId)
{
	return api.post('/objects/product_barcodes', { product_id: productId, barcode: code, qu_id: unitId, amount: 1 });
}

// "progress" survives a failed attempt, so that a retry continues instead of creating the product again
export async function createProduct(api, { code, data, progress })
{
	if (!progress.productId)
	{
		let pictureName;
		if (data.picture)
		{
			try
			{
				await api.putFile(`/files/productpictures/${encodeURIComponent(btoa(data.picture.fileName))}`, data.picture.blob);
				pictureName = data.picture.fileName;
			}
			catch (error)
			{
				// A product without picture is still useful
			}
		}

		const { created_object_id: productId } = await api.post('/objects/products', {
			name: data.name,
			location_id: data.locationId,
			qu_id_stock: data.unitId,
			qu_id_purchase: data.unitId,
			qu_id_consume: data.unitId,
			qu_id_price: data.unitId,
			product_group_id: data.groupId,
			default_best_before_days: data.dueDays,
			...pictureName && { picture_file_name: pictureName }
		});
		progress.productId = Number(productId);
	}

	await linkBarcode(api, progress.productId, code, data.unitId);
	return progress.productId;
}

export async function loadBookings(api, positions, products)
{
	const stock = await api.get('/stock');
	const converted = positions.flatMap(position =>
	{
		const unitId = products.find(product => product.id === position.product_id)?.qu_id_stock;
		return subProducts(products, position.product_id).filter(product => product.qu_id_stock !== unitId && stock.some(row => row.product_id === product.id));
	});
	const conversions = converted.length > 0 ? await calculateConversions(api, converted.map(product => product.id), converted.map(product => product.qu_id_stock)) : [];
	return planBookings(positions, { products, stock, conversions });
}

// Returns what undoCooking needs, the last transaction first
export async function cookRecipe(api, { id, name, productId, servings }, bookings)
{
	const transactions = [];
	try
	{
		const costs = productId ? await api.get(`/recipes/${id}/fulfillment`) : null;
		for (const booking of bookings)
		{
			const [{ transaction_id: transactionId }] = await api.post(`/stock/products/${booking.productId}/consume`, {
				amount: booking.amount, transaction_type: 'consume', spoiled: false, exact_amount: true, recipe_id: id
			});
			transactions.unshift(transactionId);
		}
		if (!productId)
		{
			return { transactions, produced: null };
		}

		const [{ stock_id: stockId }] = await api.post(`/stock/products/${productId}/add`, {
			amount: servings, transaction_type: 'self-production', price: costs.costs_per_serving, note: name
		});
		return { transactions, produced: { productId, amount: servings, stockId } };
	}
	catch (error)
	{
		await undoCooking(api, { transactions, produced: null });
		throw error;
	}
}

export async function undoCooking(api, { transactions, produced })
{
	if (produced)
	{
		// Grocy has no undo for produced products
		await api.post(`/stock/products/${produced.productId}/consume`, {
			amount: produced.amount, transaction_type: 'consume', spoiled: false, exact_amount: true, stock_entry_id: produced.stockId
		});
	}
	for (const transactionId of transactions)
	{
		await undo(api, transactionId);
	}
}

export async function addMissingToList(api, missing, products, listId)
{
	for (const { productId, toOrder, single, unitId } of missing)
	{
		const stockUnitId = products.find(product => product.id === productId)?.qu_id_stock;
		let amount = toOrder;
		if (single && unitId !== stockUnitId)
		{
			const conversions = await api.get('/objects/quantity_unit_conversions_resolved' + where(`product_id=${productId}`));
			amount *= conversions.find(entry => entry.from_qu_id === unitId && entry.to_qu_id === stockUnitId)?.factor ?? 1;
		}
		await addToList(api, productId, amount, listId);
	}
}

// Grocy never overwrites pictures, so every picture needs its own name
export async function setRecipePicture(api, recipeId, blob, fileName)
{
	await api.putFile(`/files/recipepictures/${encodeURIComponent(btoa(fileName))}`, blob);
	await api.put(`/objects/recipes/${recipeId}`, { picture_file_name: fileName });
}
