import { html, render, useEffect, useState } from './vendor/preact-htm.js';
import { createApi } from './api.js';
import { createT } from './i18n.js';
import { TodayView } from './views/today.js';
import { StockView } from './views/stock.js';
import { useToast } from './ui.js';
import { RecipesView } from './views/recipes.js';
import { ShoppingView } from './views/shopping.js';
import { MoreView } from './views/more.js';
import { ProductsView } from './views/products.js';
import { createUpdateCheck } from './update.js';

const config = window.GrocyApp;
const t = createT(config.locale);
const api = createApi({
	baseUrl: config.classicBase,
	fetch: window.fetch.bind(window),
	onUnauthorized: () => window.location.assign(config.classicBase + '/login')
});

const checkForUpdate = createUpdateCheck({
	url: config.classicBase + '/app',
	version: config.touchVersion,
	fetch: window.fetch.bind(window),
	now: Date.now
});

const icons = {
	today: html`<path d="M5 5h14v15H5zM5 10h14M9 3v4M15 3v4M9.5 14.5l2 2 3.5-3.5"/>`,
	stock: html`<path d="M4 4h16v16H4zM4 12h16M9 8h6M9 16h6"/>`,
	shopping: html`<path d="M3 4h2l2.5 11h10L20 7H6"/><circle cx="9" cy="19.5" r="1"/><circle cx="16" cy="19.5" r="1"/>`,
	recipes: html`<path d="M5 11h14v5a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM2 11h20M9 3.5v4M12 2.5v5M15 3.5v4"/>`,
	more: html`<path d="M4 7h16M4 12h16M4 17h16"/>`
};

const areas = [
	{ name: 'today', view: TodayView },
	{ name: 'stock', view: StockView, flag: 'GROCY_FEATURE_FLAG_STOCK' },
	{ name: 'shopping', view: ShoppingView, flag: 'GROCY_FEATURE_FLAG_SHOPPINGLIST' },
	{ name: 'recipes', view: RecipesView, flag: 'GROCY_FEATURE_FLAG_RECIPES' },
	{ name: 'more', view: MoreView },
	{ name: 'products', view: ProductsView, flag: 'GROCY_FEATURE_FLAG_STOCK', parent: 'more' }
].filter(area => !area.flag || config.featureFlags[area.flag]);

// "#/recipes/12/cook" => { name: "recipes", id: "12", mode: "cook" }
function parseRoute()
{
	const [name, id = null, mode = null] = window.location.hash.replace(/^#\/?/, '').split('/');
	return { name: areas.some(area => area.name === name) ? name : areas[0].name, id, mode };
}

function App()
{
	const [route, setRoute] = useState(parseRoute);
	const [toast, showToast] = useToast(t);
	const [outdated, setOutdated] = useState(false);

	useEffect(() =>
	{
		const check = async () =>
		{
			if (document.visibilityState === 'visible' && await checkForUpdate())
			{
				setOutdated(true);
			}
		};
		const update = () =>
		{
			setRoute(parseRoute());
			check();
		};
		window.addEventListener('hashchange', update);
		document.addEventListener('visibilitychange', check);
		return () =>
		{
			window.removeEventListener('hashchange', update);
			document.removeEventListener('visibilitychange', check);
		};
	}, []);

	const area = areas.find(entry => entry.name === route.name);
	const View = area.view;

	const cooking = route.name === 'recipes' && route.mode === 'cook';

	return html`
		${!cooking && html`<nav class="nav" aria-label=${t('nav.label')}>
			${areas.filter(area => !area.parent).map(({ name }) => html`
				<a key=${name} class="nav-link" href=${'#/' + name} aria-current=${name === (area.parent ?? area.name) ? 'page' : null}>
					<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>
					<span>${t('nav.' + name)}</span>
				</a>`)}
		</nav>`}
		<main class=${cooking ? 'main main-full' : 'main'}>
			${outdated && html`
				<div class="update" role="status">
					<span>${t('update.available')}</span>
					<button class="button" type="button" onClick=${() => window.location.reload()}>${t('update.reload')}</button>
				</div>`}
			<${View} key=${route.name} api=${api} t=${t} config=${config} routeId=${route.id} routeMode=${route.mode} showToast=${showToast} />
		</main>
		${toast}`;
}

render(html`<${App} />`, document.getElementById('app'));
