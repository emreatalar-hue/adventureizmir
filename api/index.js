// Üyelik arka ucu: e-posta koduyla şifresiz giriş, belge veritabanı, erişim kuralları ve canlı bildirim (SSE).
// Sitenin claude.ai sürümündeki window.claude.use('db'/'user') arayüzünü /api/client.js ile taklit eder;
// böylece sitedeki üyelik kodu iki ortamda da aynı çalışır.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createStore } = require('./store');
const { sendMail } = require('./mail');

// Erişim seviyeleri: 0 ziyaretçi, 1 giriş yapmış (onay bekleyen), 2 onaylı üye, 3 yönetici
const L = { view: 0, login: 1, member: 2, owner: 3 };
// claude.ai sürümündeki db kurallarının karşılığı. self: belge kimliği kullanıcının kendi kimliğiyse geçerli kural.
const FOTO = { read: 'view', write: 'owner', self: { read: 'view', write: 'member' } };
const RULES = {
  reg: { read: 'member', write: 'owner', self: { read: 'login', write: 'member' } },
  uye: { read: 'member', write: 'owner', self: { read: 'login', write: 'login' } },
  ozel: { read: 'owner', write: 'owner', self: { read: 'login', write: 'login' } },
  kan: { read: 'owner', write: 'owner', self: { read: 'login', write: 'login' } },
  onay: { read: 'owner', write: 'owner', self: { read: 'login', write: 'owner' } },
  pub: { read: 'view', write: 'owner' },
  ppx: { read: 'member', write: 'owner', self: { read: 'login', write: 'member' } },
  gal: FOTO, yor: FOTO, rota: FOTO, fa: FOTO, fb: FOTO, fc: FOTO, fd: FOTO
};
const ID = /^(?!__proto__$|constructor$|prototype$)[A-Za-z0-9_-]{1,64}$/;
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
const MAX_DOC = 1200000;
// koleksiyon başına belge boyutu sınırı (fotoğraf koleksiyonları fa–fd MAX_DOC kullanır)
const LIMIT = { uye: 20000, ozel: 20000, kan: 20000, onay: 2000, reg: 30000, ppx: 200000, pub: 200000, yor: 200000, gal: 200000, rota: 300000 };      // bir belge en fazla ~1,2 MB (fotoğraf parçaları 800 KB)
const MAX_BODY = 1500000;
const SESSION_DAYS = 60;
const COOKIE = 'adv_s';

function createApi({ dataDir, publicUrl = 'https://adventureizmir.com' }) {
  const store = createStore(dataDir);
  const S = store.S;
  if (!S.fails) S.fails = {};
  if (!S.secret) { S.secret = crypto.randomBytes(32).toString('hex'); store.save(); }
  const SECRET = process.env.SECRET || S.secret;
  // Kurucu yönetici her zaman emreatalar@gmail.com; ADMIN_EMAILS ile başka adresler eklenebilir.
  const admins = () => ['emreatalar@gmail.com', ...String(process.env.ADMIN_EMAILS || process.env.ADMIN_EMAIL || '').toLowerCase().split(/[,\s]+/)].filter(Boolean);
  const hash = (...a) => crypto.createHash('sha256').update(SECRET + '|' + a.join('|')).digest('hex');
  const now = () => Date.now();

  // ---------- yardımcılar ----------
  const json = (res, code, obj, extra = {}) => { const b = JSON.stringify(obj); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra }); res.end(b); };
  const dec = v => { try { return decodeURIComponent(v); } catch (e) { return v; } };
  const cookies = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(x => x.trim().split('=')).filter(x => x[0]).map(([k, ...v]) => [k, dec(v.join('='))]));
  const isHttps = req => process.env.COOKIE_SECURE === '0' ? false : (req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted || process.env.COOKIE_SECURE === '1');
  // Ters vekil (Traefik) gerçek istemci adresini X-Forwarded-For listesinin SONUNA ekler; baştaki değerler istemcinin yazabildiği sahte değerler olabilir.
  const pow = require('./pow');
  // Giriş kodu koruması: işlem kanıtı zorluğu (bit). Saldırı anında zorlaşır.
  const POW_BASE = Math.max(1, +process.env.AUTH_POW_BITS || 16), POW_HARD = Math.max(POW_BASE, +process.env.AUTH_POW_HARD || 20);
  const DAY_ALL = +process.env.AUTH_DAY_CAP || 400;      // Gmail'in ~500/gün sınırının altında
  const powUsed = new Map();
  const hmac = x => crypto.createHmac('sha256', SECRET).update(String(x)).digest('hex');
  const subnetOf = ip => { const v = String(ip).replace(/^::ffff:/, ''); return v.includes(':') ? v.split(':').slice(0, 4).join(':') : v.split('.').slice(0, 3).join('.'); };
  const ipOf = req => { const a = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean); return a.length ? a[a.length - 1] : String(req.socket.remoteAddress || ''); };
  function readBody(req) {
    return new Promise((res, rej) => {
      let n = 0; const ch = [];
      req.on('data', c => { n += c.length; if (n > MAX_BODY) { rej(Object.assign(new Error('çok büyük'), { status: 413 })); req.destroy(); } else ch.push(c); });
      req.on('end', () => { if (!ch.length) return res({}); try { const v = JSON.parse(Buffer.concat(ch).toString('utf8')); res(v && typeof v === 'object' ? v : {}); } catch (e) { rej(Object.assign(new Error('geçersiz JSON'), { status: 400 })); } });
      req.on('error', rej);
    });
  }
  const coll = c => (S.data[c] || (S.data[c] = {}));
  // isteğe bağlı şifre: scrypt ile tuzlanıp saklanır, düz şifre hiçbir yerde tutulmaz
  const pwHash = (pw, salt) => crypto.scryptSync(String(pw).normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  const pwOk = (pw, rec) => { if (!rec || !rec.s || !rec.h) return false; const h = pwHash(pw, rec.s); return h.length === rec.h.length && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(rec.h)); };
  function newSession(req, uid) {
    const tok = crypto.randomBytes(32).toString('base64url');
    S.sessions[hash('s', tok)] = { uid, exp: now() + SESSION_DAYS * 864e5, t: now() };
    store.save();
    return `${COOKIE}=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${isHttps(req) ? '; Secure' : ''}`;
  }
  // işlem kanıtını doğrular; sorun varsa hata yanıtını döndürür
  function powFail(b) {
    const w = (b.pow && typeof b.pow === 'object') ? b.pow : {}; const pc = String(w.c || ''), pd = +w.d || 0, pn = String(w.n || '').slice(0, 20);
    const sig = hmac(pc + '|' + pd), ts = +pc.split('.')[0];
    if (!pc || typeof w.s !== 'string' || w.s.length !== sig.length || !crypto.timingSafeEqual(Buffer.from(w.s), Buffer.from(sig)) || !(now() - ts < 600e3) || pd < POW_BASE) return { error: 'Güvenlik kontrolü yapılamadı; sayfayı yenileyip tekrar dene.', retry: true };
    if (underAttack() && pd < POW_HARD) return { error: 'Güvenlik kontrolü yenilendi; tekrar dene.', retry: true };
    if (powUsed.has(pc) || !pow.check(pc, pn, pd)) return { error: 'Güvenlik kontrolü geçersiz; tekrar dene.', retry: true };
    powUsed.set(pc, now()); return null;
  }

  function userOf(req) {
    const tok = cookies(req)[COOKIE];
    if (!tok || tok.length > 100) return null;
    const s = S.sessions[hash('s', tok)];
    if (!s || s.exp < now()) return null;
    const u = S.users[s.uid];
    return u ? { id: s.uid, ...u } : null;
  }
  const isOwner = u => !!(u && admins().includes(u.email));
  function approved(uid) {
    const on = S.data.onay && S.data.onay[uid];
    if (on && on.data && on.data.ok === false) return false;
    if (on && on.data && on.data.ok === true) return true;
    const p = S.data.pub && S.data.pub.onayli;
    return !!(p && p.data && Array.isArray(p.data.ids) && p.data.ids.includes(uid));
  }
  const levelOf = u => !u ? 0 : isOwner(u) ? 3 : approved(u.id) ? 2 : 1;
  function can(op, c, id, u) {
    const r = RULES[c]; if (!r) return false;
    const lv = levelOf(u);
    if (lv >= L[r[op]]) return true;
    return !!(r.self && u && id === u.id && lv >= L[r.self[op]]);
  }

  // ---------- canlı bildirim (SSE) ----------
  const streams = new Set();
  function notify(c, id) {
    // gizli koleksiyonlarda kimin belgesinin değiştiği duyurulmaz; istemci koleksiyonu yeniler
    const pub = RULES[c] && RULES[c].read === 'view';
    const line = 'data: ' + JSON.stringify(pub ? { c, id } : { c }) + '\n\n';
    for (const s of streams) { try { s.write(line); } catch (e) { streams.delete(s); } }
  }
  setInterval(() => { for (const s of streams) { try { s.write(': ping\n\n'); } catch (e) { streams.delete(s); } } }, 25000).unref();

  // ---------- e-posta ----------
  const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const mailHtml = (title, body) => `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;padding:24px;color:#16181a"><h2 style="margin:0 0 12px">${esc(title)}</h2>${body}<p style="color:#777;font-size:12px;margin-top:28px">Adventure İzmir · <a href="${publicUrl}">${publicUrl.replace(/^https?:\/\//, '')}</a></p></div>`;
  const notifyMail = (to, subject, text, html) => sendMail({ to, subject, text, html }).catch(e => console.error('[e-posta] gönderilemedi', to, e.message));

  // giriş kodu sınırları
  const ipHits = new Map();
  function hits(key, win) { const t = now(); return (ipHits.get(key) || []).filter(x => t - x < win).length; }
  const underAttack = () => hits('gstart', 3600e3) > 40 || hits('gstart', 600e3) > 15;
  function limited(key, max, win) { const t = now(); const a = (ipHits.get(key) || []).filter(x => t - x < win); if (a.length >= max) { ipHits.set(key, a); return true; } a.push(t); ipHits.set(key, a); return false; }
  setInterval(() => { const t = now(); for (const [k, a] of ipHits) if (!a.some(x => t - x < 3600e3)) ipHits.delete(k); for (const [h, s] of Object.entries(S.sessions)) if (s.exp < t) { delete S.sessions[h]; store.save(); } for (const [e, c] of Object.entries(S.codes)) if (c.exp < t - 864e5) { delete S.codes[e]; store.save(); } for (const [k, ts] of powUsed) if (t - ts > 900e3) powUsed.delete(k); }, 600000).unref();

  // ---------- istemci betiği ----------
  const clientJs = fs.readFileSync(path.join(__dirname, 'client.js'));

  // ---------- yönlendirici ----------
  async function handle(req, res, p) {
    if (p === '/api/client.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(clientJs); }
    const u = userOf(req);
    const m = req.method;
    if (m !== 'GET' && m !== 'HEAD' && req.headers['x-adv'] !== '1') return json(res, 403, { error: 'istek reddedildi' });

    if (p === '/api/events' && m === 'GET') {
      const ip = ipOf(req); let same = 0; for (const s of streams) if (s.__ip === ip) same++;
      if (streams.size >= 1000 || same >= 10) return json(res, 429, { error: 'çok fazla bağlantı' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
      res.__ip = ip; res.write('retry: 4000\n\n'); streams.add(res); req.on('close', () => streams.delete(res)); return;
    }
    if (p === '/api/me') {
      if (m === 'POST') {
        if (!u) return json(res, 401, { error: 'giriş gerekli' });
        const b = await readBody(req); const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
        if (name.length < 2) return json(res, 400, { error: 'Adını yaz.' });
        S.users[u.id].name = name; store.save(); notify('profil', u.id); return json(res, 200, { ok: true });
      }
      return json(res, 200, u ? { uid: u.id, name: u.name, email: u.email, owner: isOwner(u), approved: levelOf(u) >= 2, hasPw: !!(S.users[u.id] && S.users[u.id].pw) } : { uid: null });
    }
    if (p === '/api/profiles' && m === 'POST') {
      const b = await readBody(req); const ids = Array.isArray(b.ids) ? b.ids.slice(0, 500) : [];
      const own = isOwner(u); const out = {}; const lv = levelOf(u);
      // Üye adları yalnızca onaylı üyelere ve yöneticiye gösterilir; herkes kendi adını görür.
      ids.forEach(id => { const x = typeof id === 'string' && Object.hasOwn(S.users, id) && S.users[id]; if (x && (lv >= 2 || (u && id === u.id))) out[id] = own ? { name: x.name, email: x.email } : { name: x.name }; });
      return json(res, 200, { profiles: out });
    }
    if (p === '/api/auth/challenge' && m === 'GET') {
      if (limited('ch:' + ipOf(req), 120, 3600e3)) return json(res, 429, { error: 'Çok fazla deneme. Biraz sonra tekrar dene.' });
      const c = now() + '.' + crypto.randomBytes(12).toString('hex'), d = underAttack() ? POW_HARD : POW_BASE;
      return json(res, 200, { c, d, s: hmac(c + '|' + d) });
    }
    if (p === '/api/auth/start' && m === 'POST') {
      const b = await readBody(req); const email = String(b.email || '').trim().toLowerCase();
      if (!EMAIL.test(email) || email.length > 120) return json(res, 400, { error: 'Geçerli bir e-posta adresi yaz.' });
      if (b.web) return json(res, 200, { ok: true });   // bot tuzağı: görünmez alanı dolduran isteğe kod gönderilmez
      const ip = ipOf(req);
      if (limited('ip:' + ip, 20, 3600e3) || limited('net:' + subnetOf(ip), 40, 3600e3)) return json(res, 429, { error: 'Çok fazla deneme. Biraz sonra tekrar dene.' });
      // işlem kanıtı
      const pf = powFail(b); if (pf) return json(res, 428, pf);
      limited('gstart', 1e9, 3600e3);
      if (underAttack() && (!S.attackMail || now() - S.attackMail > 6 * 3600e3)) { S.attackMail = now(); store.save(); admins().forEach(to => notifyMail(to, 'Adventure İzmir: yoğun giriş kodu isteği', 'Son bir saatte olağan dışı sayıda giriş kodu istendi. Site koruma moduna geçti: güvenlik kontrolü zorlaştı, yeni adreslere kod gönderimi sınırlandı, kayıtlı üyeler girebiliyor.', mailHtml('Yoğun giriş kodu isteği', '<p>Son bir saatte olağan dışı sayıda giriş kodu istendi. Site koruma moduna geçti: güvenlik kontrolü zorlaştı, yeni adreslere kod gönderimi sınırlandı; kayıtlı üyeler girebiliyor.</p><p>Bir şey yapman gerekmiyor; durum sürerse Easypanel günlüklerine bakabilirsin.</p>'))); }
      const f0 = S.fails[email]; if (f0 && now() - f0.t < 864e5 && f0.n >= 20) return json(res, 429, { error: 'Bu adres için çok fazla hatalı kod girildi; 24 saat sonra tekrar dene.' });
      const c0 = S.codes[email];
      if (c0 && now() - c0.sent < 60000) return json(res, 429, { error: 'Kod az önce gönderildi; 1 dakika sonra yeniden isteyebilirsin.' });
      const hour = (c0 && c0.hour && now() - c0.hour.t < 3600e3) ? c0.hour : { t: now(), n: 0 };
      if (hour.n >= 6) return json(res, 429, { error: 'Bu adres için çok fazla kod istendi. Bir saat sonra tekrar dene.' });
      const day = (c0 && c0.day && now() - c0.day.t < 864e5) ? c0.day : { t: now(), n: 0 };
      if (day.n >= 3) return json(res, 429, { error: 'Bu adrese bugün 3 kod gönderildi; günlük sınır doldu. Son gelen kod 10 dakika geçerli; süresi geçtiyse yarın tekrar dene ya da yöneticiye yaz.' });
      // günlük e-posta tavanı; saldırı anında yeni (kayıtsız) adreslere öncelik verilmez
      const known = Object.hasOwn(S.emails, email);
      if (!known && (limited('new:h', underAttack() ? 10 : 30, 3600e3) || limited('new:d', 200, 864e5))) return json(res, 429, { error: 'Şu an çok fazla yeni giriş isteği var. Biraz sonra tekrar dene.' });
      if (limited('all:d', DAY_ALL, 864e5)) return json(res, 429, { error: 'Bugünkü e-posta gönderim sınırına ulaşıldı. Yarın tekrar dene ya da yöneticiye yaz.' });
      const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
      S.codes[email] = { h: hash('c', email, code), exp: now() + 10 * 60000, tries: 0, sent: now(), hour: { t: hour.t, n: hour.n + 1 }, day: { t: day.t, n: day.n + 1 } };
      store.save();
      try {
        await sendMail({ to: email, subject: `Adventure İzmir giriş kodun: ${code}`, text: `Adventure İzmir giriş kodun: ${code}\n\nKod 10 dakika geçerlidir. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.`, html: mailHtml('Giriş kodun', `<p style="font-size:32px;letter-spacing:6px;font-weight:bold;margin:8px 0 16px">${code}</p><p>Kod 10 dakika geçerlidir. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.</p>`) });
      } catch (e) { console.error('[e-posta] kod gönderilemedi', e.message); delete S.codes[email]; store.save(); return json(res, 502, { error: 'E-posta gönderilemedi. Biraz sonra tekrar dene; sorun sürerse yöneticiye yaz.' }); }
      return json(res, 200, { ok: true });
    }
    if (p === '/api/auth/verify' && m === 'POST') {
      const b = await readBody(req); const email = String(b.email || '').trim().toLowerCase(); const code = String(b.code || '').replace(/\D/g, '');
      const c = S.codes[email];
      if (!c || c.exp < now()) return json(res, 400, { error: 'Kodun süresi doldu; yeni kod iste.' });
      if (c.tries >= 5) return json(res, 429, { error: 'Çok fazla hatalı deneme; yeni kod iste.' });
      if (!crypto.timingSafeEqual(Buffer.from(c.h), Buffer.from(hash('c', email, code)))) { c.tries++; const f = (S.fails[email] && now() - S.fails[email].t < 864e5) ? S.fails[email] : (S.fails[email] = { n: 0, t: now() }); f.n++; store.save(); if (f.n === 20) admins().forEach(to => notifyMail(to, 'Adventure İzmir: şüpheli giriş denemeleri', `${email} adresi için 24 saatte 20 hatalı giriş kodu denendi; adres 24 saat kilitlendi.`, mailHtml('Şüpheli giriş denemeleri', `<p><b>${esc(email)}</b> için 24 saatte 20 hatalı kod denendi. Adres 24 saat kilitlendi.</p>`))); return json(res, 400, { error: 'Kod hatalı.' }); }
      let uid = S.emails[email];
      if (!uid) {
        const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
        if (name.length < 2) return json(res, 200, { needName: true });
        uid = 'u' + crypto.randomBytes(9).toString('hex');
        S.users[uid] = { email, name, t: now() }; S.emails[email] = uid;
      }
      delete S.codes[email]; delete S.fails[email];
      return json(res, 200, { ok: true, uid }, { 'Set-Cookie': newSession(req, uid) });
    }
    if (p === '/api/auth/login' && m === 'POST') {
      // e-posta + şifre ile giriş (şifre belirlemiş üyeler için)
      const b = await readBody(req); const email = String(b.email || '').trim().toLowerCase(); const pw = String(b.pw || '');
      if (!EMAIL.test(email) || email.length > 120 || !pw || pw.length > 200) return json(res, 400, { error: 'E-posta adresini ve şifreni yaz.' });
      const ip = ipOf(req);
      if (hits('pwf:' + ip, 3600e3) >= 20 || hits('pwfn:' + subnetOf(ip), 3600e3) >= 40) return json(res, 429, { error: 'Çok fazla hatalı deneme. Bir saat sonra tekrar dene ya da kodla gir.' });
      const pf = powFail(b); if (pf) return json(res, 428, pf);
      const f0 = S.pwFails && S.pwFails[email]; if (f0 && now() - f0.t < 864e5 && f0.n >= 10) return json(res, 429, { error: 'Bu adres için çok fazla hatalı şifre denendi; 24 saat şifreyle giriş kapalı. E-postana kod göndererek girebilirsin.' });
      const uid = Object.hasOwn(S.emails, email) ? S.emails[email] : null; const x = uid && S.users[uid];
      if (!x || !pwOk(pw, x.pw)) {
        if (!uid || !x || !x.pw) pwHash(pw, 'sahte-tuz');   // kayıtlı olmayan adreste de aynı sürede yanıt ver
        limited('pwf:' + ip, 1e9, 3600e3); limited('pwfn:' + subnetOf(ip), 1e9, 3600e3);
        if (!S.pwFails) S.pwFails = {};
        const f = (S.pwFails[email] && now() - S.pwFails[email].t < 864e5) ? S.pwFails[email] : (S.pwFails[email] = { n: 0, t: now() }); f.n++; store.save();
        if (f.n === 10 && x) admins().forEach(to => notifyMail(to, 'Adventure İzmir: şüpheli şifre denemeleri', `${email} adresi için 24 saatte 10 hatalı şifre denendi; şifreyle giriş 24 saat kapatıldı.`, mailHtml('Şüpheli şifre denemeleri', `<p><b>${esc(email)}</b> için 24 saatte 10 hatalı şifre denendi. Şifreyle giriş 24 saat kapatıldı; üye kodla girebilir.</p>`)));
        return json(res, 400, { error: 'E-posta ya da şifre hatalı. Şifren yoksa ya da unuttuysan e-postana kod gönder.' });
      }
      if (S.pwFails) delete S.pwFails[email];
      return json(res, 200, { ok: true, uid }, { 'Set-Cookie': newSession(req, uid) });
    }
    if (p === '/api/auth/password' && m === 'POST') {
      // şifre belirle / değiştir / kaldır (giriş yapmış üye)
      if (!u) return json(res, 401, { error: 'giriş gerekli' });
      const b = await readBody(req);
      if (limited('pwset:' + u.id, 10, 3600e3)) return json(res, 429, { error: 'Çok fazla deneme. Biraz sonra tekrar dene.' });
      if (b.pw === null) { delete S.users[u.id].pw; store.save(); return json(res, 200, { ok: true, hasPw: false }); }
      const pw = String(b.pw || '');
      if (pw.length < 8) return json(res, 400, { error: 'Şifre en az 8 karakter olmalı.' });
      if (pw.length > 200) return json(res, 400, { error: 'Şifre çok uzun.' });
      if (pw.toLowerCase().includes(u.email.split('@')[0].toLowerCase()) || /^(\d)\1+$|^(12345678|123456789|1234567890|password|sifre123|qwerty123)$/i.test(pw)) return json(res, 400, { error: 'Bu şifre kolay tahmin edilir; başka bir şifre seç.' });
      const salt = crypto.randomBytes(16).toString('hex');
      S.users[u.id].pw = { s: salt, h: pwHash(pw, salt), t: now() };
      // diğer cihazlardaki oturumlar kapanır, bu cihazdaki açık kalır
      const cur = hash('s', cookies(req)[COOKIE] || '');
      for (const [h, ss] of Object.entries(S.sessions)) if (ss.uid === u.id && h !== cur) delete S.sessions[h];
      store.save();
      return json(res, 200, { ok: true, hasPw: true });
    }
    if (p === '/api/auth/logout' && m === 'POST') {
      const tok = cookies(req)[COOKIE]; if (tok) { delete S.sessions[hash('s', tok)]; store.save(); }
      return json(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}` });
    }

    const mm = /^\/api\/db\/([a-z]+)(?:\/([^/]+))?$/.exec(p);
    if (mm) {
      const [, c, id] = mm;
      if (!RULES[c]) return json(res, 404, { error: 'koleksiyon yok' });
      if (id !== undefined && !ID.test(id)) return json(res, 400, { error: 'geçersiz kimlik' });
      if (m === 'GET' && id === undefined) {
        const all = coll(c);
        const docs = Object.entries(all).filter(([k]) => can('read', c, k, u)).map(([k, v]) => ({ id: k, data: v.data }));
        return json(res, 200, { docs });
      }
      if (m === 'GET') {
        if (!can('read', c, id, u)) return json(res, 403, { error: 'izin yok' });
        const d = Object.hasOwn(coll(c), id) ? coll(c)[id] : null; return json(res, 200, { doc: d ? { id, data: d.data } : null });
      }
      if (m === 'PUT' || m === 'PATCH' || m === 'DELETE') {
        if (!u) return json(res, 401, { error: 'giriş gerekli' });
        if (!can('write', c, id, u)) return json(res, 403, { error: 'izin yok' });
        if (m === 'DELETE') { delete coll(c)[id]; store.save(); notify(c, id); return json(res, 200, { ok: true }); }
        const b = await readBody(req);
        if (!b || typeof b !== 'object' || Array.isArray(b)) return json(res, 400, { error: 'belge bir nesne olmalı' });
        if (store.tooBig()) return json(res, 507, { error: 'sunucu depolama sınırı doldu; yöneticiye haber ver' });
        const prev = Object.hasOwn(coll(c), id) ? coll(c)[id] : null;
        const data = m === 'PATCH' ? { ...(prev ? prev.data : {}), ...b } : b;
        if (JSON.stringify(data).length > (LIMIT[c] || MAX_DOC)) return json(res, 413, { error: 'belge çok büyük' });
        coll(c)[id] = { data, t: now(), by: u.id };
        store.save(); notify(c, id);
        afterWrite(c, id, prev, data, u);
        return json(res, 200, { ok: true });
      }
    }
    return json(res, 404, { error: 'bulunamadı' });
  }

  // bildirim e-postaları: yeni başvuru → yöneticiye; onay → üyeye
  function afterWrite(c, id, prev, data, u) {
    if (c === 'uye' && !prev && !isOwner(u) && S.users[id] && !S.users[id].basvuruMail) {
      S.users[id].basvuruMail = now(); store.save();
      const name = (S.users[id] && S.users[id].name) || 'Yeni üye';
      admins().forEach(to => notifyMail(to, `Yeni üyelik başvurusu: ${name}`, `${name} üyelik başvurusu yaptı. Onaylamak için: ${publicUrl}/#hesap`, mailHtml('Yeni üyelik başvurusu', `<p><b>${esc(name)}</b> üyelik başvurusu yaptı.</p><p><a href="${publicUrl}/#hesap">Yönetici panelini aç</a></p>`)));
    }
    if (c === 'onay' && data && data.ok === true && !(prev && prev.data && prev.data.ok === true) && S.users[id] && id !== u.id) {
      const x = S.users[id];
      notifyMail(x.email, 'Adventure İzmir üyeliğin onaylandı', `Merhaba ${x.name}, üyeliğin onaylandı. Artık turlara katılabilir, haritaya fotoğraf ekleyebilir ve yorum yazabilirsin: ${publicUrl}`, mailHtml('Üyeliğin onaylandı 🏍', `<p>Merhaba ${esc(x.name)},</p><p>Üyeliğin onaylandı. Artık turlara katılabilir, haritaya fotoğraf ekleyebilir, yorum yazabilir ve yol pasaportunu kullanabilirsin.</p><p><a href="${publicUrl}/#turlar">Turlara göz at</a></p>`));
    }
  }

  return {
    async handle(req, res, p) {
      try { await handle(req, res, p); }
      catch (e) { if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'sunucu hatası' }); else res.end(); if (!e.status) console.error('[api]', e); }
    },
    store, levelOf, userOf,
    closeStreams() { for (const r of streams) { try { r.end(); } catch (e) { /* */ } } streams.clear(); }
  };
}

module.exports = { createApi, RULES };
