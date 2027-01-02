import { NEVER_EXPIRES } from './model/format.js';
import { resolveConversions } from './model/conversions.js';
import { planAmount, planBookings, subProducts } from './model/recipes.js';
import { barcodeVariants, parseWeightCode } from './model/scan.js';
import { trackedTime } from './model/today.js';

const transactionOf = bookings => ({ transactionId: bookings[0].transaction_id });

// "place" is one of item.places, without it Grocy decides from where
export async function consume(api, item, amount, place = null)
{
	const from = place && { location_id: place.id };
	const book = (productId, value, options) => api.post(`/stock/products/${productId}/consume`, {
		amount: value, transaction_type: 'consume', spoiled: false, ...options, ...from
	});
	const bookings = amount > (place ?? item).ownAmount ? await planFamily(api, item, amount, { place }) : null;

	return bookings
		? bookEach(api, bookings, (productId, value) => book(productId, value, { exact_amount: true }))
		: { transactions: [transactionOf(await book(item.id, amount, { allow_subproduct_substitution: true })).transactionId] };
}

// Opened packs can go to another location at once, "to" is its id
export async function open(api, item, amount, { place = null, to = null } = {})
{
	const opened = [];
	const book = async (productId, value, options) =>
	{
		const rows = await api.post(`/stock/products/${productId}/open`, { amount: value, ...options, ...place && { location_id: place.id } });
		opened.push(...rows);
		return rows;
	};
	const bookings = amount > (place ?? item).ownUnopened ? await planFamily(api, item, amount, { onlyUnopened: true, place }) : null;

	const { transactions } = bookings
		? await bookEach(api, bookings, book)
		: { transactions: [transactionOf(await book(item.id, amount, { allow_subproduct_substitution: true })).transactionId] };
	if (to === null)
	{
		return { transactions };
	}

	try
	{
		for (const row of opened.filter(entry => entry.transaction_type === 'product-opened'))
		{
			// Grocy may have moved it already, as set for the product
			const current = opened.find(entry => entry.transaction_type === 'transfer_to' && entry.stock_id === row.stock_id && entry.transaction_id === row.transaction_id)?.location_id ?? row.location_id;
			if (current !== to)
			{
				transactions.unshift((await transfer(api, row.product_id, row.amount, current, to, row.stock_id)).transactions[0]);
			}
		}
		return { transactions };
	}
	catch (error)
	{
		await undoAll(api, transactions);
		throw error;
	}
}

export async function transfer(api, productId, amount, from, to, stockId = null)
{
	const { transactionId } = transactionOf(await api.post(`/stock/products/${productId}/transfer`, {
		amount, location_id_from: from, location_id_to: to, ...stockId && { stock_entry_id: stockId }
	}));
	return { transactions: [transactionId] };
}

// Grocy refuses to book more than the own stock of a product, even when its sub products would cover it
async function planFamily(api, { id, product }, amount, { onlyUnopened = false, place = null } = {})
{
	const [children, stock] = await Promise.all([api.get('/objects/products' + where(`parent_product_id=${id}`)), place ? loadStockAt(api, place.id) : api.get('/stock')]);
	const products = [product, ...children.filter(child => !onlyUnopened || (child.disable_open !== 1 && child.enable_tare_weight_handling !== 1))];
	const rows = onlyUnopened ? stock.map(row => ({ ...row, amount: row.amount - row.amount_opened })) : stock;
	return planAmount(id, amount, { products, stock: rows, conversions: await loadSubProductConversions(api, [id], products, rows) });
}

// The amounts at one location, like the rows of /stock
async function loadStockAt(api, locationId)
{
	const rows = new Map();
	for (const { product_id, amount, open: isOpen, best_before_date } of await api.get('/objects/stock' + where(`location_id=${locationId}`)))
	{
		const row = rows.get(product_id) ?? { product_id, amount: 0, amount_opened: 0, best_before_date };
		row.amount += amount;
		row.amount_opened += isOpen === 1 ? amount : 0;
		row.best_before_date = best_before_date < row.best_before_date ? best_before_date : row.best_before_date;
		rows.set(product_id, row);
	}
	return [...rows.values()];
}

// Returns the transactions, the last one first
async function bookEach(api, bookings, book)
{
	const transactions = [];
	try
	{
		for (const { productId, amount } of bookings)
		{
			transactions.unshift(transactionOf(await book(productId, amount)).transactionId);
		}
		return { transactions };
	}
	catch (error)
	{
		await undoAll(api, transactions);
		throw error;
	}
}

export async function purchase(api, productId, { amount, dueDate, locationId, total, shopId })
{
	return transactionOf(await api.post(`/stock/products/${productId}/add`, {
		amount, transaction_type: 'purchase', best_before_date: dueDate, location_id: locationId,
		// Grocy keeps the price of one stock unit
		...total && { price: Number((total / amount).toPrecision(10)) },
		...shopId && { shopping_location_id: shopId }
	}));
}

export function undo(api, transactionId)
{
	return api.post(`/stock/transactions/${transactionId}/undo`);
}

export async function undoAll(api, transactions)
{
	for (const transactionId of transactions)
	{
		await undo(api, transactionId);
	}
}

// Grocy merges equal purchases of the same day into one entry and its undo would delete all of it
export async function undoPurchase(api, productId, transactionId)
{
	const [bookings, allEntries] = await Promise.all([
		api.get(`/stock/transactions/${transactionId}`),
		api.get(`/stock/products/${productId}/entries`)
	]);
	const { stock_id: stockId, amount: bought } = bookings[0];
	const entries = allEntries.filter(entry => entry.stock_id === stockId);
	const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
	if (total - bought < 1e-6)
	{
		return undo(api, transactionId);
	}

	const entry = entries.sort((a, b) => a.open - b.open).find(candidate => candidate.amount - bought > 1e-6);
	if (!entry)
	{
		return api.post(`/stock/products/${productId}/consume`, {
			amount: bought, transaction_type: 'consume', spoiled: false, exact_amount: true, stock_entry_id: stockId
		});
	}

	return editEntry(api, entry, { amount: Number((entry.amount - bought).toFixed(6)) });
}

function editEntry(api, { id, amount, price, location_id, shopping_location_id, purchased_date, note, open: isOpen, best_before_date }, changes)
{
	return api.put(`/stock/entry/${id}`, {
		amount, price, location_id, shopping_location_id, purchased_date, note, open: isOpen === 1, best_before_date, ...changes
	});
}

// Grocy's own endpoint raises the amount of an existing entry, but drops its note and leaves it marked as done
export async function addToList(api, productId, amount, listId)
{
	const entries = await api.get('/objects/shopping_list');
	const existing = entries.find(entry => entry.product_id === productId && entry.shopping_list_id === listId);

	if (existing)
	{
		return api.put(`/objects/shopping_list/${existing.id}`, existing.done === 1
			? { amount, done: 0, row_created_timestamp: trackedTime(new Date()) }
			: { amount: existing.amount + amount, done: 0 });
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

export function restoreListItem(api, { product_id, note, amount, qu_id, shopping_list_id, done, row_created_timestamp })
{
	return api.post('/objects/shopping_list', { product_id, note, amount, qu_id, shopping_list_id, done, row_created_timestamp });
}

// Turns a text on the list into a product and remembers its name for entries from Home Assistant, returns how to undo it
export async function assignListItem(api, entry, product, items)
{
	const { id, note, amount, shopping_list_id, done, row_created_timestamp } = entry;
	const listed = items.find(item => item.product_id === product.id && item.shopping_list_id === shopping_list_id);
	const reopen = listed?.done === 1;

	await api.put('/homeassistant/names', { name: note, product_id: product.id });
	if (listed)
	{
		if (reopen)
		{
			await api.put(`/objects/shopping_list/${listed.id}`, { done: 0, amount: 1, row_created_timestamp });
		}
		await api.del(`/objects/shopping_list/${id}`);
	}
	else
	{
		await api.put(`/objects/shopping_list/${id}`, { product_id: product.id, note: null, qu_id: product.qu_id_purchase });
	}

	return async () =>
	{
		await api.put('/homeassistant/names', { name: note, product_id: null });
		await api.post('/objects/shopping_list', { note, amount, shopping_list_id, done, row_created_timestamp });
		if (!listed)
		{
			await api.del(`/objects/shopping_list/${id}`);
		}
		else if (reopen)
		{
			await api.put(`/objects/shopping_list/${listed.id}`, { done: 1, amount: listed.amount, row_created_timestamp: listed.row_created_timestamp });
		}
	};
}

// Changes the parent of several products or of none, returns how to undo it.
// Grocy may drop the minimum stock of a sub product, so undoing restores that as well.
export async function assignParents(api, changes)
{
	const done = [];
	const undoAssign = async () =>
	{
		while (done.length > 0)
		{
			const { id, parent_product_id, min_stock_amount } = done.at(-1);
			await api.put(`/objects/products/${id}`, { parent_product_id, min_stock_amount });
			done.pop();
		}
	};

	try
	{
		for (const { product, parentId } of changes)
		{
			await api.put(`/objects/products/${product.id}`, { parent_product_id: parentId });
			done.push(product);
		}
	}
	catch (error)
	{
		await undoAssign();
		throw error;
	}

	return undoAssign;
}

// Stores a product and its conversions completely or not at all, returns how to undo it.
// Grocy adds a wrong 1:1 conversion when a product needs one that is missing, so the order matters.
export async function saveProduct(api, { product, changes, added, changed, removed })
{
	const path = '/objects/quantity_unit_conversions';
	const add = async conversion => Number((await api.post(path, conversion)).created_object_id);
	const steps = [
		...added.map(conversion => async () =>
		{
			const id = await add(conversion);
			return () => api.del(`${path}/${id}`);
		}),
		...changed.map(({ id, before, after }) => async () =>
		{
			await api.put(`${path}/${id}`, after);
			return () => api.put(`${path}/${id}`, before);
		}),
		...Object.keys(changes).length > 0 ? [async () =>
		{
			await api.put(`/objects/products/${product.id}`, changes);
			return () => api.put(`/objects/products/${product.id}`, Object.fromEntries(Object.keys(changes).map(key => [key, product[key]])));
		}] : [],
		...removed.map(({ id, ...conversion }) => async () =>
		{
			await api.del(`${path}/${id}`);
			return () => add(conversion);
		})
	];

	const done = [];
	const undoSave = async () =>
	{
		while (done.length > 0)
		{
			await done.at(-1)();
			done.pop();
		}
	};

	try
	{
		for (const step of steps)
		{
			done.push(await step());
		}
	}
	catch (error)
	{
		await undoSave();
		throw error;
	}

	return undoSave;
}

// Sets the same fields for several products. One that fails does not stop the others.
export async function changeProducts(api, products, fields, onProgress)
{
	const pending = products
		.map(product => ({ product, changes: Object.fromEntries(Object.entries(fields).filter(([key, value]) => product[key] !== value)) }))
		.filter(({ changes }) => Object.keys(changes).length > 0);
	const saved = [];
	const failed = [];

	for (const [index, { product, changes }] of pending.entries())
	{
		try
		{
			await api.put(`/objects/products/${product.id}`, changes);
			saved.push({ id: product.id, before: Object.fromEntries(Object.keys(changes).map(key => [key, product[key]])) });
		}
		catch (error)
		{
			failed.push({ product, error });
		}
		onProgress(index + 1, pending.length);
	}

	const undoChanges = async onUndone =>
	{
		const count = saved.length;
		while (saved.length > 0)
		{
			const { id, before } = saved.at(-1);
			await api.put(`/objects/products/${id}`, before);
			saved.pop();
			onUndone(count - saved.length, count);
		}
	};

	return { changed: saved.length, failed, undo: undoChanges };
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
		await editEntry(api, entry, { best_before_date: NEVER_EXPIRES });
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

export async function loadScannedProduct(api, productId, barcode = null, grams = null)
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
	return { kind: 'product', barcode, details, conversions, grams };
}

export async function lookupBarcode(api, code)
{
	// Codes printed by Grocy, like "grcy:p:12"
	const ownCode = /^grcy:p:(\d+)/i.exec(code);
	if (ownCode)
	{
		return loadScannedProduct(api, Number(ownCode[1]));
	}

	const weight = parseWeightCode(code);
	for (const variant of barcodeVariants(code))
	{
		const found = await api.get('/objects/product_barcodes' + where(`barcode=${variant}`));
		// Grocy cuts search values at special characters
		const barcode = found?.find(entry => entry.barcode.toLowerCase() === variant.toLowerCase());
		if (barcode)
		{
			return loadScannedProduct(api, barcode.product_id, barcode, weight?.grams);
		}
	}

	if (weight)
	{
		const similar = await api.get('/objects/product_barcodes' + where(`barcode~${weight.article}`));
		const barcode = similar?.filter(entry => parseWeightCode(entry.barcode)?.article === weight.article).pop();
		if (barcode)
		{
			return loadScannedProduct(api, barcode.product_id, barcode, weight.grams);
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

// The purchase form works without all of this
export async function loadPurchaseHelp(api, productId, details = null, barcodeShop = null)
{
	const [shops, history, known] = await Promise.all([
		api.get('/objects/shopping_locations'),
		api.get(`/stock/products/${productId}/price-history`),
		details ?? api.get(`/stock/products/${productId}`)
	]);
	return {
		shops: shops.filter(shop => shop.active !== 0).sort((a, b) => a.name.localeCompare(b.name)),
		history,
		// Grocy stores a field that was left empty as empty text
		shopId: barcodeShop || known.last_shopping_location_id || known.default_shopping_location_id || null
	};
}

// The next purchase with the same barcode suggests this shop
export async function rememberShop(api, barcode, shopId)
{
	if (barcode && shopId && barcode.shopping_location_id !== shopId)
	{
		await api.put(`/objects/product_barcodes/${barcode.id}`, { shopping_location_id: shopId });
	}
}

export function addAlternative(api, { recipePosId, productId, factor })
{
	return api.post('/objects/recipes_pos_alternatives', { recipe_pos_id: recipePosId, product_id: productId, factor });
}

export function removeAlternative(api, id)
{
	return api.del(`/objects/recipes_pos_alternatives/${id}`);
}

export function linkBarcode(api, productId, code, unitId)
{
	return api.post('/objects/product_barcodes', { product_id: productId, barcode: code, qu_id: unitId, amount: 1 });
}

// "progress" survives a failed attempt, so that a retry continues instead of creating the product again
export async function createProduct(api, { code, fields, picture, progress })
{
	if (!progress.productId)
	{
		let pictureName;
		if (picture)
		{
			try
			{
				await api.putFile(`/files/productpictures/${encodeURIComponent(btoa(picture.fileName))}`, picture.blob);
				pictureName = picture.fileName;
			}
			catch (error)
			{
				// A product without picture is still useful
			}
		}

		const { created_object_id: productId } = await api.post('/objects/products', {
			...fields,
			...pictureName && { picture_file_name: pictureName }
		});
		progress.productId = Number(productId);
	}

	await linkBarcode(api, progress.productId, code, fields.qu_id_purchase);
	return progress.productId;
}

export async function loadBookings(api, positions, products)
{
	const stock = await api.get('/stock');
	const conversions = await loadSubProductConversions(api, positions.map(position => position.product_id), products, stock);
	return planBookings(positions, { products, stock, conversions });
}

async function loadSubProductConversions(api, productIds, products, stock)
{
	const wanted = productIds.flatMap(productId =>
	{
		const from = products.find(product => product.id === productId)?.qu_id_stock;
		return subProducts(products, productId)
			.filter(product => product.qu_id_stock !== from && stock.some(row => row.product_id === product.id))
			.map(product => ({ productId: product.id, from, to: product.qu_id_stock }));
	});
	return wanted.length > 0 ? resolveConversions(api, wanted, await api.get('/objects/quantity_unit_conversions')) : [];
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
	await undoAll(api, transactions);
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
