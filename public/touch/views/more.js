import { html } from '../vendor/preact-htm.js';
import { HomeAssistantView } from './home-assistant.js';

const links = [
	['more.recipes', '/recipes', 'RECIPES'],
	['more.mealplan', '/mealplan', 'RECIPES_MEALPLAN'],
	['more.tasks', '/tasks', 'TASKS'],
	['more.chores', '/choresoverview', 'CHORES'],
	['more.calendar', '/calendar', 'CALENDAR'],
	['more.products', '/products', 'STOCK'],
	['more.settings', '/usersettings', null],
	['more.classic', '/', null]
];

export function MoreView({ api, t, config, routeId, showToast })
{
	if (routeId === 'home-assistant' && config.isAdmin)
	{
		return html`<${HomeAssistantView} api=${api} t=${t} config=${config} showToast=${showToast} />`;
	}

	const visible = links.filter(([, , flag]) => flag === null || config.featureFlags['GROCY_FEATURE_FLAG_' + flag]);

	const showProducts = config.featureFlags.GROCY_FEATURE_FLAG_STOCK;
	const showHomeAssistant = config.isAdmin && config.featureFlags.GROCY_FEATURE_FLAG_SHOPPINGLIST;

	return html`
		<header class="page-header"><h1>${t('more.title')}</h1></header>
		${(showProducts || showHomeAssistant) && html`
			<ul class="link-list">
				${showProducts && html`<li><a href="#/products"><span class="stock-name">${t('products.title')}</span><span class="link-hint">${t('products.hint')}</span></a></li>`}
				${showHomeAssistant && html`<li><a href="#/more/home-assistant"><span class="stock-name">${t('more.homeAssistant')}</span><span class="link-hint">${t('more.homeAssistantHint')}</span></a></li>`}
			</ul>`}
		<p class="page-intro more-intro">${t('more.intro')}</p>
		<ul class="link-list">
			${visible.map(([key, path]) => html`<li key=${key}><a href=${config.classicBase + path}>${t(key)}</a></li>`)}
		</ul>`;
}
