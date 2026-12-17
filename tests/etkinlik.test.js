'use strict';
// Genel etkinlikler (Emre'nin isteği, 2026-12-17): etk/{uid} yalnız onaylı üyelere; kişi yalnız kendi belgesine yazar;
// etkinlik fotoğrafları (fa–fd, r='ev|sahip|kimlik') onaysıza görünmez; telefon bildirimi etkinlik adını ve #git/etk bağlantısını kullanır.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advetk-'));
const SECRET = 'etk-test-secret';
const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
const jpg = 'data:image/jpeg;base64,' + Buffer.alloc(30).toString('base64');
const ev = { id: 'e1', ad: 'Kahvaltı sürüşü', tarih: '2026-12-20', t: 1 };
const S = { v: 1, secret: SECRET,
  users: { u2: { email: 'ali@ornek.com', name: 'Ali Kaya' }, u3: { email: 'ayse@ornek.com', name: 'Ayşe' }, u4: { email: 'yeni@ornek.com', name: 'Yeni' } },
  emails: { 'ali@ornek.com': 'u2', 'ayse@ornek.com': 'u3', 'yeni@ornek.com': 'u4' }, sessions: {}, codes: {},
  data: { pub: { onayli: { data: { ids: ['u2', 'u3'] } } }, onay: { u2: { data: { ok: true } }, u3: { data: { ok: true } } },
    etk: { u2: { data: { items: [ev] } } },
    fa: { u3: { data: { items: [{ id: 'f9', r: 'ev|kulup|b48', img: jpg, th: jpg, t: 1 }] } } } } };
for (const [t, u] of [['tok2', 'u2'], ['tok3', 'u3'], ['tok4', 'u4']]) S.sessions[h('s', t)] = { uid: u, exp: Date.now() + 864e5, t: Date.now() };
fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
Object.assign(process.env, { DATA_DIR: dir, SECRET, UPDATER: 'off', PUSH: 'off' });
const { server } = require('../server');
const { RULES } = require('../api/index');

test('etkinlikler: okuma yalnız onaylı üyelere, yazma yalnız kendi belgesine, boyut sınırı', async () => {
  assert.deepStrictEqual(RULES.etk, { read: 'member', write: 'owner', self: { read: 'login', write: 'member' } });
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const req = (m, p, tok, body) => fetch(base + p, { method: m, headers: { 'X-Adv': '1', 'Content-Type': 'application/json', ...(tok ? { Cookie: 'adv_s=' + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  try {
    // ziyaretçi ve onay bekleyen okuyamaz
    for (const tok of [null, 'tok4']) {
      const r = await req('GET', '/api/db/etk', tok); const j = await r.json().catch(() => ({}));
      assert.ok(r.status >= 400 || !(j.docs || []).some(d => d.id === 'u2'), (tok || 'ziyaretçi') + ': başkasının etkinliğini göremez');
      assert.ok((await req('GET', '/api/db/etk/u2', tok)).status >= 400, (tok || 'ziyaretçi') + ': tek belge de kapalı');
    }
    // onaylı üye okur
    const m = await (await req('GET', '/api/db/etk', 'tok3')).json();
    assert.ok(m.docs.some(d => d.id === 'u2' && d.data.items[0].ad === 'Kahvaltı sürüşü'), 'onaylı üye görür');
    // kendi belgesine yazar, başkasınınkine yazamaz
    assert.strictEqual((await req('PUT', '/api/db/etk/u3', 'tok3', { items: [{ id: 'x1', ad: '48. Buluşma sonrası', tarih: '2026-12-17', t: Date.now() }] })).status, 200, 'kendi belgesi');
    assert.strictEqual((await req('PUT', '/api/db/etk/u2', 'tok3', { items: [] })).status, 403, 'başkasının belgesi');
    // onay bekleyen kendi belgesine de yazamaz (etkinliği onaylı üyeler açar)
    assert.strictEqual((await req('PUT', '/api/db/etk/u4', 'tok4', { items: [] })).status, 403, 'onay bekleyen yazamaz');
    assert.strictEqual((await req('PUT', '/api/db/etk/u3', null, { items: [] })).status, 401, 'ziyaretçi yazamaz');
    // boyut sınırı
    const big = { items: Array.from({ length: 600 }, (_, i) => ({ id: 'b' + i, ad: 'x'.repeat(80), tarih: '2026-12-17', not: 'y'.repeat(500), t: i })) };
    assert.strictEqual((await req('PUT', '/api/db/etk/u3', 'tok3', big)).status, 413, 'çok büyük belge reddedilir');
    // etkinlik fotoğrafı onaysıza görünmez, onaylıya görünür
    const p4 = await req('GET', '/api/db/fa', 'tok4'); const j4 = await p4.json().catch(() => ({}));
    assert.ok(p4.status >= 400 || !(j4.docs || []).some(d => d.id === 'u3'), 'onay bekleyen etkinlik fotoğrafını göremez');
    const p0 = await req('GET', '/api/db/fa'); const j0 = await p0.json().catch(() => ({}));
    assert.ok(p0.status >= 400 || !(j0.docs || []).length, 'ziyaretçi etkinlik fotoğrafını göremez');
    const p2 = await (await req('GET', '/api/db/fa', 'tok2')).json();
    assert.ok(p2.docs.some(d => d.id === 'u3' && d.data.items[0].r === 'ev|kulup|b48'), 'onaylı üye görür');
  } finally { server.close(); }
});

test('telefon bildirimi: etkinlik fotoğrafı adıyla ve #git/etk bağlantısıyla; olmayan etkinlik adsız', () => {
  process.env.PUSH_START_MS = '999999';
  const { createPush } = require('../api/push');
  const S2 = { users: { u2: { name: 'Ali' } }, data: { etk: { u2: { data: { items: [ev] } } } } };
  const P = createPush({ S: S2, save() {}, publicUrl: 'https://adventureizmir.com', levelOf: () => 2, indexFile: path.join(__dirname, '../public/index.html'), liveFile: path.join(dir, 'yok.json'), log: { warn() {} } });
  assert.deepStrictEqual(P._yer('ev|kulup|b48'), ['“48. Buluşma” etkinliği', '/#git/etk/kulup/b48']);
  assert.deepStrictEqual(P._yer('ev|u2|e1'), ['“Kahvaltı sürüşü” etkinliği', '/#git/etk/u2/e1']);
  assert.deepStrictEqual(P._yer('ev|u2|yok'), ['bir etkinlik', '/#git/etk/u2/yok']);
  assert.ok(P._site().etk.some(x => x.id === 'b48'), 'ETK0 okunur');
});
