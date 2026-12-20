'use strict';
// TET Türkiye bölümü (Emre'nin isteği, 2026-12-20): Rotalar'da 5 bölümün şeması.
// TET parkur dosyaları telif altında: parkur dosyasına (GPX) bağlantı yok, tek dış bağlantı resmi Türkiye sayfası;
// her bölüm 3–10 sayısal durak, hepsi Türkiye içinde; Google Maps bağlantısı yalnız şema duraklarından.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path');
const { createTr } = require('../api/trsinir.js');
const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const T = createTr(path.join(__dirname, '../public/data/tr.json'), { warn() {} });

// TETB sabitini sayfadan çıkarıp ayrı bağlamda değerlendir (yalnız veri, işlev yok)
function TETB() {
  const i = s.indexOf('const TETB=['); assert.ok(i >= 0, 'const TETB tanımı var');
  let d = 0, j = s.indexOf('[', i);
  for (let k = j; k < s.length; k++) { if (s[k] === '[') d++; else if (s[k] === ']') { d--; if (!d) return new Function('return ' + s.slice(j, k + 1))(); } }
  throw new Error('TETB kapanmadı');
}
const gmURL = pts => 'https://www.google.com/maps/dir/' + pts.map(p => p[1] + ',' + p[2]).join('/') + '/';

test('GPX dosyasına bağlantı yok; tek transeurotrail bağlantısı /turkey/', () => {
  assert.doesNotMatch(s, /gpxsync/i, 'gpxsync yok');
  assert.doesNotMatch(s, /TR\.gpx/i, 'TR.gpx yok');
  assert.doesNotMatch(s, /transeurotrail\.org[^"'\s<>]*\.gpx/i, 'transeurotrail .gpx bağlantısı yok');
  const L = [...s.matchAll(/transeurotrail\.org[^"'\s<>]*/gi)].map(m => m[0]);
  assert.deepStrictEqual(L, ['transeurotrail.org/turkey/'], 'tek bağlantı: ' + JSON.stringify(L));
  const a = s.match(/<a [^>]*transeurotrail\.org\/turkey\/[^>]*>/)[0];
  assert.match(a, /target="_blank"/); assert.match(a, /rel="noopener"/);
});

test('eski TET kutusu ve kodu kaldırıldı', () => {
  for (const x of ['tetbox', 'id="tetMap"', 'id="tetGm"', 'const TET=', 'rs.tet']) assert.ok(!s.includes(x), x + ' kalmadı');
  assert.ok(s.includes('id="tetSec"') && s.includes('id="tetHarita"'), 'yeni bölüm ve harita');
  assert.match(s, /Şemadır, gerçek parkur değildir/, 'haritada şema notu');
});

test('5 bölüm; her biri 3–10 sayısal durak, Türkiye içinde; çizim de karada', () => {
  const B = TETB();
  assert.strictEqual(B.length, 5);
  assert.deepStrictEqual(B.map(b => b.no), [1, 2, 3, 4, 5]);
  assert.strictEqual(new Set(B.map(b => b.renk)).size, 5, 'her bölüm ayrı renk');
  assert.strictEqual(B.find(b => b.no === 3).zor[0], 'zor', '3. bölüm zor');
  for (const b of B) {
    for (const k of ['ad', 'not', 'mevsim']) assert.ok(typeof b[k] === 'string' && b[k].trim(), b.no + ' ' + k);
    assert.ok(Array.isArray(b.uyari) && b.uyari.length, b.no + ' uyarı');
    for (const L of [b.pts, b.kol && b.kol.pts].filter(Boolean)) {
      assert.ok(L.length >= 3 && L.length <= 10, `${b.no}. bölüm durak sayısı 3–10: ${L.length}`);
      for (const p of L) {
        assert.ok(typeof p[0] === 'string' && p[0].trim(), 'ad');
        assert.ok(typeof p[1] === 'number' && typeof p[2] === 'number' && isFinite(p[1]) && isFinite(p[2]), 'sayısal: ' + p[0]);
        assert.strictEqual(T.inTR([p[2], p[1]]), true, 'Türkiye içinde: ' + p[0]);
      }
    }
    for (const ara of [b.ara, b.kol && b.kol.ara].filter(Boolean)) for (const q of Object.values(ara).flat()) assert.strictEqual(T.inTR([q[1], q[0]]), true, 'kırılım noktası Türkiye içinde');
  }
});

test('Google Maps bağlantısı: koordinat sayısı = durak sayısı', () => {
  const B = TETB();
  assert.match(s, /gm\(b\.pts,/, 'bölüm bağlantısı b.pts ile');
  assert.match(s, /gm\(b\.kol\.pts,/, 'kuzey kolu bağlantısı b.kol.pts ile');
  for (const b of B) for (const L of [b.pts, b.kol && b.kol.pts].filter(Boolean)) {
    const u = gmURL(L), n = u.replace('https://www.google.com/maps/dir/', '').split('/').filter(Boolean);
    assert.strictEqual(n.length, L.length, b.no + '. bölüm');
    n.forEach(x => assert.match(x, /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/, 'yalnız koordinat'));
  }
});

test('tr.json TET için yalnız bölüm görünür olunca (tetInit) istenir', () => {
  const i = s.indexOf('function tetInit('); assert.ok(i >= 0);
  const body = s.slice(i, s.indexOf('\n', i));
  assert.match(body, /trLoad\(\)/);
  assert.match(s, /IntersectionObserver\(es=>\{if\(es\.some\(x=>x\.isIntersecting\)\)\{io2\.disconnect\(\);tetInit\(\)\}/, 'görünür olunca');
  assert.ok(!/tetbox|data\/[^'"]*\.gpx/.test(s));
});
