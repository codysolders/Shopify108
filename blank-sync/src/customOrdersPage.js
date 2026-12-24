// HTML for the private Custom orders page: recent orders with the customer's art.
import { mockupOnLine } from './designer.js';
import { page, esc, small, adminOrder } from './layout.js';

const isImage = (url) => /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url);
const fileExt = (url) => (url.split('?')[0].match(/\.([a-z0-9]+)$/i) || [])[1]?.toUpperCase() || 'FILE';

const mockupLink = (url) =>
  url ? `<a class="f" href="${esc(url)}" target="_blank" rel="noopener"><img class="mock" src="${esc(url)}" alt="Mockup"><span>Mockup</span></a>` : '';

const CSS = `
.order .top-row{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center}.top-row b{font-size:18px}
.line{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-top:1px solid var(--line);margin-top:10px;flex-wrap:wrap}
.line .grow{flex:1;min-width:180px}
.art{display:flex;gap:10px;flex-wrap:wrap}
.art a.f{max-width:130px;overflow-wrap:anywhere;text-align:center;display:flex;flex-direction:column;align-items:center;gap:4px;text-decoration:none;font-size:14px}
.art img,.art .doc{width:110px;height:110px;object-fit:contain;border-radius:6px;background:repeating-conic-gradient(#ccc 0 25%,#fff 0 50%) 0 0/12px 12px}
.art .doc{display:flex;align-items:center;justify-content:center;background:var(--tile);color:var(--fg);font-weight:700}
.art img.mock{background:var(--tile);object-fit:cover}
.lost{background:var(--badbg);border-radius:6px;padding:8px;font-size:13px}
.note{font-size:15px;margin-top:4px;white-space:pre-wrap}
`;

/** Still needs printing or shipping. */
export const orderToDo = (o) => !o.cancelledAt && !/^(FULFILLED|RESTOCKED)$/.test(o.displayFulfillmentStatus || '');

const statusLabel = (o) => {
  if (o.cancelledAt) return 'Cancelled';
  if (o.displayFulfillmentStatus === 'FULFILLED') return 'Done';
  if (o.displayFulfillmentStatus === 'UNFULFILLED') return 'To print';
  const s = String(o.displayFulfillmentStatus || '').replace(/_/g, ' ').toLowerCase();
  return s && s[0].toUpperCase() + s.slice(1);
};

const day = (d) => new Date(d).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', year: 'numeric' });

/** `show` is 'todo' or 'all'. `key` is only set for people using the old single-page link. */
export function renderCustomOrdersPage({ orders, days, show = 'all', nav = false, key = '' }) {
  const todo = orders.filter(orderToDo);
  const shown = show === 'todo' ? todo : orders;
  const link = (s, d) => esc(`/custom-orders?show=${s}&days=${d}${key ? `&key=${encodeURIComponent(key)}` : ''}`);
  const cards = shown.map((o) => {
    const status = statusLabel(o);
    const lines = o.lines.map((li) => `
      <div class="line">
        <div class="grow"><b>${esc(li.title)}</b><div>${esc(li.variantTitle || '')}</div><div>Quantity: <b>${li.quantity}</b></div>
          ${(li.notes || []).map((n) => `<div class="note"><b>${esc(n.key)}:</b> ${esc(n.value)}</div>`).join('')}</div>
        <div class="art">
          ${mockupLink(mockupOnLine(li.customAttributes))}
          ${li.art.map((a) => `<a class="f" href="${esc(a.url)}" target="_blank" rel="noopener" download>
            ${isImage(a.url) ? `<img src="${esc(small(a.url, 300))}" alt="">` : `<span class="doc">${esc(fileExt(a.url))}</span>`}
            <span>Download${a.name ? `: ${esc(a.name.slice(0, 28))}` : ''}</span></a>`).join('')}
          ${li.lost.length ? `<div class="lost">The old upload button lost this file (${esc(li.lost.join(', '))}). Ask the customer to email it.</div>` : ''}
        </div>
      </div>`).join('');
    return `<div class="order card"><div class="top-row"><b><a href="${esc(adminOrder(o.id))}" target="_blank" rel="noopener">Order ${esc(o.name)}</a></b>
      <span class="v">${esc(day(o.createdAt))}</span>
      ${status ? `<span class="pill${orderToDo(o) ? ' warn' : ''}">${esc(status)}</span>` : ''}</div>${lines}</div>`;
  }).join('');
  const none = show === 'todo'
    ? '<p class="msg ok">Nothing to print. New custom orders show up here on their own.</p>'
    : '<p class="msg">No orders with uploaded art yet.</p>';
  return page({
    title: 'Custom orders',
    active: 'orders',
    nav,
    css: CSS,
    body: `<h1>Custom orders</h1>
<p class="lead">Orders where the customer sent their own art, newest first. Press a picture to download the art. When you mark an order fulfilled in Shopify, it leaves the to-do list.</p>
<div class="tabs"><a href="${link('todo', days)}"${show === 'todo' ? ' aria-current="true"' : ''}>To do (${todo.length})</a><a href="${link('all', days)}"${show === 'all' ? ' aria-current="true"' : ''}>All (${orders.length})</a></div>
${cards || none}
<p class="v">Showing the last ${days} days.${days < 365 ? ` <a href="${link(show, 365)}">Show the last year</a>` : ''}</p>`,
  });
}
