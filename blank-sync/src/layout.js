// The look shared by every staff page: colors, buttons, the menu across the top, and plain error pages.
import { config } from './config.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const adminBase = () => `https://admin.shopify.com/store/${config.shop}`;
const tail = (id) => encodeURIComponent(String(id).split('/').pop());
export const adminProduct = (id) => `${adminBase()}/products/${tail(id)}`;
export const adminOrder = (id) => `${adminBase()}/orders/${tail(id)}`;
export const adminProducts = (query) => `${adminBase()}/products${query ? `?query=${encodeURIComponent(query)}` : ''}`;

/** A smaller copy of a Shopify picture. */
export const small = (url, w = 400) => (url && url.includes('cdn.shopify.com') ? `${url}${url.includes('?') ? '&' : '?'}width=${w}` : url || '');

/** Every staff page, in menu order. The home page describes them too. */
export const MENU = [
  { id: 'home', href: '/', label: 'Home' },
  { id: 'orders', href: '/custom-orders', label: 'Custom orders' },
  { id: 'reorder', href: '/reorder', label: 'Reorder list' },
  { id: 'blanks', href: '/blanks', label: 'Blank shirts' },
  { id: 'add', href: '/add-blank', label: 'Add shirts' },
  { id: 'mockups', href: '/mockups', label: 'Mockups' },
];

const STYLE = `
:root{color-scheme:light dark;--bg:#fff;--fg:#1a1a1a;--muted:#5f5f5f;--line:#d9d9d9;--accent:#0a6c4a;--on:#fff;--warn:#b42318;--okbg:#e8f5ef;--badbg:#fdecea;--tile:#f4f4f4}
@media (prefers-color-scheme:dark){:root{--bg:#141414;--fg:#eee;--muted:#a8a8a8;--line:#3a3a3a;--accent:#3fbf8f;--on:#0b1f17;--warn:#ff7a6e;--okbg:#12291f;--badbg:#2e1513;--tile:#222}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:960px;margin:0 auto;padding:20px 16px 64px}
h1{font-size:26px;line-height:1.2;margin:4px 0 6px}h2{font-size:19px;margin:32px 0 8px}h3{font-size:16px;margin:18px 0 6px}
p{margin:8px 0}a{color:var(--accent)}.v{color:var(--muted);font-size:14px}.lead{color:var(--muted);margin:0 0 16px;max-width:62ch}
.top{border-bottom:1px solid var(--line)}
.top nav{max-width:960px;margin:0 auto;padding:0 8px;display:flex;overflow-x:auto}
.top a{padding:13px 10px;white-space:nowrap;color:var(--fg);text-decoration:none;border-bottom:3px solid transparent;font-size:15px}
.top a[aria-current]{border-color:var(--accent);font-weight:650}
button,.btn{min-height:44px;padding:10px 16px;border:1px solid var(--accent);border-radius:8px;background:var(--accent);color:var(--on);font:inherit;font-weight:600;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center}
button.sec,.btn.sec{background:transparent;color:var(--accent)}
button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
label{display:block;margin:16px 0 4px;font-weight:600}
input[type=text],input[type=url],input[type=number],textarea,select{width:100%;min-height:44px;padding:9px 11px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--fg);font:inherit}
textarea{min-height:92px}input[type=checkbox]{width:20px;height:20px;margin:0}input[type=file]{font:inherit;max-width:100%}
.check{display:flex;gap:10px;align-items:center;font-weight:400}
.two{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:10px 0}
.msg{padding:12px 14px;border-radius:8px;margin:14px 0;border:1px solid var(--line)}.ok{background:var(--okbg)}.bad{background:var(--badbg)}
.msg ul{margin:6px 0 0;padding-left:20px}
.card{border:1px solid var(--line);border-radius:10px;padding:14px;margin:12px 0}
.list{list-style:none;padding:0;margin:0}.list li{display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line)}
.list img{width:56px;height:56px;object-fit:cover;border-radius:6px;background:var(--tile)}.grow{flex:1;min-width:0}.list form{margin:0}
.tabs{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}
.tabs a{padding:9px 14px;min-height:44px;border:1px solid var(--line);border-radius:8px;color:var(--fg);text-decoration:none}
.tabs a[aria-current]{border-color:var(--accent);background:var(--okbg);font-weight:600}
.pill{font-size:13px;border:1px solid var(--line);border-radius:999px;padding:1px 9px;white-space:nowrap}
.pill.warn{color:var(--warn);border-color:var(--warn)}
summary{cursor:pointer;padding:8px 0}
code{font:14px ui-monospace,monospace}code.tag{padding:3px 8px;border:1px solid var(--line);border-radius:6px;white-space:nowrap;user-select:all}
@media (max-width:520px){.two{grid-template-columns:1fr}.top nav{display:grid;grid-template-columns:repeat(3,1fr);padding:0}.top a{padding:11px 4px;text-align:center}}
`;

/** A whole page. `nav` shows the menu, for people who came in with the staff link. */
export function page({ title, body, active = '', nav = false, css = '', script = '' }) {
  const menu = nav
    ? `<header class="top"><nav aria-label="Blank Sync">${MENU.map((m) => `<a href="${m.href}"${m.id === active ? ' aria-current="page"' : ''}>${esc(m.label)}</a>`).join('')}</nav></header>`
    : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Blank Sync</title><style>${STYLE}${css}</style></head>
<body>${menu}<main>${body}</main>${script ? `<script>${script}</script>` : ''}</body></html>`;
}

/** Shown when someone opens a page without a working link. */
export const renderNoAccess = () =>
  page({
    title: 'Staff link needed',
    body: `<h1>You need the staff link</h1>
<p>This page is for the shop's staff. Ask the owner for the Blank Sync staff link and open it once on this device. After that, this page will work here.</p>`,
  });

export const renderProblem = ({ nav, active, message }) =>
  page({
    title: 'Something went wrong',
    nav,
    active,
    body: `<h1>That didn't load</h1><p>Wait a minute and try again. If it keeps happening, send the owner this message:</p><div class="msg bad">${esc(message)}</div><p><a class="btn" href="">Try again</a></p>`,
  });
