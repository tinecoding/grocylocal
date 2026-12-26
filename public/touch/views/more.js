import { html } from '../vendor/preact-htm.js';

const links = [
	['more.shopping', '/shoppinglist', 'SHOPPINGLIST'],
	['more.recipes', '/recipes', 'RECIPES'],
	['more.mealplan', '/mealplan', 'RECIPES_MEALPLAN'],
	['more.tasks', '/tasks', 'TASKS'],
	['more.chores', '/choresoverview', 'CHORES'],
	['more.calendar', '/calendar', 'CALENDAR'],
	['more.products', '/products', 'STOCK'],
	['more.settings', '/usersettings', null],
	['more.classic', '/', null]
];

export function MoreView({ t, config })
{
	const visible = links.filter(([, , flag]) => flag === null || config.featureFlags['GROCY_FEATURE_FLAG_' + flag]);

	return html`
		<header class="page-header"><h1>${t('more.title')}</h1></header>
		<p class="page-intro">${t('more.intro')}</p>
		<ul class="link-list">
			${visible.map(([key, path]) => html`<li key=${key}><a href=${config.classicBase + path}>${t(key)}</a></li>`)}
		</ul>`;
}
