'use strict';
// Grup turları: oluşturma, katılım, canlı konumun yalnız katılımcılara görünmesi, 5 dakikalık durma işareti
const test = require('node:test');
const assert = require('node:assert');
const { createGrup } = require('../api/grup');

function kur() {
  let T = Date.UTC(2026, 11, 13, 6, 0, 0);
  const S = {}; let saves = 0;
  const G = createGrup({ S, save: () => saves++, now: () => T });
  return { G, S, at: ms => { T += ms; }, get t() { return T; } };
}

test('tur açma, katılma, ayrılma ve bitirme', () => {
  const k = kur(), { G } = k;
  assert.strictEqual(G.create('a', { name: 'x', start: k.t }).code, 400, 'kısa ad');
  assert.strictEqual(G.create('a', { name: 'Pazar turu', start: 'yarın' }).code, 400, 'geçersiz zaman');
  const r = G.create('a', { name: 'Pazar turu', start: k.t + 3600e3, rid: 'yk01', km: 317 });
  assert.strictEqual(r.code, 200); const id = r.tour.id;
  assert.ok(r.tour.joined); assert.strictEqual(r.tour.n, 1);
  assert.strictEqual(G.join('b', id).code, 200); assert.strictEqual(G.join('b', id).tour.n, 2, 'iki kez katılım sayılmaz');
  assert.strictEqual(G.finish('b', id, false).code, 403, 'başkası bitiremez');
  assert.strictEqual(G.leave('b', id).code, 200);
  assert.strictEqual(G.finish('a', id, false).code, 200);
  assert.strictEqual(G.join('c', id).code, 404, 'biten tura katılınmaz');
});

test('canlı konumu yalnız katılımcılar görür; tur bitince konumlar silinir', () => {
  const k = kur(), { G } = k;
  const id = G.create('a', { name: 'Köy turu', start: k.t }).tour.id;
  G.join('b', id);
  assert.strictEqual(G.pos('c', id, { lat: 38.45, lon: 27.21 }).code, 403, 'katılımcı olmayan konum gönderemez');
  assert.strictEqual(G.pos('a', id, { lat: 'x', lon: 27.21 }).code, 400);
  assert.strictEqual(G.pos('a', id, { lat: 38.45, lon: 27.21, acc: 10 }).code, 200);
  assert.strictEqual(G.view('c', id, false).code, 403, 'katılımcı olmayan göremez');
  const v = G.view('b', id, false); assert.strictEqual(v.code, 200);
  assert.deepStrictEqual(v.people.find(x => x.uid === 'a').p, [27.21, 38.45]);
  assert.strictEqual(G.view('c', id, true).code, 403, 'katılmayan yönetici de göremez');
  G.finish('a', id, false);
  assert.strictEqual(G.live.has(id), false, 'konumlar silindi');
});

test('5 dakikadan uzun durma işaretlenir, yeniden hareket edince geçmiş durak olur', () => {
  const k = kur(), { G } = k;
  const id = G.create('a', { name: 'Durma testi', start: k.t }).tour.id;
  const at = (lat, lon) => { k.at(30000); return G.pos('a', id, { lat, lon, acc: 10 }); };
  at(38.45, 27.21);
  for (let i = 0; i < 8; i++) at(38.4502, 27.2101);   // 4 dk, ~25 m içinde
  assert.strictEqual(G.view('a', id).people[0].stop, null, '4 dakikada henüz durma yok');
  for (let i = 0; i < 4; i++) at(38.4501, 27.2102);
  const s = G.view('a', id).people[0].stop; assert.ok(s, '6 dakikada durma işareti'); assert.deepStrictEqual(s.p, [27.21, 38.45]);
  at(38.47, 27.25);   // ~4 km ileri
  const p = G.view('a', id).people[0];
  assert.strictEqual(p.stop, null); assert.strictEqual(p.stops.length, 1, 'geçmiş durak saklandı');
});

test('konumu gelmeyen sürücü durmuş görünmez; kötü doğruluk durmayı bozmaz', () => {
  const k = kur(), { G } = k;
  const id = G.create('a', { name: 'Kilitli ekran', start: k.t }).tour.id;
  for (let i = 0; i < 5; i++) { k.at(30000); G.pos('a', id, { lat: 38.45 + i * 0.01, lon: 27.21, acc: 10 }); }
  k.at(6 * 60000);
  let p = G.view('a', id).people[0]; assert.strictEqual(p.stop, null, 'veri gelmiyor diye durdu sayılmaz'); assert.strictEqual(p.stale, true);
  G.pos('a', id, { lat: 38.6, lon: 27.21, acc: 10 });
  assert.strictEqual(G.view('a', id).people[0].stops.length, 0, 'sahte durak yok');
  for (let i = 0; i < 14; i++) { k.at(30000); G.pos('a', id, { lat: 38.6, lon: 27.21, acc: 10 }); }
  k.at(30000); G.pos('a', id, { lat: 38.62, lon: 27.21, acc: 2500 });
  p = G.view('a', id).people[0]; assert.ok(p.stop, 'kötü ölçüm durma işaretini silmez');
});

test('kaba doğruluklu ama hareket eden sürücü durmuş görünmez; kalp atışı durmayı sürdürür', () => {
  const k = kur(), { G } = k;
  const id = G.create('a', { name: 'Kaba konum', start: k.t }).tour.id;
  for (let i = 0; i < 14; i++) { k.at(30000); G.pos('a', id, { lat: 38.45 + i * 0.01, lon: 27.21, acc: 1500 }); }
  assert.strictEqual(G.view('a', id).people[0].stop, null, '13 km giden sürücü durmuş sayılmaz');
  const id2 = G.create('b', { name: 'Kalp', start: k.t }).tour.id;
  k.at(1000); G.pos('b', id2, { lat: 38.45, lon: 27.21, acc: 10 });
  for (let i = 0; i < 12; i++) { k.at(30000); G.pos('b', id2, { hb: 1 }); }
  const p = G.view('b', id2).people[0]; assert.ok(p.stop, 'yerinde bekleyen 6 dk sonra durmuş'); assert.strictEqual(p.stale, false);
});

test('biten turun canlı görünümü 404 döner', () => {
  const k = kur(), { G } = k;
  const id = G.create('a', { name: 'Biten', start: k.t }).tour.id; G.finish('a', id, false);
  assert.strictEqual(G.view('a', id).code, 404);
});

test('açan ayrılınca yönetim kalan katılımcıya geçer', () => {
  const k = kur(), { G, S } = k;
  const id = G.create('a', { name: 'Devir', start: k.t }).tour.id; G.join('b', id);
  G.leave('a', id); assert.strictEqual(S.grup[id].by, 'b'); assert.strictEqual(G.finish('b', id, false).code, 200);
});

test('tur 18 saat sonra kendiliğinden biter', () => {
  const k = kur(), { G, S } = k;
  const id = G.create('a', { name: 'Uzun tur', start: k.t }).tour.id;
  G.pos('a', id, { lat: 38.45, lon: 27.21 });
  k.at(19 * 3600e3); G.sweep();
  assert.ok(S.grup[id].end); assert.strictEqual(G.live.has(id), false);
  assert.strictEqual(G.pos('a', id, { lat: 38.45, lon: 27.21 }).code, 404);
});

test('HTTP: grup turları giriş ve onay ister', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'advg-'));
  process.env.UPDATER = 'off';
  delete require.cache[require.resolve('../server')];
  const { server } = require('../server');
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const r = await fetch(base + '/api/grup', { headers: { 'X-Adv': '1' } });
    assert.strictEqual(r.status, 401);
    const r2 = await fetch(base + '/api/grup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.strictEqual(r2.status, 403, 'X-Adv başlığı olmadan yazılamaz');
  } finally { server.close(); }
});

// Haritaya eklenen yerler (Emre'nin isteği, 2026-12-17): katılan ekler, katılmayan ekleyemez; çıkaran ekleyen ya da turu açan
test('grup turu: haritaya eklenen yerler, yetki ve sınırlar', () => {
  const { SEC_MAX } = require('../api/grup');
  const k = kur(), { G, S } = k;
  const id = G.create('a', { name: 'Rota turu', start: k.t, rid: 'yk01' }).tour.id;
  G.join('b', id);
  const yer = { k: 'g:ChIJPekihgPSuRQR3xgaYSFivm0', n: 'Thyateira Antik Kenti', ic: '🏛', p: [27.8362, 38.9202] };
  assert.strictEqual(G.secAdd('c', id, yer).code, 403, 'katılmayan ekleyemez');
  const r = G.secAdd('b', id, yer); assert.strictEqual(r.code, 200);
  assert.deepStrictEqual(r.tour.sec.map(s => [s.k, s.by]), [[yer.k, 'b']]);
  assert.strictEqual(G.secAdd('a', id, yer).tour.sec.length, 1, 'çift kayıt yok');
  assert.ok(!('sec' in G.list('c').find(x => x.id === id)), 'katılmayan seçimleri görmez');
  assert.strictEqual(G.list('a').find(x => x.id === id).sec.length, 1, 'katılan görür');
  assert.strictEqual(G.view('a', id).tour.sec.length, 1, 'canlı haritada da gelir');
  // doğrulama
  assert.strictEqual(G.secAdd('b', id, { ...yer, k: 'g:<script>' }).code, 400, 'geçersiz anahtar');
  assert.strictEqual(G.secAdd('b', id, { ...yer, k: 'c:27.1000,38.4000', n: 'x' }).code, 400, 'kısa ad');
  assert.strictEqual(G.secAdd('b', id, { ...yer, k: 'c:27.1000,38.4000', p: [2.35, 48.85] }).code, 400, 'bölge dışı konum');
  assert.strictEqual(G.secAdd('b', id, { ...yer, k: 'c:27.1000,38.4000', p: ['a', 38.4] }).code, 400, 'geçersiz konum');
  const u = G.secAdd('b', id, { k: 'c:27.1000,38.4000', n: 'A'.repeat(300) + '<b>', ic: '<img>', p: [27.1, 38.4] });
  assert.strictEqual(u.code, 200); const s2 = u.tour.sec[1];
  assert.strictEqual(s2.n.length, 80, 'ad 80 karaktere kısalır'); assert.strictEqual(s2.ic, '📍', 'izinsiz simge yerine 📍');
  // çıkarma yetkisi: ekleyen ya da turu açan
  G.join('d', id);
  assert.strictEqual(G.secDel('d', id, { k: yer.k }).code, 403, 'başka katılımcı çıkaramaz');
  assert.strictEqual(G.secDel('c', id, { k: yer.k }).code, 403, 'katılmayan çıkaramaz');
  assert.strictEqual(G.secDel('a', id, { k: yer.k }).code, 200, 'turu açan çıkarır');
  assert.strictEqual(G.secDel('b', id, { k: 'c:27.1000,38.4000' }).tour.sec.length, 0, 'ekleyen çıkarır');
  // en çok SEC_MAX yer
  for (let i = 0; i < SEC_MAX; i++) assert.strictEqual(G.secAdd('a', id, { k: `c:27.${String(1000 + i)},38.4000`, n: 'Yer ' + i, ic: '🍴', p: [27.1, 38.4] }).code, 200);
  assert.strictEqual(G.secAdd('a', id, { k: 'c:28.0000,38.4000', n: 'Fazla', ic: '🍴', p: [28, 38.4] }).code, 429, 'sınır');
  // rotasız turda yer eklenmez; tur bitince seçim silinir
  const id2 = G.create('a', { name: 'Serbest sürüş', start: k.t }).tour.id;
  assert.strictEqual(G.secAdd('a', id2, yer).code, 409);
  G.finish('a', id, false);
  assert.ok(!S.grup[id].sec, 'tur bitince silindi');
  assert.strictEqual(G.secAdd('a', id, yer).code, 404, 'biten tura eklenmez');
});

test('grup turu: süresi dolan turun yerleri temizlenir', () => {
  const k = kur(), { G, S } = k;
  const id = G.create('a', { name: 'Rota turu', start: k.t, rid: 'yk01' }).tour.id;
  G.secAdd('a', id, { k: 'c:27.1000,38.4000', n: 'Lokanta', ic: '🍴', p: [27.1, 38.4] });
  k.at(19 * 3600e3); G.sweep();
  assert.ok(S.grup[id] && S.grup[id].end && !S.grup[id].sec);
});

test('HTTP: haritaya eklenen yerler uçları giriş ister', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'advs-'));
  process.env.UPDATER = 'off';
  delete require.cache[require.resolve('../server')];
  const { server } = require('../server');
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const r = await fetch(base + '/api/grup/gabc/sec', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Adv': '1' }, body: '{}' });
    assert.strictEqual(r.status, 401);
  } finally { server.close(); }
});

test('grup turu: turu açan üye ekler ve çıkarır, yönetici siler', () => {
  const k = kur(), { G, S } = k, uye = x => ['b', 'c', 'd'].includes(x);
  const id = G.create('a', { name: 'Kısa dağ turu', start: k.t + 3600e3 }).tour.id;
  assert.strictEqual(G.add('b', id, ['c'], false, uye).code, 403, 'katılımcı ekleyemez');
  const r = G.add('a', id, ['b', 'b', 'x', '__proto__', 'a', 'c'], false, uye);
  assert.strictEqual(r.code, 200); assert.deepStrictEqual(r.added, ['b', 'c'], 'yalnız onaylı, turda olmayan üyeler, birer kez');
  assert.strictEqual(r.tour.n, 3);
  assert.strictEqual(G.add('a', id, [], false, uye).code, 400);
  assert.strictEqual(G.add('z', id, ['d'], true, uye).added[0], 'd', 'yönetici ekler');
  const v = G.view('b', id, false); assert.strictEqual(v.code, 200, 'eklenen üye canlı haritayı görür');
  assert.ok(v.people.find(x => x.uid === 'b').ek, 'eklendi işareti');
  assert.strictEqual(G.remove('b', id, 'c', false).code, 403, 'katılımcı çıkaramaz');
  assert.strictEqual(G.remove('a', id, 'a', false).code, 400, 'turu açan çıkarılamaz');
  assert.strictEqual(G.remove('a', id, 'c', false).code, 200); assert.ok(!S.grup[id].people.includes('c'));
  assert.strictEqual(G.view('c', id, false).code, 403, 'çıkarılan canlı konumu göremez');
  assert.strictEqual(G.del('a', id, false).code, 403, 'turu açan silemez');
  assert.strictEqual(G.del('z', id, true).code, 200); assert.ok(!S.grup[id], 'yönetici siler');
  assert.strictEqual(G.del('z', id, true).code, 404);
});
