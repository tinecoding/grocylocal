import { html, useCallback, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { completeTodo, reopenTodo } from '../actions.js';
import { errorText } from '../i18n.js';
import { createLoader } from '../loader.js';
import { formatAmount, toIsoDate, toLocaleTag, unitName } from '../model/format.js';
import { currentListId } from '../model/shopping.js';
import { buildTodos, splitMissing, todoDueText } from '../model/today.js';
import { Sheet, useAction } from '../ui.js';
import { ProductDetails, useProductSheet } from './product-sheet.js';
import { ScanView } from './scan.js';
import { StockRow, loadStock } from './stock.js';

const MAX_FOOD = 5;

async function loadToday(api, config)
{
	const has = flag => config.featureFlags['GROCY_FEATURE_FLAG_' + flag];
	const setting = name => Number(config.userSettings?.[name] ?? 5);
	const [stock, shoppingList, tasks, chores, choreSettings] = await Promise.all([
		has('STOCK') ? loadStock(api, config) : { items: [], locations: [] },
		has('STOCK') && has('SHOPPINGLIST') ? api.get('/objects/shopping_list') : [],
		has('TASKS') ? api.get('/tasks') : [],
		has('CHORES') ? api.get('/chores') : [],
		has('CHORES') ? api.get('/objects/chores') : []
	]);

	return {
		...stock,
		shoppingList,
		todos: buildTodos({ tasks, chores, choreSettings, today: toIsoDate(new Date()), taskDays: setting('tasks_due_soon_days'), choreDays: setting('chores_due_soon_days') })
	};
}

const todoStatus = ({ daysLeft }) => daysLeft === null ? 'none' : daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'soon' : 'ok';

function TodoRow({ todo, checked, t, onComplete })
{
	return html`
		<li class="shopping-item">
			<button class="shopping-row" type="button" role="checkbox" aria-checked=${String(checked)} onClick=${() => onComplete(todo)}>
				<svg class="check" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" />${checked && html`<path d="M7.5 12.5l3 3 6-6.5" />`}</svg>
				<span class="shopping-text">
					<span class="stock-name">${todo.title}</span>
					${todo.assignee && html`<span class="stock-location">${todo.assignee}</span>`}
				</span>
				<span class=${'todo-due due due-' + todoStatus(todo)}>${todoDueText(todo, t)}</span>
			</button>
		</li>`;
}

export function TodayView(props)
{
	return props.routeId === 'scan' && props.config.featureFlags.GROCY_FEATURE_FLAG_STOCK ? html`<${ScanView} ...${props} />` : html`<${TodayOverview} ...${props} />`;
}

function TodayOverview({ api, t, config, routeId, showToast })
{
	const [data, setData] = useState(null);
	const [error, setError] = useState(null);
	const [completing, setCompleting] = useState([]);
	const running = useRef(new Set());
	const [loader] = useState(() => createLoader(() => loadToday(api, config)));
	const adding = useAction(t);

	const reload = useCallback(async () =>
	{
		try
		{
			await loader.run(setData);
			setError(null);
		}
		catch (reason)
		{
			setError(reason);
		}
	}, []);

	useEffect(() =>
	{
		reload();

		const onVisible = () => document.visibilityState === 'visible' && reload();
		document.addEventListener('visibilitychange', onVisible);
		return () => document.removeEventListener('visibilitychange', onVisible);
	}, []);

	const { onSelect, close, onBooked } = useProductSheet({ area: 'today', keepOpen: false, api, reload, showToast });

	const header = html`
		<header class="page-header">
			<h1>${t('today.title')}</h1>
			<p class="today-date">${new Intl.DateTimeFormat(toLocaleTag(config.locale), { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}</p>
		</header>
		${config.featureFlags.GROCY_FEATURE_FLAG_STOCK && html`
			<a class="button scan-button" href="#/today/scan">
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M8 8v8M12 8v8M16 8v8" /></svg>
				${t('scan.open')}
			</a>`}`;
	const errorBox = error && html`
		<div class="notice notice-error" role="alert">
			<p>${errorText(error, t)}</p>
			<button class="button" type="button" onClick=${reload}>${t('error.retry')}</button>
		</div>`;

	if (!data)
	{
		return html`${header}${errorBox ?? html`<p class="notice" role="status">${t('today.loading')}</p>`}`;
	}

	const complete = async todo =>
	{
		if (running.current.has(todo.key))
		{
			return;
		}

		running.current.add(todo.key);
		setCompleting([...running.current]);
		loader.changed();
		try
		{
			const executionId = await completeTodo(api, todo, new Date());
			loader.changed();
			showToast({
				text: t('toast.completed', { name: todo.title }),
				undo: async () => { await reopenTodo(api, todo, executionId); await reload(); },
				undoneText: todo.consumes ? t('toast.undoneNotStock') : undefined
			});
			await reload();
		}
		catch (reason)
		{
			showToast({ text: errorText(reason, t), isError: true });
		}
		finally
		{
			running.current.delete(todo.key);
			setCompleting([...running.current]);
		}
	};

	const addMissing = () => adding.run(async () =>
	{
		await api.post('/stock/shoppinglist/add-missing-products', { list_id: currentListId() });
		showToast({ text: t('toast.missingAdded') });
		await reload();
	});

	const food = data.items.filter(item => ['expired', 'overdue', 'soon'].includes(item.status));
	const missing = splitMissing(data.items, data.shoppingList);
	const hasMissing = missing.open.length + missing.listed.length > 0;
	const selected = data.items.find(item => String(item.id) === routeId);

	return html`
		${header}
		${errorBox}
		${food.length === 0 && data.todos.length === 0 && !hasMissing && html`<p class="notice" role="status">${t('today.nothing')}</p>`}
		<div class="today">
			${food.length > 0 && html`
				<section class="today-food">
					<h2 class="group-title">${t('today.food')}</h2>
					<ul class="stock-list">
						${food.slice(0, MAX_FOOD).map(item => html`<${StockRow} key=${item.id} item=${item} area="today" t=${t} config=${config} onSelect=${onSelect} />`)}
					</ul>
					${food.length > MAX_FOOD && html`<a class="button button-quiet button-link" href="#/stock/due">${t('today.allFood', { count: food.length })}</a>`}
				</section>`}
			<div>
				${data.todos.length > 0 && html`
					<section>
						<h2 class="group-title">${t('today.todos')}</h2>
						<ul class="shopping-list">
							${data.todos.map(todo => html`<${TodoRow} key=${todo.key} todo=${todo} checked=${completing.includes(todo.key)} t=${t} onComplete=${complete} />`)}
						</ul>
					</section>`}
				${hasMissing && html`
					<section>
						<h2 class="group-title">${t('today.missing')}</h2>
						<div class="missing">
							${missing.open.length > 0 && html`<ul>
								${missing.open.map(item => html`<li key=${item.id}><span>${item.name}</span><span>${formatAmount(item.missingAmount, config.locale)} ${unitName(item.unit, item.missingAmount)}</span></li>`)}
							</ul>`}
							${missing.listed.length > 0 && html`<p class="hint">${t('today.listed', { names: missing.listed.map(item => item.name).join(', ') })}</p>`}
							${adding.error && html`<p class="notice notice-error" role="alert">${adding.error}</p>`}
							${missing.open.length > 0 && config.featureFlags.GROCY_FEATURE_FLAG_SHOPPINGLIST && html`
								<button class="button button-quiet" type="button" disabled=${adding.busy} onClick=${addMissing}>${t('today.addMissing')}</button>`}
						</div>
					</section>`}
			</div>
		</div>
		${selected && html`
			<${Sheet} title=${selected.name} closeLabel=${t('close')} onClose=${close}>
				<${ProductDetails} key=${selected.id} item=${selected} locations=${data.locations} api=${api} t=${t} config=${config} onBooked=${onBooked} />
			<//>`}`;
}
