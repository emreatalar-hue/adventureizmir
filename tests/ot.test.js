'use strict';
// OwnTracks: kilitli ekranda konum. Anahtar üretimi, Basic kimlik doğrulama ve yalnız "uygulamadan paylaş" açık turlara yazma.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advot-'));
const SECRET = 'ot-test-secret';
const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
const S = { v: 1, secret: SECRET, users: { u2: { email: 'ali@ornek.com', name: 'Ali Kaya' }, u3: { email: 'veli@ornek.com', name: 'Veli Dış' } },
  emails: { 'ali@ornek.com': 'u2', 'veli@ornek.com': 'u3' }, sessions: {}, codes: {}, data: { onay: { u2: { data: { ok: true } } } } };
S.sessions[h('s', 'tok2')] = { uid: 'u2', exp: Date.now() + 864e5, t: Date.now() };
S.sessions[h('s', 'tok3')] = { uid: 'u3', exp: Date.now() + 864e5, t: Date.now() };
fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
process.env.DATA_DIR = dir; process.env.SECRET = SECRET; process.env.UPDATER = 'off';
const { server } = require('../server');

test('OwnTracks uçtan uca', async () => {
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const api = (m, p, b, tok = 'tok2') => fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-Adv': '1', Cookie: 'adv_s=' + tok }, body: b ? JSON.stringify(b) : undefined });
  const ot = (user, pass, b) => fetch(base + '/api/ot', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(user + ':' + pass).toString('base64') }, body: JSON.stringify(b) });
  try {
    assert.strictEqual((await api('POST', '/api/ot/kur', {}, 'tok3')).status, 403, 'onaysız üye anahtar alamaz');
    const k = await (await api('POST', '/api/ot/kur', {})).json();
    assert.strictEqual(k.cfg.mode, 3); assert.strictEqual(k.cfg.locatorDisplacement, 0); assert.strictEqual(k.cfg.extendedData, false); assert.match(k.cfg.tid, /^[A-Z0-9]{2}$/); assert.strictEqual(k.cfg.username, 'u2'); assert.ok(k.link.startsWith('owntracks:///config?inline='));
    const cfg = JSON.parse(Buffer.from(decodeURIComponent(k.link.split('inline=')[1]), 'base64').toString());
    assert.strictEqual(cfg.password, k.cfg.password);

    assert.strictEqual((await ot('u2', 'yanlis', { _type: 'location', lat: 38.45, lon: 27.21 })).status, 401);
    const t = await (await api('POST', '/api/grup', { name: 'Kilitli ekran turu', start: Date.now() })).json();
    const id = t.tour.id;
    // paylaşım açık değilken gelen konum hiçbir yere yazılmaz
    assert.strictEqual((await ot('u2', k.cfg.password, { _type: 'location', lat: 38.45, lon: 27.21, acc: 10, tst: Math.floor(Date.now() / 1000) })).status, 200);
    let v = await (await api('GET', '/api/grup/' + id)).json();
    assert.strictEqual(v.people[0].p, undefined);
    assert.strictEqual((await api('POST', '/api/grup/' + id + '/ot', { on: true })).status, 200);
    await new Promise(r => setTimeout(r, 2600));
    assert.strictEqual((await ot('u2', k.cfg.password, { _type: 'location', lat: 38.46, lon: 27.22, acc: 12, tst: Math.floor(Date.now() / 1000) + 1 })).status, 200);
    v = await (await api('GET', '/api/grup/' + id)).json();
    assert.deepStrictEqual(v.people[0].p, [27.22, 38.46]);
    // kuyruktan gelen eski konum şu anki konumu ezmez
    await new Promise(r => setTimeout(r, 2600));
    await ot('u2', k.cfg.password, { _type: 'location', lat: 38.40, lon: 27.10, acc: 12, tst: Math.floor(Date.now() / 1000) - 600 });
    v = await (await api('GET', '/api/grup/' + id)).json();
    assert.deepStrictEqual(v.people[0].p, [27.22, 38.46]);
    // yeni anahtar eskisini geçersiz kılar
    await api('POST', '/api/ot/kur', {});
    assert.strictEqual((await ot('u2', k.cfg.password, { _type: 'location', lat: 38.46, lon: 27.22 })).status, 401);
  } finally { server.close(); }
});
