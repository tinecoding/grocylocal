import { html, useState } from '../vendor/preact-htm.js';
import { changeProducts } from '../actions.js';
import { Sheet, useAction } from '../ui.js';

const MAX_NAMES = 5;
const usable = entries => entries.filter(entry => entry.active !== 0).sort((a, b) => a.name.localeCompare(b.name, 'de'));

export function BulkEditSheet({ items, groups, locations, api, t, config, onChanged, onClose })
{
	const [groupId, setGroupId] = useState(null);
	const [locationId, setLocationId] = useState(null);
	const [progress, setProgress] = useState(null);
	const saving = useAction(t);
	const title = t(items.length === 1 ? 'bulk.titleOne' : 'bulk.title', { count: items.length });
	const names = items.slice(0, MAX_NAMES).map(item => item.name).join(', ');

	const save = () => saving.run(async () =>
	{
		const fields = { ...groupId && { product_group_id: groupId }, ...locationId && { location_id: locationId } };
		const result = await changeProducts(api, items.map(item => item.product), fields, (done, count) => setProgress({ done, count }));
		await onChanged(result);
	});

	const select = (label, value, onChange, options) => html`
		<label class="form-row">
			<span>${label}</span>
			<select class="field" value=${value ?? ''} disabled=${saving.busy} onChange=${event => onChange(event.target.value ? Number(event.target.value) : null)}>
				<option value="">${t('bulk.keep')}</option>
				${usable(options).map(option => html`<option key=${option.id} value=${option.id}>${option.name}</option>`)}
			</select>
		</label>`;

	return html`
		<${Sheet} title=${title} closeLabel=${t('close')} onClose=${() => !saving.busy && onClose()}>
			<div class="product-head"><h2>${title}</h2></div>
			<p class="hint">${items.length > MAX_NAMES ? t('bulk.andMore', { names, count: items.length - MAX_NAMES }) : names}</p>
			${select(t('scan.group'), groupId, setGroupId, groups)}
			${config.featureFlags.GROCY_FEATURE_FLAG_STOCK_LOCATION_TRACKING && select(t('product.location'), locationId, setLocationId, locations)}
			${locationId && html`<p class="hint">${t('bulk.locationHint')}</p>`}
			${saving.error && html`<p class="notice notice-error" role="alert">${saving.error}</p>`}
			${saving.busy && html`<p class="hint" role="status">${progress ? t('bulk.progress', progress) : t('form.saving')}</p>`}
			<div class="actions">
				<button class="button" type="button" disabled=${saving.busy || (!groupId && !locationId)} onClick=${save}>${t('ha.save')}</button>
				<button class="button button-quiet" type="button" disabled=${saving.busy} onClick=${onClose}>${t('purchase.back')}</button>
			</div>
		<//>`;
}
