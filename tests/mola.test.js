'use strict';
// Benzinlik molası (Emre'nin kararı, 2026-12-17): her 100 km molası uygunsa yola ≤500 m uzaklıktaki
// Shell > Opet > Petrol Ofisi > TotalEnergies istasyonuna kayar; veri (plan.rows, pts) değişmez.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const grab = n => { const i = s.indexOf('function ' + n + '('); assert.ok(i >= 0, n); let d = 0; const j = s.indexOf('{', i); for (let k = j; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}') { d--; if (!d) return s.slice(i, k + 1); } } };
const line = p => { const i = s.indexOf(p); assert.ok(i >= 0, p); return s.slice(i, s.indexOf('\n', i)); };
const block = (() => { const a = s.indexOf('/* mola-yakit:başla'), b = s.indexOf('/* mola-yakit:bitti */'); assert.ok(a > 0 && b > a, 'mola-yakit bloğu'); return s.slice(a, b); })();
const D = (() => { const i = s.indexOf('<script>window.D='), j = s.indexOf('</script>', i); const c = { window: {} }; vm.createContext(c); vm.runInContext(s.slice(i + 8, j), c); return c.window.D; })();
const OSM = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/osm.json'), 'utf8'));

function kur(fuel, fb) {
  const src = [line('const kmD='), line('const MEMB='), grab('geoSample').replace(/^/, 'const GSC=new WeakMap();'), grab('along'), line('const fuelBrand='), line('let FUEL4=null'), block,
    'return {molaYakit,molaSec,molaGun,fuel4,MEMB};'].join('\n');
  const Dx = { fuel: fuel, fb: fb };
  return new Function('D', src)(Dx);
}
const tm = t => { const m = /(\d\d):(\d\d)/.exec(t); return +m[1] * 60 + +m[2]; };

test('osm.json yokken molaYakit null döner (program bugünküyle aynı)', () => {
  const M = kur(undefined, undefined);
  D.routes.forEach(r => assert.strictEqual(M.molaYakit(r), null, r.id));
});

test('aynı pencerede Shell ile Opet varken Shell seçilir; uygun yoksa null', () => {
  const geo = [[27.0, 38.0], [27.0, 39.5]]; // ~167 km kuzeye düz çizgi
  const at = km => 38 + km / 111.2;
  const fb = ['İstasyon', 'Opet', 'Shell', 'BP', 'TotalEnergies'];
  // Opet işarete daha yakın (100. km), Shell 112. km'de
  let M = kur([[at(100), 27.0, 1], [at(112), 27.001, 2], [at(101), 27.0, 3]], fb);
  let p = M.molaSec(geo, 1, { m: 100, lo: 80, hi: 120 });
  assert.strictEqual(p.n, 'Shell');
  assert.ok(Math.abs(p.km - 112) < 1.5, String(p.km));
  // yalnız BP ve yola 2 km uzak Shell: uygun değil
  M = kur([[at(100), 27.0, 3], [at(100), 27.025, 2]], fb);
  assert.strictEqual(M.molaSec(geo, 1, { m: 100, lo: 80, hi: 120 }), null);
  // pencere dışındaki Shell sayılmaz, pencere içindeki TotalEnergies seçilir
  M = kur([[at(60), 27.0, 2], [at(95), 27.0, 4]], fb);
  assert.strictEqual(M.molaSec(geo, 1, { m: 100, lo: 80, hi: 120 }).n, 'TotalEnergies');
  // aynı marka: işarete yakın olan
  M = kur([[at(85), 27.0, 1], [at(104), 27.0, 1]], fb);
  assert.ok(Math.abs(M.molaSec(geo, 1, { m: 100, lo: 80, hi: 120 }).km - 104) < 1.5);
});

test('76 rota: saatler, satır sayısı, Ödemiş ve pencere kuralları (07:00 ve 08:00 çıkışlılar dahil)', () => {
  const M = kur(OSM.fuel, OSM.fb);
  assert.strictEqual(D.routes.length, 76);
  const say = {}; let n = 0; const erken = {};
  D.routes.forEach(r => {
    const rows = r.plan.rows, Y = M.molaYakit(r);
    assert.strictEqual(rows.length, r.pts.length, r.id);
    if (!Y) return;
    const o = Y.rows;
    assert.strictEqual(o.length, r.pts.length, r.id + ' satır sayısı');
    const dep = r.plan.dep == null ? 540 : r.plan.dep;
    assert.strictEqual(o[0][0], String(dep / 60).padStart(2, '0') + ':00', r.id);
    if (dep < 540) erken[dep] = (erken[dep] || 0) + Y.st.length;
    assert.strictEqual(o[o.length - 1][0], rows[rows.length - 1][0], r.id + ' son satır');
    const cum = [0]; r.legs.forEach(l => cum.push(cum[cum.length - 1] + l)); const tot = cum[cum.length - 1];
    o.forEach((x, i) => {
      assert.strictEqual(x[1], rows[i][1], r.id + ' ad');
      if (x[2] === 'lunch') assert.strictEqual(x[0], '13:00–14:00', r.id);
      if (x[2] || /serbest|ikindi/.test(rows[i][3]) || M.MEMB[x[1]]) assert.deepStrictEqual(x, rows[i], r.id + ' sabit satır ' + i);
    });
    // saatler artan sırada; kaymış ilçe +10 dk
    for (let i = 1; i < o.length; i++) assert.ok(tm(o[i][0]) >= tm(o[i - 1][0]), r.id + ' sıra ' + i);
    Y.st.forEach(st => {
      n++; say[st.n] = (say[st.n] || 0) + 1;
      const i = st.i, m = Math.max(1, Math.round(cum[i] / 100)) * 100;
      assert.strictEqual(rows[i][3], '10 dk mola', r.id);
      assert.ok(!M.MEMB[rows[i][1]], 'Ödemiş kaydırılmaz');
      assert.ok(st.km >= m - 21 && st.km <= m + 21, r.id + ' ±20 km');
      assert.ok(st.km > cum[i - 1] - 1 && st.km < cum[i + 1] + 1, r.id + ' komşu satırlar arası');
      assert.ok(st.km >= 14 && st.km <= tot - 14, r.id + ' uçlara 15 km');
      assert.ok(st.off <= 0.5, r.id + ' yola uzaklık');
      const t0 = tm(rows[i][0]), ts = tm(st.t);
      if (st.once) { assert.strictEqual(tm(o[i][0]), t0 + 10, r.id); assert.ok(ts <= t0, r.id); }
      else { assert.strictEqual(o[i][0], rows[i][0], r.id); assert.ok(ts >= t0 && ts + 10 <= tm(rows[i + 1][0]), r.id); }
    });
    // toplam süre aynı: kaymayan satırlar aynı saatte
    o.forEach((x, i) => { if (!Y.st.some(q => q.i === i)) assert.strictEqual(x[0], rows[i][0], r.id + ' ' + i); });
  });
  assert.ok(n > 0, 'en az bir mola benzinliğe kaymalı');
  assert.ok(erken[420] > 0, '07:00 çıkışlı rotada en az bir mola benzinliğe kaymalı');
  assert.ok(erken[480] > 0, '08:00 çıkışlı rotada en az bir mola benzinliğe kaymalı');
  console.log('benzinliğe kayan mola:', n, JSON.stringify(say));
});

test('Ödemiş satırı (Kültür Cafe) benzinliğe kaydırılmaz', () => {
  const M = kur(OSM.fuel, OSM.fb);
  // yapay rota: Ödemiş 100. km'de, hemen yanında Shell
  const geo = [[27.0, 38.0], [27.0, 39.8]];
  const at = km => 38 + km / 111.2;
  const r = { legs: [100, 100], geo, pts: [['İzmir', 38, 27], ['Ödemiş', at(100), 27], ['İzmir', 39.8, 27]],
    plan: { rows: [['09:00', 'İzmir', 'start', 'Çıkış'], ['10:00', 'Ödemiş', '', '10 dk mola'], ['11:10', 'İzmir', 'end', 'Varış']] } };
  const M2 = kur([[at(95), 27.0, 3]], OSM.fb);
  assert.strictEqual(M2.molaYakit(r), null);
  const r2 = JSON.parse(JSON.stringify(r)); r2.geo = geo; r2.pts[1][0] = r2.plan.rows[1][1] = 'Salihli';
  const Y = M2.molaYakit(r2);
  assert.ok(Y && Y.st[0].n === 'Shell', 'başka ilçede kayar');
  assert.ok(M);
});

test('planlayıcı: her 100 km için satır, istasyon ya da boş', () => {
  const at = km => 38 + km / 111.2;
  const fb = ['İstasyon', 'Opet', 'Shell'];
  const M = kur([[at(98), 27.0, 1], [at(205), 27.0, 2]], fb);
  const d = { km: 333.6, geo: [[27.0, 38.0], [27.0, 41.0]], t0: 540, lunch: true };
  const g = M.molaGun(d);
  assert.strictEqual(g.length, 3);
  assert.strictEqual(g[0].s.n, 'Opet'); assert.strictEqual(g[1].s.n, 'Shell'); assert.strictEqual(g[2].s, null);
  assert.ok(g[0].t < g[1].t && g[1].t < g[2].t);
  assert.strictEqual(kur(undefined, undefined).molaGun(d), null);
});
