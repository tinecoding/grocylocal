import { html, useState } from '../vendor/preact-htm.js';
import { addAlternative, removeAlternative } from '../actions.js';
import { formatAmount, parseAmount, unitName } from '../model/format.js';
import { AmountInput, Sheet, useAction } from '../ui.js';
import { AssignSheet } from './assign-sheet.js';

// Lets the cook decide between the products that are allowed for one ingredient
export function AlternativeChoice({ options, used, label, disabled, t, onChoose })
{
	return html`
		<span class="swap" role="group" aria-label=${label}>
			${options.map(({ productId, name, enough }) => html`
				<button key=${productId} class="swap-option" type="button" aria-pressed=${String(productId === used)} disabled=${disabled} onClick=${() => onChoose(productId)}>
					<span>${name}</span>
					<small>${t(enough ? 'swap.there' : 'recipe.missing')}</small>
				</button>`)}
		</span>`;
}

function AmountStep({ position, original, product, units, api, t, config, onSaved, onClose })
{
	const [text, setText] = useState('');
	const { busy, error, run } = useAction(t);
	const amount = parseAmount(text);
	const unitOf = id => units.find(unit => unit.id === id);
	const store = () => run(async () =>
	{
		await addAlternative(api, { recipePosId: position.recipe_pos_id, productId: product.id, factor: amount / position.recipe_amount });
		await onSaved();
	});
	const title = t('swap.howMuch', { name: product.name });

	return html`
		<${Sheet} title=${title} closeLabel=${t('close')} onClose=${onClose}>
			<div class="product-head"><h2>${title}</h2></div>
			<p class="hint">${t('swap.insteadOf', { amount: `${formatAmount(position.recipe_amount, config.locale)} ${unitName(unitOf(original.qu_id_stock), position.recipe_amount)}`, name: original.name })}</p>
			<${AmountInput} value=${text} onChange=${setText} step=${1} unit=${unitName(unitOf(product.qu_id_stock), amount)} t=${t} locale=${config.locale} />
			${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
			<button class="button button-wide" type="button" disabled=${busy || amount === null} onClick=${store}>${t('swap.save')}</button>
		<//>`;
}

// "positions" are the ones of the recipe itself, before anything was replaced
export function AlternativesSheet({ positions, alternatives, products, units, api, t, config, onSaved, onClose })
{
	const [position, setPosition] = useState(null);
	const [chosen, setChosen] = useState(null);
	const { busy, error, run } = useAction(t);
	const productOf = id => products.find(product => product.id === id);
	const back = () => { setChosen(null); setPosition(null); };
	const saved = async () => { back(); await onSaved(); };

	if (chosen)
	{
		return html`<${AmountStep} position=${position} original=${productOf(position.product_id)} product=${chosen} units=${units} api=${api} t=${t} config=${config} onSaved=${saved} onClose=${back} />`;
	}

	if (position)
	{
		const taken = [position.product_id, ...alternatives.filter(entry => entry.recipe_pos_id === position.recipe_pos_id).map(entry => entry.product_id)];
		const assign = async product =>
		{
			if (position.only_check_single_unit_in_stock !== 1 && product.qu_id_stock !== productOf(position.product_id).qu_id_stock)
			{
				setChosen(product);
				return;
			}
			await addAlternative(api, { recipePosId: position.recipe_pos_id, productId: product.id, factor: 1 });
			await saved();
		};
		return html`
			<${AssignSheet} t=${t} name="" title=${t('swap.pick', { name: position.product_name })} hint=${t('swap.pickHint')}
				products=${products.filter(product => !taken.includes(product.id))} onAssign=${assign} onClose=${back} />`;
	}

	return html`
		<${Sheet} title=${t('swap.title')} closeLabel=${t('close')} onClose=${onClose}>
			<div class="product-head"><h2>${t('swap.title')}</h2></div>
			<p class="hint">${t('swap.hint')}</p>
			${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
			<ul class="places">
				${positions.map(entry => html`
					<li key=${entry.recipe_pos_id} class="swap-entry">
						<span class="stock-name">${entry.product_name}</span>
						<button class="button button-quiet" type="button" disabled=${busy} aria-label=${t('swap.addFor', { name: entry.product_name })} onClick=${() => setPosition(entry)}>${t('swap.add')}</button>
						${alternatives.filter(other => other.recipe_pos_id === entry.recipe_pos_id && productOf(other.product_id)).map(other =>
						{
							const { name } = productOf(other.product_id);
							return html`
								<span key=${other.id} class="swap-other">${t('swap.or', { name })}</span>
								<button class="button button-quiet" type="button" disabled=${busy} aria-label=${t('swap.removeName', { name })} onClick=${() => run(async () => { await removeAlternative(api, other.id); await onSaved(); })}>${t('swap.remove')}</button>`;
						})}
					</li>`)}
			</ul>
		<//>`;
}
