// "Add a blank" page: staff fill in one form and get a ready blank product (tracked, never oversold,
// with supplier and reorder fields) plus a design template to duplicate.
import crypto from 'node:crypto';
import { config } from './config.js';
import { graphql } from './shopify.js';
import { createTemplate, templateTitle, variantsWithPrice, bulkCreateVariants } from './templates.js';
import { normValue } from './matching.js';
import { getDefaultLocationId } from './inventory.js';
import { listProducts, suggestTag } from './designSetup.js';
import { supplierColors, plainProductLink } from './supplierLinks.js';
import { page, esc, adminProduct as admin } from './layout.js';

export const DEFAULT_SIZES = 'S, M, L, XL, 2XL, 3XL';

const PRODUCT_SET = `
mutation Make($input: ProductSetInput!) {
  productSet(input: $input, synchronous: true) {
    product { id title }
    userErrors { field message }
  }
}`;

export function addBlankKey(secret = config.clientSecret) {
  return crypto.createHmac('sha256', secret || 'unset').update('add-blank-page').digest('hex').slice(0, 24);
}

/** "Black, White\nRoyal" -> ["Black", "White", "Royal"], trimmed, no repeats (case-insensitive). */
export function splitList(text) {
  const seen = new Set();
  const out = [];
  for (const raw of String(text || '').split(/[,\n]/)) {
    const v = raw.trim().replace(/\s+/g, ' ');
    if (v && !seen.has(v.toLowerCase())) {
      seen.add(v.toLowerCase());
      out.push(v);
    }
  }
  return out;
}

const whole = (v) => (v === '' || v == null ? null : Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : NaN);
const money = (v) => (v === '' || v == null ? null : /^\d+(\.\d{1,2})?$/.test(String(v).trim()) ? String(v).trim() : NaN);

/**
 * Pure: check a blank's supplier and reorder settings, from the Add a blank form or the Blank shirts page.
 * Returns { errors, fields }; a field left empty has the value null.
 */
export function parseReorderSettings(form) {
  const errors = [];
  const reorderAt = whole(form.reorderAt);
  const reorderQty = whole(form.reorderQty);
  const link = String(form.reorderUrl || '').trim();
  if (Number.isNaN(reorderAt)) errors.push('"Reorder when down to" must be a whole number.');
  if (Number.isNaN(reorderQty) || reorderQty === 0) errors.push('"How many to order" must be a whole number, 1 or more.');
  if (link && !/^https?:\/\/\S+$/i.test(link)) errors.push('The supplier link must start with https://');
  return {
    errors,
    fields: [
      { key: 'supplier', type: 'single_line_text_field', value: String(form.supplier || '').trim() || null },
      { key: 'reorder_url', type: 'url', value: link || null },
      { key: 'reorder_at', type: 'number_integer', value: reorderAt },
      { key: 'reorder_qty', type: 'number_integer', value: reorderQty },
    ],
  };
}

/** Pure: check the form and build the productSet input. Returns { errors } or { input }. */
export function buildBlankInput(form) {
  const errors = [];
  const title = String(form.title || '').trim();
  const colors = splitList(form.colors);
  const sizes = splitList(form.sizes);
  const cost = money(form.cost);
  if (!title) errors.push('Give the blank a name, like "Gildan 64000 Inventory".');
  if (!colors.length) errors.push('List at least one color.');
  if (!sizes.length) errors.push('List at least one size.');
  if (colors.length * sizes.length > 2000) errors.push('That is more than 2,000 color/size combinations.');
  if (Number.isNaN(cost)) errors.push('Cost must be a price like 3.25.');
  const settings = parseReorderSettings(form);
  errors.push(...settings.errors);
  if (errors.length) return { errors };

  const metafields = settings.fields.filter((f) => f.value !== null).map((f) => ({ namespace: 'custom', key: f.key, type: f.type, value: String(f.value) }));

  const variants = [];
  for (const color of colors) {
    for (const size of sizes) {
      variants.push({
        optionValues: [{ optionName: 'Color', name: color }, { optionName: 'Size', name: size }],
        price: '0.00',
        inventoryPolicy: 'DENY',
        inventoryItem: { tracked: true, ...(cost ? { cost } : {}) },
      });
    }
  }
  return {
    input: {
      title,
      status: 'ACTIVE',
      vendor: String(form.brand || '').trim() || undefined,
      productType: 'Blank',
      tags: ['blank'],
      descriptionHtml: '<p>Blank Sync blank: holds the stock for every design printed on this shirt. Not for sale on its own.</p>',
      productOptions: [
        { name: 'Color', values: colors.map((name) => ({ name })) },
        { name: 'Size', values: sizes.map((name) => ({ name })) },
      ],
      variants,
      metafields,
    },
  };
}

export async function createBlank(form, gql = graphql) {
  const built = buildBlankInput(form);
  if (built.errors) return built;
  const existing = (await listProducts(gql)).find((p) => p.title.toLowerCase() === built.input.title.toLowerCase());
  if (existing) return { errors: [`A product named "${existing.title}" already exists.`] };
  if (config.dryRun) return { dryRun: true, title: built.input.title, variants: built.input.variants.length };
  const r = (await gql(PRODUCT_SET, { input: built.input })).productSet;
  if (r.userErrors.length) return { errors: r.userErrors.map((e) => e.message) };
  const out = { blank: r.product, variants: built.input.variants.length };
  const products = [...(await listProducts(gql)).filter((p) => p.id !== r.product.id), { id: r.product.id, title: r.product.title, isDesign: false, isBlank: true }];
  out.tag = suggestTag({ id: r.product.id, title: r.product.title }, products);
  if (form.template) out.template = await createTemplate(r.product.id, { gql });
  return out;
}

/** Colors (and sizes, when the supplier lists them) from a supplier's Shopify product link. */
export async function colorsFromLink(link, fetchImpl = fetch) {
  const colors = await supplierColors(plainProductLink(link), fetchImpl);
  return colors || [];
}

const BLANK_INFO = `
query B($id: ID!) { product(id: $id) { id title options { name values }
  reorderUrl: metafield(namespace: "custom", key: "reorder_url") { value } } }`;

/**
 * Pure: new variants for colors the blank doesn't have yet, one per size, copying the price of the
 * blank's first variant. Returns { variants, added, already }.
 */
export function newColorVariants(options, existingVariants, colors, locationId) {
  const colorOpt = options.find((o) => /^colou?r$/i.test(o.name));
  if (!colorOpt) throw new Error('This blank has no Color option.');
  const others = options.filter((o) => o !== colorOpt && o.name !== 'Title');
  const have = new Set(colorOpt.values.map(normValue));
  const added = [];
  const already = [];
  for (const c of colors) (have.has(normValue(c)) ? already : added).push(c);
  for (const c of added) have.add(normValue(c));
  let combos = [[]];
  for (const o of others) combos = combos.flatMap((x) => o.values.map((v) => [...x, { optionName: o.name, name: v }]));
  const price = existingVariants[0]?.price || '0.00';
  const variants = added.flatMap((color) =>
    combos.map((rest) => ({
      optionValues: [{ optionName: colorOpt.name, name: color }, ...rest],
      price,
      inventoryPolicy: 'DENY',
      inventoryItem: { tracked: true },
      inventoryQuantities: [{ locationId, availableQuantity: 0 }],
    })),
  );
  return { variants, added, already };
}

/** Adds colors (every size) to a blank. Its template follows automatically via the products webhook. */
export async function addColorsToBlank(blankId, colorsText, gql = graphql) {
  const colors = splitList(colorsText);
  if (!colors.length) return { errors: ['List at least one color.'] };
  const blank = (await gql(BLANK_INFO, { id: blankId })).product;
  if (!blank) return { errors: ['That blank no longer exists.'] };
  const existing = await variantsWithPrice(blank.id, gql);
  let plan;
  try {
    plan = newColorVariants(blank.options, existing, colors, await getDefaultLocationId(gql));
  } catch (e) {
    return { errors: [e.message] };
  }
  if (!plan.added.length) return { errors: [`${blank.title} already has ${plan.already.join(', ')}.`] };
  if (plan.variants.length + existing.length > 2048) return { errors: ['That would pass Shopify\'s 2,048 variant limit.'] };
  if (!config.dryRun) await bulkCreateVariants(blank.id, plan.variants, gql);
  return { colorsAdded: { blank, added: plan.added, already: plan.already, variants: plan.variants.length, dryRun: config.dryRun } };
}

/** Supplier colors this blank doesn't carry yet, from its saved Reorder link. */
export async function newSupplierColors(blankId, gql = graphql, fetchImpl = fetch) {
  const blank = (await gql(BLANK_INFO, { id: blankId })).product;
  const link = blank?.reorderUrl?.value;
  if (!link) return { colors: [], note: 'This blank has no supplier link saved.' };
  const colorOpt = blank.options.find((o) => /^colou?r$/i.test(o.name));
  const have = new Set((colorOpt?.values || []).map(normValue));
  const all = await colorsFromLink(link, fetchImpl);
  return { colors: all.filter((c) => !have.has(normValue(c))) };
}

/** Blanks that have no template yet, for the "make a template" buttons. */
export async function blankLists(gql = graphql) {
  const products = await listProducts(gql);
  const titles = new Set(products.map((p) => p.title));
  const all = products
    .filter((p) => (p.isBlank || /inventory/i.test(p.title)) && !p.isDesign && !p.title.startsWith('TEMPLATE'))
    .map((p) => ({ ...p, tag: suggestTag(p, products) }))
    .sort((a, b) => a.title.localeCompare(b.title));
  return { allBlanks: all, blanks: all.filter((p) => !titles.has(templateTitle(p.title))) };
}

/** One job at a time: `show` is 'new', 'colors' or 'tags'. */
export function renderAddBlankPage({ key = '', form = {}, result = null, blanks = [], allBlanks = [], show = 'new', nav = false }) {
  const f = { sizes: DEFAULT_SIZES, template: true, ...form };
  let banner = '';
  if (result?.errors) banner = `<div class="msg bad"><b>Nothing was created.</b><ul>${result.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
  else if (result?.dryRun) banner = `<div class="msg">Practice mode: would create ${esc(result.title)} with ${result.variants} colors/sizes.</div>`;
  else if (result?.blank) {
    banner = `<div class="msg ok"><b>Created <a href="${esc(admin(result.blank.id))}" target="_blank">${esc(result.blank.title)}</a></b> with ${result.variants} colors/sizes, all at 0. Count your shirts and enter the numbers in Shopify.${result.tag ? `<br>Tag for its designs: <code>${esc(result.tag)}</code>` : '<br>No word in its name is unique to it, so the blank: tag won\'t work. Rename it with its style number.'}`;
    if (result.template?.product?.id) banner += `<br>Design template: <a href="${esc(admin(result.template.product.id))}" target="_blank">${esc(result.template.product.title)}</a>. Duplicate it for each new design.`;
    banner += '</div>';
  } else if (result?.colorsAdded) {
    const c = result.colorsAdded;
    banner = `<div class="msg ok">${c.dryRun ? 'Practice mode: would add' : 'Added'} <b>${esc(c.added.join(', '))}</b> to <a href="${esc(admin(c.blank.id))}" target="_blank">${esc(c.blank.title)}</a> (${c.variants} new color/sizes, at 0). Its design template gets them in a minute. Enter the counts in Shopify.${c.already.length ? ` Already there: ${esc(c.already.join(', '))}.` : ''}</div>`;
  } else if (result?.templateOnly) {
    const t = result.templateOnly;
    banner = `<div class="msg ok">${t.existed ? 'Already there' : 'Created'}: <a href="${esc(admin(t.product.id))}" target="_blank">${esc(t.product.title)}</a></div>`;
  }
  const action = `?key=${encodeURIComponent(key)}`;
  const tabs = [['new', 'New shirt style'], ['colors', 'Add colors'], ['tags', 'Tags and templates']]
    .map(([id, label]) => `<a href="/add-blank${action}&do=${id}"${id === show ? ' aria-current="true"' : ''}>${label}</a>`)
    .join('');
  const newForm = `<p class="lead">Start stocking a new shirt. This makes the product in Shopify with every color and size, at 0. It does not show in the online store.</p>
<form method="post" action="/add-blank${action}">
<label for="title">Shirt name</label>
<input type="text" id="title" name="title" required placeholder="Gildan 64000 Inventory" value="${esc(f.title)}">
<div class="v">Include the style number, like 64000. It is how designs find this shirt.</div>
<div class="two">
<div><label for="brand">Brand</label><input type="text" id="brand" name="brand" placeholder="Gildan" value="${esc(f.brand)}"></div>
<div><label for="supplier">Supplier</label><input type="text" id="supplier" name="supplier" placeholder="Ninja Blanks" value="${esc(f.supplier)}"></div>
</div>
<label for="reorderUrl">Link to the supplier's page</label>
<input type="url" id="reorderUrl" name="reorderUrl" placeholder="https://..." value="${esc(f.reorderUrl)}">
<button type="button" class="sec" id="load" style="margin-top:8px">Get colors from this link</button> <span class="v" id="loadmsg"></span>
<label for="colors">Colors</label>
<textarea id="colors" name="colors" placeholder="Black, White, Royal, Sport Grey">${esc(f.colors)}</textarea>
<div class="v">Separate with commas or new lines. Use the same names your designs use.</div>
<label for="sizes">Sizes</label>
<input type="text" id="sizes" name="sizes" value="${esc(f.sizes)}">
<div class="two">
<div><label for="reorderAt">Reorder when down to</label><input type="number" min="0" id="reorderAt" name="reorderAt" placeholder="3" value="${esc(f.reorderAt)}"></div>
<div><label for="reorderQty">How many to order</label><input type="number" min="1" id="reorderQty" name="reorderQty" placeholder="12" value="${esc(f.reorderQty)}"></div>
</div>
<div class="v">These numbers are for each color and size. You can change them later.</div>
<label for="cost">Cost per shirt (optional)</label>
<input type="text" id="cost" name="cost" inputmode="decimal" placeholder="3.25" value="${esc(f.cost)}">
<label class="check"><input type="checkbox" name="template" value="1"${f.template ? ' checked' : ''}> Also make a template for new designs (recommended)</label>
<p><button type="submit">Add this shirt</button></p>
</form>`;
  const colorForm = allBlanks.length
    ? `<p class="lead">Add new colors to a shirt we already stock.</p>
<form method="post" action="/add-blank/colors${action}">
<label for="blankId">Which shirt?</label>
<select id="blankId" name="id">${allBlanks.map((b) => `<option value="${esc(b.id)}">${esc(b.title)}</option>`).join('')}</select>
<button type="button" class="sec" id="loadNew" style="margin-top:8px">Show colors we don't have yet</button> <span class="v" id="newmsg"></span>
<label for="newColors">New colors</label>
<textarea id="newColors" name="colors" placeholder="Maroon, Forest Green"></textarea>
<div class="v">Adds every size of each color, at 0, to the shirt and its template. Designs already in the store do not change.</div>
<p><button type="submit">Add colors</button></p>
</form>`
    : '<p>There are no blank shirts yet. Add a shirt style first.</p>';
  const tagList = `<p class="lead">To link a design to a shirt, add the shirt's tag to the design product in Shopify. Designs made from a template are linked already.</p>
<h2>Tag for each shirt</h2><ul class="list">${allBlanks
    .map((b) => `<li><span class="grow">${esc(b.title)}</span>${b.tag ? `<code class="tag">${esc(b.tag)}</code>` : '<span class="v">Add its style number to its name</span>'}</li>`)
    .join('')}</ul>
<h2>Shirts without a template</h2>
${blanks.length
    ? `<p class="v">A template is a ready-made draft you duplicate for each new design.</p><ul class="list">${blanks
        .map((b) => `<li><span class="grow">${esc(b.title)}</span><form method="post" action="/add-blank/template${action}"><input type="hidden" name="id" value="${esc(b.id)}"><button class="sec">Make template</button></form></li>`)
        .join('')}</ul>`
    : '<p class="v">Every shirt has one.</p>'}`;
  const body = `<h1>Add shirts</h1>
<div class="tabs">${tabs}</div>
${banner}
${show === 'colors' ? colorForm : show === 'tags' ? tagList : newForm}`;
  const script = `
document.getElementById('loadNew') && (document.getElementById('loadNew').onclick = async () => {
  const msg = document.getElementById('newmsg');
  msg.textContent = 'Looking...';
  try {
    const r = await fetch('/add-blank/supplier-colors${action}&id=' + encodeURIComponent(document.getElementById('blankId').value));
    const d = await r.json();
    if (d.note) { msg.textContent = d.note; return; }
    if (!d.colors.length) { msg.textContent = 'You already have every color the supplier lists.'; return; }
    document.getElementById('newColors').value = d.colors.join(', ');
    msg.textContent = d.colors.length + ' colors you do not have. Keep only the ones you want.';
  } catch (e) { msg.textContent = 'Could not read the supplier page.'; }
});
document.getElementById('load') && (document.getElementById('load').onclick = async () => {
  const link = document.getElementById('reorderUrl').value.trim();
  const msg = document.getElementById('loadmsg');
  if (!link) { msg.textContent = 'Paste the supplier link first.'; return; }
  msg.textContent = 'Looking...';
  try {
    const r = await fetch('/add-blank/colors${action}&url=' + encodeURIComponent(link));
    const d = await r.json();
    if (!d.colors || !d.colors.length) { msg.textContent = 'No colors found on that page. Type them in.'; return; }
    document.getElementById('colors').value = d.colors.join(', ');
    msg.textContent = d.colors.length + ' colors found. Remove any you do not stock.';
  } catch (e) { msg.textContent = 'Could not read that page. Type the colors in.'; }
});`;
  return page({ title: 'Add shirts', active: 'add', nav, body, script });
}
