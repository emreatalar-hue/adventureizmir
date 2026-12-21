'use strict';
// Bildirimler: İzmir ili sınırı (KGM kayıtları), İzmir hava uyarıları ve veri sırası.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path');
const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const grab = n => { const i = s.indexOf('function ' + n + '('); assert.ok(i > 0, n + ' yok'); let d = 0; const j = s.indexOf('{', i); for (let k = j; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}') { d--; if (!d) return s.slice(i, k + 1); } } };
const F = new Function(grab('nbIn') + '\n' + grab('nbIzKgm') + '\n' + grab('nbWxDays') + ';return {nbIn,nbIzKgm,nbWxDays}')();

test('İzmir ili sınırı: ilçeler içeride, komşu il merkezleri dışarıda', () => {
  const ic = { 'İzmir merkez': [27.14, 38.42], Bergama: [27.18, 39.12], Kınık: [27.38, 39.09], Ödemiş: [27.97, 38.23], Kiraz: [28.2, 38.23], Çeşme: [26.3, 38.32], Karaburun: [26.52, 38.64], Selçuk: [27.37, 37.95], Kemalpaşa: [27.42, 38.43], Dikili: [26.89, 39.07], Tire: [27.73, 38.09], Bozdağ: [28.1, 38.36], Bademli: [26.86, 39.2] };
  const dis = { Manisa: [27.43, 38.61], Turgutlu: [27.7, 38.5], Kuşadası: [27.26, 37.86], Aydın: [27.84, 37.85], Soma: [27.6, 39.19], Salihli: [28.14, 38.48], Ayvalık: [26.69, 39.31], Altınova: [26.79, 39.21] };
  for (const [n, p] of Object.entries(ic)) assert.ok(F.nbIn(p[0], p[1]), n + ' içeride olmalı');
  for (const [n, p] of Object.entries(dis)) assert.ok(!F.nbIn(p[0], p[1]), n + ' dışarıda olmalı');
});

test('KGM kaydı: sınır kutusu İzmir içindeyse seçilir', () => {
  assert.ok(F.nbIzKgm(['Bozdağ', 'Kar ve Tipi', 0, '35-01', 0, 5, '', '2026-12-09T10:00:00', '', 'D', [28.0, 38.3, 28.05, 38.35]]));
  assert.ok(!F.nbIzKgm(['Nemrut Dağı', 'Kar ve Tipi', 0, '02-06', 5, 14, '', '2026-12-04T10:00:00', '', 'PD', [38.726, 37.939, 38.763, 37.974]]));
  assert.ok(!F.nbIzKgm(['bozuk', 'x', 0, '', 0, 0, '', '', '', '', null]));
});

test('İzmir hava: kar, buzlanma ve yağmur günleri; bugün + 2 gün + tur günü', () => {
  const w = [
    [3, 61, 71, 3, 2, 3, 80, 3, 3, 95],          // kod
    [6, 4, -2, 5, 6, 7, 5, 6, 7, 1],             // en düşük (updater: temperature_2m_min önce)
    [12, 10, 4, 12, 13, 14, 12, 13, 14, 15],     // en yüksek
    [0, 80, 70, 0, 0, 0, 90, 0, 0, 60],          // yağış olasılığı
    [0, 6, 2, 0, 0, 0, 9, 0, 0, 4],              // mm
    [0, 0, 1.4, 0, 0, 0, 0, 0, 0, 0]             // kar cm
  ];
  const a = F.nbWxDays(w, '2026-12-10', '2026-12-10', ['2026-12-16']);
  assert.deepStrictEqual(a.map(x => x.ds), ['2026-12-11', '2026-12-12', '2026-12-16']);
  assert.ok(a[0].yag && !a[0].kar && a[0].rel === 1);
  assert.ok(a[1].kar && a[1].buz && !a[1].yag);
  assert.ok(a[2].tour && a[2].yag);
  // bugün tahminin 2. günüyse önceki günler atlanır; tahmin dışı tarih boş döner
  assert.deepStrictEqual(F.nbWxDays(w, '2026-12-10', '2026-12-12', []).map(x => x.ds), ['2026-12-12']);
  assert.deepStrictEqual(F.nbWxDays(w, '2026-12-10', '2026-12-25', []), []);
  assert.deepStrictEqual(F.nbWxDays(null, '2026-12-10', '2026-12-10', []), []);
});

test('live.json hava dizisinde İzmir 34. sırada (tr.json il listesi)', () => {
  const TR = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/tr.json'), 'utf8'));
  assert.strictEqual(TR.n[34][0], 'İzmir');
  assert.ok(s.includes('LV.tw[34]'));
});

test('Perşembe buluşması zili: 31.12.2026 atlanır, 14.01.2027 bildirilir, 17.12 etkilenmez (BUL_ATLA)', () => {
  const bl = /const BUL=\{[^\n]*?\};/.exec(s)[0], at = /const BUL_ATLA=\[[^\]]*\];/.exec(s)[0];
  const RD = Date; class FD extends RD { constructor(...a) { if (a.length) super(...a); else super(RD.parse('2026-12-28T09:00:00+03:00')); } static now() { return RD.parse('2026-12-28T09:00:00+03:00'); } }
  const CL = { pub: { bilgi: { yer: 'Kordon Motor Cafe', yerEski: '288 Pub & Kitchen', yerT: RD.parse('2026-12-10T12:00:00+03:00') } } };
  const B = new Function('Date', 'CL', bl + at + "const bulURL='';const nbTxD=x=>x;" + grab('bulGun') + grab('bulNextDs') + grab('bulPrevEnd') + grab('nbBul') + ';return {nbBul,bulNextDs,BUL_ATLA}')(FD, CL);
  assert.deepStrictEqual(B.BUL_ATLA, ['2026-12-31']);
  for (const ds of ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-10']) assert.strictEqual(B.nbBul(ds), null, ds + ' bildirim olmamalı');
  const k = ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14'].map(ds => { const r = B.nbBul(ds); assert.ok(r, ds + ' bildirim olmalı'); return r.k; });
  // mekan 10.12'de değişti, önceki gerçek buluşma 17.12: 14.01 için "değişti" değil
  assert.deepStrictEqual(k, ['bl|2027-01-11|3|Kordon Motor Cafe', 'bl|2027-01-12|2|Kordon Motor Cafe', 'bl|2027-01-13|1|Kordon Motor Cafe', 'bl|2027-01-14|0|Kordon Motor Cafe']);
  assert.deepStrictEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'].map(ds => B.nbBul(ds).k.split('|').slice(1, 3).join('|')), ['2026-12-14|3', '2026-12-15|2', '2026-12-16|1', '2026-12-17|0']);
  assert.ok(B.nbBul('2026-12-17').red, '17.12 için mekan değişikliği uyarısı korunur');
  for (const ds of ['2026-12-18', '2026-12-21', '2026-12-31']) assert.strictEqual(B.bulNextDs(ds).toLocaleDateString('sv'), '2027-01-14', ds);
});
