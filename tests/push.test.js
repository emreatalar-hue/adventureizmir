'use strict';
// Telefona anlık bildirim: şifreleme (RFC 8291), VAPID imzası, abonelik uçları, olaylar ve üye tercihleri.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advpush-'));
const SECRET = 'push-test-secret';
const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
const S = { v: 1, secret: SECRET, users: { u1: { email: 'ayse@ornek.com', name: 'Ayşe Demir' }, u2: { email: 'ali@ornek.com', name: 'Ali Kaya' }, u3: { email: 'veli@ornek.com', name: 'Veli Dış' }, u4: { email: 'yeni@ornek.com', name: 'Yeni Üye' } },
  emails: { 'ayse@ornek.com': 'u1', 'ali@ornek.com': 'u2', 'veli@ornek.com': 'u3', 'yeni@ornek.com': 'u4' }, sessions: {}, codes: {},
  data: { pub: { onayli: { data: { ids: ['u2', 'u3'] } } } } };
for (const [t, u] of [['tok1', 'u1'], ['tok2', 'u2'], ['tok3', 'u3'], ['tok4', 'u4']]) S.sessions[h('s', t)] = { uid: u, exp: Date.now() + 864e5, t: Date.now() };
fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
Object.assign(process.env, { DATA_DIR: dir, SECRET, UPDATER: 'off', ADMIN_EMAILS: 'ayse@ornek.com', PUSH_QUIET: 'off', PUSH_START_MS: '999999', PUSH_FOTO_MS: '50' });

// alıcı (tarayıcı) tarafı: abonelik anahtarları ve çözme
function receiver() { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16); return { e, auth, keys: { p256dh: e.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } }; }
function decrypt(rc, body) {
  const salt = body.subarray(0, 16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const shared = rc.e.computeSecret(asPub);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, rc.auth, Buffer.concat([Buffer.from('WebPush: info\0'), rc.e.getPublicKey(), asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce); d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.strictEqual(pt[pt.length - 1], 2, 'son kayıt ayracı');
  return JSON.parse(pt.subarray(0, -1).toString('utf8'));
}

const realFetch = global.fetch;
const sent = []; let gone = new Set(), forbid = new Set();
global.fetch = async (u, o) => {
  const s = String(u);
  if (s.startsWith('https://fcm.googleapis.com/') || s.startsWith('https://web.push.apple.com/')) { sent.push({ u: s, o }); return new Response('', { status: gone.has(s) ? 410 : forbid.has(s) ? 403 : 201 }); }
  return realFetch(u, o);
};
const { server } = require('../server');
const { encrypt } = require('../api/push');

test('şifreleme: alıcı anahtarıyla çözülür', () => {
  const rc = receiver();
  const body = encrypt(JSON.stringify({ title: 'Merhaba', body: 'ğüşiöç 🏍️' }), { keys: rc.keys });
  assert.deepStrictEqual(decrypt(rc, body), { title: 'Merhaba', body: 'ğüşiöç 🏍️' });
});

test('sitedeki ve sunucudaki İzmir uyarı işlevleri aynı', () => {
  const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8'), p = fs.readFileSync(path.join(__dirname, '../api/push.js'), 'utf8');
  const grab = (src, n) => { const i = src.indexOf('function ' + n + '('); let d = 0; const j = src.indexOf('{', i); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } } };
  for (const n of ['nbIn', 'nbIzKgm', 'nbWxDays', 'bulGun']) assert.strictEqual(grab(p, n), grab(s, n), n + ' iki yerde farklı');
  const atla = src => (/const BUL_ATLA=(\[[^\]]*\]);/.exec(src) || [])[1];
  assert.ok(atla(s), 'index.html BUL_ATLA'); assert.strictEqual(atla(p), atla(s), 'BUL_ATLA iki yerde farklı');
});

test('abonelik, tercihler ve olay bildirimleri', async () => {
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const call = (m, p, tok, b) => realFetch(base + p, { method: m, headers: { Cookie: 'adv_s=' + tok, 'Content-Type': 'application/json', 'X-Adv': '1' }, body: b === undefined ? undefined : JSON.stringify(b) });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  try {
    assert.strictEqual((await call('GET', '/api/push/durum', 'tok4')).status, 403, 'onaysız üye abone olamaz');
    const d = await (await call('GET', '/api/push/durum', 'tok2')).json();
    assert.strictEqual(Buffer.from(d.key, 'base64url').length, 65); assert.deepStrictEqual(d.pr, { uye: 1, tur: 1, foto: 1, kgm: 1, hava: 1, bul: 1, geri: 1 });
    assert.strictEqual((await call('POST', '/api/push/abone', 'tok2', { sub: { endpoint: 'https://kotu.example.com/x', keys: receiver().keys } })).status, 400, 'bilinmeyen servis reddedilir');
    const A = receiver(), B = receiver(), C = receiver();
    const eA = 'https://fcm.googleapis.com/fcm/send/aaa', eB = 'https://web.push.apple.com/bbb', eC = 'https://fcm.googleapis.com/fcm/send/ccc';
    assert.strictEqual((await call('POST', '/api/push/abone', 'tok2', { sub: { endpoint: eA, keys: A.keys } })).status, 200);
    assert.strictEqual((await call('POST', '/api/push/abone', 'tok3', { sub: { endpoint: eB, keys: B.keys } })).status, 200);
    assert.strictEqual((await call('POST', '/api/push/abone', 'tok1', { sub: { endpoint: eC, keys: C.keys } })).status, 200);
    const got = (e, rc) => sent.filter(x => x.u === e).map(x => decrypt(rc, Buffer.from(x.o.body)));

    // deneme bildirimi yalnız kendine; VAPID başlığı geçerli imza taşır
    sent.length = 0; await call('POST', '/api/push/dene', 'tok2', { endpoint: eA }); await wait(50);
    assert.strictEqual(sent.length, 1); assert.match(got(eA, A)[0].body, /Deneme/);
    const auth = sent[0].o.headers.Authorization, m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(auth);
    assert.ok(m, 'vapid başlığı'); assert.strictEqual(m[4], d.key);
    const claims = JSON.parse(Buffer.from(m[2], 'base64url')); assert.strictEqual(claims.aud, 'https://fcm.googleapis.com');
    const P = Buffer.from(d.key, 'base64url'); const pk = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: P.subarray(1, 33).toString('base64url'), y: P.subarray(33).toString('base64url') }, format: 'jwk' });
    assert.ok(crypto.verify('sha256', Buffer.from(m[1] + '.' + m[2]), { key: pk, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url')), 'imza doğrulanır');
    assert.strictEqual(sent[0].o.headers['Content-Encoding'], 'aes128gcm');

    // yeni üye onayı → onaylı üyelere ve yöneticiye; yeni üyenin kendisine değil
    sent.length = 0;
    assert.strictEqual((await call('PUT', '/api/db/onay/u4', 'tok1', { ok: true, t: Date.now() })).status, 200); await wait(50);
    assert.deepStrictEqual(got(eA, A).map(x => [x.body, x.url]), [['Yeni Üye kulübe katıldı', '/#git/uye/u4']]);
    assert.strictEqual(got(eB, B).length, 1); assert.strictEqual(got(eC, C).length, 1);
    // aynı onay ikinci kez yazılınca tekrar gönderilmez
    sent.length = 0; await call('PUT', '/api/db/onay/u4', 'tok1', { ok: true, t: Date.now() }); await wait(50); assert.strictEqual(sent.length, 0);

    // tercih: Ali fotoğraf bildirimlerini kapatır
    assert.deepStrictEqual((await (await call('POST', '/api/push/tercih', 'tok2', { pr: { foto: 0 } })).json()).pr, { uye: 1, tur: 1, foto: 0, kgm: 1, hava: 1, bul: 1, geri: 1 });
    sent.length = 0;
    const jpg = 'data:image/jpeg;base64,' + Buffer.alloc(30).toString('base64');
    await call('PUT', '/api/db/fa/u3', 'tok3', { items: [{ id: 'f1', r: 'b01', t: Date.now(), img: jpg, th: jpg }, { id: 'f2', r: 'b01', t: Date.now(), img: jpg, th: jpg }] });
    await wait(200);
    assert.strictEqual(got(eA, A).length, 0, 'Ali fotoğrafı kapattı'); assert.strictEqual(got(eB, B).length, 0, 'ekleyen kendine almaz');
    const f = got(eC, C); assert.strictEqual(f.length, 1); assert.match(f[0].body, /^Veli Dış, .+ için 2 fotoğraf ekledi$/); assert.strictEqual(f[0].url, '/#git/foto/u3/f2', 'son fotoğrafa gider');

    // üye turu: yalnız gerçekten yeni eklenmiş tur duyurulur
    const t = Date.now();
    await call('PUT', '/api/db/ppx/u3', 'tok3', { items: [{ ad: 'Bozdağ turu', u: 'https://www.google.com/maps/dir/38.42,27.14/38.36,28.1/', d: '2026-12-07', k: 240, t }] });
    sent.length = 0;
    assert.strictEqual((await (await call('POST', '/api/push/olay', 'tok3', { tip: 'tur', t: 123 })).json()).ok, false, 'olmayan tur');
    assert.strictEqual((await (await call('POST', '/api/push/olay', 'tok3', { tip: 'tur', t })).json()).ok, true); await wait(50);
    assert.deepStrictEqual(got(eA, A).map(x => [x.body, x.url]), [['Veli Dış yeni tur ekledi: Bozdağ turu · 240 km', '/#git/tur/u3/' + t]]);
    sent.length = 0; await call('POST', '/api/push/olay', 'tok3', { tip: 'tur', t }); await wait(50); assert.strictEqual(sent.length, 0, 'bir kez');

    // gelecek zamanlı tur reddedilir; yurt dışı noktalı turun adı yazılmaz; günlük sınır (3)
    const tf = Date.now() + 864e5, t2 = Date.now() - 1000, t3 = Date.now() - 2000, t4 = Date.now() - 3000, t5 = Date.now() - 4000;
    await call('PUT', '/api/db/ppx/u3', 'tok3', { items: [{ ad: 'Bozdağ turu', u: 'https://www.google.com/maps/dir/38.42,27.14/38.36,28.1/', k: 240, t }, { ad: 'Gelecek', u: 'https://www.google.com/maps/dir/38.42,27.14/38.36,28.1/', t: tf }, { ad: 'Selanik turu', u: 'https://www.google.com/maps/dir/38.42,27.14/40.64,22.94/', k: 900, t: t2 }, { ad: 'Üçüncü', u: 'https://www.google.com/maps/dir/38.42,27.14/38.36,28.1/', t: t3 }, { ad: 'Dördüncü', u: 'https://www.google.com/maps/dir/38.42,27.14/38.36,28.1/', t: t4 }, { ad: 'Beşinci', u: 'https://www.google.com/maps/dir/38.42,27.14/38.36,28.1/', t: t5 }] });
    sent.length = 0;
    assert.strictEqual((await (await call('POST', '/api/push/olay', 'tok3', { tip: 'tur', t: tf })).json()).ok, false, 'gelecek zaman');
    assert.strictEqual((await (await call('POST', '/api/push/olay', 'tok3', { tip: 'tur', t: t2 })).json()).ok, false, 'onaysız yurt dışı tur duyurulmaz'); await wait(50);
    assert.strictEqual(sent.length, 0, 'yurt dışı tur için hiç bildirim yok');
    assert.strictEqual((await (await call('POST', '/api/push/olay', 'tok3', { tip: 'tur', t: t3 })).json()).ok, true, '2. tur');
    assert.strictEqual((await (await call('POST', '/api/push/olay', 'tok3', { tip: 'tur', t: t4 })).json()).ok, true, '3. tur');
    assert.strictEqual((await (await call('POST', '/api/push/olay', 'tok3', { tip: 'tur', t: t5 })).json()).ok, false, 'günde en çok 3');

    // grup turu açılınca (Veli'nin günlük tur sınırı doldu; Ali açar)
    sent.length = 0;
    const gr = await call('POST', '/api/grup', 'tok2', { name: 'Pazar sabahı Kemalpaşa', start: Date.now() + 864e5 }); assert.strictEqual(gr.status, 200); await wait(50);
    assert.strictEqual(got(eA, A).length, 0); assert.match(got(eB, B)[0].body, /^Ali Kaya grup turu açtı: Pazar sabahı Kemalpaşa · /);
    // grup turuna katılım (Emre'nin kararı, 2026-12-11): katılan hemen listede, turu açana bildirim
    const gid = (await gr.json()).tour.id; sent.length = 0;
    assert.strictEqual((await call('POST', '/api/grup/' + gid + '/katil', 'tok3')).status, 200); await wait(50);
    assert.deepStrictEqual(got(eA, A).map(x => [x.body, x.url]), [['Veli Dış grup turuna katıldı: Pazar sabahı Kemalpaşa', '/#git/grup/' + gid]], 'turu açana gider');
    assert.strictEqual(got(eB, B).length, 0, 'katılan kendine almaz'); assert.strictEqual(got(eC, C).length, 0, 'başkalarına gitmez');
    const gv = await (await call('GET', '/api/grup/' + gid, 'tok3')).json();
    const kv = gv.people.find(x => x.uid === 'u3'); assert.ok(kv && kv.katildi === true && kv.jt > 0 && !kv.p, 'konumu yokken "katıldı" olarak listede');
    const gl = (await (await call('GET', '/api/grup', 'tok2')).json()).tours.find(x => x.id === gid);
    assert.deepStrictEqual(gl.kat.map(x => x.uid), ['u3'], 'zil için turu açana katılanlar');
    assert.ok(!('kat' in (await (await call('GET', '/api/grup', 'tok3')).json()).tours.find(x => x.id === gid)), 'başkasına katılan listesi verilmez');
    sent.length = 0; await call('POST', '/api/grup/' + gid + '/ayril', 'tok3'); await call('POST', '/api/grup/' + gid + '/katil', 'tok3'); await call('POST', '/api/grup/' + gid + '/katil', 'tok2'); await wait(50);
    assert.strictEqual(sent.length, 0, 'yeniden katılımda ve kendi turuna tekrar bildirim yok');

    // servis 410 dönerse abonelik silinir; üyelik kaldırılınca bildirim gitmez
    // 403 (VAPID reddi) aboneliği silmez
    forbid.add(eA); sent.length = 0; await call('POST', '/api/push/dene', 'tok2'); await wait(50); forbid.delete(eA);
    assert.strictEqual((await (await call('GET', '/api/push/durum', 'tok2')).json()).n, 1, '403 sonrası abonelik duruyor');
    assert.strictEqual(sent[0].o.redirect, 'manual', 'yönlendirme izlenmez');
    assert.strictEqual((await call('POST', '/api/push/abone', 'tok2', { sub: { endpoint: 'https://fcm.googleapis.com:8443/x', keys: receiver().keys } })).status, 400, 'port kabul edilmez');
    assert.strictEqual((await call('POST', '/api/push/abone', 'tok2', { sub: { endpoint: 'https://storage.googleapis.com/x', keys: receiver().keys } })).status, 400, 'başka Google servisi kabul edilmez');
    gone.add(eB); sent.length = 0; await call('POST', '/api/push/dene', 'tok3'); await wait(50);
    assert.strictEqual((await (await call('GET', '/api/push/durum', 'tok3')).json()).n, 0, 'geçersiz abonelik silindi');
    await call('PUT', '/api/db/onay/u2', 'tok1', { ok: false }); sent.length = 0;
    await call('PUT', '/api/db/onay/u4', 'tok1', { ok: false }); await call('PUT', '/api/db/onay/u4', 'tok1', { ok: true, t: Date.now() }); await wait(50);
    assert.strictEqual(got(eA, A).length, 0, 'onayı kaldırılan üye almaz');

    // kapatma
    await call('POST', '/api/push/sil', 'tok1', { endpoint: eC });
    assert.strictEqual((await (await call('GET', '/api/push/durum', 'tok1')).json()).n, 0);
  } finally { server.close(); }
});
