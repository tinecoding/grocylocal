import { html, useEffect, useState } from '../vendor/preact-htm.js';
import { saveProduct } from '../actions.js';
import { errorText } from '../i18n.js';
import { editableAmount, parseAmount, unitName } from '../model/format.js';
import { buildForm, checkForm, diffForm, newForm, newProduct } from '../model/product-form.js';
import { useAction } from '../ui.js';

const dueModes = ['none', 'days', 'never'];

function Stepper({ label, value, onChange, unit, invalid, t, locale })
{
	const move = by => onChange(editableAmount(Math.max(0, (parseAmount(value) ?? 0) + by), locale));

	return html`
		<div class="form-row">
			<span>${label}</span>
			<div class="stepper">
				<button class="button button-quiet" type="button" aria-label=${`${label}: ${t('amount.less')}`} onClick=${() => move(-1)}>−</button>
				<input class="field" type="text" inputmode="decimal" autocomplete="off" placeholder="0" aria-label=${label} aria-invalid=${String(invalid)} value=${value} onInput=${event => onChange(event.target.value)} />
				<span>${unit}</span>
				<button class="button button-quiet" type="button" aria-label=${`${label}: ${t('amount.more')}`} onClick=${() => move(1)}>+</button>
			</div>
		</div>`;
}

const Select = ({ label, value, onChange, options, empty }) => html`
	<label class="form-row">
		<span>${label}</span>
		<select class="field" value=${value ?? ''} onChange=${event => onChange(event.target.value ? Number(event.target.value) : null)}>
			${(empty || !value) && html`<option value="">${empty}</option>`}
			${options.map(option => html`<option key=${option.id} value=${option.id}>${option.name}</option>`)}
		</select>
	</label>`;

function ConversionRow({ row, units, t, onChange, onRemove })
{
	const from = units.find(unit => unit.id === row.from);
	const to = units.find(unit => unit.id === row.to);
	const amount = parseAmount(row.text);
	const pick = side => html`
		<select class="field" aria-label=${t(side === 'from' ? 'form.fromUnit' : 'form.toUnit')} value=${row[side] ?? ''} onChange=${event => onChange({ ...row, [side]: Number(event.target.value) })}>
			<option value="" disabled>${t('ha.choose')}</option>
			${units.map(unit => html`<option key=${unit.id} value=${unit.id}>${unit.name}</option>`)}
		</select>`;

	return html`
		<li class="conversion">
			<span class="conversion-from">1 ${row.id || row.fixed ? from?.name : pick('from')} =</span>
			<input class="field" type="text" inputmode="decimal" autocomplete="off" aria-label=${t('form.factor', { from: from?.name ?? '', to: to?.name ?? '' })} aria-invalid=${String(amount === null)} value=${row.text} onInput=${event => onChange({ ...row, text: event.target.value })} />
			${row.id || row.fixed ? html`<span class="conversion-to">${unitName(to, amount ?? 2)}</span>` : pick('to')}
			<button class="conversion-remove" type="button" aria-label=${`${t('form.removeConversion')}: ${from?.name ?? ''}, ${to?.name ?? ''}`} onClick=${onRemove}>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
			</button>
			${amount === 1 && row.id && html`<p class="hint">${t('form.checkEqual')}</p>`}
		</li>`;
}

async function loadForm(api)
{
	const [groups, locations, units, direct] = await Promise.all([
		api.get('/objects/product_groups'),
		api.get('/objects/locations'),
		api.get('/objects/quantity_units'),
		api.get('/objects/quantity_unit_conversions')
	]);
	return { groups, locations, units, direct };
}

// Inactive entries are only offered while the product still uses them
const usable = (entries, ...used) => entries.filter(entry => entry.active !== 0 || used.includes(entry.id)).sort((a, b) => a.name.localeCompare(b.name, 'de'));

const createPlain = (api, fields) => api.post('/objects/products', fields).then(result => Number(result.created_object_id));

// Without "item" a new product is created. onDirty tells whether something would be lost ("saving" while it is stored).
// "head" replaces the title, "nameNotice" gets the name and may return something that has to be solved instead of saving.
export function ProductForm({ item, name: initialName = '', head: ownHead, submitLabel, nameNotice, create = createPlain, api, t, config, onDirty = () => {}, onSaved, onCancel })
{
	const [data, setData] = useState(null);
	const [form, setForm] = useState(null);
	const [initial, setInitial] = useState(null);
	const [loadError, setLoadError] = useState(null);
	// The list reloads in the background, the comparison needs the state from the beginning
	const [product] = useState(item?.product ?? null);
	const saving = useAction(t);
	const { locale } = config;

	const load = async () =>
	{
		setLoadError(null);
		try
		{
			const loaded = await loadForm(api);
			const values = product
				? buildForm(product, loaded.direct, locale)
				: { ...newForm({ settings: config.userSettings, groups: usable(loaded.groups), locations: usable(loaded.locations), units: usable(loaded.units), locale }), name: initialName };
			setData(loaded);
			setInitial(JSON.stringify(values));
			setForm(values);
		}
		catch (reason)
		{
			setLoadError(reason);
		}
	};

	useEffect(() =>
	{
		load();
	}, []);

	const dirty = form !== null && JSON.stringify(form) !== initial;
	useEffect(() =>
	{
		onDirty(dirty);
		if (!dirty)
		{
			return;
		}

		const warn = event => event.preventDefault();
		window.addEventListener('beforeunload', warn);
		return () => window.removeEventListener('beforeunload', warn);
	}, [dirty]);

	const title = product ? t('form.title', { name: product.name }) : t('scan.newTitle');
	const head = ownHead ?? html`<div class="product-head"><h2>${title}</h2></div>`;

	if (!form)
	{
		return html`${head}${loadError
			? html`<div class="notice notice-error" role="alert"><p>${errorText(loadError, t)}</p><button class="button" type="button" onClick=${load}>${t('error.retry')}</button></div>`
			: html`<p class="notice" role="status">${t('form.loading')}</p>`}`;
	}

	const { valid, missing, errors } = checkForm(product, data.direct, form);
	const set = changes => setForm(current => ({ ...current, ...changes }));
	const setRow = (index, row) => set({ conversions: form.conversions.map((other, position) => position === index ? row : other) });
	const units = usable(data.units, form.stockId, form.purchaseId, form.consumeId);
	const unit = id => data.units.find(entry => entry.id === id);
	const stockUnit = unit(form.stockId);
	const flags = config.featureFlags;
	const minStockParent = item?.parent?.product.cumulate_min_stock_amount_of_sub_products === 1 ? item.parent : null;

	const notice = nameNotice?.(form.name);

	const submit = event =>
	{
		event.preventDefault();
		saving.run(async () =>
		{
			const name = form.name.trim();
			let result;
			onDirty('saving');
			try
			{
				result = product
					? { name, undo: await saveProduct(api, { product, ...diffForm(product, data.direct, form, locale) }) }
					: { name, id: await create(api, newProduct(form)) };
			}
			catch (error)
			{
				onDirty(true);
				throw error;
			}
			await onSaved(result);
		});
	};

	return html`
		${head}
		<form class="form" onSubmit=${submit}>
			<label class="form-row">
				<span>${t('scan.name')}</span>
				<input class="field" type="text" autocomplete="off" aria-invalid=${String(errors.includes('name'))} value=${form.name} onInput=${event => set({ name: event.target.value })} />
			</label>
			${notice}
			${data.groups.length > 0 && html`<${Select} label=${t('scan.group')} value=${form.groupId} onChange=${groupId => set({ groupId })} options=${usable(data.groups, form.groupId)} empty=${t('scan.noGroup')} />`}
			${flags.GROCY_FEATURE_FLAG_STOCK_LOCATION_TRACKING && html`<${Select} label=${t('product.location')} value=${form.locationId} onChange=${locationId => set({ locationId })} options=${usable(data.locations, form.locationId)} />`}
			${flags.GROCY_FEATURE_FLAG_STOCK_BEST_BEFORE_DATE_TRACKING && html`
				<h3 class="group-title">${t('form.due')}</h3>
				<div class="chips" role="group" aria-label=${t('form.due')}>
					${dueModes.map(mode => html`<button key=${mode} class="chip" type="button" aria-pressed=${String(form.dueMode === mode)} onClick=${() => set({ dueMode: mode })}>${t('form.due.' + mode)}</button>`)}
				</div>
				${form.dueMode === 'none' && html`<p class="hint">${t('form.dueNoneHint')}</p>`}
				${form.dueMode === 'days' && html`<${Stepper} label=${t('form.dueDays')} value=${form.dueDays} onChange=${dueDays => set({ dueDays })} unit=${t('form.days')} invalid=${errors.includes('dueDays')} t=${t} locale=${locale} />`}
				${flags.GROCY_FEATURE_FLAG_STOCK_PRODUCT_OPENED_TRACKING && html`<${Stepper} label=${t('form.openDays')} value=${form.openDays} onChange=${openDays => set({ openDays })} unit=${t('form.days')} invalid=${errors.includes('openDays')} t=${t} locale=${locale} />`}`}
			<h3 class="group-title">${t('form.minStock')}</h3>
			${minStockParent
				? html`<p class="hint">${t('form.minStockParent', { name: minStockParent.name })}</p>`
				: html`<${Stepper} label=${t('form.minStockHint')} value=${form.minStock} onChange=${minStock => set({ minStock })} unit=${unitName(stockUnit, parseAmount(form.minStock) ?? 0)} invalid=${errors.includes('minStock')} t=${t} locale=${locale} />`}
			<h3 class="group-title">${t('form.units')}</h3>
			${product
				? html`
					<p class="hint">${t('form.stockUnit', { unit: stockUnit?.name ?? '' })}</p>
					<${Select} label=${t('form.purchaseUnit')} value=${form.purchaseId} onChange=${purchaseId => set({ purchaseId })} options=${units} />
					<${Select} label=${t('form.consumeUnit')} value=${form.consumeId} onChange=${consumeId => set({ consumeId })} options=${units} />
					<ul class="conversions">
						${form.conversions.map((row, index) => html`<${ConversionRow} key=${row.id ?? row.key} row=${row} units=${units} t=${t} onChange=${changed => setRow(index, changed)} onRemove=${() => set({ conversions: form.conversions.filter(other => other !== row) })} />`)}
					</ul>
					${missing.map(id => html`
						<div key=${id} class="notice notice-error" role="alert">
							<p>${t('form.missing', { from: stockUnit?.name ?? '', to: unit(id)?.name ?? '' })}</p>
							<button class="button" type="button" onClick=${() => set({ conversions: [...form.conversions, { key: Date.now(), fixed: true, from: form.stockId, to: id, text: '' }] })}>${t('form.enter')}</button>
						</div>`)}
					<button class="button button-quiet" type="button" onClick=${() => set({ conversions: [...form.conversions, { key: Date.now(), from: form.stockId, to: null, text: '' }] })}>${t('form.addConversion')}</button>`
				: html`
					<${Select} label=${t('scan.unit')} value=${form.stockId} onChange=${stockId => set({ stockId })} options=${units} />
					<p class="hint">${t('form.oneUnitHint')}</p>`}
			<div class="sheet-submit">
				${saving.error && html`<p class="notice notice-error" role="alert">${saving.error}</p>`}
				${saving.busy && html`<p class="hint" role="status">${t('form.saving')}</p>`}
				${dirty && errors.length > 0 && html`<p class="hint" role="status">${t('form.check', { fields: errors.map(name => t('form.field.' + name)).join(', ') })}</p>`}
				<div class="actions">
					<button class="button" type="submit" disabled=${saving.busy || !valid || notice || (product && !dirty)}>${submitLabel ?? t('ha.save')}</button>
					<button class="button button-quiet" type="button" disabled=${saving.busy} onClick=${onCancel}>${t('purchase.back')}</button>
				</div>
			</div>
		</form>`;
}
