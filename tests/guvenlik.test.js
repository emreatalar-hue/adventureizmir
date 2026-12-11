'use strict';
// Güvenlik düzeltmeleri (2026-12-11): onaysız yurt dışı turlarının sunucuda süzülmesi, giriş kodu deneme hakkı,
// /healthz hata metni, statik HTML varsayılan metinleri, CSP (yalnız rapor modu).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), vm = require('node:vm');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advgv-'));
const SECRET = 'gv-test-secret';
const h = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
const jpg = 'data:image/jpeg;base64,' + Buffer.alloc(30).toString('base64');
const foto = (id, r) => ({ id, r, p: [27.1, 38.4], img: jpg, th: jpg, t: 1 });
// u1 yönetici, u2 tur sahibi, u3 başka onaylı üye, u5 yurt dışı tura fotoğraf ekleyen onaylı üye
const S = { v: 1, secret: SECRET,
  users: { u1: { email: 'emreatalar@gmail.com', name: 'Emre' }, u2: { email: 'sahip@ornek.com', name: 'Sahip' }, u3: { email: 'veli@ornek.com', name: 'Veli' }, u5: { email: 'ekleyen@ornek.com', name: 'Ekleyen' } },
  emails: { 'emreatalar@gmail.com': 'u1', 'sahip@ornek.com': 'u2', 'veli@ornek.com': 'u3', 'ekleyen@ornek.com': 'u5' }, sessions: {}, codes: {},
  data: {
    pub: { onayli: { data: { ids: ['u2', 'u3', 'u5'] } } },
    ppx: { u2: { data: { items: [
      { ad: 'Atina turu', u: 'https://www.google.com/maps/dir/38.4237,27.1428/37.9838,23.7275/', d: '2026-11-01', k: 1100, t: 1000 },
      { ad: 'Şirince turu', u: 'https://www.google.com/maps/dir/38.4237,27.1428/37.9437,27.4294/', d: '2026-11-02', k: 160, t: 2000 },
      { ad: 'Kısa bağlantılı tur', u: 'https://maps.app.goo.gl/abcdef', t: 3000 },
      { ad: 'Sakız feribotu', u: 'https://www.google.com/maps/dir/38.3236,26.3036/38.3710,26.1360/', t: 4000 },
      { ad: 'Midilli', u: 'https://www.google.com/maps/dir/39.3197,26.6953/39.1047,26.5550/', t: 5000 },
      { ad: 'Dedeağaç', u: 'https://www.google.com/maps/dir/41.6771,26.5557/40.8457,25.8740/', t: 6000 },
      { ad: 'Batum', u: 'https://www.google.com/maps/dir/41.3902,41.4190/41.6417,41.6359/', t: 7000 },
      { ad: 'Ödemiş (adla)', u: 'https://www.google.com/maps/dir/%C4%B0zmir/%C3%96demi%C5%9F/', t: 8000 },
      { ad: 'Çeşme', u: 'https://www.google.com/maps/dir/38.4237,27.1428/38.3236,26.3036/', t: 9000 }
    ] } } },
    fa: { u5: { data: { items: [foto('p1', 'px|u2|1000'), foto('p2', 'px|u2|2000'), foto('p4', 'b01'), foto('p5', 'px|u2|3000'), foto('p6', 'px|u2|5000')] } }, u2: { data: { items: [foto('p3', 'px|u2|1000')] } } }
  } };
for (const u of ['u1', 'u2', 'u3', 'u5']) S.sessions[h('s', 'tok' + u)] = { uid: u, exp: Date.now() + 864e5, t: Date.now() };
fs.writeFileSync(path.join(dir, 'uyelik.json'), JSON.stringify(S));
Object.assign(process.env, { DATA_DIR: dir, SECRET, UPDATER: 'off', PUSH: 'off', MAIL_DEV: '1', AUTH_POW_BITS: '8', AUTH_POW_HARD: '10', AUTH_NEW_IP: '1000', AUTH_NEW_H: '1000' });
const { server, API } = require('../server');
const { outbox } = require('../api/mail');
const pow = require('../api/pow');

let base;
test.before(() => new Promise(r => server.listen(0, () => { base = 'http://127.0.0.1:' + server.address().port; r(); })));
test.after(() => { server.close(); API.closeStreams(); });

const call = async (m, p, { tok, body, ip } = {}) => {
  const r = await fetch(base + p, { method: m, headers: { 'Content-Type': 'application/json', 'X-Adv': '1', ...(tok ? { Cookie: 'adv_s=' + tok } : {}), ...(ip ? { 'X-Forwarded-For': ip } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch (e) { /* boş */ }
  return { status: r.status, j, r };
};

test('onaysız yurt dışı turu ve fotoğrafları yalnız sahibine, ekleyene ve yöneticiye', async () => {
  const turlar = async tok => { const a = (await call('GET', '/api/db/ppx', { tok })).j.docs.find(d => d.id === 'u2'); const b = (await call('GET', '/api/db/ppx/u2', { tok })).j.doc; assert.deepStrictEqual(a, b, 'liste ve tek belge aynı süzülür'); return a.data.items.map(x => x.t); };
  const fotolar = async tok => Object.fromEntries((await call('GET', '/api/db/fa', { tok })).j.docs.map(d => [d.id, d.data.items.map(x => x.id)]));
  const HEPSI = [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000], TR = [2000, 8000, 9000];
  // başka onaylı üye: yurt dışı (Atina, Sakız, Midilli, Dedeağaç, Batum) ve okunamayan kısa bağlantı yok; Türkiye içi var
  assert.deepStrictEqual(await turlar('toku3'), TR);
  assert.deepStrictEqual(await fotolar('toku3'), { u5: ['p2', 'p4'], u2: [] });
  assert.deepStrictEqual((await call('GET', '/api/db/fa/u5', { tok: 'toku3' })).j.doc.data.items.map(x => x.id), ['p2', 'p4']);
  // sahip, yönetici her şeyi; ekleyen kendi fotoğrafını görür
  assert.deepStrictEqual(await turlar('toku2'), HEPSI);
  assert.deepStrictEqual(await fotolar('toku2'), { u5: ['p1', 'p2', 'p4', 'p5', 'p6'], u2: ['p3'] });
  assert.deepStrictEqual(await turlar('toku1'), HEPSI);
  assert.deepStrictEqual(await fotolar('toku1'), { u5: ['p1', 'p2', 'p4', 'p5', 'p6'], u2: ['p3'] });
  const f5 = await fotolar('toku5'); assert.deepStrictEqual(f5.u5, ['p1', 'p2', 'p4', 'p5', 'p6']); assert.deepStrictEqual(f5.u2, []);
  assert.deepStrictEqual(await turlar('toku5'), TR);
  // saklanan veri değişmez
  assert.strictEqual(API.store.S.data.ppx.u2.data.items.length, 9);
  // kısa bağlantı sunucuda çözülünce (S.gmc) Türkiye içiyse görünür
  API.store.S.gmc = { 'https://maps.app.goo.gl/abcdef': 'https://www.google.com/maps/dir/38.4237,27.1428/38.2286,27.9722/' };
  assert.deepStrictEqual(await turlar('toku3'), [2000, 3000, 8000, 9000]);
  assert.deepStrictEqual((await fotolar('toku3')).u5, ['p2', 'p4', 'p5']);
  // yönetici onaylayınca herkes görür
  assert.strictEqual((await call('PUT', '/api/db/pub/pxok', { tok: 'toku1', body: { k: ['u2|1000', 'u2|4000', 'u2|5000', 'u2|6000', 'u2|7000'], t: Date.now() } })).status, 200);
  assert.deepStrictEqual(await turlar('toku3'), HEPSI);
  assert.deepStrictEqual(await fotolar('toku3'), { u5: ['p1', 'p2', 'p4', 'p5', 'p6'], u2: ['p3'] });
});

test('adlı duraklar yalnız tam adla eşleşir; kısa bağlantı çözümü önbellekten silinse de korunur', async () => {
  const dir1 = n => 'https://www.google.com/maps/dir/' + encodeURIComponent('İzmir') + '/' + encodeURIComponent(n) + '/';
  const adlar = ['Kastellorizo', 'Musul', 'Vanadzor', 'Ordubad', 'Bar', 'Bergama', 'Selçuk', 'Antakya', 'Ödemiş, İzmir'];
  const items = adlar.map((n, i) => ({ ad: n, u: dir1(n), t: 100 + i }));
  // kısa bağlantılı Türkiye içi tur: sunucu çözer (Google yönlendirmesi taklit edilir)
  const kisa = 'https://maps.app.goo.gl/turTR1', uzun = 'https://www.google.com/maps/dir/38.4237,27.1428/38.2286,27.9722/';
  items.push({ ad: 'Kısa TR', u: kisa, t: 200 });
  assert.strictEqual((await call('PUT', '/api/db/ppx/u5', { tok: 'toku5', body: { items } })).status, 200);
  const real = global.fetch;
  global.fetch = (u, o) => { const s = String(u); if (s.startsWith('https://maps.app.goo.gl/')) return Promise.resolve(new Response(null, { status: 302, headers: { location: s === kisa ? uzun : 'https://www.google.com/maps/dir/38.42,27.14/38.3,27.5/' } })); return real(u, o); };
  try {
    assert.strictEqual((await call('GET', '/api/gmcoz?u=' + encodeURIComponent(kisa), { tok: 'toku5' })).status, 200);
    const gor = async () => (await call('GET', '/api/db/ppx/u5', { tok: 'toku3' })).j.doc.data.items.map(x => x.ad);
    assert.deepStrictEqual(await gor(), ['Bergama', 'Selçuk', 'Antakya', 'Ödemiş, İzmir', 'Kısa TR'], 'kısmi eşleşen yurt dışı adlar gizli, tam eşleşen ilçeler görünür');
    // önbellek 500'ü aşar: en eski kayıt (turun bağlantısı) S.gmc'den silinir
    const G = API.store.S.gmc; for (let i = 0; i < 600; i++) G['https://maps.app.goo.gl/x' + i] = 'https://www.google.com/maps/dir/38.4,27.1/38.5,27.2/';
    const ilk = Object.keys(G)[0];
    assert.strictEqual((await call('GET', '/api/gmcoz?u=' + encodeURIComponent('https://maps.app.goo.gl/yeni1'), { tok: 'toku5' })).status, 200);
    assert.ok(!Object.hasOwn(G, ilk), 'en eski önbellek kaydı silindi');
    delete G[kisa];   // kalan senaryo: turun bağlantısı da önbellekten düşmüş olsun
    assert.ok(Object.keys(G).length > 500 && !Object.hasOwn(G, kisa));
    assert.ok(API.store.S.gmt && API.store.S.gmt[kisa], 'turda kullanılan bağlantının çözümü ayrı saklanır');
    assert.deepStrictEqual(await gor(), ['Bergama', 'Selçuk', 'Antakya', 'Ödemiş, İzmir', 'Kısa TR'], 'eski kısa bağlantılı tur gizlenmez');
    // yalnız turlarda kullanılan bağlantılar saklanır; tur silinince kaydı da gider
    assert.deepStrictEqual(Object.keys(API.store.S.gmt).filter(k => k.includes('/x') || k.includes('yeni1')), []);
    assert.strictEqual((await call('PUT', '/api/db/ppx/u5', { tok: 'toku5', body: { items: items.filter(x => x.u !== kisa) } })).status, 200);
    assert.ok(!Object.hasOwn(API.store.S.gmt, kisa));
  } finally { global.fetch = real; }
});

test('çözülmemiş kısa bağlantıya eklenen sahte koordinat/ad kararı etkilemez (sayfa, bildirim)', async () => {
  const sahte = ['https://maps.app.goo.gl/sahte1#/maps/dir/38.4237,27.1428/38.2286,27.9722/', 'https://maps.app.goo.gl/sahte2?x=/maps/dir/%C4%B0zmir/Bergama/', 'https://goo.gl/maps/sahte3?a=!1d27.14!2d38.42'];
  const t0 = Date.now() - 5000, items = sahte.map((u, i) => ({ ad: 'Sahte ' + (i + 1), u, t: t0 + i }));
  assert.strictEqual((await call('PUT', '/api/db/ppx/u5', { tok: 'toku5', body: { items } })).status, 200);
  const gor = async () => (await call('GET', '/api/db/ppx/u5', { tok: 'toku3' })).j.doc.data.items.map(x => x.ad);
  assert.deepStrictEqual(await gor(), [], 'başka üyeden gizli');
  assert.deepStrictEqual((await call('GET', '/api/db/ppx/u5', { tok: 'toku5' })).j.doc.data.items.length, 3, 'sahibi görür');
  // telefon bildirimi: aynı veriyle memberTour duyurmaz
  const { createPush } = require('../api/push');
  const P = createPush({ S: API.store.S, save() {}, publicUrl: 'https://adventureizmir.com', levelOf: () => 2, indexFile: path.join(__dirname, '..', 'public', 'index.html'), liveFile: path.join(dir, 'yok.json'), log: { warn() {} } });
  for (const it of items) assert.strictEqual(P.api({ id: 'u5' }, 'olay', { tip: 'tur', t: it.t }).ok, false, it.u);
  // sunucu Türkiye içine çözünce görünür (p:null kaydı da güncellenir)
  API.store.S.gmt[new URL(sahte[0]).href] = { p: null };
  const real = global.fetch;
  global.fetch = (u, o) => { const s = String(u); if (/^https:\/\/(maps\.app\.)?goo\.gl\//.test(s)) return Promise.resolve(new Response(null, { status: 302, headers: { location: 'https://www.google.com/maps/dir/38.4237,27.1428/38.2286,27.9722/' } })); return real(u, o); };
  try { for (const u of sahte) assert.strictEqual((await call('GET', '/api/gmcoz?u=' + encodeURIComponent(u), { tok: 'toku5' })).status, 200); } finally { global.fetch = real; }
  assert.ok(Array.isArray(API.store.S.gmt[new URL(sahte[0]).href].p), 'p:null kaydı güncellendi');
  assert.deepStrictEqual(await gor(), ['Sahte 1', 'Sahte 2', 'Sahte 3']);
  assert.strictEqual(P.api({ id: 'u5' }, 'olay', { tip: 'tur', t: items[0].t }).ok, true, 'çözülünce duyurulur');
});

test('Google adresinde koordinat/ad yalnız yol bölümünden okunur; sorgu, # ve yabancı alan adları kararı etkilemez', async () => {
  const G = 'https://www.google.com';
  const saldiri = [G + '/maps/dir/Atina/Selanik/?a=!1d27.14!2d38.42!1d27.5!2d38.3', G + '/maps/place/Atina#/maps/dir/38.4237,27.1428/38.2286,27.9722/',
    G + '/maps/place/Atina?x=/maps/dir/%C4%B0zmir/Bergama/', G + '/maps/search/Atina?q=38.4237,27.1428', G + '/maps/@37.98,23.72,12z?x=38.4237,27.1428',
    G + '/maps/dir/Atina/Selanik/data=!4m2!4m1!3e0?x=!1d27.1!2d38.4!1d27.2!2d38.5', G + '/maps/dir/Atina/%C4%B0zmir/data=!4m6!4m5!1m1!1d27.14!2d38.42!1m1!1d27.14!2d38.42',
    'https://www.google.xyz/maps/dir/38.4237,27.1428/38.2286,27.9722/', 'https://www.google.com.ev/maps/dir/38.4237,27.1428/38.2286,27.9722/',
    // varsayılan red: api=1'de yer kimliği, bilinmeyen ya da tekrarlanan parametre
    G + '/maps/dir/?api=1&origin=%C4%B0zmir&destination=Bergama&destination_place_id=ChIJabc', G + '/maps/dir/?api=1&origin=%C4%B0zmir&origin_place_id=ChIJabc&destination=Bergama',
    G + '/maps/dir/?api=1&destination=Bergama&waypoints=Bergama&waypoint_place_ids=ChIJabc', G + '/maps/search/?api=1&query=Bergama&query_place_id=ChIJabc',
    G + '/maps/dir/?api=1&destination=Bergama&destination=Atina', G + '/maps/dir/?api=1&destination=Bergama&foo=1',
    // yer adı tanınmalı (Türkiye içi koordinat yetmez)
    G + '/maps/place/Atina/@38.4237,27.1428,12z', G + '/maps/place/Paris/@38.4237,27.1428,12z/data=!3m1!4b1',
    // @ ya da data= bölümünden sonra başka bölüm; yer kimlikli (!1s) ama yurt dışı koordinatlı bağlantı
    G + '/maps/dir/%C4%B0zmir/Bergama/@38.4,27.1,10z/Atina', G + '/maps/dir/%C4%B0zmir/Bergama/data=!4m2!4m1!3e0/Atina',
    G + '/maps/place/Bergama/@39.12,27.18,15z/data=!3m1!4b1!4m6!3m5!1s0x14b7a1b2c3d4e5f6:0x1a2b3c4d5e6f7a8b!8m2!3d37.9838!4d23.7275',
    // bilinmeyen biçimler
    G + '/maps/d/viewer?mid=abc', G + '/maps/embed/v1/place?q=Bergama',
    // virgülden sonraki parça tanınmalı (Karaburun, Albania ×4 biçim; Ödemiş, Athens, Greece; Kemer, Greece)
    G + '/maps/dir/%C4%B0zmir/Karaburun,+Albania/', G + '/maps/place/Karaburun,+Albania/@38.63,26.51,12z', G + '/maps/search/Karaburun,+Albania',
    G + '/maps/dir/?api=1&destination=Karaburun,Albania', G + '/maps/dir/%C4%B0zmir/%C3%96demi%C5%9F,+Athens,+Greece/', G + '/maps/dir/%C4%B0zmir/Kemer,+Greece/',
    // başka alfabe, tam genişlikli/matematiksel harf, bayrak emojisi; Türkiye dışı posta kodu
    G + '/maps/dir/%C4%B0zmir/Karaburun+' + encodeURIComponent('Αλβανία') + '/', G + '/maps/dir/%C4%B0zmir/Karaburun+' + encodeURIComponent('Ａｌｂａｎｉａ') + '/',
    G + '/maps/dir/%C4%B0zmir/' + encodeURIComponent('Karaburun 𝐀𝐥𝐛𝐚𝐧𝐢𝐚') + '/', G + '/maps/search/Karaburun+' + encodeURIComponent('Албания'),
    G + '/maps/place/Kemer+' + encodeURIComponent('Ελλάδα') + '/@36.6,30.5,12z', G + '/maps/dir/?api=1&destination=' + encodeURIComponent('Karaburun 🇦🇱'),
    G + '/maps/search/' + encodeURIComponent('Karaburun, İzmir Αλβανία'), G + '/maps/search/' + encodeURIComponent('Kemer, Antalya 🇬🇷'),
    G + '/maps/search/' + encodeURIComponent('Karaburun, Türkiye Αλβανία'), G + '/maps/search/' + encodeURIComponent('Karaburun, 85100')];
  const gercek = [G + '/maps/dir/%C4%B0zmir/Bergama/', G + '/maps/dir/%C4%B0zmir/%C3%87e%C5%9Fme/@38.3,26.7,10z/data=!4m8!4m7!1m2!1m1!1d27.1428!2d38.4237!1m2!1m1!1d26.3036!2d38.3236',
    G + '/maps/dir/?api=1&origin=38.4237,27.1428&destination=Bergama&travelmode=driving', 'https://www.google.com.tr/maps/dir/38.4237,27.1428/38.2286,27.9722/',
    G + '/maps/place/Bergama/@39.12,27.18,15z', G + '/maps/search/?api=1&query=38.42,27.14', G + '/maps/@38.42,27.14,12z',
    // Google'ın gerçek ad biçimleri: posta kodu + "İlçe/İl", ", İl, Türkiye"
    G + '/maps/dir/%C4%B0zmir/Bergama,+35700+Bergama%2F%C4%B0zmir/', G + '/maps/dir/%C4%B0zmir/Sel%C3%A7uk,+%C4%B0zmir,+T%C3%BCrkiye/',
    // yer kimlikli (!1s) gerçek Türkiye içi uzun bağlantı (Emre'nin kararı, 2026-12-11)
    G + '/maps/place/Bergama/@39.12,27.18,15z/data=!3m1!4b1!4m6!3m5!1s0x14b7a1b2c3d4e5f6:0x1a2b3c4d5e6f7a8b!8m2!3d39.12!4d27.18'];
  const t0 = Date.now() - 20000, items = [...saldiri, ...gercek].map((u, i) => ({ ad: (i < saldiri.length ? 'S' : 'G') + i, u, t: t0 + i }));
  assert.strictEqual((await call('PUT', '/api/db/ppx/u5', { tok: 'toku5', body: { items } })).status, 200);
  const ad = (await call('GET', '/api/db/ppx/u5', { tok: 'toku3' })).j.doc.data.items.map(x => x.ad);
  assert.deepStrictEqual(ad, gercek.map((_, i) => 'G' + (saldiri.length + i)), 'yalnız gerçek Türkiye içi uzun bağlantılar görünür');
  const { createPush } = require('../api/push');
  const P = createPush({ S: API.store.S, save() {}, publicUrl: 'https://adventureizmir.com', levelOf: () => 2, indexFile: path.join(__dirname, '..', 'public', 'index.html'), liveFile: path.join(dir, 'yok.json'), log: { warn() {} } });
  saldiri.forEach((u, i) => assert.strictEqual(P.api({ id: 'u5' }, 'olay', { tip: 'tur', t: items[i].t }).ok, false, u));
  assert.strictEqual(P.api({ id: 'u5' }, 'olay', { tip: 'tur', t: items[saldiri.length + 1].t }).ok, true, 'data\'lı İzmir→Çeşme duyurulur');
  assert.strictEqual(P.api({ id: 'u5' }, 'olay', { tip: 'tur', t: items[items.length - 1].t }).ok, true, 'yer kimlikli Türkiye içi bağlantı duyurulur');
});

test('giriş kodu: başka ağdan yanlış denemeler üyenin kodunu yakmaz; kod başına 3 hak', async () => {
  const start = async (email, ip) => { const ch = (await call('GET', '/api/auth/challenge', { ip })).j; return call('POST', '/api/auth/start', { ip, body: { email, pow: { c: ch.c, d: ch.d, s: ch.s, n: pow.solve(ch.c, ch.d) } } }); };
  const codeOf = email => /(\d{6})/.exec(outbox.filter(x => x.to === email).pop().text)[1];
  const wrong = c => c === '000000' ? '111111' : '000000';
  const uye = '198.51.100.20', yabanci = '203.0.113.77';
  assert.strictEqual((await start('veli@ornek.com', uye)).status, 200);
  const code = codeOf('veli@ornek.com');
  for (let i = 0; i < 5; i++) assert.strictEqual((await call('POST', '/api/auth/verify', { ip: yabanci, body: { email: 'veli@ornek.com', code: wrong(code) } })).status, 400);
  // başka ağ kendi 3 hakkını bitirdi: doğru kod bile o ağdan geçmez
  const y = await call('POST', '/api/auth/verify', { ip: yabanci, body: { email: 'veli@ornek.com', code } });
  assert.strictEqual(y.status, 400); assert.match(y.j.error, /Çok fazla hatalı deneme/);
  const ok = await call('POST', '/api/auth/verify', { ip: uye, body: { email: 'veli@ornek.com', code } });
  assert.strictEqual(ok.status, 200, 'üyenin kendi ağından doğru kod kabul edilir: ' + JSON.stringify(ok.j));
  // aynı ağdan 3 yanlıştan sonra kod geçersiz
  assert.strictEqual((await start('ekleyen@ornek.com', uye)).status, 200);
  const c2 = codeOf('ekleyen@ornek.com');
  for (let i = 0; i < 3; i++) assert.strictEqual((await call('POST', '/api/auth/verify', { ip: uye, body: { email: 'ekleyen@ornek.com', code: wrong(c2) } })).status, 400);
  const r = await call('POST', '/api/auth/verify', { ip: uye, body: { email: 'ekleyen@ornek.com', code: c2 } });
  assert.strictEqual(r.status, 400); assert.match(r.j.error, /Çok fazla hatalı deneme/);
});

test('giriş kodu: ağlar arası toplam sınır ve yeniden başlatmada korunan adres sayacı', async () => {
  const start = async (email, ip) => { const ch = (await call('GET', '/api/auth/challenge', { ip })).j; return call('POST', '/api/auth/start', { ip, body: { email, pow: { c: ch.c, d: ch.d, s: ch.s, n: pow.solve(ch.c, ch.d) } } }); };
  const email = 'cokag@ornek.com', uye = '198.51.100.30';
  assert.strictEqual((await start(email, uye)).status, 200);
  const code = /(\d{6})/.exec(outbox.filter(x => x.to === email).pop().text)[1], wrong = code === '000000' ? '111111' : '000000';
  // 4 ayrı /48 ağdan 3'er yanlış = 12 > 10: kod artık başka hiçbir ağdan geçmez
  for (let n = 0; n < 4; n++) for (let i = 0; i < 3; i++) await call('POST', '/api/auth/verify', { ip: `2001:db8:${n + 1}::${i + 1}`, body: { email, code: wrong } });
  const y = await call('POST', '/api/auth/verify', { ip: '2001:db8:99::1', body: { email, code } });
  assert.strictEqual(y.status, 400, 'yeni ağdan doğru kod da reddedilir'); assert.match(y.j.error, /Çok fazla hatalı deneme/);
  const ek = 'vfe:' + crypto.createHmac('sha256', SECRET).update('e|' + email).digest('hex').slice(0, 24);
  assert.strictEqual(API.store.S.lim[ek].n, 10, 'adres sayacı kalıcı depoda (S.lim)');
  assert.strictEqual((await call('POST', '/api/auth/verify', { ip: uye, body: { email, code } })).status, 200, 'kodu isteyen ağ hâlâ girer');
  // yeniden başlatma: aynı veri klasöründen açılan yeni sunucu sayacı korur
  API.store.flushNow();
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'advgv2-')); fs.copyFileSync(path.join(dir, 'uyelik.json'), path.join(d2, 'uyelik.json'));
  const { createApi } = require('../api');
  const A2 = createApi({ dataDir: d2 });
  assert.strictEqual(A2.store.S.lim[ek].n, 10, 'yeniden başlatmada sayaç sıfırlanmaz');
  A2.store.S.lim[ek].n = 60;
  const http = require('node:http'), s2 = http.createServer((q, r) => A2.handle(q, r, new URL(q.url, 'http://x').pathname));
  await new Promise(r => s2.listen(0, r));
  try {
    const r = await fetch('http://127.0.0.1:' + s2.address().port + '/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Adv': '1', 'X-Forwarded-For': '192.0.2.10' }, body: JSON.stringify({ email, code: '123456' }) });
    assert.strictEqual(r.status, 429, 'günlük adres sınırı yeni süreçte de geçerli');
  } finally { s2.close(); A2.closeStreams(); }
});

test('sayaç tablosu taşınca yalnız en eskiler atılır', async () => {
  process.env.IPHITS_MAX = '50';
  const d3 = fs.mkdtempSync(path.join(os.tmpdir(), 'advgv3-'));
  delete require.cache[require.resolve('../api')];
  const A3 = require('../api').createApi({ dataDir: d3 });
  delete process.env.IPHITS_MAX;
  const http = require('node:http'), s3 = http.createServer((q, r) => A3.handle(q, r, new URL(q.url, 'http://x').pathname));
  await new Promise(r => s3.listen(0, r)); const b3 = 'http://127.0.0.1:' + s3.address().port;
  const v = ip => fetch(b3 + '/api/auth/verify', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Adv': '1', 'X-Forwarded-For': ip }, body: JSON.stringify({ email: 'x@ornek.com', code: '1' }) }).then(r => r.status);
  try {
    // saldırgan IP'si 40 deneme yapar (vf: sınırı 40), sonra 100 farklı adresten challenge ile tablo doldurulur
    for (let i = 0; i < 40; i++) await v('203.0.113.200');
    assert.strictEqual(await v('203.0.113.200'), 429);
    for (let i = 0; i < 100; i++) { await fetch(b3 + '/api/auth/challenge', { headers: { 'X-Forwarded-For': '192.0.2.' + (i % 250) + (i >= 250 ? '1' : '') } }).then(r => r.arrayBuffer()); await v('203.0.113.200'); }
    assert.strictEqual(await v('203.0.113.200'), 429, 'sürekli denenen anahtar atılmaz, tablo topluca silinmez');
  } finally { s3.close(); A3.closeStreams(); }
});

test('/healthz hata ayrıntısını yalnız günlüğe yazar', async () => {
  const tmp = path.join(dir, 'uyelik.json.tmp-' + process.pid);
  const logs = [], orig = console.error; console.error = (...a) => logs.push(a.map(String).join(' '));
  try {
    fs.mkdirSync(tmp);   // geçici dosya yerine klasör: kayıt başarısız olur
    API.store.save(); await new Promise(r => setTimeout(r, 500));
    const t = await (await fetch(base + '/healthz')).text(); const j = JSON.parse(t);
    assert.strictEqual(j.ok, false); assert.strictEqual(j.uyelikHata, true);
    assert.ok(!t.includes(dir) && !/EISDIR|tmp-|uyelik\.json/.test(t), 'yanıtta yol ya da hata metni yok: ' + t);
    assert.ok(logs.some(l => /kaydedilemedi/.test(l) && /EISDIR|tmp-/.test(l)), 'ayrıntı günlükte');
  } finally { console.error = orig; fs.rmSync(tmp, { recursive: true, force: true }); }
  API.store.save(); await new Promise(r => setTimeout(r, 500));
  const j = await (await fetch(base + '/healthz')).json();
  assert.strictEqual(j.ok, true); assert.ok(!('uyelikHata' in j));
});

test('CSP yalnız rapor modunda', async () => {
  const r = await fetch(base + '/'); await r.arrayBuffer();
  const c = r.headers.get('content-security-policy-report-only') || '';
  for (const d of ["object-src 'none'", "base-uri 'self'", "frame-ancestors 'self'", "'unsafe-inline'", 'https://fonts.googleapis.com', 'https://fonts.gstatic.com', "img-src 'self' data:"]) assert.ok(c.includes(d), 'eksik: ' + d);
  assert.strictEqual(r.headers.get('content-security-policy'), null, 'zorunlu CSP yok');
});

test('statik HTML varsayılanları claude.ai/tarih içermez; JS iki ortamda doğru metni koyar', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const stat = html.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  assert.ok(!stat.includes('claude.ai/login') && !stat.includes('Anthropic'), 'JS\'siz metinde claude.ai/Anthropic yok');
  assert.ok(!/\d{1,2} (Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık)[^<]{0,20}turu/.test(stat), 'tarihli tur etiketi yok');
  // giriş/saklama metinlerini koyan blok küçük bir sahte DOM'da iki ortam için çalıştırılır
  const i = html.indexOf('const SRV=!!window.__ADVSRV'), j = html.indexOf('\nconst LGTX=', i); assert.ok(i > 0 && j > i);
  const run = win => {
    const el = () => ({ innerHTML: '', textContent: '' });
    const E = { kvkkSak: el(), uyNote: el(), kvkkGor: el() }, faqP = el();
    const document = { getElementById: id => E[id] || null, querySelector: () => null,
      querySelectorAll: q => q === '.faq details' ? [{ textContent: 'Nasıl üye olurum, giriş nasıl yapılır?', querySelector: () => faqP }] : [] };
    vm.runInNewContext(html.slice(i, j), { window: win, document });
    return { sak: E.kvkkSak.innerHTML, faq: faqP.innerHTML };
  };
  const srv = run({ __ADVSRV: 1, claude: {} }), cl = run({ claude: {} });
  assert.match(srv.sak, /Türkiye'deki sunucusunda/); assert.ok(!/claude\.ai|Anthropic/.test(srv.sak + srv.faq)); assert.match(srv.faq, /6 haneli kodu/);
  assert.match(cl.sak, /Anthropic'in claude\.ai altyapısında/); assert.match(cl.faq, /claude\.ai\/login/);
  // ana sayfa harita etiketi tur günü geçmemişse JS ile tarihli yazılır
  assert.match(html, /if\(!PZDONE\(\)\)\{const mt=document\.querySelector\('#heroMap \.maptag'\);if\(mt\)mt\.innerHTML=`<b>\$\{esc\(PZ\.d\+' '\+PZ\.m\+' '\+PZ\.dow\)\} turu<\/b>/);
});

test('okunamayan Türkiye içi tur: başkasından gizli, sahibine/yöneticiye işaretli, onayla görünür', async () => {
  const t = Date.now() - 60000, u = 'https://www.google.com/maps/dir/%C4%B0zmir/K%C3%BClt%C3%BCr+Cafe/';
  assert.strictEqual((await call('PUT', '/api/db/ppx/u5', { tok: 'toku5', body: { items: [{ ad: 'Kültür Cafe turu', u, t }] } })).status, 200);
  const doc = async tok => (await call('GET', '/api/db/ppx/u5', { tok })).j.doc.data.items;
  assert.deepStrictEqual(await doc('toku3'), [], 'başka üye görmez');
  assert.strictEqual((await doc('toku5'))[0]._ob, 1, 'sahibine "onay bekliyor" işareti');
  assert.strictEqual((await doc('toku1'))[0]._ob, 1, 'yöneticiye işaret (Onayla düğmesi)');
  // işaret geri yazılırsa saklanmaz
  assert.strictEqual((await call('PUT', '/api/db/ppx/u5', { tok: 'toku5', body: { items: await doc('toku5') } })).status, 200);
  assert.ok(!('_ob' in API.store.S.data.ppx.u5.data.items[0]));
  const k0 = (API.store.S.data.pub.pxok && API.store.S.data.pub.pxok.data.k) || [];
  assert.strictEqual((await call('PUT', '/api/db/pub/pxok', { tok: 'toku1', body: { k: [...k0, 'u5|' + t], t: Date.now() } })).status, 200);
  assert.deepStrictEqual((await doc('toku3')).map(x => x.ad), ['Kültür Cafe turu'], 'onaydan sonra herkes görür');
  assert.ok(!('_ob' in (await doc('toku5'))[0]), 'onaydan sonra işaret kalkar');
  // sayfa: _ob işaretli tur onay bekler (sahibine not, yöneticiye Onayla), onaylanınca beklemez; claude.ai kopyasında _ob yoktur
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const line = re => { const i = html.search(re); return html.slice(i, html.indexOf('\n', i)); };
  const ctx = { CL: { pub: { pxok: { k: [] } } }, trPoly: () => null, gmLong: x => x, gmPts: () => [], gmRaw: () => [], inTR: () => true };
  vm.runInNewContext([line(/const pxOkd=/), line(/function pxDisTR\(/), line(/function pxDis\(/), 'this.pxDis=pxDis;this.pxOkd=pxOkd;'].join('\n'), ctx);
  assert.strictEqual(ctx.pxDis({ u, t, _ob: 1 }, 'u5'), true);
  assert.strictEqual(ctx.pxDis({ u, t }, 'u5'), false);
  ctx.CL.pub.pxok.k = ['u5|' + t]; assert.strictEqual(ctx.pxDis({ u, t, _ob: 1 }, 'u5'), false);
  assert.ok(html.includes('⏳ Yönetici onayı bekliyor') && html.includes("Bağlantı sunucuda okunamadı, onay bekliyor") && /x\.pend&&CL\.owner\?`<button class="btn sm pri" data-pxok=/.test(html));
});

test('S.gmt ayrıştırıcı sürümü: eski kayıtlar açılışta yeni kurallarla yeniden hesaplanır', async () => {
  API.store.flushNow();
  const d4 = fs.mkdtempSync(path.join(os.tmpdir(), 'advgv4-'));
  const J = JSON.parse(fs.readFileSync(path.join(dir, 'uyelik.json'), 'utf8'));
  const a = 'https://maps.app.goo.gl/eskiA', b = 'https://maps.app.goo.gl/eskiB', c = 'https://maps.app.goo.gl/eskiC';
  J.data.ppx.u9 = { data: { items: [{ ad: 'A', u: a, t: 1 }, { ad: 'B', u: b, t: 2 }, { ad: 'C', u: c, t: 3 }] } };
  J.gmc = { [a]: 'https://www.google.com/maps/dir/%C4%B0zmir/Karaburun,+Albania/', [c]: 'https://www.google.com/maps/dir/38.4237,27.1428/38.2286,27.9722/' };
  // eski kurallarla Türkiye içi sanılmış kayıtlar (sürüm alanı yok)
  J.gmt = { [a]: { p: [[26.51, 38.63]] }, [b]: { p: [[27.1, 38.4]] }, [c]: { p: null } };
  fs.writeFileSync(path.join(d4, 'uyelik.json'), JSON.stringify(J));
  delete require.cache[require.resolve('../api')];
  const A4 = require('../api').createApi({ dataDir: d4 });
  try {
    const G4 = A4.store.S.gmt, V = G4[a].v;
    assert.ok(V > 0 && G4[b].v === V && G4[c].v === V, 'hepsi güncel sürümde');
    assert.strictEqual(G4[a].p, null, 'yeni kurallarla okunamayan (Karaburun, Albania)');
    assert.strictEqual(G4[b].p, null, 'çözümü olmayan eski kayıt okunamayan');
    assert.ok(Array.isArray(G4[c].p) && G4[c].p.length === 2, 'Türkiye içi çözüm yeniden hesaplandı');
  } finally { A4.closeStreams(); }
});
