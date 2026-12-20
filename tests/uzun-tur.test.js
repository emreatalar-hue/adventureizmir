'use strict';
// Uzun tur kademeleri (Emre'nin genel planlama kuralı, 2026-12-20): kulüp rotaları Ege dışına, çevre illere de çıkabilir.
// Sığan rota 09:00→17:00; sığmazsa 08:00→18:00; o da sığmazsa 07:00→19:00. Öğle her kademede 13:00 (1 saat),
// 100 km/sa, her 100 km'de 10 dk mola. plan.dep / plan.endAt (dakika) yoksa 540/1020 sayılır; eski 70 rota değişmez.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const line = p => { const i = s.indexOf(p); assert.ok(i >= 0, p); return s.slice(i, s.indexOf('\n', i)); };
const D = (() => { const i = s.indexOf('<script>window.D='), j = s.indexOf('</script>', i); const c = { window: {} }; vm.createContext(c); vm.runInContext(s.slice(i + 8, j), c); return c.window.D; })();
const sha = v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');

const KADEME = [[540, 1020], [480, 1080], [420, 1140]];
const dep = r => r.plan.dep == null ? 540 : r.plan.dep;
const end = r => r.plan.endAt == null ? 1020 : r.plan.endAt;
// eski 70 rotanın ve lokanta listesinin 2026-12-20 öncesi özeti (yeni rotalar eklenirken bunlar değişmemeli)
const ESKI70 = 'a94456df3a42f7f9cb16adc15ec29bdcece6cc1c0c4c11ea17f7eb15aed1b34c';
const ESKILOK = '78b7762c88dcac3a5c0ad02af5321c10e623d89d77bbe5834b875c776410fd75';
const YENI = ['yu01', 'yu02', 'yu03', 'yu04', 'yu05', 'yu06'];

// plan100.schedule'daki mola dağılımı: her 100 km işareti en yakın durağa 10 dk (öğle ve varış durağı hariç)
function sure(r) {
  const legs = r.legs, n = r.pts.length, li = r.plan.li, cum = [0];
  legs.forEach(l => cum.push(cum[cum.length - 1] + l));
  const dw = Array(n).fill(0);
  for (let mk = 100; mk <= Math.floor(cum[n - 1]); mk += 100) {
    let j = 1; for (let k = 2; k < n; k++) if (Math.abs(cum[k] - mk) < Math.abs(cum[j] - mk)) j = k;
    if (j === li || j === n - 1) continue; dw[j] += 10;
  }
  let pre = 0, post = 0;
  for (let k = 0; k < li; k++) pre += legs[k] * 0.6 + (k > 0 ? dw[k] : 0);
  for (let k = li; k < n - 1; k++) post += legs[k] * 0.6 + (k > li ? dw[k] : 0);
  return { pre, post };
}
const sigar = (r, k) => { const t = sure(r); return k[0] + t.pre <= 780 + 0.5 && 840 + t.post <= k[1] + 2; };

test('76 rota; yalnız izinli kademe çiftleri; eski rotalarda dep/endAt yok', () => {
  assert.strictEqual(D.routes.length, 76);
  D.routes.forEach((r, i) => {
    assert.ok(KADEME.some(k => k[0] === dep(r) && k[1] === end(r)), r.id + ' ' + dep(r) + '/' + end(r));
    if (i < 70) { assert.ok(!('dep' in r.plan) && !('endAt' in r.plan), r.id + ' eski rotaya dep/endAt yazılmamalı'); }
  });
});

test('ilk 70 rota ve mevcut lokanta listesi değişmedi', () => {
  assert.strictEqual(sha(D.routes.slice(0, 70)), ESKI70);
  const eski = Object.fromEntries(Object.entries(D.lunch).filter(([k]) => !['İznik', 'Altınoluk', 'Simav'].includes(k)));
  assert.strictEqual(sha(eski), ESKILOK);
});

test('yeni 6 rota: yu01–yu06, no 71–76, aynı yayın günü, uzun kademede, farklı il, halka ve not', () => {
  const N = Array.from(D.routes.slice(70));
  assert.deepStrictEqual(Array.from(N, r => r.id), YENI);
  assert.deepStrictEqual(Array.from(N, r => r.no), ['71', '72', '73', '74', '75', '76']);
  const etiket = new Set(D.routes.slice(0, 70).map(r => r.tag));
  N.forEach(r => {
    assert.strictEqual(r.t, '2026-12-20', r.id);
    assert.ok(dep(r) < 540, r.id + ' 09:00–17:00 kademesinde olmamalı');
    assert.strictEqual('dep' in r.plan && 'endAt' in r.plan, true, r.id);
    assert.ok(etiket.has(r.tag), r.id + ' etiket ' + r.tag);
    assert.ok(r.ov < 30, r.id + ' ov ' + r.ov);
    assert.ok((r.unp || 0) <= 3, r.id + ' toprak ' + r.unp);
    assert.ok(r.note.length <= 140 && /Nisan–Ekim/.test(r.note) && /karar/.test(r.note), r.id + ' mevsim/karanlık notu');
    assert.ok(D.lunch[r.plan.lunchKey] && D.lunch[r.plan.lunchKey].length >= 3, r.id + ' lokanta');
  });
  const iller = [['Bursa', 'İznik'], ['Balıkesir', 'Altınoluk'], ['Aizanoi'], ['Uşak'], ['Pamukkale'], ['Akyaka']];
  N.forEach((r, i) => assert.ok(iller[i].every(n => r.pts.some(p => p[0].includes(n))), r.id + ' ' + iller[i]));
});

test('kademe: rotaya sığan en erken dönüş kademesi seçilmiş', () => {
  D.routes.forEach(r => {
    const k = KADEME.findIndex(x => x[0] === dep(r));
    assert.ok(sigar(r, KADEME[k]), r.id + ' seçilen kademeye sığmıyor ' + JSON.stringify(sure(r)));
    for (let a = 0; a < k; a++) assert.ok(!sigar(r, KADEME[a]), r.id + ' daha kısa kademeye (' + KADEME[a] + ') sığıyor');
  });
});

test('yeni lokantalar: kaynak (OpenStreetMap), konum, ilçe; Google kimliği/puanı uydurulmamış', () => {
  ['İznik', 'Altınoluk', 'Simav'].forEach(k => D.lunch[k].forEach(x => {
    assert.ok(/^(node|way)\/\d+$/.test(x.osm), k + ' ' + x.n);
    assert.ok(Array.isArray(x.p) && x.p.length === 2 && x.ilce, k + ' ' + x.n);
    assert.ok(!('id' in x) && !('r' in x) && !('c' in x), k + ' ' + x.n);
    // Pazar saati kaynakla doğrulananlar open:true ve "Pazar HH:MM–HH:MM"; doğrulanamayanlar teyit notuyla kalır.
    if (x.open === true) assert.match(x.sunTxt, /^Pazar \d\d:\d\d–\d\d:\d\d$/, k + ' ' + x.n);
    else { assert.strictEqual(x.open, null); assert.strictEqual(x.sunTxt, 'Pazar saati teyit edilmeli'); }
  }));
  ['İznik', 'Altınoluk', 'Simav'].forEach(k => assert.ok(D.lunch[k].some(x => x.open === true), k + ': Pazar açık doğrulanmış lokanta olmalı'));
  const gmPlace = new Function(line('const gmPlace=') + ';return gmPlace')();
  const u = new URL(gmPlace(D.lunch['İznik'][0]));
  assert.strictEqual(u.searchParams.get('query'), 'Köfteci Yusuf İznik, Bursa'); assert.strictEqual(u.searchParams.get('query_place_id'), null);
  const v = new URL(gmPlace(D.lunch.Milas[0]));
  assert.ok(v.searchParams.get('query_place_id'), 'Google kimlikli kayıtlar eskisi gibi');
});

test('sayfa yardımcıları: rDep/rEnd, rozet ve saat metinleri rotaya özgü', () => {
  const F = new Function([line('const RKADEME='), line('const rDep='), line('const rEnd='), line('const rSaat='), line('const UZUN='), line('const uzunB='), 'return {rDep,rEnd,rSaat,UZUN,uzunB};'].join('\n'))();
  const eski = D.routes[0], u7 = D.routes.find(r => dep(r) === 420), u8 = D.routes.find(r => dep(r) === 480);
  assert.ok(u7 && u8, '07:00 ve 08:00 çıkışlı rota olmalı');
  assert.deepStrictEqual([F.rDep(eski), F.rEnd(eski), F.UZUN(eski), F.uzunB(eski)], [540, 1020, false, '']);
  assert.deepStrictEqual([F.rDep(u7), F.rEnd(u7)], [420, 1140]);
  assert.match(F.uzunB(u7), /Uzun tur · 07:00–19:00/); assert.match(F.uzunB(u8), /Uzun tur · 08:00–18:00/);
  assert.strictEqual(F.rDep({ plan: { dep: 300, endAt: 1020 } }), 540, 'izinsiz çift varsayılana düşer');
  assert.ok(!/09:00 çıkış, 13:00 öğle yemeği, 17:00 Forum Bornova/.test(s), 'WhatsApp/Program metninde sabit saat kalmamalı');
  assert.ok(/rSaat\(rDep\(r\)\)\} çıkış, 13:00 öğle yemeği, \$\{rSaat\(rEnd\(r\)\)\} Forum Bornova/.test(s));
  assert.ok(/\$\{rSaat\(rEnd\(r\)\)\} varışa kadar artan süre/.test(s));
  assert.ok(/'Uzun'/.test(line('const TAGS=')), 'Uzun çipi');
});

test('updater: yeni rotaların ara durakları PTS.routes ile birebir', () => {
  const u = fs.readFileSync(path.join(__dirname, '../updater/live-update.js'), 'utf8');
  const i = u.indexOf('const PTS=') + 10; const P = JSON.parse(u.slice(i, u.indexOf('\n', i)).replace(/;$/, ''));
  D.routes.slice(70).forEach(r => assert.deepStrictEqual(P.routes[r.id], JSON.parse(JSON.stringify(r.pts.slice(1, -1))), r.id));
});
