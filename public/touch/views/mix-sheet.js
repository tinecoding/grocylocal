import { html, useState } from '../vendor/preact-htm.js';
import { cookRecipe, loadBookings, undoCooking } from '../actions.js';
import { editableAmount, formatAmount, parseAmount, unitName } from '../model/format.js';
import { missingProducts, scaleRecipe } from '../model/recipes.js';
import { AmountInput, Sheet, useAction } from '../ui.js';
import { amountText } from './recipe.js';

const HARD_TO_WEIGH = 0.5;

// Makes a missing ingredient from its own recipe, "needed" is the missing amount
export function MixSheet({ mix, needed, products, units, api, t, config, showToast, reload, onClose })
{
	const step = Math.max(1, Math.ceil(needed));
	const [text, setText] = useState(editableAmount(step, config.locale));
	const { busy, error, run } = useAction(t);
	const amount = parseAmount(text);
	const unitOf = id => units.find(unit => unit.id === products.find(product => product.id === id)?.qu_id_stock);
	const unit = unitOf(mix.productId);
	const scaled = scaleRecipe(mix, amount ?? step);
	const missing = new Set(missingProducts(scaled.positions).map(product => product.productId));

	const store = () => run(async () =>
	{
		const booked = await cookRecipe(api, scaled, await loadBookings(api, scaled.positions, products));
		onClose();
		showToast({
			text: t('toast.mixed', { amount: `${formatAmount(amount, config.locale)} ${unitName(unit, amount)}`, name: mix.name }),
			undo: async () => { await undoCooking(api, booked); await reload(); }
		});
		await reload();
	});

	return html`
		<${Sheet} title=${mix.name} closeLabel=${t('close')} onClose=${() => !busy && onClose()}>
			<div class="product-head"><h2>${mix.name}</h2></div>
			<${AmountInput} value=${text} onChange=${setText} step=${step} unit=${unitName(unit, amount)} t=${t} locale=${config.locale} />
			<ul class="ingredients sheet-list">
				${scaled.positions.map(position => html`
					<li key=${position.recipe_pos_id}>
						<span class="shopping-text">
							<span class="stock-name">${position.product_name}</span>
							${position.note && html`<span class="stock-location">${position.note}</span>`}
						</span>
						<span class="ingredient-amount">
							${amountText(position.recipe_amount, position.only_check_single_unit_in_stock === 1 ? units.find(({ id }) => id === position.qu_id) : unitOf(position.product_id), config.locale)}
							${missing.has(position.product_id) && html`<span class="due due-soon">${t('recipe.missing')}</span>`}
						</span>
					</li>`)}
			</ul>
			${scaled.positions.some(position => position.recipe_amount < HARD_TO_WEIGH) && html`<p class="hint">${t('mix.tiny')}</p>`}
			${missing.size > 0 && html`<p class="hint">${t('mix.missing')}</p>`}
			${busy && html`<p class="hint" role="status">${t('cook.booking')}</p>`}
			${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
			<div class="actions">
				<button class="button" type="button" disabled=${busy || amount === null} onClick=${store}>${t('mix.store')}</button>
				<a class="button button-quiet button-link" href=${'#/recipes/' + mix.id}>${t('mix.open')}</a>
			</div>
		<//>`;
}
