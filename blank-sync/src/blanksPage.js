// "Blank shirts" page: every blank with its counts, and its supplier and reorder settings to edit.
import { config } from './config.js';
import { graphql } from './shopify.js';
import { page, esc, adminProduct, small } from './layout.js';
import { fetchBlanksForRestock, computeReorder, NO_SUPPLIER } from './restock.js';
import { blankLists, parseReorderSettings } from './addBlank.js';

const SET = `mutation S($m: [MetafieldsSetInput!]!) { metafieldsSet(metafields: $m) { userErrors { message } } }`;
const CLEAR = `mutation C($m: [MetafieldIdentifierInput!]!) { metafieldsDelete(metafields: $m) { userErrors { message } } }`;

/** Every blank, including ones with no reorder settings yet, with its design tag. */
export async function loadBlanks(gql = graphql) {
  const { allBlanks } = await blankLists(gql);
  const tags = new Map(allBlanks.map((b) => [b.id, b.tag]));
  const blanks = await fetchBlanksForRestock(gql, new Set(tags.keys()));
  return blanks.map((b) => ({ ...b, tag: tags.get(b.id) || null })).sort((a, b) => a.title.localeCompare(b.title));
}

/** Saves one blank's settings. An emptied box clears that setting. Returns { errors } or { title }. */
export async function saveBlankSettings(form, gql = graphql) {
  const { errors, fields } = parseReorderSettings(form);
  if (errors.length) return { errors };
  // Only blanks can be changed here, whatever id the form sends.
  const blank = (await loadBlanks(gql)).find((b) => b.id === form.id);
  if (!blank) return { errors: ['That shirt no longer exists. Reload the page.'] };
  // Without these, only the word "inventory" in the name marks a product as a blank (see blankLists).
  const has = (key) => fields.find((f) => f.key === key).value !== null;
  if (!has('supplier') && !has('reorder_at') && !/inventory/i.test(blank.title)) {
    return { errors: ['Keep a supplier or a reorder number. Without one, the app stops treating this product as a blank shirt.'] };
  }
  if (config.dryRun) return { title: blank.title, dryRun: true };
  const owner = { ownerId: blank.id, namespace: 'custom' };
  const set = fields.filter((f) => f.value !== null).map((f) => ({ ...owner, key: f.key, type: f.type, value: String(f.value) }));
  const clear = fields.filter((f) => f.value === null).map((f) => ({ ...owner, key: f.key }));
  const problems = [];
  if (set.length) problems.push(...(await gql(SET, { m: set })).metafieldsSet.userErrors);
  if (clear.length) problems.push(...(await gql(CLEAR, { m: clear })).metafieldsDelete.userErrors);
  if (problems.length) return { errors: problems.map((e) => e.message) };
  return { title: blank.title };
}

const option = (v, re) => v.selectedOptions.find((o) => re.test(o.name))?.value;

/** Pure: counts as a table, one row per color and one column per size. */
export function countGrid(blank) {
  const colors = new Map();
  const sizes = [];
  for (const v of blank.variants) {
    const color = option(v, /^colou?r$/i) || v.title;
    const size = option(v, /^size$/i) || 'Count';
    if (!sizes.includes(size)) sizes.push(size);
    if (!colors.has(color)) colors.set(color, new Map());
    colors.get(color).set(size, { n: v.available, low: (v.reorderAt ?? blank.reorderAt) !== null && v.available <= (v.reorderAt ?? blank.reorderAt) });
  }
  return { sizes, rows: [...colors].map(([color, cells]) => ({ color, cells: sizes.map((s) => cells.get(s) || null) })) };
}

const CSS = `
.head{display:flex;gap:14px;align-items:center}.head img{width:64px;height:64px;object-fit:cover;border-radius:8px;background:var(--tile)}
.head h2{margin:0}.scroll{overflow-x:auto}
table{border-collapse:collapse;min-width:100%}th,td{padding:7px 10px;border-bottom:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums}
th:first-child{text-align:left;position:sticky;left:0;background:var(--bg)}thead th{font-size:13px;color:var(--muted)}tbody th{font-weight:400}
.low{color:var(--warn);font-weight:700}
`;

export function renderBlanksPage({ blanks, nav = true, result = null, form = {} }) {
  let banner = '';
  if (result?.errors) banner = `<div class="msg bad" role="alert"><b>Not saved.</b><ul>${result.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul></div>`;
  else if (result) banner = `<div class="msg ok" role="status">${result.dryRun ? 'Practice mode: nothing was changed for' : 'Saved settings for'} <b>${esc(result.title)}</b>.</div>`;

  const cards = blanks
    .map((b, i) => {
      const failed = result?.errors && form.id === b.id;
      const f = failed
        ? form
        : { supplier: b.supplier === NO_SUPPLIER ? '' : b.supplier, reorderUrl: b.reorderUrl, reorderAt: b.reorderAt, reorderQty: b.reorderQty };
      const total = b.variants.reduce((s, v) => s + Math.max(0, v.available), 0);
      const low = computeReorder([b]).lowCount;
      const own = b.variants.filter((v) => v.reorderAt !== null || v.reorderQty !== null).length;
      const grid = countGrid(b);
      const status = b.reorderAt === null ? '<span class="pill warn">No reorder number set</span>' : low ? `<span class="pill warn">${low} low</span>` : '<span class="pill">Stock OK</span>';
      return `<section class="card" id="b${i}">
<div class="head">${b.image ? `<img src="${esc(small(b.image, 160))}" alt="">` : ''}<div class="grow"><h2>${esc(b.title)}</h2><div class="row" style="margin:4px 0 0"><span>${total} shirts</span>${status}</div></div></div>
<div class="row"><a class="btn" href="${esc(adminProduct(b.id))}" target="_blank" rel="noopener">Change counts in Shopify</a></div>
<details><summary>See counts by color and size</summary><div class="scroll"><table><thead><tr><th>Color</th>${grid.sizes.map((s) => `<th>${esc(s)}</th>`).join('')}</tr></thead>
<tbody>${grid.rows.map((r) => `<tr><th scope="row">${esc(r.color)}</th>${r.cells.map((c) => (c ? `<td${c.low ? ' class="low"' : ''}>${c.n}</td>` : '<td>-</td>')).join('')}</tr>`).join('')}</tbody></table></div>
<p class="v">Red numbers are low.</p></details>
<details${failed ? ' open' : ''}><summary>Supplier and reorder settings</summary>
<form method="post" action="/blanks">
<input type="hidden" name="id" value="${esc(b.id)}">
<label for="s${i}">Supplier</label><input type="text" id="s${i}" name="supplier" placeholder="Ninja Blanks" value="${esc(f.supplier)}">
<label for="u${i}">Link to the supplier's page</label><input type="url" id="u${i}" name="reorderUrl" placeholder="https://..." value="${esc(f.reorderUrl)}">
<div class="two">
<div><label for="a${i}">Reorder when down to</label><input type="number" min="0" id="a${i}" name="reorderAt" placeholder="5" value="${esc(f.reorderAt)}"></div>
<div><label for="q${i}">How many to order</label><input type="number" min="1" id="q${i}" name="reorderQty" placeholder="12" value="${esc(f.reorderQty)}"></div>
</div>
<p class="v">These numbers are for each color and size. If "Reorder when down to" is empty, this shirt never goes on the reorder list.${own ? ` ${own} color/size${own === 1 ? ' has its' : 's have their'} own numbers set in Shopify, which win over these.` : ''}</p>
<button>Save settings</button>
</form></details>
${b.tag ? `<p class="v">Tag that links a design to this shirt: <code class="tag">${esc(b.tag)}</code></p>` : ''}
</section>`;
    })
    .join('');
  return page({
    title: 'Blank shirts',
    active: 'blanks',
    nav,
    css: CSS,
    body: `<h1>Blank shirts</h1>
<p class="lead">Every plain shirt we stock. Counts change here first, and every design follows.</p>
${banner}
${cards || '<p>No blank shirts yet.</p>'}
<div class="row"><a class="btn sec" href="/add-blank">Add a shirt style</a><a class="btn sec" href="/add-blank?do=colors">Add colors</a></div>`,
  });
}
