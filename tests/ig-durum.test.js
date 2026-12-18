'use strict';
// Instagram okuma (2026-12-17): hata türleri kısa ve güvenli yazılır, her denemede ig-durum.json güncellenir,
// /healthz instagram alanını verir, /api/ig/yenile ve /api/ig/durum yalnız yöneticiye açıktır. Ağa gerçek istek atılmaz.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const ig = require('../updater/instagram');
const { igBekleme } = require('../updater/scheduler');

const realFetch = global.fetch;
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(2000, 1)]);
const jsonRes = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'content-type': 'application/json' } });
const profil = edges => ({ data: { user: { edge_owner_to_timeline_media: { edges } } } });
const node = (code, ts, cap) => ({ node: { shortcode: code, thumbnail_src: 'https://cdn.example/' + code + '.jpg', taken_at_timestamp: ts, is_video: false, edge_media_to_caption: { edges: [{ node: { text: cap } }] } } });
// sahte fetch: Instagram profil adresleri için verilen yanıt, resimler için JPEG
function fake(igRes) {
  const calls = [];
  global.fetch = async (u) => {
    calls.push(String(u));
    if (/instagram\.com\/api\/v1\/users\/web_profile_info/.test(String(u))) return typeof igRes === 'function' ? igRes() : igRes.clone();
    if (/^https:\/\/cdn\.example\//.test(String(u))) return new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    throw new Error('beklenmeyen ağ isteği: ' + u);
  };
  return calls;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'advig-'));
const durum = d => JSON.parse(fs.readFileSync(path.join(d, 'ig-durum.json'), 'utf8'));
const sessiz = () => {};

test('Instagram: başarılı okuma ig.json ve ig-durum.json yazar', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  const d = tmp();
  fake(jsonRes(profil([node('AAAAA1', Date.UTC(2026, 11, 15, 10) / 1000, 'Kemalpaşa sabahı\n#adv'), node('BBBBB2', Date.UTC(2026, 11, 17, 9) / 1000, 'Yeni paylaşım')])));
  const r = await ig.guncelle({ dataDir: d, log: sessiz });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.n, 2); assert.strictEqual(r.enYeni, '2026-12-17'); assert.strictEqual(r.hata, null);
  const j = JSON.parse(fs.readFileSync(path.join(d, 'ig.json'), 'utf8'));
  assert.strictEqual(j.p.length, 2); assert.ok(fs.existsSync(path.join(d, 'igl', 'BBBBB2.jpg')));
  const s = durum(d);
  assert.strictEqual(s.n, 2); assert.strictEqual(s.enYeni, '2026-12-17'); assert.strictEqual(s.hata, null); assert.strictEqual(s.ardisik, 0);
  assert.ok(s.son && s.son === s.deneme, 'son başarılı okuma zamanı yazılır');
});

test('Instagram: hata türleri ayrılır, üst üste hata sayılır, son başarılı okuma korunur', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  const d = tmp();
  fake(jsonRes(profil([node('CCCCC3', Date.UTC(2026, 11, 10, 10) / 1000, 'Eski')])));
  await ig.guncelle({ dataDir: d, log: sessiz });
  const son = durum(d).son;
  const gizli = 'GIZLI-GOVDE-' + 'x'.repeat(30);
  const olgular = [
    [() => new Response(gizli, { status: 429, headers: { 'content-type': 'text/plain' } }), /HTTP 429/],
    [() => new Response(null, { status: 302, headers: { location: 'https://www.instagram.com/accounts/login/?next=' + gizli } }), /giriş yönlendirmesi \(HTTP 302\)/],
    [() => new Response('<!DOCTYPE html><html>' + gizli + '</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }), /Instagram giriş istedi/],
    [() => jsonRes(profil([])), /paylaşım listesi boş/],
    [() => new Response('', { status: 200, headers: { 'content-type': 'application/json' } }), /boş yanıt/],
    [() => new Response('{bozuk', { status: 200, headers: { 'content-type': 'application/json' } }), /beklenmeyen yanıt/],
    [() => new Response(gizli, { status: 401 }), /HTTP 401/]
  ];
  const errLog = console.error; console.error = sessiz; t.after(() => { console.error = errLog; });
  let i = 0;
  for (const [res, re] of olgular) {
    i++;
    const calls = fake(res);
    const r = await ig.guncelle({ dataDir: d, log: sessiz });
    assert.strictEqual(r.ok, false); assert.match(r.hata, re);
    assert.ok(calls.length <= 2, 'saatte en çok 2 istek');
    const s = durum(d);
    assert.match(s.hata, re); assert.strictEqual(s.ardisik, i); assert.strictEqual(s.son, son, 'son başarılı okuma korunur'); assert.strictEqual(s.enYeni, '2026-12-10');
    assert.ok(!JSON.stringify(s).includes('GIZLI'), 'yanıt gövdesi ya da başlık durum dosyasına yazılmaz');
    assert.ok(s.hata.length <= 80);
  }
  // ig.json bozulmaz; başarılı okumada sayaç sıfırlanır
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(d, 'ig.json'), 'utf8')).p.length, 1);
  fake(jsonRes(profil([node('DDDDD4', Date.UTC(2026, 11, 17, 10) / 1000, 'Yeni')])));
  const r = await ig.guncelle({ dataDir: d, log: sessiz });
  assert.strictEqual(r.ok, true); assert.strictEqual(durum(d).ardisik, 0); assert.strictEqual(durum(d).hata, null);
});

test('Instagram: zaman aşımı ve bağlantı hatası kısa yazılır', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  const errLog = console.error; console.error = sessiz; t.after(() => { console.error = errLog; });
  const d = tmp();
  global.fetch = async () => { const e = new Error('The operation was aborted due to timeout'); e.name = 'TimeoutError'; throw e; };
  assert.strictEqual((await ig.guncelle({ dataDir: d, log: sessiz })).hata, 'zaman aşımı');
  global.fetch = async () => { throw new TypeError('fetch failed 10.0.0.1'); };
  const r = await ig.guncelle({ dataDir: d, log: sessiz });
  assert.strictEqual(r.hata, 'bağlantı kurulamadı'); assert.strictEqual(r.ardisik, 2);
});

test('Instagram: bekleme saatte bir, üst üste hatada 1→2→4→6 saat', () => {
  assert.deepStrictEqual([0, 1, 2, 3, 4, 10].map(n => igBekleme(n) / 3600e3), [1, 1, 2, 4, 6, 6]);
});

test('Instagram: /api/ig/yenile ve /api/ig/durum yalnız yöneticiye; /healthz instagram alanı', async () => {
  const dir = tmp(), SECRET = 'ig-test-secret';
  const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
  const S = { v: 1, secret: SECRET,
    users: { u1: { email: 'yonetici@ornek.com', name: 'Yönetici' }, u2: { email: 'ali@ornek.com', name: 'Ali' } },
    emails: { 'yonetici@ornek.com': 'u1', 'ali@ornek.com': 'u2' }, sessions: {}, codes: {},
    data: { pub: { onayli: { data: { ids: ['u2'] } } }, onay: { u2: { data: { ok: true } } } } };
  for (const [tk, u] of [['tok1', 'u1'], ['tok2', 'u2']]) S.sessions[h('s', tk)] = { uid: u, exp: Date.now() + 864e5, t: Date.now() };
  fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
  fs.writeFileSync(path.join(dir, 'ig-durum.json'), JSON.stringify({ deneme: '2026-12-17T18:00:00.000Z', son: '2026-12-17T12:00:00.000Z', n: 12, enYeni: '2026-12-16', hata: 'Instagram istek sınırı (HTTP 429)', ardisik: 2 }));
  Object.assign(process.env, { DATA_DIR: dir, SECRET, UPDATER: 'off', PUSH: 'off', ADMIN_EMAILS: 'yonetici@ornek.com' });
  const { server, API } = require('../server');
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const req = (m, p, tok) => realFetch(base + p, { method: m, headers: { 'X-Adv': '1', 'Content-Type': 'application/json', ...(tok ? { Cookie: 'adv_s=' + tok } : {}) }, body: m === 'POST' ? '{}' : undefined });
  try {
    const hz = await (await req('GET', '/healthz')).json();
    assert.deepStrictEqual(hz.instagram, { son: '2026-12-17T12:00:00.000Z', enYeni: '2026-12-16', hata: 'Instagram istek sınırı (HTTP 429)', ardisik: 2, kaynak: 'web', anahtarGun: null });
    assert.strictEqual((await req('POST', '/api/ig/yenile')).status, 401, 'giriş yok');
    assert.strictEqual((await req('POST', '/api/ig/yenile', 'tok2')).status, 403, 'onaylı üye');
    assert.strictEqual((await req('GET', '/api/ig/durum')).status, 401);
    assert.strictEqual((await req('GET', '/api/ig/durum', 'tok2')).status, 403);
    const du = await (await req('GET', '/api/ig/durum', 'tok1')).json();
    assert.strictEqual(du.n, 12); assert.strictEqual(du.acik, false);
    const kapali = await req('POST', '/api/ig/yenile', 'tok1');
    assert.strictEqual(kapali.status, 503); assert.match((await kapali.json()).error, /güncelleyici kapalı/);
    // X-Adv başlığı olmadan POST reddedilir
    assert.strictEqual((await realFetch(base + '/api/ig/yenile', { method: 'POST', headers: { Cookie: 'adv_s=tok1' } })).status, 403);
    // zamanlayıcı bağlıyken: aynı anda iki istek tek çekmeye düşer (igNow süren sözü döndürür)
    let n = 0, p = null;
    API.setIgNow(() => p || (p = new Promise(r => { n++; setTimeout(() => { p = null; r({ ok: true, n: 3, enYeni: '2026-12-17', hata: null }); }, 50); })));
    const [a, b] = await Promise.all([req('POST', '/api/ig/yenile', 'tok1'), req('POST', '/api/ig/yenile', 'tok1')]);
    assert.strictEqual(a.status, 200); assert.strictEqual(b.status, 200); assert.strictEqual(n, 1);
    assert.deepStrictEqual(await a.json(), { ok: true, n: 3, enYeni: '2026-12-17', hata: null });
    // saatte en çok 6
    for (let i = 0; i < 4; i++) assert.strictEqual((await req('POST', '/api/ig/yenile', 'tok1')).status, 200);
    assert.strictEqual((await req('POST', '/api/ig/yenile', 'tok1')).status, 429);
  } finally { server.close(); }
});
