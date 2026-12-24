// A pretend Shopify for page tests: answers the read queries with a small made-up store, records writes.
const cdn = (f) => `https://cdn.shopify.com/s/files/1/${f}`;
const page = (nodes) => ({ pageInfo: { hasNextPage: false, endCursor: null }, nodes });
const mf = (v) => (v == null ? null : { value: String(v) });
const img = (f) => ({ preview: { image: { url: cdn(f) } } });

const COLORS = ['Black', 'White', 'Royal', 'Sport Grey', 'Heather Purple'];
const SIZES = ['S', 'M', 'L', 'XL', '2XL', '3XL'];

export const blanks = [
  { id: 'gid://shopify/Product/1', title: 'Gildan Soft Style Inventory G640', supplier: 'Ninja Blanks', reorderUrl: 'https://supplier.test/g640', reorderAt: 5, reorderQty: 24, image: 'royal.png' },
  { id: 'gid://shopify/Product/2', title: 'Gildan 64200 Tank Top Inventory', supplier: null, reorderUrl: null, reorderAt: null, reorderQty: null, image: 'black.png' },
];

const variants = (id) => COLORS.flatMap((c, i) => SIZES.map((s, j) => ({
  id: `${id}-${c}-${s}`, title: `${c} / ${s}`, sku: `${c.slice(0, 3).toUpperCase()}-${s}`,
  inventoryQuantity: id.endsWith('1') ? (i === 0 && j === 1 ? 2 : i === 2 && j === 3 ? 0 : 7 + ((i * 5 + j * 3) % 11)) : 3,
  selectedOptions: [{ name: 'Color', value: c }, { name: 'Size', value: s }],
  reorderUrl: null, reorderAt: null, reorderQty: null, media: { nodes: [img(`${c.toLowerCase().replace(/ /g, '-')}.png`)] },
})));

const order = (n, status, title, extra) => ({
  id: `gid://shopify/Order/${n}`, name: `#${n}`, createdAt: '2026-12-22T18:00:00Z', displayFulfillmentStatus: status, cancelledAt: null,
  lineItems: { nodes: [{ title, variantTitle: 'Black / L', quantity: 2, image: null, customAttributes: [
    { key: 'Artwork', value: cdn('art.png') }, { key: 'Artwork file', value: 'team-logo.png' }, ...extra] }] },
});
export const orders = [
  order(1301, 'UNFULFILLED', 'Custom T-Shirt with Your Art', [
    { key: 'Print size', value: '10.0 in wide x 8.3 in tall' }, { key: 'Placement', value: 'Centered, top of art 0.5 in below the top of the print area' },
    { key: 'Mockup', value: 'https://app.test/mockup.jpg?art=https%3A%2F%2Fcdn.shopify.com%2Fart.png' }]),
  order(1300, 'FULFILLED', 'Custom DTF Gang Sheet', [{ key: 'Copies', value: '4' }]),
];

export function fakeShopify() {
  const writes = [];
  const answer = (query, v) => {
    if (/^\s*mutation/.test(query)) {
      writes.push({ query, variables: v });
      return { metafieldsSet: { userErrors: [] }, metafieldsDelete: { userErrors: [] } };
    }
    if (query.includes('productsCount')) return { productsCount: { count: 1 } };
    if (query.includes('orders(')) return { orders: page(orders) };
    if (query.includes('variants(first: 100') && query.includes('BlankVariants')) return { product: { variants: page(variants(v.id)) } };
    if (query.includes('query T(')) {
      return { products: page([
        { id: 'gid://shopify/Product/9', title: 'Classic Tee', status: 'ACTIVE', tags: ['union-3711'], featuredMedia: img('black.png'),
          options: [{ name: 'Design', values: ['Design 1', 'Design 2'] }, { name: 'Color', values: COLORS }], art: null, made: null },
      ]) };
    }
    return { products: page(blanks.map((b) => ({
      id: b.id, title: b.title, status: 'UNLISTED', tags: ['blank'], featuredMedia: img(b.image), blank: null,
      supplier: mf(b.supplier), reorderUrl: mf(b.reorderUrl), reorderAt: mf(b.reorderAt), reorderQty: mf(b.reorderQty),
    }))) };
  };
  const fetch = async (url, opts) => {
    if (!String(url).includes('/graphql.json')) return new Response('', { status: 404 });
    const { query, variables } = JSON.parse(opts.body);
    return Response.json({ data: answer(query, variables) });
  };
  return { fetch, writes };
}
