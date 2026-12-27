import { html, useEffect, useState } from '../vendor/preact-htm.js';
import { cookRecipe, loadBookings, undoCooking } from '../actions.js';
import { errorText } from '../i18n.js';
import { formatAmount } from '../model/format.js';
import { cookingSteps } from '../model/recipes.js';
import { Sheet, useAction } from '../ui.js';
import { AlternativeChoice } from './alternatives.js';
import { Check, SourceLink, amountText, ingredientAmount, servingsText } from './recipe.js';

// The screen stays on, because nobody wants to unlock a tablet with dough on their hands
function useWakeLock()
{
	useEffect(() =>
	{
		let lock = null;
		let left = false;

		const request = async () =>
		{
			if (document.visibilityState !== 'visible')
			{
				return;
			}
			try
			{
				lock = await navigator.wakeLock?.request('screen');
				if (left)
				{
					lock?.release();
				}
			}
			catch (error)
			{
				// Low battery or no secure address: cooking works without it
			}
		};

		request();
		document.addEventListener('visibilitychange', request);
		return () =>
		{
			left = true;
			document.removeEventListener('visibilitychange', request);
			lock?.release();
		};
	}, []);
}

// Browsers on tablets reload pages that were in the background
function useDone(recipeId)
{
	const key = `grocy.touch.cooking.${recipeId}`;
	const [done, setDone] = useState(() => JSON.parse(window.sessionStorage.getItem(key) ?? '[]'));

	const toggle = id =>
	{
		const next = done.includes(id) ? done.filter(other => other !== id) : [...done, id];
		window.sessionStorage.setItem(key, JSON.stringify(next));
		setDone(next);
	};

	return { done, toggle, forget: () => window.sessionStorage.removeItem(key) };
}

function FinishSheet({ item, choose, products, units, api, t, config, onClose, onFinished, onBooked })
{
	const [bookings, setBookings] = useState(null);
	const [loadError, setLoadError] = useState(null);
	const { busy, error: bookError, run } = useAction(t);
	const error = bookError ?? loadError;
	const book = () => run(async () => onBooked(await cookRecipe(api, item, bookings)));
	const nameOf = id => products.find(product => product.id === id).name;
	const unitOf = id => units.find(unit => unit.id === products.find(product => product.id === id).qu_id_stock);

	const swaps = item.positions.filter(position => position.options);

	useEffect(() =>
	{
		let outdated = false;
		setBookings(null);
		setLoadError(null);
		loadBookings(api, item.positions, products)
			.then(found => !outdated && setBookings(found), reason => !outdated && setLoadError(errorText(reason, t)));
		return () => { outdated = true; };
	}, [swaps.map(position => position.product_id).join()]);

	return html`
		<${Sheet} title=${t('cook.question')} closeLabel=${t('close')} onClose=${onClose}>
			<div class="product-head"><h2>${t('cook.question')}</h2></div>
			${swaps.map(position => html`<${AlternativeChoice} key=${position.recipe_pos_id} options=${position.options} used=${position.product_id} label=${t('swap.use')} disabled=${busy} t=${t} onChoose=${id => choose(position.recipe_pos_id, id)} />`)}
			${!loadError && html`<p class="hint" role="status">${t(!bookings ? 'cook.checking' : busy ? 'cook.booking' : bookings.length > 0 ? 'cook.hint' : 'cook.nothing')}</p>`}
			${bookings?.length > 0 && html`
				<ul class="ingredients sheet-list">
					${bookings.map(({ productId, amount }) => html`<li key=${productId}><span class="stock-name">${nameOf(productId)}</span><span class="ingredient-amount">${amountText(amount, unitOf(productId), config.locale)}</span></li>`)}
				</ul>`}
			${item.productId && html`<p class="hint">${t('cook.produces')}</p>`}
			${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
			<div class="actions">
				${(bookings?.length > 0 || bookings && item.productId) && html`<button class="button" type="button" disabled=${busy} onClick=${book}>${t('cook.book')}</button>`}
				<button class="button button-quiet" type="button" disabled=${busy} onClick=${onFinished}>${t('cook.skip')}</button>
			</div>
		<//>`;
}

export function CookView({ item, ingredients, amountsReady, description, choose, forgetChoices, products, units, api, t, config, showToast, reload, onLeave })
{
	const { done, toggle, forget } = useDone(item.id);
	const [finishing, setFinishing] = useState(false);
	const steps = cookingSteps(description.blocks);
	const current = steps.findIndex((step, index) => step.type !== 'heading' && !done.includes('step-' + index));
	useWakeLock();

	const leave = () =>
	{
		forget();
		onLeave();
	};
	const onBooked = async booked =>
	{
		leave();
		forgetChoices();
		showToast({
			text: t('toast.cooked', { name: item.name }),
			undo: (booked.transactions.length > 0 || booked.produced) && (async () => { await undoCooking(api, booked); await reload(); })
		});
		await reload();
	};

	return html`
		<header class="cook-header">
			<div>
				<h1>${item.name}</h1>
				<p>${formatAmount(item.servings, config.locale)} ${servingsText(item, item.servings, { products, units, t })}</p>
			</div>
			<a class="sheet-close cook-close" href=${'#/recipes/' + item.id} aria-label=${t('cook.leave')} onClick=${event => { event.preventDefault(); onLeave(); }}>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
			</a>
		</header>
		<div class="cook">
			<div class="cook-ingredients">
				<h2 class="group-title">${t('recipe.ingredients')}</h2>
				${item.servings !== item.baseServings && ingredients.some(group => group.items.some(({ note }) => /\d/.test(note ?? ''))) && html`
					<p class="hint notes-hint">${t('recipe.notesFor', { count: item.baseServings })}</p>`}
				${ingredients.map(group => html`
					<section key=${group.name}>
						${group.name && html`<h3 class="ingredient-group">${group.name}</h3>`}
						<ul class="shopping-list">
							${group.items.map(entry => html`
								<li key=${entry.key} class="shopping-item">
									<button class="shopping-row" type="button" role="checkbox" aria-checked=${String(done.includes(entry.key))} onClick=${() => toggle(entry.key)}>
										<${Check} checked=${done.includes(entry.key)} />
										<span class="shopping-text">
											<span class="stock-name">${entry.name}</span>
											${entry.note && html`<span class="cook-note">${entry.note}</span>`}
										</span>
										<span class="shopping-amount">${ingredientAmount(entry, amountsReady, config.locale)}</span>
									</button>
								</li>`)}
						</ul>
					</section>`)}
			</div>
			<div class="cook-steps">
				<h2 class="group-title">${t('cook.steps')}</h2>
				${steps.length === 0 && html`<p class="cook-empty">${t('recipe.noSteps')}</p>`}
				${steps.map((step, index) => step.type === 'heading'
					? html`<h3 key=${index} class="cook-heading">${step.text}</h3>`
					: html`
						<button key=${index} class=${'cook-step' + (index === current ? ' cook-step-current' : '')} type="button" role="checkbox" aria-checked=${String(done.includes('step-' + index))} onClick=${() => toggle('step-' + index)}>
							<${Check} checked=${done.includes('step-' + index)} />
							<span>${step.text}</span>
						</button>`)}
				${description.source && html`<${SourceLink} source=${description.source} t=${t} />`}
				<button class="button button-wide button-tall" type="button" onClick=${() => setFinishing(true)}>${t('cook.finish')}</button>
			</div>
		</div>
		${finishing && html`
			<${FinishSheet} item=${item} choose=${choose} products=${products} units=${units}
				api=${api} t=${t} config=${config} onClose=${() => setFinishing(false)} onFinished=${leave} onBooked=${onBooked} />`}`;
}
