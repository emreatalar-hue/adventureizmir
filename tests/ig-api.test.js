'use strict';
// Instagram resmi API (2026-12-18): anahtar varsa graph.instagram.com'dan okunur, çıktı ig.json biçimi eski yöntemle aynıdır;
// anahtar 7 günden eskiyse günde bir yenilenir; anahtar hiçbir çıktıda görünmez; /api/ig/anahtar yalnız yöneticiye. Ağa gerçek istek atılmaz.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const ig = require('../updater/instagram');

delete process.env.IG_TOKEN;
const realFetch = global.fetch;
const TOKEN = 'IGAAtestGIZLIanahtar' + 'x'.repeat(40) + 'Z9k2';
const YENI = 'IGAAyeniGIZLIanahtar' + 'y'.repeat(40) + 'Q7w1';
const GIZ = /GIZLIanahtar/;
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(2000, 1)]);
const jsonRes = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'content-type': 'application/json' } });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'advigapi-'));
const sessiz = () => {};
const durum = d => JSON.parse(fs.readFileSync(path.join(d, 'ig-durum.json'), 'utf8'));
const anahtar = d => JSON.parse(fs.readFileSync(path.join(d, 'ig-anahtar.json'), 'utf8'));
const anahtarYaz = (d, o) => fs.writeFileSync(path.join(d, 'ig-anahtar.json'), JSON.stringify({ token: TOKEN, alindi: new Date(Date.now() - 2 * 864e5).toISOString(), bitis: new Date(Date.now() + 58 * 864e5).toISOString(), yenilendi: null, kullanici: 'adventure.izmir', ...o }), { mode: 0o600 });

// sahte ağ: graph.instagram.com için verilen işleyici, resimler için JPEG; çağrılar kaydedilir
function fake(graph) {
  const calls = [];
  global.fetch = async (u) => {
    const s = String(u); calls.push(s);
    if (s.startsWith('https://graph.instagram.com/')) return graph(new URL(s));
    if (/^https:\/\/cdn\.example\//.test(s)) return new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    if (/web_profile_info/.test(s)) return jsonRes({ data: { user: { edge_owner_to_timeline_media: { edges: [{ node: { shortcode: 'WEBYOL1', thumbnail_src: 'https://cdn.example/w.jpg', taken_at_timestamp: Date.UTC(2026, 11, 1, 10) / 1000, is_video: false, edge_media_to_caption: { edges: [{ node: { text: 'Eski yöntem' } }] } } }] } } } });
    throw new Error('beklenmeyen ağ isteği');
  };
  return calls;
}
// konsola yazılanları yakalar (anahtar günlüğe düşmesin)
function yakala(t) {
  const out = []; const l = console.log, e = console.error, w = console.warn;
  console.log = (...a) => out.push(a.join(' ')); console.error = (...a) => out.push(a.join(' ')); console.warn = (...a) => out.push(a.join(' '));
  t.after(() => { console.log = l; console.error = e; console.warn = w; });
  return out;
}
const medya = {
  data: [
    { id: '1', media_type: 'IMAGE', media_url: 'https://cdn.example/resim.jpg', permalink: 'https://www.instagram.com/p/IMGAAA1/', timestamp: '2026-12-16T21:30:00+0000', caption: 'Bozdağ sabahı ☕\n#adv @biri' },
    { id: '2', media_type: 'VIDEO', media_url: 'https://cdn.example/video.mp4', thumbnail_url: 'https://cdn.example/kapak.jpg', permalink: 'https://www.instagram.com/reel/VIDBBB2/', timestamp: '2026-12-15T10:00:00+0000', caption: 'Kemalpaşa virajları' }
  ],
  paging: { next: 'https://graph.instagram.com/v26.0/me/media?after=X&access_token=' + TOKEN }
};
const sayfa2 = { data: [{ id: '3', media_type: 'CAROUSEL_ALBUM', media_url: 'https://cdn.example/albumilk.jpg', permalink: 'https://www.instagram.com/p/CARCCC3/', timestamp: '2026-12-10T08:00:00+0000', caption: 'Ödemiş dönüşü' }] };
const okGraph = u => u.pathname.endsWith('/me/media') ? jsonRes(u.searchParams.get('after') ? sayfa2 : medya) : jsonRes({ error: { code: 100 } }, 400);

test('Resmi API: IMAGE, VIDEO, CAROUSEL_ALBUM ig.json biçimine eşlenir (sayfalama, küçük resim)', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  const log = yakala(t);
  const d = tmp(); anahtarYaz(d);
  const calls = fake(okGraph);
  const r = await ig.guncelle({ dataDir: d, log: (...a) => console.log(...a) });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.n, 3); assert.strictEqual(r.kaynak, 'api'); assert.strictEqual(r.enYeni, '2026-12-17');
  assert.ok(calls.some(c => c.startsWith('https://graph.instagram.com/' + ig.API_VER + '/me/media?fields=id%2Ccaption%2Cmedia_type%2Cmedia_url%2Cthumbnail_url%2Cpermalink%2Ctimestamp&limit=24')));
  assert.ok(!calls.some(c => /web_profile_info/.test(c)), 'anahtar varken eski yönteme gidilmez');
  assert.ok(calls.includes('https://cdn.example/kapak.jpg'), 'VIDEO için kapak thumbnail_url');
  assert.ok(!calls.includes('https://cdn.example/video.mp4'));
  assert.ok(calls.includes('https://cdn.example/albumilk.jpg'), 'CAROUSEL için media_url');
  const j = JSON.parse(fs.readFileSync(path.join(d, 'ig.json'), 'utf8'));
  assert.strictEqual(j.usr, 'adventure.izmir');
  assert.deepStrictEqual(j.p[0], { u: 'https://www.instagram.com/adventure.izmir/p/IMGAAA1/', i: 'img/igl/IMGAAA1.jpg', v: false, who: 'Adventure İzmir', usr: 'adventure.izmir', d: '2026-12-17', t: '17 Aralık 2026', c: 'Bozdağ sabahı ☕' });
  assert.deepStrictEqual(j.p[1], { u: 'https://www.instagram.com/adventure.izmir/reel/VIDBBB2/', i: 'img/igl/VIDBBB2.jpg', v: true, who: 'Adventure İzmir', usr: 'adventure.izmir', d: '2026-12-15', t: '15 Aralık 2026', c: 'Kemalpaşa virajları' });
  assert.strictEqual(j.p[2].u, 'https://www.instagram.com/adventure.izmir/p/CARCCC3/'); assert.strictEqual(j.p[2].v, false);
  for (const c of ['IMGAAA1', 'VIDBBB2', 'CARCCC3']) assert.ok(fs.existsSync(path.join(d, 'igl', c + '.jpg')));
  const s = durum(d); assert.strictEqual(s.kaynak, 'api'); assert.strictEqual(s.hata, null);
  for (const x of [JSON.stringify(j), JSON.stringify(s), JSON.stringify(r), log.join('\n')]) assert.ok(!GIZ.test(x), 'anahtar çıktıda yok');
});

test('Resmi API: 190, istek sınırı ve ağ hatası kısa yazılır; anahtar hiçbir yerde görünmez', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  const log = yakala(t);
  const d = tmp(); anahtarYaz(d);
  const olgular = [
    [() => jsonRes({ error: { message: 'Error validating access token: ' + TOKEN, type: 'OAuthException', code: 190, fbtrace_id: 'x' } }, 400), 'Instagram anahtarı geçersiz ya da süresi dolmuş'],
    [() => jsonRes({ error: { message: 'Application request limit reached', type: 'OAuthException', code: 4 } }, 400), 'Instagram API istek sınırı'],
    [() => jsonRes({ error: { message: 'limit', code: 613 } }, 400), 'Instagram API istek sınırı'],
    [() => jsonRes({ error: { message: 'User request limit', code: 17 } }, 400), 'Instagram API istek sınırı'],
    [() => new Response('çok fazla ' + TOKEN, { status: 429 }), 'Instagram API istek sınırı'],
    [() => { throw new TypeError('fetch failed https://graph.instagram.com/v26.0/me/media?access_token=' + TOKEN); }, 'bağlantı kurulamadı']
  ];
  let i = 0;
  for (const [res, hata] of olgular) {
    i++;
    const calls = fake(() => res());
    const r = await ig.guncelle({ dataDir: d, log: (...a) => console.log(...a) });
    assert.strictEqual(r.ok, false); assert.strictEqual(r.hata, hata); assert.strictEqual(r.ardisik, i); assert.strictEqual(r.kaynak, 'api');
    assert.ok(!calls.some(c => /web_profile_info/.test(c)));
    const s = JSON.stringify(durum(d));
    assert.ok(!GIZ.test(s) && !GIZ.test(JSON.stringify(r)), 'durumda anahtar yok');
  }
  assert.ok(!GIZ.test(log.join('\n')), 'günlükte anahtar yok');
  assert.strictEqual(ig.temizle('https://x/?a=1&access_token=' + TOKEN + '&b=2 ve ' + TOKEN, TOKEN), 'https://x/?a=1&access_token=***&b=2 ve ***');
});

test('Anahtar yokken eski yönteme (web_profile_info) düşülür', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  const d = tmp();
  const calls = fake(() => { throw new Error('graph çağrılmamalı'); });
  const r = await ig.guncelle({ dataDir: d, log: sessiz });
  assert.strictEqual(r.ok, true); assert.strictEqual(r.kaynak, 'web');
  assert.ok(calls.some(c => /web_profile_info/.test(c))); assert.ok(!calls.some(c => c.includes('graph.instagram.com')));
  assert.strictEqual(durum(d).kaynak, 'web');
  assert.deepStrictEqual(await ig.anahtarOzet(d), { var: false, kaynak: 'web', anahtarGun: null, son4: null, kullanici: null, uyari: null });
});

test('Anahtar yenileme: 7 günden eskiyse yenilenir; başarısızsa eski korunur ve uyarı çıkar; yeni anahtar yenilenmez', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  yakala(t);
  // 8 günlük anahtar → refresh çağrılır, dosya güncellenir
  let d = tmp(); anahtarYaz(d, { alindi: new Date(Date.now() - 8 * 864e5).toISOString(), bitis: new Date(Date.now() + 52 * 864e5).toISOString() });
  let calls = fake(u => u.pathname === '/refresh_access_token' ? jsonRes({ access_token: YENI, token_type: 'bearer', expires_in: 5184000 }) : okGraph(u));
  let r = await ig.guncelle({ dataDir: d, log: sessiz });
  assert.strictEqual(r.ok, true);
  const rf = calls.filter(c => c.startsWith('https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token='));
  assert.strictEqual(rf.length, 1);
  let k = anahtar(d);
  assert.strictEqual(k.token, YENI); assert.ok(Date.parse(k.yenilendi) > Date.now() - 60e3);
  assert.ok(Math.abs(Date.parse(k.bitis) - (Date.now() + 60 * 864e5)) < 120e3, 'bitiş 60 gün sonra');
  assert.strictEqual(fs.statSync(path.join(d, 'ig-anahtar.json')).mode & 0o777, 0o600, 'dosya izni 0600');
  assert.ok(calls.some(c => c.includes('/me/media') && c.includes(encodeURIComponent(YENI)) || c.includes(YENI)), 'okuma yeni anahtarla');
  assert.strictEqual((await ig.anahtarOzet(d)).anahtarGun, 60);
  // aynı gün ikinci okuma yeniden denetlemez
  calls = fake(okGraph); await ig.guncelle({ dataDir: d, log: sessiz });
  assert.ok(!calls.some(c => c.includes('refresh_access_token')));

  // yenileme başarısız → eski anahtar korunur, durum satırında uyarı
  d = tmp(); anahtarYaz(d, { alindi: new Date(Date.now() - 51 * 864e5).toISOString(), bitis: new Date(Date.now() + 9 * 864e5 - 3600e3).toISOString() });
  calls = fake(u => u.pathname === '/refresh_access_token' ? jsonRes({ error: { code: 190, message: 'kötü ' + TOKEN } }, 400) : okGraph(u));
  r = await ig.guncelle({ dataDir: d, log: sessiz });
  assert.strictEqual(r.ok, true, 'eski anahtarla okuma sürer');
  k = anahtar(d); assert.strictEqual(k.token, TOKEN); assert.ok(k.yenileHata);
  const oz = await ig.anahtarOzet(d);
  assert.strictEqual(oz.anahtarGun, 9); assert.strictEqual(oz.uyari, 'anahtar 9 gün sonra bitiyor (yenilenemedi)'); assert.strictEqual(oz.son4, TOKEN.slice(-4));
  assert.ok(!GIZ.test(JSON.stringify(oz)) && !GIZ.test(JSON.stringify(durum(d))));

  // 2 günlük anahtar yenilenmez
  d = tmp(); anahtarYaz(d);
  calls = fake(okGraph); await ig.guncelle({ dataDir: d, log: sessiz });
  assert.ok(!calls.some(c => c.includes('refresh_access_token')));
  assert.strictEqual(anahtar(d).token, TOKEN);
});

test('IG_TOKEN ortam değişkeni dosya yoksa kullanılır, dosya önceliklidir', async (t) => {
  t.after(() => { delete process.env.IG_TOKEN; });
  const d = tmp();
  process.env.IG_TOKEN = YENI;
  let k = await ig.anahtarOku(d); assert.strictEqual(k.token, YENI); assert.strictEqual(k.kaynak, 'ortam');
  assert.strictEqual((await ig.anahtarOzet(d)).anahtarGun, null);
  anahtarYaz(d);
  k = await ig.anahtarOku(d); assert.strictEqual(k.token, TOKEN); assert.strictEqual(k.kaynak, 'dosya');
});

test('/api/ig/anahtar yalnız yöneticiye; yanlış hesap reddedilir; anahtar /healthz ve /api/ig/durum çıktısında yok', async (t) => {
  t.after(() => { global.fetch = realFetch; });
  const log = yakala(t);
  const dir = tmp(), SECRET = 'igapi-test-secret';
  const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
  const S = { v: 1, secret: SECRET,
    users: { u1: { email: 'yonetici@ornek.com', name: 'Yönetici' }, u2: { email: 'ali@ornek.com', name: 'Ali' } },
    emails: { 'yonetici@ornek.com': 'u1', 'ali@ornek.com': 'u2' }, sessions: {}, codes: {},
    data: { pub: { onayli: { data: { ids: ['u2'] } } }, onay: { u2: { data: { ok: true } } } } };
  for (const [tk, u] of [['tok1', 'u1'], ['tok2', 'u2']]) S.sessions[h('s', tk)] = { uid: u, exp: Date.now() + 864e5, t: Date.now() };
  fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
  Object.assign(process.env, { DATA_DIR: dir, SECRET, UPDATER: 'off', PUSH: 'off', ADMIN_EMAILS: 'yonetici@ornek.com' });
  const { server, API } = require('../server');
  await new Promise(r => server.listen(0, r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const req = (m, p, tok, body) => realFetch(base + p, { method: m, headers: { 'X-Adv': '1', 'Content-Type': 'application/json', ...(tok ? { Cookie: 'adv_s=' + tok } : {}) }, body: m === 'GET' ? undefined : JSON.stringify(body || {}) });
  let hesap = 'adventure.izmir';
  const calls = fake(u => u.pathname.endsWith('/me') ? (u.searchParams.get('access_token') === TOKEN ? jsonRes({ user_id: '1789', username: hesap }) : jsonRes({ error: { code: 190, message: 'geçersiz' } }, 400)) : okGraph(u));
  try {
    let hz = await (await req('GET', '/healthz')).json();
    assert.strictEqual(hz.instagram.kaynak, 'web'); assert.strictEqual(hz.instagram.anahtarGun, null);
    let du = await (await req('GET', '/api/ig/durum', 'tok1')).json();
    assert.strictEqual(du.kaynak, 'web'); assert.strictEqual(du.anahtar, false);

    assert.strictEqual((await req('POST', '/api/ig/anahtar', null, { token: TOKEN })).status, 401, 'girişsiz');
    assert.strictEqual((await req('POST', '/api/ig/anahtar', 'tok2', { token: TOKEN })).status, 403, 'onaylı üye');
    assert.strictEqual((await req('POST', '/api/ig/anahtar/sil', 'tok2')).status, 403);
    assert.strictEqual((await realFetch(base + '/api/ig/anahtar', { method: 'POST', headers: { Cookie: 'adv_s=tok1', 'Content-Type': 'application/json' }, body: JSON.stringify({ token: TOKEN }) })).status, 403, 'X-Adv olmadan');
    assert.ok(!calls.some(c => c.includes('/me?')), 'yetkisiz istekte Instagram denenmez');

    // yanlış hesap
    hesap = 'baska.hesap';
    let r = await req('POST', '/api/ig/anahtar', 'tok1', { token: TOKEN });
    assert.strictEqual(r.status, 400); assert.match((await r.json()).error, /@baska\.hesap.*yalnız @adventure\.izmir/);
    assert.ok(!fs.existsSync(path.join(dir, 'ig-anahtar.json')), 'kaydedilmez');
    // geçersiz anahtar
    r = await req('POST', '/api/ig/anahtar', 'tok1', { token: YENI });
    assert.strictEqual(r.status, 400); const e = (await r.json()).error;
    assert.match(e, /anahtarı geçersiz/); assert.ok(!GIZ.test(e));
    assert.strictEqual((await req('POST', '/api/ig/anahtar', 'tok1', { token: 'kısa' })).status, 400);
    assert.ok(!fs.existsSync(path.join(dir, 'ig-anahtar.json')));

    // doğru hesap: kaydedilir, hemen okuma yapılır (igNow)
    hesap = 'adventure.izmir';
    let okundu = 0; API.setIgNow(async () => { okundu++; return { ok: true, n: 3, hata: null }; });
    r = await req('POST', '/api/ig/anahtar', 'tok1', { token: TOKEN });
    assert.strictEqual(r.status, 200); const j = await r.json();
    assert.deepStrictEqual(j, { ok: true, kullanici: 'adventure.izmir', son4: TOKEN.slice(-4), anahtarGun: 60, okuma: { ok: true, n: 3, hata: null } });
    assert.strictEqual(okundu, 1);
    assert.strictEqual(anahtar(dir).token, TOKEN);
    assert.strictEqual(fs.statSync(path.join(dir, 'ig-anahtar.json')).mode & 0o777, 0o600);

    hz = await (await req('GET', '/healthz')).json();
    assert.strictEqual(hz.instagram.kaynak, 'api'); assert.strictEqual(hz.instagram.anahtarGun, 60);
    du = await (await req('GET', '/api/ig/durum', 'tok1')).json();
    assert.strictEqual(du.kaynak, 'api'); assert.strictEqual(du.anahtarGun, 60); assert.strictEqual(du.son4, TOKEN.slice(-4)); assert.strictEqual(du.kullanici, 'adventure.izmir');
    assert.strictEqual(du.anahtarYer, 'dosya');
    for (const x of [JSON.stringify(hz), JSON.stringify(du), JSON.stringify(j), log.join('\n')]) assert.ok(!GIZ.test(x), 'anahtar çıktıda yok');

    // silme
    assert.strictEqual((await req('POST', '/api/ig/anahtar/sil', 'tok1')).status, 200);
    assert.ok(!fs.existsSync(path.join(dir, 'ig-anahtar.json')));
    assert.strictEqual((await (await req('GET', '/healthz')).json()).instagram.kaynak, 'web');
  } finally { server.close(); }
});
