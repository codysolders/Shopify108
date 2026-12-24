// Staff home page: one private link that leads to every page, with what needs doing today.
import crypto from 'node:crypto';
import { config } from './config.js';
import { graphql } from './shopify.js';
import { page, esc, adminProducts } from './layout.js';
import { fetchBlanksForRestock, computeReorder } from './restock.js';
import { ordersWithArt } from './artUpload.js';
import { orderToDo } from './customOrdersPage.js';
import { REVIEW_TAG } from './designSetup.js';
import { emailConfigured } from './email.js';

const COOKIE = 'blank_sync_staff';
const COOKIE_DAYS = 180;

/** The secret part of the staff link. It opens every page, so it is separate from the single-page keys. */
export function staffKey(secret = config.clientSecret) {
  return crypto.createHmac('sha256', secret || 'unset').update('staff-home').digest('hex').slice(0, 32);
}

export const staffLink = () => `${config.appUrl}/home?key=${staffKey()}`;

export function sameKey(given, expected) {
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Without a client secret the key would be guessable, so nobody gets in. */
export const staffKeyOk = (given) => Boolean(config.clientSecret) && sameKey(given, staffKey());

/** Has this browser opened the staff link before? */
export function isStaff(headers) {
  const m = String(headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`));
  return Boolean(m) && staffKeyOk(m[1]);
}

// SameSite=Lax: another website can't submit our forms as a signed-in employee.
export const staffCookie = () =>
  `${COOKIE}=${staffKey()}; Path=/; Max-Age=${COOKIE_DAYS * 86400}; HttpOnly; SameSite=Lax${config.appUrl.startsWith('https:') ? '; Secure' : ''}`;

const REVIEW = `query R($q: String!) { productsCount(query: $q) { count } }`;

let cached = null; // { at, value }

/** The numbers on the home page. A number that can't be read comes back as null. Kept for a minute. */
export async function homeStatus({ gql = graphql, now = Date.now(), log = console.error } = {}) {
  if (cached && now - cached.at < 60_000) return cached.value;
  const get = (name, p) => p.catch((e) => (log(`home status: ${name}:`, e.message), null));
  const [low, orders, review] = await Promise.all([
    get('reorder', fetchBlanksForRestock(gql).then((b) => computeReorder(b).lowCount)),
    get('orders', ordersWithArt({ gql }).then((o) => o.filter(orderToDo).length)),
    get('review', gql(REVIEW, { q: `tag:${REVIEW_TAG}` }).then((d) => d.productsCount.count)),
  ]);
  const value = { low, orders, review };
  if (Object.values(value).every((v) => v !== null)) cached = { at: now, value };
  return value;
}

const CSS = `
.jobs{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px;margin:10px 0 0}
.job{display:block;border:1px solid var(--line);border-radius:10px;padding:14px 16px;color:var(--fg);text-decoration:none}
.job:hover{border-color:var(--accent)}
.job b{display:block;font-size:17px;color:var(--accent)}
.job .st{display:block;margin-top:8px;font-weight:600;font-size:15px}
.st.todo{color:var(--warn)}
.how details{border-bottom:1px solid var(--line)}.how summary{padding:12px 0;font-weight:600}.how ol{margin:0 0 14px;padding-left:22px}
.set{display:grid;grid-template-columns:auto 1fr;gap:8px 20px;margin:0}.set dt{color:var(--muted)}.set dd{margin:0;overflow-wrap:anywhere}
`;

const job = (href, name, text, status = '') =>
  `<a class="job" href="${esc(href)}"${/^https/.test(href) ? ' target="_blank" rel="noopener"' : ''}><b>${name}</b>${text}${status ? `<span class="st" data-status="${status}"></span>` : ''}</a>`;

const how = (q, steps) => `<details><summary>${q}</summary><ol>${steps.map((s) => `<li>${s}</li>`).join('')}</ol></details>`;

export function renderHome() {
  const body = `
<h1>Blank Sync</h1>
<p class="lead">A "blank" is a plain shirt before printing. This app counts our blanks and keeps every design in the store on the same numbers.</p>
${config.dryRun ? '<div class="msg bad"><b>Practice mode is on.</b> The app is not changing any stock. Tell the owner.</div>' : ''}
<h2>Today</h2>
<div class="jobs">
${job('/custom-orders', 'Custom orders', 'See what to print and download the customer\'s art.', 'orders')}
${job('/reorder', 'Reorder list', 'See which shirts are low and order more.', 'low')}
${job(adminProducts(`tag:${REVIEW_TAG}`), 'Designs to fix', 'Designs with a color or size that didn\'t match a blank. Opens Shopify.', 'review')}
</div>
<h2>Shirts and designs</h2>
<div class="jobs">
${job('/blanks', 'Blank shirts', 'See counts, and set the supplier and reorder numbers for each shirt.')}
${job('/add-blank', 'Add a shirt style', 'Start stocking a new shirt.')}
${job('/add-blank?do=colors', 'Add colors', 'Add new colors to a shirt we already stock.')}
${job('/mockups', 'Mockups', 'Put a design on a photo of every shirt color.')}
</div>
<h2>How do I...</h2>
<div class="how">
${how('Add shirts that just arrived?', [
    'Open <a href="/blanks">Blank shirts</a>, find the shirt and press <b>Change counts in Shopify</b>.',
    'Find the color and size. Add the new shirts to the number under <b>Available</b>. If it says 6 and 24 arrived, type 30.',
    'Press <b>Save</b>. Every design on that shirt updates within a minute.',
  ])}
${how('Fix a wrong count?', [
    'Count the shirts on the shelf.',
    'Open <a href="/blanks">Blank shirts</a> and press <b>Change counts in Shopify</b>.',
    'Type the number you counted and press <b>Save</b>. Always change the blank, never the design. A count typed on a design gets replaced.',
  ])}
${how('Add a new design to the store?', [
    'In Shopify, open <b>Products</b> and search for <b>TEMPLATE</b>. Open the one for the shirt you are printing on.',
    'Press <b>Duplicate</b> and give it the design\'s name.',
    'Change the <b>Design</b> value, remove colors you won\'t offer, then set the price and photos.',
    'Publish it. The stock numbers fill in by themselves. Leave the TEMPLATE product as a draft.',
  ])}
${how('Order more shirts?', [
    'Open the <a href="/reorder">Reorder list</a>.',
    'Press <b>Order</b> next to a shirt to open the supplier\'s page for that color and size.',
    'When the shirts arrive, add them to the count. The shirt then drops off the list.',
  ])}
${how('Print a custom order?', [
    'Open <a href="/custom-orders">Custom orders</a>.',
    'Press <b>Download</b> under the art. Check the mockup, print size and placement.',
    'Print it, then mark the order fulfilled in Shopify. It moves off the to-do list.',
  ])}
</div>
<h2>App settings</h2>
<dl class="set">
<dt>Stock updates</dt><dd>${config.dryRun ? 'Off (practice mode)' : 'On'}</dd>
<dt>Morning reorder email</dt><dd>${emailConfigured() ? `On, 7 AM, to ${esc(config.alertEmailTo.split(',').join(', '))}` : 'Off'}</dd>
<dt>Reorder numbers</dt><dd>Set for each shirt on <a href="/blanks">Blank shirts</a></dd>
</dl>
<h2>Set up another phone or computer</h2>
<p class="v">Open the staff link once on that device, then bookmark it. Anyone with the link can use every page here, so only share it with staff.</p>
<div class="row"><button type="button" class="sec" id="copy">Copy staff link</button><span class="v" id="copied" role="status"></span></div>
<input type="text" id="link" readonly hidden aria-label="Staff link" value="${esc(staffLink())}">`;
  const script = `
const words = {
  orders: (n) => n ? n + (n === 1 ? ' order' : ' orders') + ' to print' : 'Nothing to print',
  low: (n) => n ? n + (n === 1 ? ' color/size' : ' colors/sizes') + ' low' : 'Nothing is low',
  review: (n) => n ? n + (n === 1 ? ' design' : ' designs') + ' to fix' : 'Nothing to fix',
};
const spots = document.querySelectorAll('[data-status]');
spots.forEach((s) => { s.textContent = 'Checking...'; });
fetch('/home/status').then((r) => r.ok ? r.json() : {}).catch(() => ({})).then((d) => spots.forEach((s) => {
  const n = d[s.dataset.status];
  s.textContent = typeof n === 'number' ? words[s.dataset.status](n) : 'Open to check';
  s.classList.toggle('todo', n > 0);
}));
document.getElementById('copy').onclick = async () => {
  const link = document.getElementById('link'), say = document.getElementById('copied');
  try { await navigator.clipboard.writeText(link.value); say.textContent = 'Copied.'; }
  catch (e) { link.hidden = false; link.select(); say.textContent = 'Copy the link below.'; }
};`;
  return page({ title: 'Home', active: 'home', nav: true, body, css: CSS, script });
}
