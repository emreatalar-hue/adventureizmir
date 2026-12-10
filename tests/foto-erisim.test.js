'use strict';
// Yüklenen fotoğraflar (fa–fd) yalnız onaylı üyelere açık (Emre'nin kararı, 2026-12-11).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advfe-'));
const SECRET = 'fe-test-secret';
const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
const jpg = 'data:image/jpeg;base64,' + Buffer.alloc(30).toString('base64');
const S = { v: 1, secret: SECRET, users: { u2: { email: 'ali@ornek.com', name: 'Ali Kaya' }, u4: { email: 'yeni@ornek.com', name: 'Yeni' } },
  emails: { 'ali@ornek.com': 'u2', 'yeni@ornek.com': 'u4' }, sessions: {}, codes: {},
  data: { pub: { onayli: { data: { ids: ['u2'] } } }, onay: { u2: { data: { ok: true } } }, fa: { u2: { data: { items: [{ id: 'f1', r: 'b01', p: [27.1, 38.4], img: jpg, th: jpg, t: 1 }] } } }, gal: { u2: { data: { items: [] } } } } };
S.sessions[h('s', 'tok2')] = { uid: 'u2', exp: Date.now() + 864e5, t: Date.now() };
S.sessions[h('s', 'tok4')] = { uid: 'u4', exp: Date.now() + 864e5, t: Date.now() };
fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
Object.assign(process.env, { DATA_DIR: dir, SECRET, UPDATER: 'off', PUSH: 'off' });
const { server } = require('../server');

test('fotoğraf koleksiyonları yalnız onaylı üyelere', async () => {
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = (p, tok) => fetch(base + p, { headers: { 'X-Adv': '1', ...(tok ? { Cookie: 'adv_s=' + tok } : {}) } });
  try {
    for (const c of ['fa', 'fb', 'fc', 'fd']) {
      const v = await get('/api/db/' + c); const j = await v.json().catch(() => ({}));
      assert.ok(v.status >= 400 || !(j.docs || []).length, c + ': ziyaretçi göremez');
    }
    const p = await get('/api/db/fa', 'tok4'); const pj = await p.json().catch(() => ({}));
    assert.ok(p.status >= 400 || !(pj.docs || []).some(d => d.id === 'u2'), 'onay bekleyen başkasının fotoğrafını göremez');
    const m = await (await get('/api/db/fa', 'tok2')).json();
    assert.ok(m.docs.some(d => d.id === 'u2'), 'onaylı üye görür');
    assert.strictEqual((await get('/api/db/gal')).status, 200, 'galeri bağlantıları değişmedi');
  } finally { server.close(); }
});
