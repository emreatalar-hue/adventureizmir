'use strict';
// Telefon bildirimi olayları: sitedeki kulüp turu / rota verisinin okunması, İzmir KGM ve hava uyarıları, gece bekletme.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.PUSH_START_MS = '999999';
const { createPush } = require('../api/push');

function mk(extra = {}) {
  const S = { users: { u1: { name: 'Ayşe' }, u2: { name: 'Ali' } }, data: {}, ...extra };
  const msgs = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advpo-'));
  const P = createPush({ S, save() {}, publicUrl: 'https://adventureizmir.com', levelOf: () => 2, indexFile: path.join(__dirname, '../public/index.html'), liveFile: path.join(dir, 'live.json'), log: { warn() {} } });
  return { S, P, msgs, dir };
}

test('site verisi: iki kulüp turu, rota önerileri ve geçmiş tur adları okunur', () => {
  const { P } = mk(); P.checkSite(); const s = P._site();
  assert.deepStrictEqual(s.pz.map(p => p.v), ['PZ', 'PZ2']);
  assert.ok(s.pz.every(p => /^\d{4}-\d{2}-\d{2}$/.test(p.date) && p.name.length > 3));
  assert.ok(s.routes.length >= 10 && s.routes.every(r => r.id && r.name));
  assert.strictEqual(s.arch['t-datca'], 'Datça');
});

test('KGM: ilk okumada taban alınır, sonra yalnız yeni İzmir kayıtları; hava uyarısı bir kez', () => {
  process.env.PUSH_QUIET = 'off';
  const { S, P, dir } = mk();
  const today = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Istanbul' });
  const fetched = new Date().toISOString().slice(0, 16);
  const kg = (n, bb) => [n, 'Kar ve Tipi', 0, '35-01', 0, 5, 'Zincirsiz geçilmez', '2026-12-09T10:00', fetched, 'D', bb];
  const tw = []; tw[34] = [[3, 71, 3, 3, 3, 3, 3, 3, 3, 3], [5, -1, 5, 5, 5, 5, 5, 5, 5, 5], [12, 4, 12, 12, 12, 12, 12, 12, 12, 12], [0, 80, 0, 0, 0, 0, 0, 0, 0, 0], [0, 2, 0, 0, 0, 0, 0, 0, 0, 0], [0, 1.2, 0, 0, 0, 0, 0, 0, 0, 0]];
  const write = kgm => { fs.writeFileSync(path.join(dir, 'live.json'), JSON.stringify({ d0: today, tw, kgm })); const t = new Date(Date.now() + Math.random() * 1e6); fs.utimesSync(path.join(dir, 'live.json'), t, t); };
  // gönderilen olaylar S.pushSeen'den izlenir (abone olmadığı için ağa çıkılmaz)
  write([kg('Bozdağ', [28.0, 38.3, 28.05, 38.35]), kg('Nemrut', [38.7, 37.9, 38.8, 38.0])]);
  P.checkLive();
  const keys = () => Object.keys(S.pushSeen);
  assert.ok(keys().some(k => k.startsWith('kgm|Bozdağ')), 'İzmir kaydı taban olarak işaretlendi');
  assert.ok(!keys().some(k => k.startsWith('kgm|Nemrut')), 'İzmir dışı kayıt alınmaz');
  const hv = keys().filter(k => k.startsWith('hv|')); assert.deepStrictEqual(hv.length, 1, 'yarın için kar + buzlanma uyarısı');
  const n0 = keys().length;
  write([kg('Bozdağ', [28.0, 38.3, 28.05, 38.35]), kg('Kemalpaşa – Turgutlu', [27.4, 38.4, 27.45, 38.45])]);
  P.checkLive();
  assert.ok(keys().some(k => k.startsWith('kgm|Kemalpaşa')), 'yeni İzmir kaydı duyuruldu'); assert.strictEqual(keys().length, n0 + 1, 'hava tekrar gönderilmez');
});

test('Perşembe buluşması: 3-2-1 gün kala ve buluşma günü bir kez; mekan değişince yeni anahtar; tür bul', () => {
  process.env.PUSH_QUIET = 'off';
  const { S, P } = mk(); P.checkSite();
  assert.strictEqual(P._site().bul.base, '2026-12-03');
  const at = ds => Date.parse(ds + 'T09:00:00+03:00');
  const bl = () => Object.keys(S.pushSeen).filter(k => k.startsWith('bl|')).sort();
  for (const ds of ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21']) P.checkBul(at(ds));
  P.checkBul(at('2026-12-14'));   // aynı gün ikinci kez gönderilmez
  assert.deepStrictEqual(bl(), ['bl|2026-12-14|3|288 Pub & Kitchen', 'bl|2026-12-15|2|288 Pub & Kitchen', 'bl|2026-12-16|1|288 Pub & Kitchen', 'bl|2026-12-17|0|288 Pub & Kitchen']);
  S.data.pub = { bilgi: { data: { yer: 'Kordon Motor Cafe', saat: '20:00', yerEski: '288 Pub & Kitchen', yerT: Date.parse('2026-12-10T12:00:00+03:00') } } };
  P.checkBul(at('2026-12-28'));
  assert.ok(bl().includes('bl|2026-12-28|3|Kordon Motor Cafe'));
  const { CATS } = require('../api/push'); assert.ok(CATS.includes('bul'));
});
