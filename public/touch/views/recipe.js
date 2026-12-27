import { html, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { addMissingToList, setRecipePicture } from '../actions.js';
import { errorText } from '../i18n.js';
import { formatAmount, unitName } from '../model/format.js';
import { kitchenAmount } from '../model/recipes.js';
import { currentListId } from '../model/shopping.js';
import { AlternativeChoice, AlternativesSheet } from './alternatives.js';
import { MixSheet } from './mix-sheet.js';
import { Sheet, pictureUrl, useAction } from '../ui.js';

const PHOTO_SIZE = 1600;
const SAVE_DELAY = 500;

export function recipeStatusText(item, t)
{
	switch (item.status)
	{
		case 'ready': return t('recipes.allThere');
		case 'almost': return t('recipes.missingNames', { names: item.missingProducts.map(product => product.name).join(', ') });
		case 'missing': return t('recipes.missingCount', { count: item.missing });
		default: return t('recipes.noIngredients');
	}
}

// Grocy refuses to scale very large photos. A single original is fine, a whole list of them is not.
export function RecipePicture({ item, baseUrl, width, allowOriginal = false })
{
	const [failed, setFailed] = useState([]);
	const url = (allowOriginal ? [width, null] : [width])
		.map(size => item.picture && pictureUrl(baseUrl, item.picture, { folder: 'recipepictures', width: size }))
		.find(address => address && !failed.includes(address));

	return url && html`<img class="recipe-picture" src=${url} alt="" loading="lazy" referrerpolicy="no-referrer" onError=${() => setFailed([...failed, url])} />`;
}

export function amountText(amount, unit, locale)
{
	const rounded = kitchenAmount(amount);
	return `${formatAmount(rounded, locale)} ${unitName(unit, rounded)}`;
}

// What a recipe makes for the stock is counted in the unit of that product
export function servingsText(item, servings, { products, units, t })
{
	const product = products.find(entry => entry.id === item.productId);
	return product ? unitName(units.find(unit => unit.id === product.qu_id_stock), servings) : t(servings === 1 ? 'recipe.serving' : 'recipe.servings');
}

export const ingredientAmount = (item, amountsReady, locale) =>
	item.variable ? `${item.variable} ${unitName(item.unit)}` : amountsReady ? amountText(item.amount, item.unit, locale) : '…';

export function SourceLink({ source, t })
{
	return html`
		<a class="button button-quiet button-link" href=${source} target="_blank" rel="noopener noreferrer">
			${t('recipe.source', { host: new URL(source).hostname.replace(/^www\./, '') })}
		</a>`;
}

// Phone photos are far too large for the Pi
async function shrinkPhoto(file)
{
	const bitmap = await createImageBitmap(file);
	const scale = Math.min(1, PHOTO_SIZE / Math.max(bitmap.width, bitmap.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(bitmap.width * scale);
	canvas.height = Math.round(bitmap.height * scale);
	canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	bitmap.close();
	const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
	if (!blob)
	{
		throw new Error('photo');
	}
	return blob;
}

function PhotoButton({ item, api, t, reload, showToast })
{
	const input = useRef(null);
	const { busy, error, run } = useAction(t);

	const store = event =>
	{
		const [file] = event.target.files;
		event.target.value = '';
		if (!file)
		{
			return;
		}

		run(async () =>
		{
			const blob = await shrinkPhoto(file).catch(() => { throw new Error(t('recipe.photoFailed')); });
			await setRecipePicture(api, item.id, blob, `recipe-${item.id}-${Date.now()}.jpg`);
			showToast({ text: t('toast.photoSaved') });
			await reload();
		});
	};

	return html`
		<input ref=${input} type="file" accept="image/*" hidden onChange=${store} />
		<button class="button button-quiet button-wide" type="button" disabled=${busy} onClick=${() => input.current.click()}>
			${t(busy ? 'recipe.photoSaving' : item.picture ? 'recipe.changePhoto' : 'recipe.addPhoto')}
		</button>
		${error && html`<p class="notice notice-error" role="alert">${error}</p>`}`;
}

function MissingSheet({ missing, products, api, t, onClose, onAdded })
{
	const [skipped, setSkipped] = useState([]);
	const { busy, error, run } = useAction(t);
	const chosen = missing.filter(product => !skipped.includes(product.productId));
	const toggle = id => setSkipped(skipped.includes(id) ? skipped.filter(other => other !== id) : [...skipped, id]);

	const add = () => run(async () =>
	{
		await addMissingToList(api, chosen, products, currentListId());
		await onAdded(chosen.length);
	});

	return html`
		<${Sheet} title=${t('recipe.chooseMissing')} closeLabel=${t('close')} onClose=${onClose}>
			<div class="product-head"><h2>${t('recipe.chooseMissing')}</h2></div>
			<ul class="shopping-list sheet-list">
				${missing.map(product =>
				{
					const checked = chosen.includes(product);
					return html`
						<li key=${product.productId} class="shopping-item">
							<button class="shopping-row select-row" type="button" role="checkbox" aria-checked=${String(checked)} disabled=${busy} onClick=${() => toggle(product.productId)}>
								<${Check} checked=${checked} />
								<span class="shopping-text"><span class="stock-name">${product.name}</span></span>
							</button>
						</li>`;
				})}
			</ul>
			${error && html`<p class="notice notice-error" role="alert">${error}</p>`}
			<button class="button button-wide" type="button" disabled=${busy || chosen.length === 0} onClick=${add}>${t('recipe.addChosen')}</button>
		<//>`;
}

export function Check({ checked })
{
	return html`<svg class="check" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" />${checked && html`<path d="M7.5 12.5l3 3 6-6.5" />`}</svg>`;
}

export function RecipePage({ item, ingredients, amountsReady, description, mixes, originals, alternatives, choose, products, units, api, t, config, showToast, reload, loader, onBack, onCook })
{
	const [servings, setServings] = useState(item.servings);
	const [adding, setAdding] = useState(false);
	const [mixing, setMixing] = useState(null);
	const [swapping, setSwapping] = useState(false);
	const saving = servings !== item.servings;
	const batch = item.productId ? Math.max(1, item.baseServings) : 1;
	const canList = config.featureFlags.GROCY_FEATURE_FLAG_SHOPPINGLIST;
	const toOrder = item.missingProducts.filter(product => product.toOrder > 0);
	const { blocks, source } = description;

	// Grocy calculates with the stored number of servings
	useEffect(() =>
	{
		if (!saving)
		{
			return;
		}

		const timer = setTimeout(async () =>
		{
			try
			{
				loader.changed();
				await api.put(`/objects/recipes/${item.id}`, { desired_servings: servings });
				loader.changed();
				await reload();
			}
			catch (error)
			{
				showToast({ text: errorText(error, t), isError: true });
				setServings(item.servings);
			}
		}, SAVE_DELAY);
		return () => clearTimeout(timer);
	}, [servings]);

	const step = direction => setServings(Math.max(batch, Math.round(servings) + direction * batch));
	const onAdded = async count =>
	{
		setAdding(false);
		showToast({ text: count === 1 ? t('toast.listedOne') : t('toast.listedCount', { count }) });
		await reload();
	};

	return html`
		<a class="group-action" href="#/recipes" onClick=${onBack}>${t('recipe.back')}</a>
		<div class="recipe">
			<div class="recipe-side">
				<${RecipePicture} item=${item} baseUrl=${config.classicBase} width=${1200} allowOriginal />
				<h1>${item.name}</h1>
				<p class=${'recipe-status recipe-status-' + item.status}>${recipeStatusText(item, t)}</p>
				<div class="amount">
					<button class="amount-step" type="button" aria-label=${t('amount.less')} disabled=${servings <= batch} onClick=${() => step(-1)}>
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14" /></svg>
					</button>
					<p class="amount-value servings" role="status"><strong>${formatAmount(servings, config.locale)}</strong><span>${servingsText(item, servings, { products, units, t })}</span></p>
					<button class="amount-step" type="button" aria-label=${t('amount.more')} onClick=${() => step(1)}>
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14" /></svg>
					</button>
				</div>
				<button class="button button-wide button-tall" type="button" disabled=${saving} onClick=${onCook}>${t('recipe.cook')}</button>
				${canList && toOrder.length > 0 && html`<button class="button button-quiet button-wide" type="button" disabled=${saving} onClick=${() => setAdding(true)}>${t('recipe.addMissing')}</button>`}
				${canList && item.missing > 0 && toOrder.length === 0 && html`<p class="hint">${t('recipe.allListed')}</p>`}
			</div>
			<div>
				${ingredients.length > 0 && html`<h2 class="group-title">${t('recipe.ingredients')}</h2>`}
				${servings !== item.baseServings && ingredients.some(group => group.items.some(({ note }) => /\d/.test(note ?? ''))) && html`
					<p class="hint notes-hint">${t('recipe.notesFor', { count: item.baseServings })}</p>`}
				${ingredients.map(group => html`
					<section key=${group.name}>
						${group.name && html`<h3 class="ingredient-group">${group.name}</h3>`}
						<ul class=${'ingredients' + (saving ? ' ingredients-saving' : '')}>
							${group.items.map(entry => html`
								<li key=${entry.key}>
									<span class="shopping-text">
										<span class="stock-name">${entry.name}</span>
										${entry.note && html`<span class="stock-location">${entry.note}</span>`}
										${entry.options && html`<${AlternativeChoice} options=${entry.options} used=${entry.productId} label=${t('swap.use')} disabled=${saving} t=${t} onChoose=${id => choose(entry.positionId, id)} />`}
										${entry.missing && mixes.has(entry.productId) && html`<button class="button button-quiet mix-button" type="button" disabled=${saving} onClick=${() => setMixing(entry.productId)}>${t('mix.start')}</button>`}
									</span>
									<span class="ingredient-amount">
										${ingredientAmount(entry, amountsReady, config.locale)}
										${entry.missing && html`<span class="due due-soon">${t('recipe.missing')}</span>`}
									</span>
								</li>`)}
						</ul>
					</section>`)}
				<h2 class="group-title">${t('recipe.preparation')}</h2>
				${blocks.length === 0 && html`<p>${t('recipe.noSteps')}</p>`}
				<div class="recipe-text">
					${blocks.filter((block, index) => index > 0 || block.text !== t('recipe.preparation')).map((block, index) => block.type === 'heading' ? html`<h3 key=${index}>${block.text}</h3>` : html`<p key=${index} class=${'block-' + block.type}>${block.text}</p>`)}
				</div>
				${source && html`<${SourceLink} source=${source} t=${t} />`}
				<${PhotoButton} item=${item} api=${api} t=${t} reload=${reload} showToast=${showToast} />
				${originals.length > 0 && html`<button class="button button-quiet button-wide" type="button" onClick=${() => setSwapping(true)}>${t('swap.title')}</button>`}
				<a class="button button-quiet button-link" href=${`${config.classicBase}/recipe/${item.id}`}>${t('recipe.edit')}</a>
			</div>
		</div>
		${adding && html`<${MissingSheet} missing=${toOrder} products=${products} api=${api} t=${t} onClose=${() => setAdding(false)} onAdded=${onAdded} />`}
		${swapping && html`<${AlternativesSheet} positions=${originals} alternatives=${alternatives} products=${products} units=${units} api=${api} t=${t} config=${config} onSaved=${reload} onClose=${() => setSwapping(false)} />`}
		${mixing && mixes.has(mixing) && html`
			<${MixSheet} mix=${mixes.get(mixing)} needed=${item.missingProducts.find(product => product.productId === mixing)?.amount ?? 1} products=${products} units=${units}
				api=${api} t=${t} config=${config} showToast=${showToast} reload=${reload} onClose=${() => setMixing(null)} />`}`;
}
