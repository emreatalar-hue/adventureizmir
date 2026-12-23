'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const zlib = require('node:zlib');

const ROOT = path.join(__dirname, '..');
const PUB = path.join(ROOT, 'public');

test('index.html betikleri sözdizimi açısından geçerli', () => {
  const s = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
  const scripts = [...s.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  assert.ok(scripts.length >= 2, 'en az 2 betik bloğu');
  scripts.forEach((src, i) => assert.doesNotThrow(() => new Function(src), `betik ${i}`));
});

test('veri dosyaları geçerli JSON', () => {
  for (const f of ['live.json', 'osm.json', 'tr.json']) JSON.parse(fs.readFileSync(path.join(PUB, 'data', f), 'utf8'));
  const yer = fs.readdirSync(path.join(PUB, 'data', 'yer')).filter(f => f.endsWith('.json'));
  assert.strictEqual(yer.length, 81, '81 il dosyası');
  yer.forEach(f => JSON.parse(fs.readFileSync(path.join(PUB, 'data', 'yer', f), 'utf8')));
  const tr = JSON.parse(fs.readFileSync(path.join(PUB, 'data', 'tr.json'), 'utf8'));
  const live = JSON.parse(fs.readFileSync(path.join(PUB, 'data', 'live.json'), 'utf8'));
  assert.strictEqual(live.tw.length, tr.n.length, 'live.json hava noktası sayısı yol ağıyla aynı olmalı');
});

test('sayfanın kullandığı yerel görseller mevcut', () => {
  const s = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
  const refs = new Set([...s.matchAll(/["'(](img\/[A-Za-z0-9_\-/.]+\.(?:jpg|png|webp))/g)].map(m => m[1]));
  assert.ok(refs.size > 10);
  for (const r of refs) assert.ok(fs.existsSync(path.join(PUB, r)), 'eksik: ' + r);
});

test('güncelleyici betiği yamalanabiliyor', () => {
  const { patchSource } = require('../updater/run');
  const src = fs.readFileSync(path.join(ROOT, 'updater', 'live-update.js'), 'utf8');
  const p = patchSource(src);
  assert.notStrictEqual(p, src, 'KGM satırı bulunamadı (live-update.js biçimi değişmiş)');
  assert.doesNotThrow(() => new Function(p));
});

test('sunucu: sayfa, sıkıştırma, canlı veri önceliği, güvenlik', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'adv-'));
  fs.writeFileSync(path.join(tmp, 'live.json'), '{"canli":1}');
  process.env.DATA_DIR = tmp;
  delete require.cache[require.resolve('../server')];
  const { server } = require('../server');
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    let r = await fetch(base + '/', { headers: { 'Accept-Encoding': 'gzip' } });
    assert.strictEqual(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.strictEqual(r.headers.get('cache-control'), 'no-cache');
    assert.match(await r.text(), /Adventure İzmir/);
    r = await fetch(base + '/data/live.json');
    assert.deepStrictEqual(await r.json(), { canli: 1 });
    r = await fetch(base + '/data/osm.json');
    assert.strictEqual(r.status, 200);
    r = await fetch(base + '/img/x/logo.png');
    assert.match(r.headers.get('cache-control'), /max-age=2592000/);
    r = await fetch(base + '/../server.js'); assert.notStrictEqual(r.status, 200);
    r = await fetch(base + '/%2e%2e/server.js'); assert.notStrictEqual(r.status, 200);
    r = await fetch(base + '/yok.png'); assert.strictEqual(r.status, 404);
    const w = await new Promise((res, rej) => require('node:http').get(base + '/', { headers: { Host: 'www.adventureizmir.com' } }, m => { m.resume(); res(m); }).on('error', rej)); assert.strictEqual(w.statusCode, 301); assert.strictEqual(w.headers.location, 'https://adventureizmir.com/');
    r = await fetch(base + '/healthz'); assert.strictEqual((await r.json()).ok, true);
    const http = require('node:http');
    const gz = await new Promise((res, rej) => http.get(base + '/data/tr.json', { headers: { 'Accept-Encoding': 'gzip' } }, m => { const b = []; m.on('data', c => b.push(c)); m.on('end', () => res({ enc: m.headers['content-encoding'], buf: Buffer.concat(b) })); }).on('error', rej));
    assert.strictEqual(gz.enc, 'gzip');
    JSON.parse(zlib.gunzipSync(gz.buf).toString('utf8'));
  } finally { server.close(); }
});

test('haber.json geçerli: alanlar, tarih, https kaynak, eşleşme kuralı', () => {
  const H = JSON.parse(fs.readFileSync(path.join(PUB, 'data', 'haber.json'), 'utf8'));
  assert.match(H.guncel, /^\d{4}-\d{2}-\d{2}$/);
  const ids = new Set();
  for (const it of H.items) {
    assert.ok(it.id && !ids.has(it.id), 'tekil id: ' + it.id); ids.add(it.id);
    assert.match(it.t, /^\d{4}-\d{2}-\d{2}$/, it.id);
    for (const k of ['marka', 'baslik', 'ozet', 'cozum', 'modeller']) assert.ok(typeof it[k] === 'string' && it[k].length > 2, it.id + ' ' + k);
    assert.ok(['geri', 'bilgi', 'garanti'].includes(it.tur), it.id);
    assert.ok(Array.isArray(it.kaynak) && it.kaynak.length && it.kaynak.every(k => /^https:\/\//.test(k.url)), it.id + ' kaynak');
    for (const e of it.eslesme || []) { assert.ok(e.marka && Array.isArray(e.model) && e.model.length, it.id + ' eşleşme'); if (e.yil) assert.ok(e.yil[0] <= e.yil[1]); if ('haric' in e) assert.ok(Array.isArray(e.haric) && e.haric.every(k => typeof k === 'string' && k.trim()), it.id + ' haric'); if ('ek' in e) assert.strictEqual(e.ek, true, it.id + ' ek'); }
  }
});
