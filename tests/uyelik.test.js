'use strict';
// Üyelik arka ucu: giriş, erişim kuralları, onay akışı
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advm-'));
process.env.DATA_DIR = dir;
process.env.MAIL_DEV = '1';
process.env.ADMIN_EMAILS = 'emre@ornek.com';
process.env.UPDATER = 'off';
process.env.AUTH_POW_BITS = '8';
process.env.AUTH_POW_HARD = '10';
process.env.AUTH_NEW_IP = '1000';
process.env.AUTH_NEW_H = '1000';
delete require.cache[require.resolve('../server')];
const { server, API } = require('../server');
const { outbox } = require('../api/mail');
const pow = require('../api/pow');

let base;
test.before(() => new Promise(r => server.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port; r(); })));
test.after(() => { server.close(); API.store.flushNow(); });

function client() {
  let cookie = '';
  const call = async (m, p, body, extra = {}) => {
    const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-Adv': '1', ...(cookie ? { Cookie: cookie } : {}), ...extra }, body: body === undefined ? undefined : JSON.stringify(body) });
    const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0].endsWith('=') ? '' : sc.split(';')[0];
    let j = {}; try { j = await r.json(); } catch (e) { /* boş */ }
    return { status: r.status, j };
  };
  // giriş kodu isterken tarayıcının yaptığı işlem kanıtını hesapla
  const start = async (email, extra = {}) => { const ch = (await call('GET', '/api/auth/challenge')).j; return call('POST', '/api/auth/start', { email, ...extra, pow: { c: ch.c, d: ch.d, s: ch.s, n: pow.solve(ch.c, ch.d) } }); };
  return {
    call, start,
    async login(email, name) {
      let r = await start(email); assert.strictEqual(r.status, 200, JSON.stringify(r.j));
      const code = /(\d{6})/.exec(outbox.filter(x => x.to === email).pop().text)[1];
      r = await call('POST', '/api/auth/verify', { email, code });
      if (r.j.needName) r = await call('POST', '/api/auth/verify', { email, code, name });
      assert.strictEqual(r.status, 200, JSON.stringify(r.j));
      return (await call('GET', '/api/me')).j;
    }
  };
}

test('index.html üyelik istemcisini içerir', async () => {
  const t = await (await fetch(base + '/')).text();
  assert.match(t, /<head>\s*<script src="\/api\/client.js"><\/script>/);
  const c = await fetch(base + '/api/client.js'); assert.strictEqual(c.status, 200);
});

test('giriş: kod, hatalı kod, ad zorunluluğu, oturum ve çıkış', async () => {
  const a = client();
  let r = await a.call('POST', '/api/auth/start', { email: 'gecersiz' }); assert.strictEqual(r.status, 400);
  r = await a.call('POST', '/api/auth/start', { email: 'ali@ornek.com' }); assert.strictEqual(r.status, 428, 'işlem kanıtı olmadan kod yok');
  r = await a.start('Ali@Ornek.com'); assert.strictEqual(r.status, 200);
  r = await a.start('ali@ornek.com'); assert.strictEqual(r.status, 429, 'bir dakika içinde ikinci kod yok');
  const code = /(\d{6})/.exec(outbox.filter(x => x.to === 'ali@ornek.com').pop().text)[1];
  r = await a.call('POST', '/api/auth/verify', { email: 'ali@ornek.com', code: code === '000000' ? '111111' : '000000' }); assert.strictEqual(r.status, 400);
  r = await a.call('POST', '/api/auth/verify', { email: 'ali@ornek.com', code }); assert.strictEqual(r.j.needName, true);
  r = await a.call('POST', '/api/auth/verify', { email: 'ali@ornek.com', code, name: 'Ali Yılmaz' }); assert.strictEqual(r.status, 200);
  const me = (await a.call('GET', '/api/me')).j;
  assert.strictEqual(me.name, 'Ali Yılmaz'); assert.strictEqual(me.owner, false); assert.strictEqual(me.approved, false);
  r = await a.call('POST', '/api/auth/verify', { email: 'ali@ornek.com', code }); assert.strictEqual(r.status, 400, 'kod tek kullanımlık');
  await a.call('POST', '/api/auth/logout');
  assert.strictEqual((await a.call('GET', '/api/me')).j.uid, null);
});

test('CSRF başlığı olmadan yazma reddedilir', async () => {
  const r = await fetch(base + '/api/auth/start', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"email":"x@ornek.com"}' });
  assert.strictEqual(r.status, 403);
});

test('erişim kuralları ve onay akışı', async () => {
  const owner = client(), uye = client(), anon = client(), diger = client();
  const O = await owner.login('emre@ornek.com', 'Emre');
  assert.strictEqual(O.owner, true);
  const U = await uye.login('veli@ornek.com', 'Veli Kaya');
  const D = await diger.login('ayse@ornek.com', 'Ayşe Demir');

  // onay bekleyen: kendi başvurusu ve kişisel bilgisi yazılır, katılım/galeri yazılamaz
  assert.strictEqual((await uye.call('PUT', '/api/db/uye/' + U.uid, { marka: 'Yamaha', t: 1 })).status, 200);
  assert.strictEqual((await uye.call('PUT', '/api/db/ozel/' + U.uid, { kan: 'A Rh+' })).status, 200);
  assert.strictEqual((await uye.call('PUT', '/api/db/reg/' + U.uid, { tours: ['pz-2026-12-13'] })).status, 403);
  assert.strictEqual((await uye.call('PUT', '/api/db/gal/' + U.uid, { items: [] })).status, 403);
  assert.strictEqual((await uye.call('PUT', '/api/db/uye/' + D.uid, { x: 1 })).status, 403, 'başkasının belgesi');
  assert.strictEqual((await uye.call('PUT', '/api/db/onay/' + U.uid, { ok: true })).status, 403, 'kendini onaylayamaz');
  assert.strictEqual((await anon.call('PUT', '/api/db/uye/x1', { x: 1 })).status, 401);

  // okuma: kişisel bilgi yalnızca sahibine ve yöneticiye
  assert.strictEqual((await diger.call('GET', '/api/db/ozel/' + U.uid)).status, 403);
  assert.strictEqual((await owner.call('GET', '/api/db/ozel/' + U.uid)).j.doc.data.kan, 'A Rh+');
  assert.deepStrictEqual((await diger.call('GET', '/api/db/ozel')).j.docs, []);
  assert.strictEqual((await owner.call('GET', '/api/db/ozel')).j.docs.length, 1);
  assert.deepStrictEqual((await anon.call('GET', '/api/db/uye')).j.docs, []);
  assert.strictEqual((await uye.call('GET', '/api/db/uye')).j.docs.length, 1, 'onay bekleyen yalnızca kendini görür');

  // yönetici onaylar → üye katılabilir, bildirim e-postası gider
  const n0 = outbox.length;
  assert.strictEqual((await owner.call('PUT', '/api/db/onay/' + U.uid, { ok: true, t: 1 })).status, 200);
  assert.ok(outbox.slice(n0).some(x => x.to === 'veli@ornek.com' && /onaylandı/.test(x.subject)));
  assert.strictEqual((await uye.call('GET', '/api/me')).j.approved, true);
  assert.strictEqual((await uye.call('PUT', '/api/db/reg/' + U.uid, { tours: ['pz-2026-12-13'] })).status, 200);
  assert.strictEqual((await uye.call('PATCH', '/api/db/reg/' + U.uid, { bike: 'Ténéré 700' })).status, 200);
  const reg = (await uye.call('GET', '/api/db/reg/' + U.uid)).j.doc.data;
  assert.deepStrictEqual(reg, { tours: ['pz-2026-12-13'], bike: 'Ténéré 700' });
  assert.strictEqual((await diger.call('GET', '/api/db/reg')).j.docs.length, 0, 'onaysız kişi katılım listesini görmez');
  assert.strictEqual((await anon.call('GET', '/api/db/gal')).status, 200);
  assert.strictEqual((await anon.call('PUT', '/api/db/pub/onayli', { ids: [] })).status, 401);
  assert.strictEqual((await uye.call('PUT', '/api/db/pub/onayli', { ids: [] })).status, 403);

  // isimler: ziyaretçi göremez, onaylı üye adı görür, e-postayı yalnızca yönetici
  const pa = (await anon.call('POST', '/api/profiles', { ids: [U.uid] })).j.profiles;
  assert.strictEqual(pa[U.uid], undefined);
  const pu = (await uye.call('POST', '/api/profiles', { ids: [U.uid] })).j.profiles;
  assert.deepStrictEqual(pu[U.uid], { name: 'Veli Kaya' });
  const po = (await owner.call('POST', '/api/profiles', { ids: [U.uid] })).j.profiles;
  assert.strictEqual(po[U.uid].email, 'veli@ornek.com');

  // ekipman fırsatları: yalnızca onaylı üye ve yönetici
  assert.strictEqual((await anon.call('GET', '/api/firsat')).status, 401);
  assert.strictEqual((await diger.call('GET', '/api/firsat')).status, 403, 'onaysız üye göremez');
  const fu = await uye.call('GET', '/api/firsat'); assert.strictEqual(fu.status, 200);
  assert.ok(Array.isArray(fu.j.items) && Array.isArray(fu.j.shops), 'liste biçimi');
  assert.strictEqual((await owner.call('GET', '/api/firsat')).status, 200);

  // onay kaldırılınca yazma kapanır
  await owner.call('PUT', '/api/db/onay/' + U.uid, { ok: false });
  assert.strictEqual((await uye.call('PUT', '/api/db/reg/' + U.uid, { tours: [] })).status, 403);
  assert.strictEqual((await uye.call('GET', '/api/firsat')).status, 403, 'onay kaldırılınca fırsatlar kapanır');
  assert.strictEqual((await uye.call('DELETE', '/api/db/uye/' + U.uid)).status, 200, 'kendi başvurusunu silebilir');

  // geçersiz girdiler
  assert.strictEqual((await owner.call('PUT', '/api/db/yok/abc', { x: 1 })).status, 404);
  assert.strictEqual((await owner.call('PUT', '/api/db/gal/../x', { x: 1 })).status, 404);
  assert.strictEqual((await owner.call('PUT', '/api/db/gal/' + O.uid, [1, 2])).status, 400);
  assert.strictEqual((await owner.call('PUT', '/api/db/gal/' + O.uid, { b: 'x'.repeat(1300000) })).status, 413);
});

test('veriler diske yazılır', async () => {
  API.store.flushNow();
  const j = JSON.parse(fs.readFileSync(path.join(dir, 'uyelik.json'), 'utf8'));
  assert.ok(Object.keys(j.users).length >= 3);
  assert.ok(!JSON.stringify(j).includes('"code"'), 'kodlar açık metin saklanmaz');
});

test('denetim düzeltmeleri: XFF, boyut sınırı, bozuk girdi, SSE gizliliği', async () => {
  // bozuk JSON gövdesi ve bozuk çerez 500 vermez
  let r = await fetch(base + '/api/auth/start', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Adv': '1' }, body: 'null' });
  assert.strictEqual(r.status, 400);
  r = await fetch(base + '/api/me', { headers: { Cookie: 'x=%E0%A4%A' } }); assert.strictEqual(r.status, 200);
  // __proto__ kimliği reddedilir
  r = await fetch(base + '/api/db/gal/__proto__'); assert.strictEqual(r.status, 400);
  // onaysız kullanıcı büyük başvuru belgesi yazamaz
  const a = client(); const A = await a.login('buyuk@ornek.com', 'Büyük Belge');
  assert.strictEqual((await a.call('PUT', '/api/db/uye/' + A.uid, { x: 'y'.repeat(30000) })).status, 413);
  // gizli koleksiyon değişikliği SSE'de kimlik içermez
  const http = require('node:http');
  const got = [];
  const reqS = http.get(base + '/api/events', res => res.on('data', d => got.push(String(d))));
  await new Promise(r2 => setTimeout(r2, 150));
  assert.strictEqual((await a.call('PUT', '/api/db/ozel/' + A.uid, { tel: '0555' })).status, 200);
  await new Promise(r2 => setTimeout(r2, 150));
  reqS.destroy();
  const ev = got.join('').split('\n').filter(l => l.startsWith('data:')).map(l => JSON.parse(l.slice(5)));
  assert.ok(ev.some(e => e.c === 'ozel' && !('id' in e)), JSON.stringify(ev));
});

test('giriş kodu koruması: bot tuzağı, tekrar kullanılan kanıt, sahte imza', async () => {
  const a = client(); const n0 = outbox.length;
  let r = await a.start('bot@ornek.com', { hp: 'http://spam' }); assert.strictEqual(r.status, 200);
  assert.ok(!outbox.slice(n0).some(x => x.to === 'bot@ornek.com'), 'tuzağa düşen isteğe e-posta gitmez');
  const ch = (await a.call('GET', '/api/auth/challenge')).j; const n = pow.solve(ch.c, ch.d);
  r = await a.call('POST', '/api/auth/start', { email: 'k1@ornek.com', pow: { ...ch, n } }); assert.strictEqual(r.status, 200);
  r = await a.call('POST', '/api/auth/start', { email: 'k2@ornek.com', pow: { ...ch, n } }); assert.strictEqual(r.status, 428, 'aynı kanıt ikinci kez kullanılamaz');
  const ch2 = (await a.call('GET', '/api/auth/challenge')).j;
  r = await a.call('POST', '/api/auth/start', { email: 'k3@ornek.com', pow: { c: ch2.c, d: 1, s: ch2.s, n: pow.solve(ch2.c, 1) } }); assert.strictEqual(r.status, 428, 'zorluk düşürülemez');
});

test('aynı adrese günde en fazla 3 kod', async () => {
  const a = client(); const email = 'gunluk@ornek.com';
  for (let i = 0; i < 3; i++) {
    const r = await a.start(email); assert.strictEqual(r.status, 200, 'kod ' + (i + 1));
    API.store.S.codes[email].list.forEach(x => { x.sent -= 61000; });   // bir dakikalık bekleme süresini atla
  }
  const r = await a.start(email); assert.strictEqual(r.status, 429); assert.match(r.j.error, /3 kod/);
});

test('isteğe bağlı şifre: belirle, şifreyle gir, hatalıda kilit, kaldır', async () => {
  const a = client(); await a.login('sifre@ornek.com', 'Şifre Deneme');
  const loginPw = async (c, email, pw) => { const ch = (await c.call('GET', '/api/auth/challenge')).j; return c.call('POST', '/api/auth/login', { email, pw, pow: { c: ch.c, d: ch.d, s: ch.s, n: pow.solve(ch.c, ch.d) } }); };
  assert.strictEqual((await a.call('GET', '/api/me')).j.hasPw, false);
  let r = await a.call('POST', '/api/auth/password', { pw: 'kisa' }); assert.strictEqual(r.status, 400);
  r = await a.call('POST', '/api/auth/password', { pw: '12345678' }); assert.strictEqual(r.status, 400, 'kolay şifre reddedilir');
  r = await a.call('POST', '/api/auth/password', { pw: 'Ege-Yolu-2026' }); assert.strictEqual(r.status, 200);
  assert.strictEqual((await a.call('GET', '/api/me')).j.hasPw, true);
  // başka tarayıcı
  const b = client();
  r = await b.call('POST', '/api/auth/login', { email: 'sifre@ornek.com', pw: 'Ege-Yolu-2026' }); assert.strictEqual(r.status, 428, 'kanıtsız şifre denemesi yok');
  r = await loginPw(b, 'sifre@ornek.com', 'yanlis-sifre'); assert.strictEqual(r.status, 400);
  r = await loginPw(b, 'yok@ornek.com', 'Ege-Yolu-2026'); assert.strictEqual(r.status, 400); assert.match(r.j.error, /E-posta ya da şifre hatalı/, 'kayıtlı olmayan adres ayırt edilemez');
  r = await loginPw(b, 'Sifre@Ornek.com', 'Ege-Yolu-2026'); assert.strictEqual(r.status, 200);
  assert.strictEqual((await b.call('GET', '/api/me')).j.name, 'Şifre Deneme');
  // yabancı ağdan 10 hatalı şifre → o ağdan şifreyle giriş kapalı; üyenin kendi (güvenilir) ağı etkilenmez
  const evil = async (pw) => { const H = { 'Content-Type': 'application/json', 'X-Adv': '1', 'X-Forwarded-For': '203.0.113.99' }; const ch = await (await fetch(base + '/api/auth/challenge', { headers: H })).json();
    const rr = await fetch(base + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ email: 'sifre@ornek.com', pw, pow: { ...ch, n: pow.solve(ch.c, ch.d) } }) }); return rr.status; };
  for (let i = 0; i < 10; i++) await evil('yanlis' + i);
  assert.strictEqual(await evil('Ege-Yolu-2026'), 429, 'saldırganın ağı kilitli');
  const evilNo = async (email) => { const H = { 'Content-Type': 'application/json', 'X-Adv': '1', 'X-Forwarded-For': '203.0.113.98' }; let st; for (let i = 0; i < 11; i++) { const ch = await (await fetch(base + '/api/auth/challenge', { headers: H })).json(); st = (await fetch(base + '/api/auth/login', { method: 'POST', headers: H, body: JSON.stringify({ email, pw: 'x' + i, pow: { ...ch, n: pow.solve(ch.c, ch.d) } }) })).status; } return st; };
  assert.strictEqual(await evilNo('kayitsiz-biri@ornek.com'), 429, 'kayıtsız adres de aynı kilidi görür (numaralandırma yok)');
  const d = client(); r = await loginPw(d, 'sifre@ornek.com', 'Ege-Yolu-2026'); assert.strictEqual(r.status, 200, 'üyenin kendi ağı kilitlenmez');
  // şifreyle açılmış oturumda değiştirme/kaldırma mevcut şifreyi ister
  r = await b.call('POST', '/api/auth/password', { pw: 'Yeni-Sifre-77' }); assert.strictEqual(r.status, 403);
  r = await b.call('POST', '/api/auth/password', { pw: null, cur: 'yanlis' }); assert.strictEqual(r.status, 403);
  r = await b.call('POST', '/api/auth/password', { pw: null, cur: 'Ege-Yolu-2026' }); assert.strictEqual(r.status, 200);
  assert.strictEqual((await b.call('GET', '/api/me')).j.hasPw, false);
  const raw = JSON.stringify(API.store.S); assert.ok(!raw.includes('Ege-Yolu-2026'), 'düz şifre saklanmaz');
});

test('kilit başka ağdaki üyeyi etkilemez; ağ bloğu ve IPv6', async () => {
  const email = 'agci@ornek.com';
  const at = async (ip) => { const H = { 'Content-Type': 'application/json', 'X-Adv': '1', 'X-Forwarded-For': ip }; const ch = await (await fetch(base + '/api/auth/challenge', { headers: H })).json();
    const r = await fetch(base + '/api/auth/start', { method: 'POST', headers: H, body: JSON.stringify({ email, pow: { ...ch, n: pow.solve(ch.c, ch.d) } }) }); return r.status; };
  for (let i = 0; i < 3; i++) { assert.strictEqual(await at('203.0.113.' + (10 + i)), 200); API.store.S.codes[email].list.forEach(x => { x.sent -= 61000; }); }
  assert.strictEqual(await at('203.0.113.50'), 429, 'aynı /24 ağından 4. kod yok');
  assert.strictEqual(await at('198.51.100.7'), 200, 'başka ağdan üye hâlâ kod alabilir');
  // sıkıştırılmış IPv6 adresleri aynı /64 sayılır
  const e6 = 'v6@ornek.com', at6 = async (ip) => { const H = { 'Content-Type': 'application/json', 'X-Adv': '1', 'X-Forwarded-For': ip }; const ch = await (await fetch(base + '/api/auth/challenge', { headers: H })).json(); return (await fetch(base + '/api/auth/start', { method: 'POST', headers: H, body: JSON.stringify({ email: e6, pow: { ...ch, n: pow.solve(ch.c, ch.d) } }) })).status; };
  for (const ip of ['2a02:e0::1:2:3:4', '2a02:e0::5:6:7:8', '2a02:e0:0:0:9::1']) { assert.strictEqual(await at6(ip), 200); API.store.S.codes[e6].list.forEach(x => { x.sent -= 61000; }); }
  assert.strictEqual(await at6('2a02:e0::a:b:c:d'), 429);
});

test('başkasının kod isteği üyenin elindeki kodu geçersiz kılmaz; ilk şifre taze kod oturumu ister', async () => {
  const email = 'kodkoru@ornek.com', a = client();
  let r = await a.start(email); assert.strictEqual(r.status, 200);
  const code1 = /(\d{6})/.exec(outbox.filter(x => x.to === email).pop().text)[1];
  const H = { 'Content-Type': 'application/json', 'X-Adv': '1', 'X-Forwarded-For': '198.51.100.44' }; const ch = await (await fetch(base + '/api/auth/challenge', { headers: H })).json();
  r = await fetch(base + '/api/auth/start', { method: 'POST', headers: H, body: JSON.stringify({ email, pow: { ...ch, n: pow.solve(ch.c, ch.d) } }) }); assert.strictEqual(r.status, 200);
  r = await a.call('POST', '/api/auth/verify', { email, code: code1, name: 'Kod Koru' }); assert.strictEqual(r.status, 200, 'ilk kod hâlâ geçerli');
  // eski oturum (15 dk'dan eski) ilk şifreyi koyamaz
  for (const ss of Object.values(API.store.S.sessions)) ss.t -= 20 * 60000;
  r = await a.call('POST', '/api/auth/password', { pw: 'Uzun-Sifre-55' }); assert.strictEqual(r.status, 403); assert.strictEqual(r.j.needFresh, true);
});
