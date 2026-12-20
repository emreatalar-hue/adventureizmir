'use strict';
// Emre'nin kesin kuralı (2026-12-20): kulübün hazırladığı bütün rotalar (D.routes) İzmir · Forum Bornova'da
// başlar ve biter. Bağlantıyla gönderilen özel turlar (PZ, PZ2), arşiv turları ve planlayıcı bu testin kapsamı dışındadır.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const line = p => { const i = s.indexOf(p); assert.ok(i >= 0, p); return s.slice(i, s.indexOf('\n', i)); };
const grab = n => { const i = s.indexOf('function ' + n + '('); assert.ok(i >= 0, n); let d = 0; const j = s.indexOf('{', i); for (let k = j; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}') { d--; if (!d) return s.slice(i, k + 1); } } };
const D = (() => { const i = s.indexOf('<script>window.D='), j = s.indexOf('</script>', i); const c = { window: {} }; vm.createContext(c); vm.runInContext(s.slice(i + 8, j), c); return c.window.D; })();

const FB = [27.2116, 38.4497], FBN = 'İzmir · Forum Bornova';
const km = (a, b) => { const R = 6371, r = Math.PI / 180, dl = (b[1] - a[1]) * r, dn = (b[0] - a[0]) * r, x = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dn / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const near = (p, msg) => assert.ok(km(p, FB) <= 0.3, msg + ' Forum Bornova\'ya ' + km(p, FB).toFixed(2) + ' km');
const glen = g => g.reduce((a, p, i) => i ? a + km(g[i - 1], p) : a, 0);
const tm = t => { const m = /(\d\d):(\d\d)/.exec(t); return +m[1] * 60 + +m[2]; };
const F = new Function([line('const gmURL='), line('const grLinkPts='), line('const grLL='), line('const grGmURL='), line('const grApURL='), line('const xesc='), grab('gpxText'), 'return {gmURL,grGmURL,grApURL,gpxText};'].join('\n'))();
// bağlantıdaki ilk ve son "enlem,boylam"
// bağlantının çıkış ve varış noktası ([boylam, enlem]); api=1'de origin/destination, Apple'da saddr ve son daddr, /dir/ yolunda ilk ve son
const ll = t => { const m = /(-?\d+\.\d+),(-?\d+\.\d+)/.exec(t); return m && [+m[2], +m[1]]; };
const ends = u => {
  const x = new URL(u), q = x.searchParams;
  if (q.get('origin')) return [ll(q.get('origin')), ll(q.get('destination'))];
  if (q.get('saddr')) { const d = q.get('daddr').split(/[ +]to:/); return [ll(q.get('saddr')), ll(d[d.length - 1])]; }
  const seg = x.pathname.split('/').filter(t => ll(t)); return [ll(seg[0]), ll(seg[seg.length - 1])];
};

test('76 rota Forum Bornova\'da başlar ve biter (pts, geo, ad)', () => {
  assert.strictEqual(D.routes.length, 76);
  D.routes.forEach(r => {
    const a = r.pts[0], b = r.pts[r.pts.length - 1];
    assert.strictEqual(a[0], FBN, r.id + ' çıkış adı'); assert.strictEqual(b[0], FBN, r.id + ' varış adı');
    near([a[2], a[1]], r.id + ' pts[0]'); near([b[2], b[1]], r.id + ' pts[-1]');
    near(r.geo[0], r.id + ' geo[0]'); near(r.geo[r.geo.length - 1], r.id + ' geo[-1]');
    assert.strictEqual(r.plan.rows[0][1], FBN, r.id); assert.strictEqual(r.plan.rows[r.plan.rows.length - 1][1], FBN, r.id);
  });
});

test('mesafe, süre, bacaklar ve geo tutarlı', () => {
  D.routes.forEach(r => {
    const sum = r.legs.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - r.km) <= 1, r.id + ' Σlegs ' + sum + ' km ' + r.km);
    assert.strictEqual(r.min, Math.round(r.km * 0.6), r.id + ' min');
    assert.strictEqual(r.legs.length, r.pts.length - 1, r.id + ' legs');
    assert.strictEqual(r.plan.rows.length, r.pts.length, r.id + ' rows');
    const q = glen(r.geo) / r.km;
    assert.ok(q >= 0.85 && q <= 1.05, r.id + ' geo/km ' + q.toFixed(3));
    (r.poi || []).forEach(p => assert.ok(p.km >= 0 && p.km <= r.km, r.id + ' poi ' + p.n));
  });
});

// Uzun tur kademeleri (Emre'nin kuralı, 2026-12-20): 09:00→17:00 (varsayılan), 08:00→18:00, 07:00→19:00
const KADEME = [[540, 1020], [480, 1080], [420, 1140]];
const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
test('program: kademeye göre çıkış (09:00/08:00/07:00), 13:00 öğle, en geç kademenin dönüşü; mola anahtarları geçerli', () => {
  D.routes.forEach(r => {
    const p = r.plan, rows = p.rows, n = rows.length;
    const dep = p.dep == null ? 540 : p.dep, endAt = p.endAt == null ? 1020 : p.endAt;
    assert.ok(KADEME.some(k => k[0] === dep && k[1] === endAt), r.id + ' kademe ' + dep + '/' + endAt);
    assert.strictEqual(rows[0][0], hm(dep), r.id);
    const L = rows.filter(x => x[2] === 'lunch');
    assert.strictEqual(L.length, 1, r.id); assert.strictEqual(L[0][0], '13:00–14:00', r.id + ' öğle');
    assert.strictEqual(rows[p.li][2], 'lunch', r.id + ' li'); assert.strictEqual(rows[p.li][1], p.lunchKey, r.id + ' lunchKey');
    assert.ok(D.lunch[p.lunchKey], r.id + ' lokanta listesi');
    assert.ok(tm(rows[n - 1][0]) <= endAt, r.id + ' varış ' + rows[n - 1][0]);
    assert.ok(p.arr <= endAt, r.id + ' arr'); assert.strictEqual(p.late, 0, r.id + ' late');
    Object.keys(p.mola || {}).forEach(k => { const i = +k; assert.ok(i > 0 && i < n - 1, r.id + ' mola ' + k); assert.ok(/mola|serbest|ikindi/.test(rows[i][3]), r.id + ' mola satırı ' + k); });
  });
});

test('Google/Apple Haritalar bağlantıları ve GPX Forum Bornova\'da başlar ve biter', () => {
  D.routes.forEach(r => {
    for (const u of [F.gmURL(r.pts), F.grGmURL(r.geo), F.grApURL(r.geo)]) { const [a, b] = ends(u); near(a, r.id + ' bağlantı başı'); near(b, r.id + ' bağlantı sonu'); }
    const x = F.gpxText(r.name, r.geo, r.pts.map(p => [p[0], p[1], p[2]]));
    const tp = [...x.matchAll(/<trkpt lat="([\d.]+)" lon="([\d.]+)"/g)].map(m => [+m[2], +m[1]]);
    near(tp[0], r.id + ' GPX başı'); near(tp[tp.length - 1], r.id + ' GPX sonu');
    const rp = [...x.matchAll(/<rtept lat="([\d.]+)" lon="([\d.]+)"/g)].map(m => [+m[2], +m[1]]);
    near(rp[0], r.id + ' GPX rota başı'); near(rp[rp.length - 1], r.id + ' GPX rota sonu');
  });
});

test('başlangıç işareti Forum Bornova; Konak koordinatı kalmadı', () => {
  const IZ = new Function(line('const IZ=') + ';return IZ')();
  assert.deepStrictEqual(IZ, FB);
  assert.ok(/const BORNOVA=(IZ|\[27\.2116,38\.4497\]);/.test(s), 'BORNOVA');
  assert.ok(!/27\.1287|38\.4192/.test(s), 'Konak koordinatı (27.1287 / 38.4192) index.html\'de kalmamalı');
  assert.ok(!/\{p:IZ,t:'start',label:'İzmir'/.test(s), 'işaret etiketi Forum Bornova olmalı');
});
