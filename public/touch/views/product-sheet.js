import { html } from '../vendor/preact-htm.js';
import { formatAmount, unitName } from '../model/format.js';
import { dueText } from '../model/stock.js';
import { ProductImage } from '../ui.js';

export function ProductDetails({ item, t, config })
{
	const amount = value => `${formatAmount(value, config.locale)} ${unitName(item.unit, value)}`;
	const facts = [
		['product.amount', amount(item.amount)],
		['product.opened', item.amountOpened > 0 && amount(item.amountOpened)],
		['product.missing', item.missingAmount > 0 && amount(item.missingAmount)],
		['product.due', item.amount > 0 && dueText(item, t, config.locale)],
		['product.location', item.locations.map(location => location.name).join(', ')]
	].filter(([, value]) => value);
	const links = [
		['product.consume', `/consume?product=${item.id}`],
		['product.transfer', `/transfer?product=${item.id}`],
		['product.inventory', `/inventory?product=${item.id}`],
		['product.journal', `/stockjournal?product=${item.id}`],
		['product.edit', `/product/${item.id}`]
	];

	return html`
		<div class="product-head">
			<${ProductImage} item=${item} baseUrl=${config.classicBase} />
			<h2>${item.name}</h2>
		</div>
		<dl class="facts">
			${facts.map(([key, value]) => html`<div key=${key}><dt>${t(key)}</dt><dd>${value}</dd></div>`)}
		</dl>
		<h3>${t('product.classic')}</h3>
		<ul class="link-list">
			${links.map(([key, path]) => html`<li key=${key}><a href=${config.classicBase + path}>${t(key)}</a></li>`)}
		</ul>`;
}
