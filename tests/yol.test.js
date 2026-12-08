'use strict';
// /api/yol: üye turlarının küçük haritası için yol çizgisi (OSRM, sunucudan). Ağ çağrısı sahte fetch ile denenir.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advyol-'));
const SECRET = 'yol-test-secret';
const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
const S = { v: 1, secret: SECRET, users: { u2: { email: 'ali@ornek.com', name: 'Ali Kaya' } }, emails: { 'ali@ornek.com': 'u2' }, sessions: {}, codes: {}, data: {} };
S.sessions[h('s', 'tok2')] = { uid: 'u2', exp: Date.now() + 864e5, t: Date.now() };
fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
process.env.DATA_DIR = dir; process.env.SECRET = SECRET; process.env.UPDATER = 'off';
const realFetch = global.fetch;
let calls = 0, mode = 'ok';
global.fetch = async (u, o) => {
  if (String(u).startsWith('https://router.project-osrm.org/')) {
    calls++;
    if (mode === '429') return new Response('{}', { status: 429 });
    if (mode === 'yok') return new Response(JSON.stringify({ routes: [] }), { status: 200 });
    return new Response(JSON.stringify({ routes: [{ geometry: { coordinates: [[27.13, 38.42], [27.5, 38.6], [30.54, 38.77]] } }] }), { status: 200 });
  }
  return realFetch(u, o);
};
const { server } = require('../server');

test('yol çizgisi: giriş, doğrulama, önbellek', async () => {
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const get = (k, tok = 'tok2') => realFetch(base + '/api/yol?k=' + encodeURIComponent(k), { headers: { Cookie: tok ? 'adv_s=' + tok : '' } });
  try {
    assert.strictEqual((await get('27.13,38.42;30.54,38.77', '')).status, 401, 'girişsiz olmaz');
    assert.strictEqual((await get('27.13,38.42')).status, 400, 'tek nokta olmaz');
    assert.strictEqual((await get('27.13,38.42;99,99')).status, 400, 'Türkiye dışı olmaz');
    const r = await get('27.13,38.42;30.54,38.77');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual((await r.json()).g, [[27.13, 38.42], [27.5, 38.6], [30.54, 38.77]]);
    await get('27.13,38.42;30.54,38.77');
    assert.strictEqual(calls, 1, 'ikinci istek önbellekten');
    // aynı anda gelen iki istek tek OSRM çağrısıyla karşılanır
    const [a, b] = await Promise.all([get('27.20,38.40;28.00,38.50'), get('27.20,38.40;28.00,38.50')]);
    assert.deepStrictEqual([a.status, b.status], [200, 200]); assert.strictEqual(calls, 2);
    // 429 geçicidir: önbelleğe alınmaz, sonraki istek yeniden dener
    mode = '429';
    assert.strictEqual((await get('27.30,38.40;28.10,38.50')).status, 502);
    mode = 'ok';
    assert.strictEqual((await get('27.30,38.40;28.10,38.50')).status, 200);
    assert.strictEqual(calls, 4);
    // yol yoksa 404, bir saat hatırlanır
    mode = 'yok';
    assert.strictEqual((await get('27.40,38.40;28.20,38.50')).status, 404);
    assert.strictEqual((await get('27.40,38.40;28.20,38.50')).status, 404);
    assert.strictEqual(calls, 5);
  } finally { await new Promise(r => server.close(r)); global.fetch = realFetch; }
});
