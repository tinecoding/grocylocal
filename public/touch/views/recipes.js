import { html, useCallback, useEffect, useLayoutEffect, useRef, useState } from '../vendor/preact-htm.js';
import { errorText } from '../i18n.js';
import { createLoader } from '../loader.js';
import { loadConversions } from '../model/conversions.js';
import { buildIngredients, buildRecipes, filterRecipes, findMixes, readDescription } from '../model/recipes.js';
import { CookView } from './cook.js';
import { RecipePage, RecipePicture, recipeStatusText } from './recipe.js';

async function loadRecipes(api)
{
	const [recipes, positions, products, units] = await Promise.all([
		api.get('/objects/recipes'),
		api.get('/objects/recipes_pos_resolved'),
		api.get('/objects/products'),
		api.get('/objects/quantity_units')
	]);

	return { recipes, positions, products, units, items: buildRecipes({ recipes, positions }) };
}

const groups = [
	['recipes.groupReady', 'ready'],
	['recipes.groupAlmost', 'almost'],
	['recipes.groupMissing', 'missing'],
	['recipes.groupUnknown', 'unknown']
];

function RecipeCard({ item, t, config, onSelect })
{
	return html`
		<li>
			<a class="recipe-card" href=${'#/recipes/' + item.id} onClick=${onSelect}>
				<${RecipePicture} item=${item} baseUrl=${config.classicBase} width=${800} />
				<span class="recipe-card-text">
					<span class="recipe-name">${item.name}</span>
					<span class=${'recipe-status recipe-status-' + item.status}>${recipeStatusText(item, t)}</span>
					${item.usesUp && html`<span class="due due-soon">${t('recipes.usesUp')}</span>`}
				</span>
			</a>
		</li>`;
}

export function RecipesView({ api, t, config, routeId, routeMode, showToast })
{
	const [data, setData] = useState(null);
	const [error, setError] = useState(null);
	const [conversions, setConversions] = useState({});
	const [search, setSearch] = useState('');
	const [filter, setFilter] = useState('all');
	const scrollPosition = useRef(0);
	const openedFromList = useRef(false);
	const openedFromRecipe = useRef(false);
	const [loader] = useState(() => createLoader(() => loadRecipes(api)));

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

	const selected = data?.items.find(item => String(item.id) === routeId);
	const selectedId = selected?.id;

	// The list keeps its place while a recipe is open
	useLayoutEffect(() => window.scrollTo(0, routeId ? 0 : scrollPosition.current), [routeId, routeMode]);

	useEffect(() =>
	{
		if (!selectedId || conversions[selectedId])
		{
			return;
		}

		// Conversions can take seconds, the recipe is readable without them
		const items = selected.positions.filter(position => position.only_check_single_unit_in_stock !== 1);
		const store = found => setConversions(known => ({ ...known, [selectedId]: found }));
		api.get('/objects/quantity_unit_conversions')
			.then(direct => loadConversions(api, { items, products: data.products, direct }))
			.then(store, () => store([]));
	}, [selectedId]);

	const errorBox = error && html`
		<div class="notice notice-error" role="alert">
			<p>${errorText(error, t)}</p>
			<button class="button" type="button" onClick=${reload}>${t('error.retry')}</button>
		</div>`;

	if (!data)
	{
		return html`
			<header class="page-header"><h1>${t('nav.recipes')}</h1></header>
			${errorBox ?? html`<p class="notice" role="status">${t('recipes.loading')}</p>`}`;
	}

	if (routeId)
	{
		if (!selected)
		{
			return html`${errorBox}<p class="notice">${t('recipe.gone')}</p><a class="button button-quiet button-link" href="#/recipes">${t('recipe.back')}</a>`;
		}

		const props = {
			item: selected,
			ingredients: buildIngredients({ ...data, recipeId: selectedId, conversions: conversions[selectedId] ?? [] }),
			amountsReady: Boolean(conversions[selectedId]),
			description: readDescription(new DOMParser().parseFromString(selected.description ?? '', 'text/html').body),
			mixes: findMixes(data.items, selected), products: data.products, units: data.units, api, t, config, showToast, reload, loader
		};
		const back = event =>
		{
			if (openedFromList.current)
			{
				event.preventDefault();
				openedFromList.current = false;
				window.history.back();
			}
		};
		const cook = () =>
		{
			openedFromRecipe.current = true;
			window.location.hash = `#/recipes/${selectedId}/cook`;
		};
		const leaveCooking = () =>
		{
			if (openedFromRecipe.current)
			{
				openedFromRecipe.current = false;
				window.history.back();
			}
			else
			{
				window.location.replace('#/recipes/' + selectedId);
			}
		};
		return html`${errorBox}${routeMode === 'cook'
			? html`<${CookView} key=${selectedId} ...${props} onLeave=${leaveCooking} />`
			: html`<${RecipePage} key=${selectedId} ...${props} onBack=${back} onCook=${cook} />`}`;
	}

	const visible = filterRecipes(data.items, { search, filter });
	const count = name => filterRecipes(data.items, { search, filter: name }).length;
	const onSelect = () =>
	{
		scrollPosition.current = window.scrollY;
		openedFromList.current = true;
	};

	return html`
		<header class="page-header"><h1>${t('nav.recipes')}</h1></header>
		${errorBox}
		<div class="toolbar">
			<input class="field" type="search" placeholder=${t('recipes.search')} aria-label=${t('recipes.search')} value=${search} onInput=${event => setSearch(event.target.value)} />
			<div class="chips" role="group" aria-label=${t('recipes.filter')}>
				${['all', 'ready', 'almost'].map(name => html`
					<button key=${name} class="chip" type="button" aria-pressed=${String(filter === name)} onClick=${() => setFilter(name)}>
						${t('recipes.' + name)}${name !== 'all' && html` <span class="chip-count">${count(name)}</span>`}
					</button>`)}
			</div>
		</div>
		${visible.length === 0 && html`<p class="notice" role="status">${t(data.items.length === 0 ? 'recipes.empty' : 'recipes.noMatch')}</p>`}
		${groups.map(([key, status]) =>
		{
			const items = visible.filter(item => item.status === status);
			return items.length > 0 && html`
				<section key=${key}>
					<h2 class="group-title">${t(key)}</h2>
					<ul class="recipe-list">
						${items.map(item => html`<${RecipeCard} key=${item.id} item=${item} t=${t} config=${config} onSelect=${onSelect} />`)}
					</ul>
				</section>`;
		})}`;
}
