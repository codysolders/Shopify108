// iPhone photos (HEIC/HEIF). Most browsers can't show them, so uploads are turned into a JPG
// (or a PNG when the picture has see-through parts) before they are saved.
import { Worker } from 'node:worker_threads';

const HEIC_BRANDS = ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'mif1', 'msf1'];

/** Pure: is this a HEIC/HEIF picture? Looks at the file's contents, since the name can be wrong. */
export function isHeic(buf) {
  if (!buf || buf.length < 16 || buf.toString('latin1', 4, 8) !== 'ftyp') return false;
  const end = Math.min(buf.readUInt32BE(0), buf.length, 256);
  const brands = [buf.toString('latin1', 8, 12)];
  for (let i = 16; i + 4 <= end; i += 4) brands.push(buf.toString('latin1', i, i + 4));
  if (brands.includes('avif') || brands.includes('avis')) return false; // same container, different picture type
  return brands.some((b) => HEIC_BRANDS.includes(b));
}

/**
 * Convert a HEIC picture. Returns { buf, ext } with ext "jpg" or "png".
 * Runs in a worker that ends afterwards, which gives back the memory a big photo needs.
 */
export function convertHeic(buf, { timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./heicWorker.js', import.meta.url), { workerData: buf });
    const timer = setTimeout(() => finish(reject, new Error('HEIC conversion took too long')), timeoutMs);
    function finish(settle, value) {
      clearTimeout(timer);
      worker.terminate();
      settle(value);
    }
    worker.once('message', (m) => (m.error
      ? finish(reject, Object.assign(new Error(m.error), { tooBig: m.tooBig }))
      : finish(resolve, { buf: Buffer.from(m.data), ext: m.ext })));
    worker.once('error', (e) => finish(reject, e));
    worker.once('exit', () => finish(reject, new Error('HEIC conversion stopped early')));
  });
}
