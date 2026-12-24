import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';

process.env.DRY_RUN = 'false';
process.env.SHOPIFY_SHOP = 'test';
process.env.SHOPIFY_ACCESS_TOKEN = 'x';
const { isHeic, convertHeic } = await import('../src/heic.js');
const a = await import('../src/artUpload.js');

const fixture = (name) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const heic = fixture('photo.heic'); // 128 x 96, left half red, right half blue
const jpgStart = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

test('knows a HEIC photo by its contents', () => {
  assert.ok(isHeic(heic));
  assert.ok(!isHeic(jpgStart));
  assert.ok(!isHeic(Buffer.from('\0\0\0\x1cftypavif\0\0\0\0avifmif1miaf', 'latin1')));
  assert.ok(!isHeic(Buffer.alloc(4)));
});

test('HEIC becomes a JPG with the same picture and color profile', async () => {
  const out = await convertHeic(heic);
  assert.equal(out.ext, 'jpg');
  const meta = await sharp(out.buf).metadata();
  assert.deepEqual([meta.format, meta.width, meta.height], ['jpeg', 128, 96]);
  assert.ok(meta.icc?.length > 128);
  const { data, info } = await sharp(out.buf).raw().toBuffer({ resolveWithObject: true });
  const px = (x, y) => [...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3)];
  const [lr, , lb] = px(20, 40);
  const [rr, , rb] = px(100, 40);
  assert.ok(lr > 180 && lb < 80, 'left is red');
  assert.ok(rb > 180 && rr < 80, 'right is blue');
});

test('see-through HEIC becomes a PNG and stays see-through', async () => {
  const out = await convertHeic(fixture('see-through.heic'));
  assert.equal(out.ext, 'png');
  const { data } = await sharp(out.buf).raw().toBuffer({ resolveWithObject: true });
  assert.equal(data[3], 255);
  assert.equal(data[63 * 4 + 3], 0);
});

test('uploads: HEIC is converted, mixed-up names are fixed, other files are untouched', async () => {
  const out = await a.readyArt({ buf: heic, filename: 'IMG_1234.HEIC' });
  assert.equal(out.filename, 'IMG_1234.jpg');
  assert.equal(a.checkArt(out.filename, out.buf).ext, 'jpg');
  assert.equal((await a.readyArt({ buf: heic, filename: 'photo.jpg' })).converted, true);
  assert.deepEqual(await a.readyArt({ buf: jpgStart, filename: 'IMG_1.heic' }), { buf: jpgStart, filename: 'IMG_1.jpg' });
  assert.deepEqual(await a.readyArt({ buf: jpgStart, filename: 'a.jpg' }), { buf: jpgStart, filename: 'a.jpg' });
});

test('uploads: broken or fake HEIC gets a clear message', async () => {
  await assert.rejects(a.readyArt({ buf: Buffer.from('not a photo at all'), filename: 'x.heic' }), (e) => e.userFacing && /iPhone photo/.test(e.message));
  await assert.rejects(a.readyArt({ buf: heic.subarray(0, 200), filename: 'x.heic' }), (e) => e.userFacing && /couldn't read/.test(e.message));
  await assert.rejects(a.readyArt({ buf: heic, filename: 'x.heic' }, async () => { throw Object.assign(new Error('big'), { tooBig: true }); }), /too many pixels/);
});

test('a HEIC upload is saved to Shopify as a JPG image', async () => {
  let staged;
  const gql = async (q, v) => {
    if (q.includes('stagedUploadsCreate')) {
      staged = v.input[0];
      return { stagedUploadsCreate: { stagedTargets: [{ url: 'https://up', resourceUrl: 'https://res', parameters: [] }], userErrors: [] } };
    }
    if (q.includes('fileCreate')) return { fileCreate: { files: [{ id: 'g' }], userErrors: [] } };
    return { node: { fileStatus: 'READY', image: { url: 'https://cdn.shopify.com/s/files/1/x/files/a.jpg' } } };
  };
  const out = await a.saveCustomerArt({ buf: heic, filename: 'IMG_1.heic' }, { gql, fetchImpl: async () => ({ ok: true }), delayMs: 0 });
  assert.equal(staged.mimeType, 'image/jpeg');
  assert.equal(staged.resource, 'IMAGE');
  assert.match(staged.filename, /-img-1\.jpg$/);
  assert.equal(out.name, 'IMG_1.jpg');
  assert.equal(out.converted, true);
});
