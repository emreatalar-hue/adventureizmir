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

// ---------- Grup turu rotası (Emre'nin kararı, 2026-12-20) ----------
// Turu açan kendi rotasını ekler (Google Haritalar bağlantısı ya da planlayıcı rotası); Türkiye dışı rota kabul edilmez.
// Rota, km ve katılanlar bütün onaylı üyelere görünür; canlı konum yalnız katılanlara. Biten tur silinmez.
const pathR = require('node:path');
const { createTr } = require('../api/trsinir');
const TRF = pathR.join(__dirname, '..', 'public', 'data', 'tr.json');
function kurR() {
  let T = Date.UTC(2026, 11, 20, 6, 0, 0);
  const S = {}; const G = createGrup({ S, save: () => {}, now: () => T, tr: () => createTr(TRF) });
  return { G, S, at: ms => { T += ms; }, get t() { return T; } };
}
const IZ_OD = 'https://www.google.com/maps/dir/%C4%B0zmir/%C3%96demi%C5%9F/';

test('grup turu rotası: Google Haritalar bağlantısı okunur, Türkiye dışı ve kötü bağlantı reddedilir', () => {
  const k = kurR(), { G, S } = k;
  const r = G.create('a', { name: 'Ödemiş turu', start: k.t + 3600e3, src: 'gm', u: IZ_OD, rn: 'İzmir – Ödemiş' });
  assert.strictEqual(r.code, 200, r.error);
  assert.strictEqual(r.tour.src, 'gm'); assert.ok(r.tour.pts.length >= 2); assert.ok(r.tour.km > 50 && r.tour.km < 120, 'km noktalardan: ' + r.tour.km);
  assert.strictEqual(r.tour.u, IZ_OD); assert.strictEqual(r.tour.rn, 'İzmir – Ödemiş');
  const n0 = Object.keys(S.grup).length;
  const dis = G.create('a', { name: 'Atina', start: k.t, src: 'gm', u: 'https://www.google.com/maps/dir/38.4192,27.1287/37.98,23.72/' });
  assert.strictEqual(dis.code, 400); assert.match(dis.error, /Türkiye içinde olmalı/);
  assert.match(G.create('a', { name: 'Atina', start: k.t, src: 'gm', u: 'https://www.google.com/maps/dir/İzmir/Atina' }).error, /Bağlantı okunamadı/);
  for (const u of ['http://www.google.com/maps/dir/İzmir/Ödemiş', 'javascript:alert(1)', 'https://evil.example/maps/dir/İzmir/Ödemiş', 'https://www.google.com.evil.com/maps/dir/İzmir/Ödemiş', 'https://www.google.com/maps/dir/İzmir/Ödemiş/' + 'x'.repeat(600), '', 'https://maps.app.goo.gl/cozulmemis'])
    assert.strictEqual(G.create('a', { name: 'Kötü bağlantı', start: k.t, src: 'gm', u }).code, 400, u.slice(0, 60));
  assert.strictEqual(Object.keys(S.grup).length, n0, 'reddedilen tur kaydedilmez');
  // kısa bağlantı, Yol Pasaportu'yla aynı biçimde çözüm önbelleğinden (S.gmc) okunur
  S.gmc = { 'https://maps.app.goo.gl/abc123': 'https://www.google.com/maps/dir/38.4192,27.1287/38.2269,27.9714/' };
  assert.strictEqual(G.create('a', { name: 'Kısa bağlantı', start: k.t, src: 'gm', u: 'https://maps.app.goo.gl/abc123' }).code, 200);
});

test('grup turu rotası: planlayıcı çizgisi doğrulanır', () => {
  const k = kurR(), { G } = k;
  const geo = Array.from({ length: 300 }, (_, i) => [27.1 + i * 0.003, 38.4 - i * 0.0006]);
  const r = G.create('a', { name: 'Planlayıcı', start: k.t, src: 'pl', geo, rn: 'Kendi rotam' });
  assert.strictEqual(r.code, 200, r.error); assert.strictEqual(r.tour.geo.length, 300); assert.ok(r.tour.km > 50);
  assert.strictEqual(G.create('a', { name: 'Çok nokta', start: k.t, src: 'pl', geo: [...geo, [27, 38]] }).code, 400, '301 nokta');
  assert.strictEqual(G.create('a', { name: 'Sayısal değil', start: k.t, src: 'pl', geo: [[27.1, 38.4], ['27.2', 38.5]] }).code, 400);
  assert.strictEqual(G.create('a', { name: 'Sayısal değil', start: k.t, src: 'pl', geo: [[27.1, 38.4], [NaN, 38.5]] }).code, 400);
  assert.strictEqual(G.create('a', { name: 'Tek nokta', start: k.t, src: 'pl', geo: [[27.1, 38.4]] }).code, 400);
  const d = G.create('a', { name: 'Yurt dışı', start: k.t, src: 'pl', geo: [[27.1, 38.4], [23.72, 37.98]] });
  assert.strictEqual(d.code, 400); assert.match(d.error, /Türkiye içinde olmalı/);
});

test('grup turu: rota ve katılanlar katılmayana görünür, canlı konum ve özel alanlar görünmez; biten tur kalır', () => {
  const k = kurR(), { G, S } = k;
  const id = G.create('a', { name: 'Ödemiş turu', start: k.t, src: 'gm', u: IZ_OD }).tour.id;
  G.join('b', id); G.pos('a', id, { lat: 38.45, lon: 27.21 });
  const t = G.list('c').find(x => x.id === id);
  for (const f of ['pts', 'u', 'km', 'ppl']) assert.ok(t[f], f + ' var');
  assert.deepStrictEqual(t.ppl, ['a', 'b']); assert.strictEqual(t.joined, false);
  for (const f of ['sec', 'kat', 'jt', 'ek', 'people']) assert.ok(!(f in t), f + ' yok');
  assert.strictEqual(G.view('c', id, true).code, 403, 'canlı konum yalnız katılana');
  assert.strictEqual(G.rota('c', id).tour.pts.length, 2);
  G.finish('a', id, false);
  k.at(30 * 864e5); G.sweep();
  assert.ok(S.grup[id], 'biten tur silinmez');
  const e = G.list('c').find(x => x.id === id); assert.ok(e && e.end && e.km, 'listede km ile');
  // planlayıcı rotalı eski tur: çizgi listede yok, /rota ile gelir
  const id2 = G.create('a', { name: 'Plan', start: k.t, src: 'pl', geo: [[27.1, 38.4], [27.5, 38.3]] }).tour.id; G.finish('a', id2, false);
  k.at(8 * 864e5);
  const e2 = G.list('c').find(x => x.id === id2); assert.strictEqual(e2.geo, null); assert.strictEqual(e2.gx, 1);
  assert.strictEqual(G.rota('c', id2).tour.geo.length, 2);
});

test('HTTP: grup turu rotası onaylı üyelere; canlı konum katılmayana kapalı', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advgr-')), SECRET = 'grup-rota-test';
  const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
  const S = { v: 1, secret: SECRET, users: { u1: { email: 'a@ornek.com', name: 'Ali' }, u2: { email: 'b@ornek.com', name: 'Banu' }, u4: { email: 'c@ornek.com', name: 'Yeni' } },
    emails: { 'a@ornek.com': 'u1', 'b@ornek.com': 'u2', 'c@ornek.com': 'u4' }, sessions: {}, codes: {},
    data: { pub: { onayli: { data: { ids: ['u1', 'u2'] } } }, onay: { u1: { data: { ok: true } }, u2: { data: { ok: true } } } } };
  for (const [t, u] of [['t1', 'u1'], ['t2', 'u2'], ['t4', 'u4']]) S.sessions[h('s', t)] = { uid: u, exp: Date.now() + 864e5, t: Date.now() };
  fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
  const env0 = { ...process.env };
  Object.assign(process.env, { DATA_DIR: dir, SECRET, UPDATER: 'off', PUSH: 'off' });
  delete require.cache[require.resolve('../server')]; delete require.cache[require.resolve('../api/index')];
  const { server } = require('../server');
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const req = (m, p, tok, body) => fetch(base + p, { method: m, headers: { 'X-Adv': '1', 'Content-Type': 'application/json', ...(tok ? { Cookie: 'adv_s=' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  try {
    const c = await req('POST', '/api/grup', 't1', { name: 'Ödemiş turu', start: Date.now() + 3600e3, src: 'gm', u: IZ_OD });
    assert.strictEqual(c.status, 200); const id = (await c.json()).tour.id;
    const d = await req('POST', '/api/grup', 't1', { name: 'Yurt dışı', start: Date.now() + 3600e3, src: 'gm', u: 'https://www.google.com/maps/dir/38.4192,27.1287/37.98,23.72/' });
    assert.strictEqual(d.status, 400); assert.match((await d.json()).error, /Türkiye içinde olmalı/);
    const pl = await req('POST', '/api/grup', 't1', { name: 'Plan', start: Date.now() + 3600e3, src: 'pl', geo: Array.from({ length: 300 }, (_, i) => [27.1 + i * 0.003, 38.4]) });
    assert.strictEqual(pl.status, 200, 'gövde sınırı 300 noktaya yeter');
    const L = await (await req('GET', '/api/grup', 't2')).json(); const t = L.tours.find(x => x.id === id);
    assert.ok(t.pts.length >= 2 && t.u && t.km > 0 && t.ppl.includes('u1')); assert.ok(!('sec' in t) && !('kat' in t));
    assert.ok(!L.tours.some(x => x.name === 'Yurt dışı'), 'reddedilen tur yok');
    assert.strictEqual((await req('GET', '/api/grup/' + id, 't2')).status, 403, 'katılmayan canlı haritayı göremez');
    assert.strictEqual((await req('GET', '/api/grup/' + id + '/rota', 't2')).status, 200);
    assert.strictEqual((await req('GET', '/api/grup', null)).status, 401);
    assert.strictEqual((await req('GET', '/api/grup', 't4')).status, 403);
    assert.strictEqual((await req('GET', '/api/grup/' + id + '/rota', 't4')).status, 403);
  } finally { server.close(); for (const k of ['DATA_DIR', 'SECRET', 'UPDATER', 'PUSH']) { if (k in env0) process.env[k] = env0[k]; else delete process.env[k]; } }
});

test('istemci: Google ve Apple Haritalar bağlantıları (index.html)', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(pathR.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const pick = n => { const m = new RegExp('^const ' + n + '=.*$', 'm').exec(html); assert.ok(m, n); return m[0]; };
  const src = ['grLinkPts', 'grLL', 'grGmURL', 'grApURL', 'grUok'].map(pick).join('\n');
  const F = new Function(src + '\nreturn {grLinkPts,grGmURL,grApURL,grUok};')();
  const P = [[27.1287, 38.4192], [27.5, 38.3], [27.9714, 38.2269]];
  assert.strictEqual(F.grGmURL(P), 'https://www.google.com/maps/dir/?api=1&origin=38.41920,27.12870&destination=38.22690,27.97140&waypoints=38.30000%2C27.50000&travelmode=driving');
  assert.strictEqual(F.grApURL(P), 'https://maps.apple.com/?saddr=38.41920,27.12870&daddr=38.30000,27.50000+to:38.22690,27.97140&dirflg=d');
  const long = Array.from({ length: 300 }, (_, i) => [27 + i / 100, 38]);
  const u = new URL(F.grGmURL(long)); assert.strictEqual(u.searchParams.get('waypoints').split('|').length, 8, 'en çok 8 ara nokta');
  assert.strictEqual(F.grGmURL([P[0]]), ''); assert.strictEqual(F.grApURL(null), '');
  assert.ok(F.grUok('https://maps.app.goo.gl/abc') && F.grUok(IZ_OD) && F.grUok('https://maps.google.com.tr/maps/dir/a/b'));
  for (const x of ['javascript:alert(1)', 'http://www.google.com/maps', 'https://google.com.evil.com/maps', 'https://www.google.com/maps/"onmouseover=x', 'https://user@www.google.com/maps']) assert.ok(!F.grUok(x), x);
});

test('grup turu km: yol km\'si kuş uçuşuyla sınanır; yoksa kuş uçuşu (≈)', () => {
  const k = kurR(), { G } = k;
  const kus = G.create('a', { name: 'Kuş', start: k.t, src: 'gm', u: IZ_OD }).tour;
  assert.ok(kus.km > 50 && kus.kk === 1, 'km yoksa kuş uçuşu, yaklaşık');
  const yol = G.create('a', { name: 'Yol', start: k.t, src: 'gm', u: IZ_OD, km: 112 }).tour;
  assert.strictEqual(yol.km, 112, 'geçerli yol km\'si saklanır'); assert.strictEqual(yol.kk, 0);
  const asiri = G.create('a', { name: 'Aşırı', start: k.t, src: 'gm', u: IZ_OD, km: 5000 }).tour;
  assert.ok(Math.abs(asiri.km - kus.km * 2.5) <= 2, 'kuş×2,5\'e kırpılır: ' + asiri.km);
  assert.strictEqual(G.create('a', { name: 'Küçük', start: k.t, src: 'gm', u: IZ_OD, km: 3 }).tour.km, kus.km, 'kuştan küçük olamaz');
  const ys = G.create('a', { name: 'Yazı', start: k.t, src: 'gm', u: IZ_OD, km: '112' }).tour; assert.strictEqual(ys.km, kus.km); assert.strictEqual(ys.kk, 1, 'sayı değilse kuş');
  const geo = [[27.1, 38.4], [27.5, 38.3]];
  const pl = G.create('b', { name: 'Plan', start: k.t, src: 'pl', geo, km: 48 }).tour; assert.strictEqual(pl.km, 48); assert.strictEqual(pl.kk, 0);
});

test('grup turu km: serbest sürüş ve kulüp rotasında istemcinin km\'si saklanmaz', () => {
  const k = kurR(), { G, S } = k;
  const s = G.create('a', { name: 'Serbest', start: k.t, km: 3000 }).tour;
  assert.strictEqual(s.km, null); assert.strictEqual(S.grup[s.id].km, null);
  const r = G.create('a', { name: 'Kulüp rotası', start: k.t, rid: 'yk01', km: 3000 }).tour;
  assert.strictEqual(r.km, null, 'rid km\'si sayfada rota verisinden okunur'); assert.strictEqual(r.rid, 'yk01');
  const x = G.create('a', { name: 'Yanlış kaynak', start: k.t, src: 'zz', km: 999 }).tour; assert.strictEqual(x.km, null);
});

test('istemci: pasaport grup km kuralı (index.html grKmV/grStKm)', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(pathR.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const pick = n => { const m = new RegExp('^const ' + n + '=.*$', 'm').exec(html); assert.ok(m, n); return m[0]; };
  const F = new Function('D', 'CL', ['grKmV', 'grStKm', 'grKm'].map(pick).join('\n') + '\nreturn {grKmV,grStKm,grKm};')(
    { routes: [{ id: 'yk01', km: 317 }] }, { uye: { dam: { pp: ['yk01'] }, yok: { pp: [] } } });
  assert.strictEqual(F.grStKm({ rid: 'yk01', km: 3000 }, 'yok'), 317, 'rid → rotanın km\'si (istemci km\'si değil)');
  assert.strictEqual(F.grStKm({ rid: 'yk01' }, 'dam'), 0, 'damgalayan katılımcıya km eklenmez');
  assert.strictEqual(F.grStKm({ rid: 'bilinmeyen', km: 50 }, 'yok'), 0);
  assert.strictEqual(F.grStKm({ src: 'gm', km: 109 }, 'dam'), 109);
  assert.strictEqual(F.grStKm({ src: 'pl', km: 164 }, 'yok'), 164);
  assert.strictEqual(F.grStKm({ km: 3000 }, 'yok'), 0, 'serbest sürüş → 0 (eski kayıtlar dahil)');
  assert.strictEqual(F.grKm({ km: 3000 }), '', 'serbest sürüşte km gösterilmez');
  assert.match(F.grKm({ src: 'gm', km: 76, kk: 1 }), /^≈ 76 km$/);
  assert.match(F.grKm({ rid: 'yk01' }), /^317 km$/);
});

test('grup turu: yönetici katılımcı ppo\'da (yalnız uid, e-posta yok)', () => {
  let T = Date.UTC(2026, 11, 20, 6, 0, 0); const S = {};
  const G = createGrup({ S, save: () => {}, now: () => T, isAdm: x => x === 'adm' });
  const id = G.create('a', { name: 'Yönetici de var', start: T }).tour.id; G.join('adm', id); G.join('b', id);
  const t = G.list('c').find(x => x.id === id);
  assert.deepStrictEqual(t.ppo, ['adm']); assert.deepStrictEqual(t.ppl, ['a', 'adm', 'b']);
  assert.ok(!/@/.test(JSON.stringify(t)), 'e-posta yok');
  const G2 = createGrup({ S: {}, save: () => {}, now: () => T });
  assert.deepStrictEqual(G2.create('a', { name: 'Yöneticisiz', start: T }).tour.ppo, []);
});

test('HTTP: yönetici uid\'i ppo\'da, e-postası yanıtta yok', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advgo-')), SECRET = 'grup-ppo-test';
  const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
  const S = { v: 1, secret: SECRET, users: { u1: { email: 'a@ornek.com', name: 'Ali' }, u9: { email: 'yonetici@ornek.com', name: 'Yönetici' } },
    emails: { 'a@ornek.com': 'u1', 'yonetici@ornek.com': 'u9' }, sessions: {}, codes: {}, data: { pub: { onayli: { data: { ids: ['u1'] } } }, onay: { u1: { data: { ok: true } } } } };
  for (const [t, u] of [['t1', 'u1'], ['t9', 'u9']]) S.sessions[h('s', t)] = { uid: u, exp: Date.now() + 864e5, t: Date.now() };
  fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
  const env0 = { ...process.env };
  Object.assign(process.env, { DATA_DIR: dir, SECRET, UPDATER: 'off', PUSH: 'off', ADMIN_EMAILS: 'yonetici@ornek.com' });
  delete require.cache[require.resolve('../server')]; delete require.cache[require.resolve('../api/index')];
  const { server } = require('../server');
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const req = (m, p, tok, body) => fetch(base + p, { method: m, headers: { 'X-Adv': '1', 'Content-Type': 'application/json', Cookie: 'adv_s=' + tok }, body: body ? JSON.stringify(body) : undefined });
  try {
    const id = (await (await req('POST', '/api/grup', 't1', { name: 'Ortak tur', start: Date.now() })).json()).tour.id;
    assert.strictEqual((await req('POST', '/api/grup/' + id + '/katil', 't9')).status, 200);
    const txt = await (await req('GET', '/api/grup', 't1')).text(); const t = JSON.parse(txt).tours.find(x => x.id === id);
    assert.deepStrictEqual(t.ppo, ['u9']); assert.ok(!txt.includes('@'), 'e-posta yok');
  } finally { server.close(); for (const k of ['DATA_DIR', 'SECRET', 'UPDATER', 'PUSH', 'ADMIN_EMAILS']) { if (k in env0) process.env[k] = env0[k]; else delete process.env[k]; } }
});

test('istemci: pasaport sayımı ve kart notu aynı koşul (grCnt/grPpOk), yönetici sayılır', () => {
  const fs = require('node:fs');
  const html = fs.readFileSync(pathR.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const pick = n => { const m = new RegExp('^const ' + n + '=.*$', 'm').exec(html); assert.ok(m, n); return m[0]; };
  const F = new Function('isOk', ['grCnt', 'grPpOk'].map(pick).join('\n') + '\nreturn {grCnt,grPpOk};')(x => x === 'ok1' || x === 'ok2');
  const T = 1e12, g = { id: 'g1', start: T, end: T + 3600e3, ppl: ['ok1', 'adm', 'bek'], ppo: ['adm'] };
  assert.ok(F.grPpOk(g, 'ok1'), 'onaylı katılımcı');
  assert.ok(F.grPpOk(g, 'adm'), 'yönetici (onaylı listede olmasa da)');
  assert.ok(!F.grPpOk(g, 'bek'), 'onaysız katılımcı sayılmaz');
  assert.ok(!F.grPpOk(g, 'ok2'), 'ppl dışı');
  assert.ok(!F.grPpOk({ ...g, end: T - 1 }, 'ok1'), 'başlamadan biten tur');
  assert.ok(!F.grPpOk({ ...g, end: null }, 'ok1'), 'süren tur');
  assert.ok(!F.grPpOk({ ...g, ppo: undefined }, 'adm'), 'ppo yoksa yönetici sayılmaz');
  // pxStats ve kart notu bu işlevi kullanır
  assert.match(html, /g\.ppl\.forEach\(x=>\{if\(!grPpOk\(g,x\)\)return;/); assert.match(html, /grPpOk\(g,CL\.uid\)\?' · <span class="mute">pasaportuna eklendi/);
});
