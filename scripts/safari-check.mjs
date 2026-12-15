// Manual check in real Safari via safaridriver (W3C WebDriver).
// Needs: Safari → Settings → Developer → "Allow remote automation".
// Usage: node scripts/safari-check.mjs [outDir]
//   Builds nothing itself: run `npm run build`, copy samples into dist/__samples,
//   and serve with `npx vite preview --port 5299` first (see README).
// Writes the downloaded bytes + manifest.json in the format verify_exports.py reads.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const APP = process.env.APP_URL ?? 'http://localhost:5299/';
const OUT = resolve(process.argv[2] ?? 'test-output/safari-mac');
const DRIVER_PORT = 4446;
const FILES = [
  'portrait-mobile.png', 'wide-dashboard.png', 'transparent-ui.png', 'dup-a/screen.png', 'dup-b/screen.png',
  'small-card.png', 'broken.png', 'notes.txt', 'photo-wide.jpg', 'already.webp',
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const driver = spawn('safaridriver', ['-p', String(DRIVER_PORT)], { stdio: 'inherit' });
const base = `http://localhost:${DRIVER_PORT}`;
let sid;
async function wd(method, path, body) {
  const res = await fetch(`${base}${sid && !path.startsWith('/session ') ? `/session/${sid}` : ''}${path}`, {
    method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json();
  if (j.value && j.value.error) throw new Error(`${method} ${path}: ${j.value.error}: ${j.value.message}`);
  return j.value;
}
const exec = (script, args = []) => wd('POST', '/execute/sync', { script, args });
const execAsync = (script, args = []) => wd('POST', '/execute/async', { script, args });
const find = async (css) => Object.values(await wd('POST', '/element', { using: 'css selector', value: css }))[0];
const click = async (css) => wd('POST', `/element/${await find(css)}/click`, {});
const keys = async (css, text) => wd('POST', `/element/${await find(css)}/value`, { text });
async function until(desc, fn, timeout = 60_000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error(`Timed out waiting for ${desc}`);
    await sleep(150);
  }
}
const attr = (css, name) => exec(`const e=document.querySelector(arguments[0]);return e&&e.getAttribute(arguments[1]);`, [css, name]);
const text = (css) => exec(`const e=document.querySelector(arguments[0]);return e&&e.innerText;`, [css]);

try {
  for (let i = 0; i < 40; i++) { try { await fetch(`${base}/status`); break; } catch { await sleep(250); } }
  const s = await (await fetch(`${base}/session`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ capabilities: { alwaysMatch: { browserName: 'safari' } } }),
  })).json();
  if (s.value.error) throw new Error(s.value.message);
  sid = s.value.sessionId;
  const caps = s.value.capabilities;
  console.log(`Safari ${caps.browserVersion} on ${caps.platformName}`);
  await wd('POST', '/timeouts', { script: 120_000 });
  await wd('POST', '/window/rect', { width: 1440, height: 900, x: 0, y: 0 });
  await wd('POST', '/url', { url: APP });
  await until('app', () => exec(`return !!document.querySelector('[data-testid=file-input]')`));

  const env = await exec(`const c=document.createElement('canvas');c.width=c.height=1;
    return {ua:navigator.userAgent, dataURL:c.toDataURL('image/webp').slice(0,15)};`);
  const nativeBlobType = await execAsync(`const done=arguments[arguments.length-1];const c=document.createElement('canvas');
    c.width=c.height=4;c.toBlob(b=>done(b?b.type:null),'image/webp',0.8);`);
  console.log('UA:', env.ua);
  console.log(`Native canvas asked for image/webp → toDataURL ${env.dataURL}…, toBlob ${nativeBlobType}`);

  // Record exactly what each download link delivers, then let the real download proceed.
  await exec(`window.__dl=[];const orig=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){ if(this.download){ const name=this.download, href=this.href;
      const rec={name,done:false}; window.__dl.push(rec);
      fetch(href).then(r=>r.arrayBuffer()).then(buf=>{ let s='';const u=new Uint8Array(buf);
        for(let i=0;i<u.length;i+=0x8000) s+=String.fromCharCode.apply(null,u.subarray(i,i+0x8000));
        rec.b64=btoa(s); rec.done=true; }); }
      return orig.call(this); };`);

  // Feed the files through the real <input type=file> change handler.
  await execAsync(`const [files, done] = [arguments[0], arguments[arguments.length-1]];
    Promise.all(files.map(f => fetch('/__samples/'+f).then(r => r.blob()).then(b =>
      new File([b], f.split('/').pop(), { type: f.endsWith('.txt') ? 'text/plain' : b.type }))))
    .then(list => { const dt = new DataTransfer(); list.forEach(x => dt.items.add(x));
      const inp = document.querySelector('[data-testid=file-input]'); inp.files = dt.files;
      inp.dispatchEvent(new Event('change', { bubbles: true })); done(true); })
    .catch(e => done('ERR ' + e));`, [FILES]);

  await until('decoding', async () =>
    (await exec(`return document.querySelectorAll('[data-testid=strip-item][data-status=loading]').length`)) === 0 &&
    (await exec(`return document.querySelectorAll('[data-testid=strip-item]').length`)) === 10);
  const statuses = await exec(`return [...document.querySelectorAll('[data-testid=strip-item]')].map(e=>[e.dataset.name,e.dataset.status,(e.querySelector('[data-testid=item-error]')||{}).innerText||''])`);
  console.log('Strip:', statuses.map((x) => `${x[0]}:${x[1]}${x[2] ? ` (${x[2]})` : ''}`).join(', '));

  const sel = (name, nth = 0) => exec(`const el=[...document.querySelectorAll('[data-testid=strip-item]')].filter(e=>e.dataset.name===arguments[0])[arguments[1]];
    el.querySelector('.strip-select').click(); return true;`, [name, nth]);
  const aspect = (a) => click(`label:has(input[name=aspect][value="${a}"])`);
  // Some non-default crops, made with the real controls (keyboard on the crop area).
  await sel('portrait-mobile.png'); await aspect('16:9');
  await keys('[data-testid=crop-stage]', '++');
  await sel('wide-dashboard.png'); await aspect('1:1'); await keys('[data-testid=crop-stage]', '');
  await sel('transparent-ui.png'); await aspect('4:3'); await keys('[data-testid=crop-stage]', '+');
  await sel('screen.png', 0); await aspect('9:16');
  await sel('screen.png', 1); await aspect('9:16');

  const waitEncoded = () => until('encode', async () =>
    (await attr('[data-testid=out-size]', 'data-bytes')) && (await attr('[data-testid=out-encoder]', 'data-encoder')), 120_000);
  const ready = await exec(`return [...document.querySelectorAll('[data-testid=strip-item][data-status=ready]')].map(e=>e.dataset.name)`);
  const manifest = [];
  const nthOf = {};
  for (const name of ready) {
    const nth = (nthOf[name] = (nthOf[name] ?? -1) + 1);
    await sel(name, nth);
    await waitEncoded();
    manifest.push({
      source: name, sourceIndex: manifest.length,
      crop: (await attr('[data-testid=crop-stage]', 'data-crop')).split(',').map(Number),
      out: (await text('[data-testid=out-dims]')).split('×').map((v) => Number(v.trim())),
      bytes: Number(await attr('[data-testid=out-size]', 'data-bytes')),
      filename: await text('[data-testid=out-name]'),
      encoder: await attr('[data-testid=out-encoder]', 'data-encoder'),
    });
  }
  console.table(manifest.map((m) => ({ file: m.filename, crop: m.crop.join(','), bytes: m.bytes, encoder: m.encoder })));

  // Single download (portrait), then the ZIP, both via real clicks on the app's buttons.
  await sel('portrait-mobile.png'); await waitEncoded();
  await click('[data-testid=download-one]');
  await until('ZIP button', () => exec(`return !document.querySelector('[data-testid=download-zip]').disabled`), 120_000);
  await click('[data-testid=download-zip]');
  const dls = await until('downloads captured', async () => {
    const d = await exec(`return window.__dl.length===2 && window.__dl.every(x=>x.done) ? window.__dl : null`);
    return d;
  }, 60_000);

  mkdirSync(join(OUT, 'single'), { recursive: true });
  const [single, zip] = dls;
  writeFileSync(join(OUT, 'single', single.name), Buffer.from(single.b64, 'base64'));
  writeFileSync(join(OUT, zip.name), Buffer.from(zip.b64, 'base64'));
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify({
    samples: resolve('samples'), single: single.name, zip: zip.name, encoder: 'safari',
    browser: `Safari ${caps.browserVersion}`, ua: env.ua, items: manifest,
  }, null, 2));
  const alert = await text('[data-testid=webp-unsupported]');
  const zipLabel = await text('[data-testid=download-zip]');
  console.log(`Downloads: ${single.name}, ${zip.name}  (ZIP button: "${zipLabel}")  error banner: ${alert ?? 'none'}`);
  await wd('POST', '/screenshot').catch(() => {});
  const shot = await wd('GET', '/screenshot');
  writeFileSync(join(OUT, 'safari-screen.png'), Buffer.from(shot, 'base64'));
  console.log('Saved to', OUT);
} finally {
  if (sid) await wd('DELETE', '').catch(() => {});
  driver.kill();
}
