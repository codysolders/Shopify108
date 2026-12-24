import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakeShopify } from './fixtures/fakeShopify.js';

process.env.DRY_RUN = 'false';
process.env.SHOPIFY_SHOP = 'test';
process.env.SHOPIFY_ACCESS_TOKEN = 'x';
process.env.SHOPIFY_CLIENT_SECRET = 'secret';
const { createServer } = await import('../src/server.js');
const { staffKey, isStaff, staffKeyOk } = await import('../src/home.js');
const { reorderKey, renderReorderEmail } = await import('../src/restock.js');
const { customOrdersKey } = await import('../src/artUpload.js');
const { config } = await import('../src/config.js');

const realFetch = globalThis.fetch;
const shop = fakeShopify();
let server;
let base;
before(async () => {
  globalThis.fetch = shop.fetch;
  server = createServer();
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  globalThis.fetch = realFetch;
  server.close();
});

const cookie = () => `blank_sync_staff=${staffKey()}`;
const get = (path, headers = {}) => realFetch(base + path, { headers });
const PAGES = ['/', '/custom-orders', '/reorder', '/blanks', '/add-blank', '/add-blank?do=colors', '/add-blank?do=tags', '/mockups', '/mockups?tag=union-3711'];

test('no page opens without a link, and the message says what to do', async () => {
  for (const p of [...PAGES, '/home?key=wrong', '/home/status']) {
    const r = await get(p, { cookie: 'blank_sync_staff=wrong' });
    assert.equal(r.status, 403, p);
    if (p !== '/home/status') assert.match(await r.text(), /You need the staff link/);
  }
  const post = await realFetch(`${base}/blanks`, { method: 'POST', body: new URLSearchParams({ id: 'gid://shopify/Product/1' }) });
  assert.equal(post.status, 403);
  assert.equal(shop.writes.length, 0);
});

test('the staff link signs the device in, and then every page opens with the menu', async () => {
  const r = await get(`/home?key=${staffKey()}`);
  assert.equal(r.status, 200);
  const set = r.headers.get('set-cookie');
  assert.match(set, /HttpOnly; SameSite=Lax; Secure/);
  for (const p of PAGES) {
    const res = await get(p, { cookie: set.split(';')[0] });
    assert.equal(res.status, 200, p);
    const html = await res.text();
    assert.match(html, /<nav aria-label="Blank Sync">/, p);
    for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(`return async () => {${js}}`);
  }
});

test('old single-page links still work, for that page only and without the menu', async () => {
  const r = await get(`/reorder?key=${reorderKey()}`);
  assert.equal(r.status, 200);
  assert.ok(!(await r.text()).includes('<nav'));
  assert.equal((await get(`/blanks?key=${reorderKey()}`)).status, 403);
  assert.equal((await get(`/home?key=${reorderKey()}`)).status, 403);
  const o = await (await get(`/custom-orders?key=${customOrdersKey()}`)).text();
  assert.match(o, new RegExp(`show=all&amp;days=120&amp;key=${customOrdersKey()}`), 'its tabs keep the key');
});

test('without a client secret nobody gets in', () => {
  const was = config.clientSecret;
  config.clientSecret = '';
  assert.equal(staffKeyOk(staffKey()), false);
  assert.equal(isStaff({ cookie: `blank_sync_staff=${staffKey()}` }), false);
  config.clientSecret = was;
});

test('home status counts low shirts, orders to print and designs to fix', async () => {
  const d = await (await get('/home/status', { cookie: cookie() })).json();
  assert.deepEqual(d, { low: 2, orders: 1, review: 1 });
});

test('custom orders open on the to-do list', async () => {
  const todo = await (await get('/custom-orders', { cookie: cookie() })).text();
  assert.ok(todo.includes('#1301') && !todo.includes('#1300'));
  assert.equal(todo.split('/mockup.jpg').length - 1, 2, 'the mockup shows once (link and picture), not again as art');
  const all = await (await get('/custom-orders?show=all', { cookie: cookie() })).text();
  assert.ok(all.includes('#1301') && all.includes('#1300'));
});

const save = (form) => realFetch(`${base}/blanks`, { method: 'POST', headers: { cookie: cookie() }, body: new URLSearchParams(form) }).then((r) => r.text());

test('blank settings are saved, and an emptied box clears the setting', async () => {
  shop.writes.length = 0;
  const html = await save({ id: 'gid://shopify/Product/1', supplier: 'SanMar', reorderUrl: '', reorderAt: '0', reorderQty: '12' });
  assert.match(html, /Saved settings for/);
  const [set, clear] = shop.writes.map((w) => w.variables.m);
  assert.deepEqual(set.map((m) => [m.key, m.value]), [['supplier', 'SanMar'], ['reorder_at', '0'], ['reorder_qty', '12']]);
  assert.deepEqual(clear.map((m) => m.key), ['reorder_url']);
});

test('bad settings and products that are not blanks are refused, keeping what was typed', async () => {
  shop.writes.length = 0;
  const html = await save({ id: 'gid://shopify/Product/1', supplier: 'My <b>', reorderAt: '-1', reorderQty: '' });
  assert.match(html, /Not saved/);
  assert.ok(html.includes('My &lt;b&gt;'));
  assert.match(await save({ id: 'gid://shopify/Product/999', reorderAt: '3' }), /no longer exists/);
  assert.equal(shop.writes.length, 0);
});

test('the morning email has no menu and no staff link', () => {
  const html = renderReorderEmail({ groups: [], notSet: [], lowCount: 0 });
  assert.ok(!html.includes('<nav') && !html.includes(staffKey()));
});
