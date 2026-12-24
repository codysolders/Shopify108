// Converts one HEIC picture (workerData) and posts back { data, ext } or { error }. See heic.js.
import { parentPort, workerData } from 'node:worker_threads';
import { createRequire } from 'node:module';
import sharp from 'sharp';

const MAX_PIXELS = 50e6; // the largest iPhone photo is 48 megapixels
const SHOPIFY_MAX_PIXELS = 25e6; // Shopify Files refuses bigger pictures

/** The color profile inside the file (iPhones use Display P3), so colors stay right. */
function colorProfile(file) {
  const at = file.indexOf('colrprof', 0, 'latin1');
  if (at < 4) return null;
  const icc = file.subarray(at + 8, at - 4 + file.readUInt32BE(at - 4));
  return icc.length > 128 && icc.length < 65000 && icc.toString('latin1', 36, 40) === 'acsp' ? icc : null;
}

/** Put a color profile into a JPG (an APP2 block right after the start marker). */
function tagJpeg(jpg, icc) {
  const head = Buffer.from('\xff\xe2\0\0ICC_PROFILE\0\x01\x01', 'latin1');
  head.writeUInt16BE(head.length - 2 + icc.length, 2);
  return Buffer.concat([jpg.subarray(0, 2), head, icc, jpg.subarray(2)]);
}

async function convert(file) {
  const libheif = createRequire(import.meta.url)('libheif-js/wasm-bundle');
  const images = new libheif.HeifDecoder().decode(file);
  const image = images.find((i) => i.is_primary()) || images[0];
  if (!image) throw new Error('No picture found in the HEIC file');
  const width = image.get_width();
  const height = image.get_height();
  if (width * height > MAX_PIXELS) return { error: `${width} x ${height} is too many pixels`, tooBig: true };
  const seeThrough = image.has_alpha_channel();
  // Same call the library's own display() makes, but the pixels stay where the decoder put them:
  // copying them out would take another 100 MB for an ordinary iPhone photo, and the server is small.
  // The decoder also turns the photo upright.
  const channels = seeThrough ? 4 : 3;
  const decoded = await libheif.heif_js_decode_image2(image.handle, libheif.heif_colorspace.heif_colorspace_RGB,
    seeThrough ? libheif.heif_chroma.heif_chroma_interleaved_RGBA : libheif.heif_chroma.heif_chroma_interleaved_RGB);
  const plane = decoded?.channels?.find((c) => c.id === libheif.heif_channel.heif_channel_interleaved);
  if (!plane) throw new Error('Could not decode the HEIC file');
  // Rows can have padding at the end. Close the gaps in place.
  const row = width * channels;
  if (plane.stride !== row) for (let y = 1; y < height; y++) plane.data.copyWithin(y * row, y * plane.stride, y * plane.stride + row);

  let out = sharp(plane.data.subarray(0, row * height), { raw: { width, height, channels } });
  const shrink = Math.sqrt(SHOPIFY_MAX_PIXELS / (width * height));
  if (shrink < 1) out = out.resize({ width: Math.floor(width * shrink), height: Math.floor(height * shrink), fit: 'fill' });
  if (seeThrough) return { data: await out.png().toBuffer(), ext: 'png' };
  const jpg = await out.jpeg({ quality: 92 }).toBuffer();
  const icc = colorProfile(file);
  return { data: icc ? tagJpeg(jpg, icc) : jpg, ext: 'jpg' };
}

convert(Buffer.from(workerData)).then(
  (m) => parentPort.postMessage(m),
  (e) => parentPort.postMessage({ error: e.message }),
);
