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
