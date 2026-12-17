'use strict';
// Gezi rotası (Emre'nin isteği, 2026-12-17): rota planlayıcısında konaklanan her gecenin yerinde gezilecek öne çıkan duraklar.
// (a) data/gez.json biçimi, (b) dosya yalnız gezLoad içinde istenir, (c) Google Maps gezi bağlantısı yalnız koordinat taşır.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path');
const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const GEZ = path.join(__dirname, '../public/data/gez.json');
const TR = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/tr.json'), 'utf8'));
const line = p => { const i = s.indexOf(p); assert.ok(i >= 0, p); return s.slice(i, s.indexOf('\n', i)); };
const grab = n => { const i = s.indexOf('function ' + n + '('); assert.ok(i >= 0, n); let d = 0; const j = s.indexOf('{', i); for (let k = j; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}') { d--; if (!d) return s.slice(i, k + 1); } } throw new Error(n); };

test('gez.json biçimi (dosya varsa)', { skip: !fs.existsSync(GEZ) && 'gez.json yok' }, () => {
  const j = JSON.parse(fs.readFileSync(GEZ, 'utf8'));
  assert.strictEqual(j.v, 1, 'v=1');
  assert.ok(j.k && typeof j.k === 'object' && Object.keys(j.k).length, 'k kategorileri');
  for (const [c, v] of Object.entries(j.k)) assert.ok(Array.isArray(v) && v.length === 2 && v.every(x => typeof x === 'string' && x), 'kategori ' + c);
  assert.ok(j.y && typeof j.y === 'object' && Object.keys(j.y).length, 'y yerleri');
  for (const [i, e] of Object.entries(j.y)) {
    assert.match(i, /^\d+$/, 'anahtar sayı: ' + i);
    const n = TR.n[+i]; assert.ok(n, 'tr.json n içinde: ' + i);
    assert.strictEqual(e.ad, n[0], `ad eşleşir: ${i} ${e.ad} / ${n[0]}`);
    assert.ok(Array.isArray(e.r) && e.r.length, 'durak listesi: ' + e.ad);
    e.r.forEach(r => {
      const m = e.ad + ' · ' + JSON.stringify(r);
      assert.ok(Array.isArray(r) && r.length === 6, '6 alan: ' + m);
      assert.ok(typeof r[0] === 'string' && r[0].trim(), 'ad: ' + m);
      assert.ok(j.k[r[1]], 'kategori k içinde: ' + m);
      assert.ok(typeof r[2] === 'number' && typeof r[3] === 'number' && isFinite(r[2]) && isFinite(r[3]), 'koordinat sayı: ' + m);
      assert.ok(r[2] > 35.5 && r[2] < 42.5 && r[3] > 25 && r[3] < 45.5, 'Türkiye kutusunda: ' + m);
      assert.ok(typeof r[4] === 'string' && r[4].length <= 90, 'not ≤ 90: ' + m);
      assert.match(r[5], /^[tyku]*$/, 'bayrak t/y/k/u: ' + m);
      const all = r.filter(x => typeof x === 'string').join(' ');
      assert.doesNotMatch(all, /ChIJ|place_id|https?:/i, 'yer kimliği/bağlantı yok: ' + m);
    });
  }
});

test('gez.json yalnız gezLoad içinde istenir; ana sayfa açılışında çağrılmaz', () => {
  const at = [...s.matchAll(/gez\.json/g)].map(m => m.index);
  const fetches = [...s.matchAll(/fetch\(\s*['"`][^'"`]*gez\.json/g)];
  assert.strictEqual(fetches.length, 1, 'tek fetch');
  const body = grab('gezLoad');
  assert.ok(body.includes("fetch('data/gez.json')"), 'göreli adres (artifact kopyasında da çalışır)');
  const a = s.indexOf(body);
  assert.ok(fetches[0].index > a && fetches[0].index < a + body.length, 'fetch gezLoad içinde');
  assert.ok(at.length >= 1);
  // gezLoad yalnız planlayıcı sonucunda (plOut) çağrılır
  const calls = [...s.matchAll(/gezLoad\(\)/g)].map(m => m.index).filter(i => !s.startsWith('function gezLoad()', i - 9));
  assert.ok(calls.length >= 1, 'çağrı var');
  const plOut = grab('plOut'), po = s.indexOf(plOut);
  calls.forEach(i => assert.ok(i > po && i < po + plOut.length, 'gezLoad yalnız plOut içinde çağrılır'));
});

test('Google Maps gezi bağlantısı: koordinatlar, yer kimliği yok, en çok 9 ara nokta', () => {
  const gezGmURL = new Function(line('const gezGmURL=') + '\nreturn gezGmURL;')();
  const u = gezGmURL([36.7234, 27.68635], [[36.6703, 27.5022], [36.6856, 27.3747]]);
  const q = new URL(u);
  assert.strictEqual(q.origin + q.pathname, 'https://www.google.com/maps/dir/');
  assert.strictEqual(q.searchParams.get('api'), '1');
  assert.strictEqual(q.searchParams.get('origin'), '36.72340,27.68635');
  assert.strictEqual(q.searchParams.get('destination'), '36.72340,27.68635');
  assert.strictEqual(q.searchParams.get('waypoints'), '36.67030,27.50220|36.68560,27.37470');
  assert.strictEqual(q.searchParams.get('travelmode'), 'driving');
  assert.doesNotMatch(u, /place_id|ChIJ/);
  assert.ok(!/[|\s]/.test(u), 'parametreler kodlanmış');
  const many = Array.from({ length: 14 }, (_, i) => [37 + i / 100, 27 + i / 100]);
  assert.strictEqual(new URL(gezGmURL([37, 27], many)).searchParams.get('waypoints').split('|').length, 9);
  assert.ok(!new URL(gezGmURL([37, 27], [])).searchParams.has('waypoints'), 'durak yoksa waypoints yok');
});

test('Türkçe bulunma eki', () => {
  const a = s.indexOf('const GZNA='), b = s.indexOf('\n/*', s.indexOf('const gezDe=', a)); assert.ok(a > 0 && b > a, 'gezDe');
  const gezDe = new Function(s.slice(a, b) + '\nreturn gezDe;')();
  assert.strictEqual(gezDe('Datça'), "Datça'da");
  assert.strictEqual(gezDe('İzmir'), "İzmir'de");
  assert.strictEqual(gezDe('Kaş'), "Kaş'ta");
  assert.strictEqual(gezDe('Ayvalık'), "Ayvalık'ta");
  assert.strictEqual(gezDe('Göreme'), "Göreme'de");
  // iyelik ekli bileşik adlarda kaynaştırma n'si
  assert.strictEqual(gezDe('Kuşadası'), "Kuşadası'nda");
  assert.strictEqual(gezDe('Nemrut Dağı'), "Nemrut Dağı'nda");
  assert.strictEqual(gezDe('Kaz Dağları (Zeytinli)'), "Kaz Dağları'nda");
  assert.strictEqual(gezDe('Beypazarı'), "Beypazarı'nda");
  // bozulmaması gerekenler
  for (const [x, y] of [['Ağrı', "Ağrı'da"], ['Kilis', "Kilis'te"], ['Uşak', "Uşak'ta"], ['Hakkari', "Hakkari'de"], ['Tunceli', "Tunceli'de"], ['Kırklareli', "Kırklareli'de"], ['Elmalı', "Elmalı'da"], ['Pozantı', "Pozantı'da"], ['Uludağ', "Uludağ'da"], ['Kapadokya (Göreme)', "Kapadokya'da"], ['Erciyes (Tekir)', "Erciyes'te"]]) assert.strictEqual(gezDe(x), y, x);
});
