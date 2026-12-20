// Üyelik arka ucu: e-posta koduyla şifresiz giriş, belge veritabanı, erişim kuralları ve canlı bildirim (SSE).
// Sitenin claude.ai sürümündeki window.claude.use('db'/'user') arayüzünü /api/client.js ile taklit eder;
// böylece sitedeki üyelik kodu iki ortamda da aynı çalışır.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createStore } = require('./store');
const { sendMail } = require('./mail');
const { createGrup } = require('./grup');
const { createTr } = require('./trsinir');
const IG = require('../updater/instagram');

// Erişim seviyeleri: 0 ziyaretçi, 1 giriş yapmış (onay bekleyen), 2 onaylı üye, 3 yönetici
const L = { view: 0, login: 1, member: 2, owner: 3 };
// claude.ai sürümündeki db kurallarının karşılığı. self: belge kimliği kullanıcının kendi kimliğiyse geçerli kural.
const FOTO = { read: 'view', write: 'owner', self: { read: 'view', write: 'member' } };
// Yüklenen fotoğraflar (fa–fd) yalnız onaylı üyelere (Emre'nin kararı, 2026-12-11); kişi kendi belgesini her zaman okur
const FOTOM = { read: 'member', write: 'owner', self: { read: 'login', write: 'member' } };
const RULES = {
  reg: { read: 'member', write: 'owner', self: { read: 'login', write: 'member' } },
  uye: { read: 'member', write: 'owner', self: { read: 'login', write: 'login' } },
  ozel: { read: 'owner', write: 'owner', self: { read: 'login', write: 'login' } },
  kan: { read: 'owner', write: 'owner', self: { read: 'login', write: 'login' } },
  onay: { read: 'owner', write: 'owner', self: { read: 'login', write: 'owner' } },
  pub: { read: 'view', write: 'owner' },
  ppx: { read: 'member', write: 'owner', self: { read: 'login', write: 'member' } },
  // genel etkinlikler (Emre'nin isteği, 2026-12-17): etk/{uid}.items; yalnız onaylı üyeler okur, kişi kendi belgesine yazar, yönetici hepsine
  etk: { read: 'member', write: 'owner', self: { read: 'login', write: 'member' } },
  gal: FOTO, yor: FOTO, rota: FOTO, fa: FOTOM, fb: FOTOM, fc: FOTOM, fd: FOTOM
};
const ID = /^(?!__proto__$|constructor$|prototype$)[A-Za-z0-9_-]{1,64}$/;
const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/i;
const MAX_DOC = 1200000;
// koleksiyon başına belge boyutu sınırı (fotoğraf koleksiyonları fa–fd MAX_DOC kullanır)
const LIMIT = { uye: 20000, ozel: 20000, kan: 20000, onay: 2000, reg: 30000, ppx: 200000, etk: 260000, pub: 200000, yor: 200000, gal: 200000, rota: 300000 };      // bir belge en fazla ~1,2 MB (fotoğraf parçaları 800 KB)
const MAX_BODY = 1500000;
const SESSION_DAYS = 60;
const COOKIE = 'adv_s';

function createApi({ dataDir, publicUrl = 'https://adventureizmir.com' }) {
  const store = createStore(dataDir);
  const S = store.S;
  if (!S.fails) S.fails = {};
  if (!S.secret) { S.secret = crypto.randomBytes(32).toString('hex'); store.save(); }
  // tr: grup turu rotasının Türkiye denetimi (Yol Pasaportu'yla aynı okuyucu; TRB aşağıda tanımlı, çağrı anında çözülür)
  // isAdm: katılımcı yönetici mi (pub().ppo; yalnız uid verilir). isOwner aşağıda tanımlı, çağrı anında çözülür.
  const GR = createGrup({ S, save: () => store.save(), tr: () => TRB, isAdm: x => !!(typeof x === 'string' && Object.hasOwn(S.users, x) && isOwner({ id: x, ...S.users[x] })) });
  // telefona anlık bildirim (PUSH=off ile kapatılır); levelOf aşağıda tanımlı, çağrı anında çözülür
  const PUSH = process.env.PUSH === 'off' ? null : require('./push').createPush({ S, save: () => store.save(), publicUrl, levelOf: x => levelOf(x),
    indexFile: path.join(process.env.PUBLIC_DIR || path.join(__dirname, '..', 'public'), 'index.html'), liveFile: path.join(dataDir, 'live.json') });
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
  const DAY_ALL = +process.env.AUTH_DAY_CAP || 400;
  const NEW_IP = +process.env.AUTH_NEW_IP || 10, NEW_H = +process.env.AUTH_NEW_H || 30;   // yeni adreslere: IP başına / site geneli saatlik      // Gmail'in ~500/gün sınırının altında
  const powUsed = new Map();
  const hmac = x => crypto.createHmac('sha256', SECRET).update(String(x)).digest('hex');
  // ağ bloğu: IPv4 /24, IPv6 /64 (sıkıştırılmış adres önce tam açılır); NAT64 adresleri içindeki IPv4'e göre
  const netMod = require('node:net');
  const v6full = v => { const [a, b = ''] = v.split('::'); const A = a ? a.split(':') : [], B = b ? b.split(':') : []; return (v.includes('::') ? [...A, ...Array(Math.max(0, 8 - A.length - B.length)).fill('0'), ...B] : A).map(x => (parseInt(x, 16) || 0)); };
  const cleanIp = ip => String(ip || '').trim().replace(/^\[|\]$/g, '').replace(/%.*$/, '').replace(/^::ffff:/i, '');
  const subnetOf = ip => {
    const v = cleanIp(ip), k = netMod.isIP(v);
    if (k === 4) return v.split('.').slice(0, 3).join('.');
    if (k !== 6) return 'gecersiz';
    const g = v6full(v);
    if (g[0] === 0x64 && g[1] === 0xff9b) return [g[6] >> 8, g[6] & 255, g[7] >> 8].join('.');   // NAT64
    return g.slice(0, 4).map(x => x.toString(16)).join(':') + '::/64';
  };
  const net48Of = ip => { const v = cleanIp(ip); if (netMod.isIP(v) !== 6) return subnetOf(ip); const g = v6full(v); return (g[0] === 0x64 && g[1] === 0xff9b) ? subnetOf(ip) : g.slice(0, 3).map(x => x.toString(16)).join(':') + '::/48'; };
  // TRUST_PROXY_HOPS: önümüzdeki güvenilen vekil sayısı (Easypanel/Traefik = 1; önüne Cloudflare eklenirse 2). 0 = başlığa hiç güvenme.
  const HOPS = (() => { const r = process.env.TRUST_PROXY_HOPS; if (r === undefined || r === '') return 1; const n = Number(r); if (!Number.isInteger(n) || n < 0 || n > 5) { console.warn('[ayar] TRUST_PROXY_HOPS geçersiz, 1 kullanılıyor:', r); return 1; } return n; })();
  const ipOf = req => { if (!HOPS) return String(req.socket.remoteAddress || ''); const a = String(req.headers['x-forwarded-for'] || '').split(',').map(x => x.trim()).filter(Boolean); return a.length ? a[Math.max(0, a.length - HOPS)] : String(req.socket.remoteAddress || ''); };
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
  // scrypt olay döngüsünü kilitlemesin diye eşzamansız; aynı anda en fazla 2 hesap
  // aynı anda 2 hesap; fazlası en çok 20 kişilik kuyrukta 4 sn bekler
  let scryptBusy = 0; const scryptQ = [];
  const scryptNext = () => { while (scryptBusy < 2 && scryptQ.length) { const j = scryptQ.shift(); if (j.dead) continue; clearTimeout(j.to); j.run(); } };
  const pwHash = (pw, salt) => new Promise((ok, no) => {
    const run = () => { scryptBusy++; crypto.scrypt(String(pw).normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 1 }, (e, k) => { scryptBusy--; scryptNext(); e ? no(e) : ok(k.toString('hex')); }); };
    if (scryptBusy < 2) return run();
    if (scryptQ.length >= 20) return no(Object.assign(new Error('Sunucu şu an meşgul; birkaç saniye sonra tekrar dene.'), { status: 503 }));
    const j = { run, dead: false }; j.to = setTimeout(() => { j.dead = true; no(Object.assign(new Error('Sunucu şu an meşgul; birkaç saniye sonra tekrar dene.'), { status: 503 })); }, 4000); scryptQ.push(j);
  });
  const pwOk = async (pw, rec) => { if (!rec || !rec.s || !rec.h) return false; const h = await pwHash(pw, rec.s); return h.length === rec.h.length && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(rec.h)); };
  // kalıcı günlük sayaçlar (yeniden başlatma ve sessiz saatler sıfırlamasın)
  if (!S.lim) S.lim = {};
  const dayUndo = key => { const c = S.lim[key]; if (c && c.n > 0) c.n--; };
  const dayCount = key => { const c = S.lim[key]; return c && now() - c.t < 864e5 ? c.n : 0; };
  // üyenin daha önce başarıyla girdiği ağlar: bu ağlardan gelen istekler adres başına tavan ve kilitlere takılmaz
  const trusted = (uid, net) => !!(uid && S.users[uid] && Array.isArray(S.users[uid].nets) && S.users[uid].nets.includes(net));
  const trust = (uid, net) => { const x = S.users[uid]; if (!x || net === 'gecersiz') return; x.nets = [net, ...(x.nets || []).filter(n => n !== net)].slice(0, 10); };
  // giriş kodu deneme hakkı: kod başına, deneyen ağ başına 3 (başka ağdan yapılan yanlış denemeler üyenin kendi ağındaki hakkı yakmaz)
  // ağlardan bağımsız üst sınır: koda toplam 10 yanlış girilince kod yalnız onu isteyen ağ (x.net) için açık kalır
  const CODE_TRIES = 3, CODE_TOTAL = 10;
  const codeTries = (x, net) => (x.tn && Object.hasOwn(x.tn, net) ? +x.tn[net] || 0 : 0) + (x.tries || 0);
  const codeOpen = (x, net) => codeTries(x, net) < CODE_TRIES && (net === x.net || (+x.tw || 0) < CODE_TOTAL);
  const eh = email => hmac('e|' + email).slice(0, 24);   // bellek sayaçlarında adresin kendisi tutulmaz
  function dayLimited(key, max) { const t = now(); let c = S.lim[key]; if (!c || t - c.t >= 864e5) c = S.lim[key] = { t, n: 0 }; if (c.n >= max) return true; c.n++; return false; }
  // yönetici uyarıları günde en fazla 6 e-posta
  const alertMail = (subject, text, html) => { if (dayLimited('alert:d', 6)) return; admins().forEach(to => notifyMail(to, subject, text, html)); };
  function newSession(req, uid, via) {
    const tok = crypto.randomBytes(32).toString('base64url');
    S.sessions[hash('s', tok)] = { uid, exp: now() + SESSION_DAYS * 864e5, t: now(), via: via || 'kod' };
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

  // Onay bekleyen yurt dışı üye turları ve bunlara ait (px|sahip|t) fotoğraflar sunucuda da süzülür (sayfadaki pxDis/fotoVis'e ek).
  // Türkiye denetimi public/data/tr.json sınırıyla (api/trsinir.js, sayfadaki inTR ile aynı); koordinatı okunamayan onaysız tur da gizlenir.
  const pxOkSet = () => { const d = S.data.pub && Object.hasOwn(S.data.pub, 'pxok') && S.data.pub.pxok.data; return new Set(d && Array.isArray(d.k) ? d.k : []); };
  const TRB = createTr(path.join(process.env.PUBLIC_DIR || path.join(__dirname, '..', 'public'), 'data', 'tr.json'));
  const pxGizli = (uid, it, ok) => !!it && typeof it === 'object' && !ok.has(uid + '|' + (+it.t || 0)) && TRB.disOrUnknown(S, it.u);
  function suz(c, id, data, u, ok) {
    if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return data;
    let items = data.items;
    if (isOwner(u) || (u && id === u.id)) {
      // sahibine ve yöneticiye onay bekleyen turlar işaretlenir (_ob): sayfa "Yönetici onayı bekliyor" ve "✓ Onayla" gösterir
      if (c !== 'ppx') return data;
      let ch = false;
      items = items.map(it => { if (it && typeof it === 'object' && pxGizli(id, it, ok())) { ch = true; return { ...it, _ob: 1 }; } return it; });
      return ch ? { ...data, items } : data;
    }
    if (c === 'ppx') items = items.filter(it => !pxGizli(id, it, ok()));
    else if (/^f[a-d]$/.test(c)) items = items.filter(f => {
      const m = /^px\|([^|]+)\|(.+)$/.exec(f && typeof f.r === 'string' ? f.r : ''); if (!m || (u && m[1] === u.id)) return true;
      const d = S.data.ppx && Object.hasOwn(S.data.ppx, m[1]) && S.data.ppx[m[1]] && S.data.ppx[m[1]].data;
      const it = d && Array.isArray(d.items) && d.items.find(x => x && String(+x.t || 0) === m[2]);
      return !(it && pxGizli(m[1], it, ok()));
    });
    return items.length === data.items.length ? data : { ...data, items };
  }
  // üye turlarında kullanılan kısa bağlantıların çözümü kalıcı saklanır (S.gmt; yalnız noktalar, en çok 60). S.gmc önbelleği 500 kayıtla
  // sınırlı olduğundan eski turlar gizlenmesin diye; tur silinince kaydı da silinir.
  function gmtSync() {
    if (!S.gmt || typeof S.gmt !== 'object') S.gmt = {};
    const used = new Set();
    for (const d of Object.values(S.data.ppx || {})) for (const it of (d && d.data && Array.isArray(d.data.items) ? d.data.items : [])) if (it && typeof it.u === 'string' && /^https:\/\/(maps\.app\.)?goo\.gl\//.test(it.u)) used.add(TRB.gk(it.u));
    let ch = false;
    for (const k of Object.keys(S.gmt)) if (!used.has(k)) { delete S.gmt[k]; ch = true; }
    const has = k => S.gmc && Object.hasOwn(S.gmc, k);
    const calc = k => { const P = TRB.tourPts({ gmc: S.gmc }, k); return { p: P ? P.slice(0, 60).map(q => [+(+q[0]).toFixed(4), +(+q[1]).toFixed(4)]) : null, v: TRB.V }; };
    for (const k of used) {
      const g = Object.hasOwn(S.gmt, k) ? S.gmt[k] : null;
      // ayrıştırıcı sürümü eski kayıt: S.gmc çözümü varsa yeni kurallarla yeniden hesaplanır, yoksa okunamayan (p:null)
      if (g && g.v !== TRB.V) { S.gmt[k] = has(k) ? calc(k) : { p: null, v: TRB.V }; ch = true; }
      // yeni ya da okunamayan (p:null) kayıt yeniden çözümde güncellenir
      else if ((!g || !Array.isArray(g.p)) && has(k)) { S.gmt[k] = calc(k); ch = true; }
    }
    if (ch) store.save();
  }
  gmtSync();
  const okOnce = () => { let v = null; return () => v || (v = pxOkSet()); };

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

  // üye turlarının yol çizgisi önbelleği (/api/yol)
  const YOL = new Map(), YOLP = new Map(), YOLX = new Map(); let yolQ = Promise.resolve();
  // giriş kodu sınırları
  const ipHits = new Map();
  // tablo 200.000 anahtarı geçerse en uzun süredir dokunulmayanlar atılır (tümü silinmez; sayaçlar sıfırlanmasın)
  const IPH_MAX = +process.env.IPHITS_MAX || 200000;
  function trimHits() { if (ipHits.size <= IPH_MAX) return; let n = ipHits.size - Math.floor(IPH_MAX * 0.9); for (const k of ipHits.keys()) { if (n-- <= 0) break; ipHits.delete(k); } }
  function hits(key, win) { const t = now(); return (ipHits.get(key) || []).filter(x => t - x < win).length; }
  const underAttack = () => hits('gnew', 3600e3) > 60 || hits('gnew', 600e3) > 30;
  function limited(key, max, win) { const t = now(); const a = (ipHits.get(key) || []).filter(x => t - x < win); ipHits.delete(key); if (a.length >= max) { ipHits.set(key, a); return true; } a.push(t); ipHits.set(key, a); trimHits(); return false; }
  setInterval(() => { const t = now(); for (const [k, a] of ipHits) if (!a.some(x => t - x < 864e5)) ipHits.delete(k); let ch = false;
    for (const M of [S.fails, S.pwFails, S.lim]) if (M) for (const [k, v] of Object.entries(M)) if (!v || t - v.t > 864e5) { delete M[k]; ch = true; }
    if (ch) store.save(); for (const [h, s] of Object.entries(S.sessions)) if (s.exp < t) { delete S.sessions[h]; store.save(); } for (const [e, c] of Object.entries(S.codes)) { const L = c && Array.isArray(c.list) ? c.list : c && c.h ? [c] : []; if (!L.some(x => x.exp > t - 864e5)) { delete S.codes[e]; ch = true; } } for (const [k, ts] of powUsed) if (t - ts > 900e3) powUsed.delete(k); gmtSync(); }, 600000).unref();

  // Instagram'ı şimdi oku (updater/scheduler.js igNow); zamanlayıcı kapalıysa null
  let igNow = null;

  // ---------- istemci betiği ----------
  const clientJs = fs.readFileSync(path.join(__dirname, 'client.js'));

  // ---------- ekipman fırsatları (updater/firsat.js yazar) ----------
  let fCache = { m: 0, f: '', txt: null };
  async function firsatText() {
    for (const f of [path.join(dataDir, 'firsat.json'), path.join(__dirname, '..', 'updater', 'firsat-seed.json')]) {
      try {
        const st = await fs.promises.stat(f);
        if (fCache.f === f && fCache.m === st.mtimeMs && fCache.txt) return fCache.txt;
        const txt = await fs.promises.readFile(f, 'utf8'); JSON.parse(txt);
        fCache = { m: st.mtimeMs, f, txt }; return txt;
      } catch (e) { /* sıradaki */ }
    }
    return null;
  }

  // ---------- yönlendirici ----------
  async function handle(req, res, p) {
    if (p === '/api/client.js') { res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(clientJs); }
    const u = userOf(req);
    const m = req.method;
    // OwnTracks uygulamasından gelen konum (çerez ve X-Adv yok; HTTP Basic ile üye kimliği + uygulama anahtarı)
    if (p === '/api/ot' && m === 'POST') {
      const ah = String(req.headers.authorization || ''); const mm = /^Basic\s+(.+)$/i.exec(ah);
      let uid = '', tok = ''; if (mm) { const d = Buffer.from(mm[1], 'base64').toString('utf8'); const k = d.indexOf(':'); uid = d.slice(0, k); tok = d.slice(k + 1); }
      const rec = uid && S.ot && Object.hasOwn(S.ot, uid) ? S.ot[uid] : null;
      if (!rec || !tok || !crypto.timingSafeEqual(Buffer.from(rec.h, 'hex'), Buffer.from(hash('ot', uid, tok), 'hex')) || !S.users[uid] || levelOf(S.users[uid] && { id: uid, ...S.users[uid] }) < 2) { limited('ot:' + ipOf(req), 60, 60000); return json(res, ipHits.get('ot:' + ipOf(req)).length >= 60 ? 429 : 401, []); }
      if (limited('otu:' + uid, 90, 60000)) return json(res, 429, []);
      let b = {}; try { b = await readBody(req); } catch (e) { return json(res, 400, []); }
      rec.seen = now();
      for (const x of (Array.isArray(b) ? b : [b]).slice(0, 50)) {
        if (!x || x._type !== 'location') continue;
        // kuyrukta bekleyip geç gelen ya da sırası bozuk konumlar şu anki konum sayılmaz (yanıt yine 200: uygulama tekrar denemesin)
        const ts = +x.tst * 1000; if (!(ts > 0) || now() - ts > 120e3 || (rec.lt && ts <= rec.lt)) continue; rec.lt = ts;
        const n = GR.otPos(uid, { lat: x.lat, lon: x.lon, acc: x.acc }); if (!n) rec.idle = now();
      }
      return json(res, 200, []);
    }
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
      return json(res, 200, u ? { uid: u.id, name: u.name, email: u.email, owner: isOwner(u), approved: levelOf(u) >= 2, hasPw: !!(S.users[u.id] && S.users[u.id].pw), fresh: (() => { const ss = S.sessions[hash('s', cookies(req)[COOKIE] || '')]; return !!(ss && ss.via === 'kod' && now() - ss.t < 15 * 60000); })() } : { uid: null });
    }
    if (p === '/api/firsat' && m === 'GET') {
      // Ekipman fırsatları listesi yalnızca onaylı üyelere ve yöneticiye
      if (levelOf(u) < 2) return json(res, u ? 403 : 401, { error: u ? 'onaylı üyelere açık' : 'giriş gerekli' });
      const txt = await firsatText();
      if (!txt) return json(res, 404, { error: 'liste henüz hazır değil' });
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-cache' });
      return res.end(txt);
    }
    // Instagram okuma durumu ve elle yenileme: yalnız yönetici. igNow zamanlayıcıdan gelir (server.js → setIgNow); UPDATER=off iken yoktur.
    if (p === '/api/ig/durum' && m === 'GET') {
      if (!u) return json(res, 401, { error: 'giriş gerekli' });
      if (!isOwner(u)) return json(res, 403, { error: 'yalnız yönetici' });
      let d = {}; try { d = JSON.parse(await fs.promises.readFile(path.join(dataDir, 'ig-durum.json'), 'utf8')) || {}; } catch (e) { /* henüz yok */ }
      const k = await IG.anahtarOzet(dataDir);   // anahtarın kendisi yok; yalnız son 4 karakter, kalan gün, uyarı
      return json(res, 200, { deneme: d.deneme || null, son: d.son || null, n: +d.n || 0, enYeni: d.enYeni || null, hata: typeof d.hata === 'string' ? d.hata.slice(0, 80) : null, ardisik: +d.ardisik || 0, acik: !!igNow,
        kaynak: k.kaynak, anahtar: k.var, anahtarGun: k.anahtarGun, son4: k.son4, kullanici: k.kullanici, uyari: k.uyari, anahtarYer: k.yer || null });
    }
    // Resmi API anahtarı: yalnız yönetici kaydeder/siler (saatte en çok 10). Kaydetmeden önce /me ile denenir; anahtar geri döndürülmez.
    if ((p === '/api/ig/anahtar' && (m === 'POST' || m === 'DELETE')) || (p === '/api/ig/anahtar/sil' && m === 'POST')) {
      if (!u) return json(res, 401, { error: 'giriş gerekli' });
      if (!isOwner(u)) return json(res, 403, { error: 'yalnız yönetici' });
      if (limited('iga', 10, 3600e3)) return json(res, 429, { error: 'Saatte en çok 10 kez denenebilir.' });
      if (m === 'DELETE' || p === '/api/ig/anahtar/sil') {
        await IG.anahtarSil(dataDir);
        const k = await IG.anahtarOzet(dataDir);
        return json(res, 200, { ok: true, anahtar: k.var, anahtarYer: k.yer || null });
      }
      const b = await readBody(req);
      let k;
      try { k = await IG.anahtarKaydet(dataDir, b.token); }
      catch (e) { return json(res, 400, { error: IG.temizle(IG.kisaHata(e), String(b.token || '').trim()).slice(0, 120) }); }
      console.log('[instagram] yönetici yeni anahtar kaydetti');
      const r = igNow ? await igNow('yeni anahtar') : null;
      return json(res, 200, { ok: true, kullanici: k.kullanici, son4: k.son4, anahtarGun: k.anahtarGun,
        okuma: r ? { ok: !!r.ok, n: +r.n || 0, hata: typeof r.hata === 'string' ? r.hata.slice(0, 80) : null } : null });
    }
    if (p === '/api/ig/yenile' && m === 'POST') {
      if (!u) return json(res, 401, { error: 'giriş gerekli' });
      if (!isOwner(u)) return json(res, 403, { error: 'yalnız yönetici' });
      if (!igNow) return json(res, 503, { error: 'güncelleyici kapalı' });
      if (limited('igy', 6, 3600e3)) return json(res, 429, { error: 'Saatte en çok 6 kez yenilenebilir.' });
      const r = await igNow('yönetici');
      return json(res, 200, { ok: !!(r && r.ok), n: +(r && r.n) || 0, enYeni: (r && r.enYeni) || null, hata: (r && typeof r.hata === 'string') ? r.hata.slice(0, 80) : null });
    }
    // Üye turlarının küçük haritası için yol çizgisi: OSRM'e sunucudan gidilir (tarayıcı engelleyicilerinden etkilenmez), bellekte saklanır.
    if (p === '/api/yol' && m === 'GET') {
      if (levelOf(u) < 1) return json(res, 401, { error: 'Giriş gerekli.' });
      const k = new URL(req.url, 'http://x').searchParams.get('k') || '';
      const P = k.split(';').map(s => s.split(',').map(Number));
      // Türkiye ve komşu ülkeler (Balkan, Kafkas turları dahil)
      if (P.length < 2 || P.length > 25 || !P.every(p => p.length === 2 && p[0] >= 12 && p[0] <= 50 && p[1] >= 33 && p[1] <= 48)) return json(res, 400, { error: 'Geçersiz noktalar.' });
      const key = P.map(p => p[0].toFixed(4) + ',' + p[1].toFixed(4)).join(';');
      if (YOL.has(key)) { const g = YOL.get(key); YOL.delete(key); YOL.set(key, g); return json(res, 200, { g }); }
      const bad = YOLX.get(key); if (bad && now() - bad < 3600e3) return json(res, 404, { error: 'Yol bulunamadı.' });
      if (YOLP.has(key)) { try { return json(res, 200, { g: await YOLP.get(key) }); } catch (e) { return /^(rota yok|OSRM 40[04])$/.test(e && e.message) ? json(res, 404, { error: 'Yol bulunamadı.' }) : json(res, 502, { error: 'Yol çizgisi alınamadı.' }); } }
      if (YOLP.size >= 30) return json(res, 503, { error: 'Sunucu meşgul, biraz sonra tekrar dene.' });
      if (limited('yol:' + u.id, 120, 3600e3)) return json(res, 429, { error: 'Çok fazla istek.' });
      // OSRM demo sunucusu saniyede bir isteğe izin verir: istekler sıraya alınır
      const job = yolQ.then(() => new Promise(r => setTimeout(r, 1100))).then(async () => {
        const r = await fetch('https://router.project-osrm.org/route/v1/driving/' + key + '?overview=full&geometries=geojson', { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'adventureizmir.com' } });
        if (!r.ok) throw new Error('OSRM ' + r.status);
        const j = await r.json(); const g = j && j.routes && j.routes[0] && j.routes[0].geometry && j.routes[0].geometry.coordinates;
        if (!Array.isArray(g) || g.length < 2) throw new Error('rota yok');
        const st = Math.max(1, Math.ceil(g.length / 400));
        return g.filter((_, i) => i % st === 0 || i === g.length - 1).map(p => [+(+p[0]).toFixed(4), +(+p[1]).toFixed(4)]);
      });
      yolQ = job.catch(() => {}); YOLP.set(key, job);
      try { const g = await job; YOL.set(key, g); if (YOL.size > 400) YOL.delete(YOL.keys().next().value); return json(res, 200, { g }); }
      catch (e) {
        console.warn('[yol] hata:', e && e.message);
        // yalnız kalıcı hatalar (yol yok, geçersiz istek) bir saat hatırlanır; 429 ve 5xx geçicidir
        if (/^(rota yok|OSRM 40[04])$/.test(e && e.message)) { YOLX.set(key, now()); if (YOLX.size > 400) YOLX.delete(YOLX.keys().next().value); return json(res, 404, { error: 'Yol bulunamadı.' }); }
        return json(res, 502, { error: 'Yol çizgisi alınamadı.' });
      } finally { YOLP.delete(key); }
    }
    // ---------- grup turları (yalnız onaylı üyeler; canlı konum yalnız katılımcılara) ----------
    // Google Maps kısa bağlantısını (maps.app.goo.gl) açar: üye turlarının haritası için. Yalnız Google adreslerine gidilir.
    if (p === '/api/gmcoz' && m === 'GET') {
      if (levelOf(u) < 1) return json(res, 401, { error: 'Giriş gerekli.' });
      if (limited('gmc:' + (u ? u.id : ipOf(req)), 60, 3600e3)) return json(res, 429, { error: 'Çok fazla istek.' });
      const q = new URL(req.url, 'http://x').searchParams.get('u') || '';
      const okHost = h => h === 'maps.app.goo.gl' || h === 'goo.gl' || /^(www\.|maps\.)?google\.com(\.tr)?$/.test(h);
      let cur; try { cur = new URL(q); } catch (e) { return json(res, 400, { error: 'Geçersiz adres.' }); }
      if (cur.protocol !== 'https:' || !(cur.hostname === 'maps.app.goo.gl' || (cur.hostname === 'goo.gl' && cur.pathname.startsWith('/maps')))) return json(res, 400, { error: 'Yalnız Google Maps kısa bağlantısı.' });
      if (!S.gmc) S.gmc = {};
      if (Object.hasOwn(S.gmc, cur.href)) { gmtSync(); return json(res, 200, { u: S.gmc[cur.href] }); }
      try {
        for (let i = 0; i < 6; i++) {
          // Avrupa'daki sunuculara Google çerez onay sayfasına yönlendirir: asıl adres 'continue' parametresindedir
          if (cur.hostname === 'consent.google.com') { const c = cur.searchParams.get('continue'); if (!c) break; const nx = new URL(c); if (nx.protocol !== 'https:' || !okHost(nx.hostname)) break; cur = nx; continue; }
          if (/^(www\.|maps\.)?google\.com(\.tr)?$/.test(cur.hostname)) break;
          const r = await fetch(cur.href, { redirect: 'manual', signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'curl/8.5.0', Accept: '*/*' } });
          const loc = r.headers.get('location');
          if (r.status >= 300 && r.status < 400 && loc) { const nx = new URL(loc, cur); if (nx.protocol !== 'https:' || !(okHost(nx.hostname) || nx.hostname === 'consent.google.com')) break; cur = nx; continue; }
          // bazen yönlendirme yerine sayfa döner: içindeki Google Maps adresi alınır
          if (r.ok) { const t = (await r.text()).slice(0, 300000).replace(/\\u0026/g, '&').replace(/&amp;/g, '&'); const mm = /https:\/\/(?:www\.|maps\.)?google\.com(?:\.tr)?\/maps\/[^"'\s<>\\]+/.exec(t); if (mm) { cur = new URL(mm[0]); continue; } }
          break;
        }
      } catch (e) { console.warn('[gmcoz] hata:', e && e.message); return json(res, 502, { error: 'Bağlantı açılamadı.' }); }
      if (!/^(www\.|maps\.)?google\.com(\.tr)?$/.test(cur.hostname)) { console.warn('[gmcoz] açılamadı →', cur.hostname); return json(res, 502, { error: 'Bağlantı açılamadı.' }); }
      const keys = Object.keys(S.gmc); if (keys.length > 500) delete S.gmc[keys[0]];
      S.gmc[new URL(q).href] = cur.href; if (S.gmt) delete S.gmt[new URL(q).href]; store.save(); gmtSync();
      return json(res, 200, { u: cur.href });
    }
    // OwnTracks kurulumu: üyeye özel uygulama anahtarı üretir (eskisi geçersiz olur)
    if (p.startsWith('/api/ot/')) {
      if (levelOf(u) < 2) return json(res, u ? 403 : 401, { error: u ? 'Onaylı üyelere açık.' : 'Giriş gerekli.' });
      if (!S.ot) S.ot = {};
      if (p === '/api/ot/durum' && m === 'GET') { const r = Object.hasOwn(S.ot, u.id) ? S.ot[u.id] : null; return json(res, 200, { kurulu: !!r, son: r && r.seen || null, bosta: !!(r && r.idle && now() - r.idle < 15 * 60000 && r.seen - r.idle < 60000) }); }
      if (p === '/api/ot/kur' && m === 'POST') {
        if (limited('otk:' + u.id, 10, 3600e3)) return json(res, 429, { error: 'Çok fazla deneme.' });
        const tok = crypto.randomBytes(18).toString('base64url'); S.ot[u.id] = { h: hash('ot', u.id, tok), t: now(), seen: null }; store.save();
        const base = publicUrl.replace(/\/+$/, '');
        const nm = String((S.users[u.id] && S.users[u.id].name) || 'AI'); const tr = { 'Ç': 'C', 'Ğ': 'G', 'İ': 'I', 'Ö': 'O', 'Ş': 'S', 'Ü': 'U', 'ç': 'C', 'ğ': 'G', 'ı': 'I', 'i': 'I', 'ö': 'O', 'ş': 'S', 'ü': 'U' }; const tid = (nm.split(/\s+/).map(x => x[0] || '').join('').replace(/./g, c => tr[c] || c).toUpperCase().replace(/[^A-Z0-9]/g, '') + 'AI').slice(0, 2);
        const cfg = { _type: 'configuration', mode: 3, url: base + '/api/ot', auth: true, username: u.id, password: tok, deviceId: 'telefon', tid, monitoring: 2, locatorInterval: 15, locatorDisplacement: 0, moveModeLocatorInterval: 10, extendedData: false, pubExtendedData: false, cmd: false, remoteConfiguration: false, allowRemoteLocation: false };
        return json(res, 200, { cfg, link: 'owntracks:///config?inline=' + encodeURIComponent(Buffer.from(JSON.stringify(cfg)).toString('base64')) });
      }
      if (p === '/api/ot/sil' && m === 'POST') { delete S.ot[u.id]; store.save(); return json(res, 200, { ok: true }); }
      return json(res, 404, { error: 'bulunamadı' });
    }
    if (p === '/api/grup' || p.startsWith('/api/grup/')) {
      if (levelOf(u) < 2) return json(res, u ? 403 : 401, { error: u ? 'Grup turları onaylı üyelere açık.' : 'Giriş gerekli.' });
      const seg = p.split('/').slice(3), id = seg[0], act = seg[1], own = isOwner(u);
      const out = r => { const { code, ...rest } = r; return json(res, code, rest); };
      if (!id && m === 'GET') return json(res, 200, { tours: GR.list(u.id) });
      if (!id && m === 'POST') { if (limited('gr:' + u.id, 20, 3600e3) || limited('grd:' + u.id, 10, 864e5)) return json(res, 429, { error: 'Çok fazla tur açma denemesi; daha sonra tekrar dene.' }); const r = GR.create(u.id, await readBody(req)); if (r.code === 200 && PUSH && r.tour) PUSH.groupCreated(u.id, S.grup[r.tour.id]); return out(r); }
      if (id && !act && m === 'GET') return out(GR.view(u.id, id, own));
      // turun rotası (katılmayan onaylı üyeye de; canlı konum yok)
      if (id && act === 'rota' && m === 'GET') return out(GR.rota(u.id, id));
      if (id && m === 'POST' && act === 'ot') { if (limited('gj:' + u.id, 60, 3600e3)) return json(res, 429, { error: 'Çok fazla istek.' }); const bb = await readBody(req); return out(GR.setOt(u.id, id, !!bb.on)); }
      if (id && m === 'POST' && (act === 'katil' || act === 'ayril') && limited('gj:' + u.id, 60, 3600e3)) return json(res, 429, { error: 'Çok fazla istek.' });
      if (id && m === 'POST' && act === 'katil') { const r = GR.join(u.id, id); if (r.yeni && PUSH) PUSH.groupJoined(u.id, S.grup[id]); delete r.yeni; return out(r); }
      if (id && m === 'POST' && act === 'ayril') return out(GR.leave(u.id, id));
      // turu açan ya da yönetici onaylı üyeleri ekler/çıkarır; eklenen üyeye telefon bildirimi gider
      if (id && m === 'POST' && (act === 'ekle' || act === 'cikar')) {
        if (limited('ge:' + u.id, 120, 3600e3)) return json(res, 429, { error: 'Çok fazla istek.' });
        const bb = await readBody(req);
        if (act === 'cikar') return out(GR.remove(u.id, id, bb.uid, own));
        const r = GR.add(u.id, id, bb.uids, own, x => !!(S.users[x] && levelOf({ id: x, ...S.users[x] }) >= 2));
        if (r.code === 200 && PUSH && PUSH.groupAdded) r.added.forEach(x => PUSH.groupAdded(u.id, S.grup[id], x));
        return out(r);
      }
      if (id && m === 'POST' && act === 'bitir') return out(GR.finish(u.id, id, own));
      if (id && m === 'POST' && act === 'sil') return out(GR.del(u.id, id, own));
      // haritaya eklenen yerler: katılan ekler; ekleyen ya da turu açan çıkarır (veri RULES/db dışında, yalnız S.grup içinde)
      if (id && m === 'POST' && (act === 'sec' || act === 'secsil')) { if (limited('gs:' + u.id, 240, 3600e3)) return json(res, 429, { error: 'Çok fazla istek.' }); const bb = await readBody(req); return out(act === 'sec' ? GR.secAdd(u.id, id, bb) : GR.secDel(u.id, id, bb)); }
      if (id && m === 'POST' && act === 'konum') { if (limited('gp:' + u.id, 60, 60000)) return json(res, 429, { error: 'Çok sık konum.' }); return out(GR.pos(u.id, id, await readBody(req))); }
      return json(res, 404, { error: 'bulunamadı' });
    }
    // telefona anlık bildirim: abonelik, tercihler, deneme, üye turu olayı (yalnız onaylı üyeler)
    if (p.startsWith('/api/push/')) {
      if (!PUSH) return json(res, 404, { error: 'Telefon bildirimleri kapalı.' });
      if (levelOf(u) < 2) return json(res, u ? 403 : 401, { error: u ? 'Onaylı üyelere açık.' : 'Giriş gerekli.' });
      const act = p.slice(10);
      if (act === 'durum' ? m !== 'GET' : m !== 'POST') return json(res, 405, { error: 'yöntem desteklenmiyor' });
      if (act === 'dene' ? limited('pushd:' + u.id, 6, 3600e3) : limited('push:' + u.id, 60, 3600e3)) return json(res, 429, { error: 'Çok fazla istek; biraz sonra tekrar dene.' });
      const r = PUSH.api(u, act, m === 'POST' ? await readBody(req) : {}); const { code, ...rest } = r; return json(res, code, rest);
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
      if (b.hp) return json(res, 200, { ok: true });   // bot tuzağı: görünmez alanı dolduran isteğe kod gönderilmez
      const ip = ipOf(req), net = subnetOf(ip);
      // önce işlem kanıtı: kanıtsız istekler IP/ağ bütçesini tüketmesin
      const pf = powFail(b); if (pf) return json(res, 428, pf);
      if (limited('ip:' + ip, 60, 3600e3) || limited('net:' + net, 120, 3600e3) || limited('n48:' + net48Of(ip), 240, 3600e3)) return json(res, 429, { error: 'Bu bağlantıdan çok fazla deneme yapıldı. Biraz sonra tekrar dene.' });
      const uid0 = Object.hasOwn(S.emails, email) ? S.emails[email] : null, known = !!uid0, safe = trusted(uid0, net);
      if (!known) limited('gnew', 1e9, 864e5);
      if (underAttack() && (!S.attackMail || now() - S.attackMail > 6 * 3600e3)) { S.attackMail = now(); store.save(); alertMail('Adventure İzmir: yoğun giriş kodu isteği', 'Kısa sürede olağan dışı sayıda yeni adrese giriş kodu istendi. Site koruma moduna geçti: güvenlik kontrolü zorlaştı, yeni adreslere kod gönderimi sınırlandı, kayıtlı üyeler girebiliyor.', mailHtml('Yoğun giriş kodu isteği', '<p>Kısa sürede olağan dışı sayıda yeni adrese giriş kodu istendi. Site koruma moduna geçti: güvenlik kontrolü zorlaştı, yeni adreslere kod gönderimi sınırlandı; kayıtlı üyeler girebiliyor.</p><p>Bir şey yapman gerekmiyor; durum sürerse Easypanel günlüklerine bakabilirsin.</p>')); }
      if (!safe && dayCount('vfail:' + email + '|' + net) >= 20) return json(res, 429, { error: 'Bu bağlantıdan bu adres için çok fazla hatalı kod girildi; 24 saat sonra tekrar dene.' });
      const c0 = S.codes[email]; const list0 = c0 ? (Array.isArray(c0.list) ? c0.list : c0.h ? [c0] : []) : [];
      const mineRecent = list0.filter(x => x.net === net && now() - (x.sent || 0) < 60000);
      if (mineRecent.length) return json(res, 429, { error: 'Kod az önce gönderildi; 1 dakika sonra yeniden isteyebilirsin.' });
      // aynı adrese aynı ağdan günde en fazla 3 kod; başka ağlardan yapılan istekler üyenin hakkını tüketmez.
      if (dayCount('adr:' + email + '|' + net) >= 3) return json(res, 429, { error: 'Bu adrese bugün 3 kod gönderildi; günlük sınır doldu. Son gelen kod 10 dakika geçerli; süresi geçtiyse yarın tekrar dene ya da yöneticiye yaz.' });
      // istenmeyen e-posta seline karşı adres başına günde 10 (üyenin güvendiği ağlar hariç)
      if (!safe && dayCount('adr:' + email) >= 10) return json(res, 429, { error: 'Bu adres için bugün çok fazla kod istendi. Yarın tekrar dene ya da yöneticiye yaz.' });
      // yeni (kayıtsız) adres sınırları: yanıt kayıtlı adresle aynı (hangi adresin kayıtlı olduğu anlaşılmasın)
      if (!known && (limited('newip:' + ip, NEW_IP, 3600e3) || limited('newnet:' + net, NEW_IP * 2, 3600e3) || limited('new:h', underAttack() ? 10 : NEW_H, 3600e3) || dayLimited('new:d', 200))) {
        console.warn('[giriş] yeni adres sınırı: kod gönderilmedi', email); dayLimited('sessiz:d', 1e9);
        if (dayCount('sessiz:d') === 10) alertMail('Adventure İzmir: yeni üyelere kod gönderilemiyor', 'Bugün yeni adreslere giriş kodu sınırı 10 kez doldu; yeni kayıt olmaya çalışan biri kod alamamış olabilir.', mailHtml('Yeni üyelere kod gönderilemiyor', '<p>Bugün yeni adreslere giriş kodu sınırı 10 kez doldu. Yeni kayıt olmaya çalışan biri kod alamamış olabilir; biri sana kod gelmediğini söylerse durum bu olabilir.</p>'));
        return json(res, 200, { ok: true });
      }
      if (dayLimited('all:d', DAY_ALL)) return json(res, 429, { error: 'Bugünkü e-posta gönderim sınırına ulaşıldı. Yarın tekrar dene ya da yöneticiye yaz.' });
      dayLimited('adr:' + email + '|' + net, 1e9); dayLimited('adr:' + email, 1e9);
      const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
      // önceki geçerli kodlar silinmez: başkasının isteği üyenin elindeki kodu geçersiz kılamaz
      const ent = { h: hash('c', email, code), exp: now() + 10 * 60000, tn: {}, sent: now(), net };
      S.codes[email] = { list: [...list0.filter(x => x.exp > now() && codeOpen(x, x.net)), ent].slice(-6), sent: now() };
      store.save();
      try {
        await sendMail({ to: email, subject: `Adventure İzmir giriş kodun: ${code}`, text: `Adventure İzmir giriş kodun: ${code}\n\nKod 10 dakika geçerlidir. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.`, html: mailHtml('Giriş kodun', `<p style="font-size:32px;letter-spacing:6px;font-weight:bold;margin:8px 0 16px">${code}</p><p>Kod 10 dakika geçerlidir. Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin.</p>`) });
      } catch (e) {
        console.error('[e-posta] kod gönderilemedi', e.message);
        const cc = S.codes[email]; if (cc && cc.list) { cc.list = cc.list.filter(x => x !== ent); if (!cc.list.length) delete S.codes[email]; }
        ['all:d', 'adr:' + email + '|' + net, 'adr:' + email].forEach(dayUndo); store.save();
        return json(res, 502, { error: 'E-posta gönderilemedi. Biraz sonra tekrar dene; sorun sürerse yöneticiye yaz.' });
      }
      return json(res, 200, { ok: true });
    }
    if (p === '/api/auth/verify' && m === 'POST') {
      const b = await readBody(req); const email = String(b.email || '').trim().toLowerCase(); const code = String(b.code || '').replace(/\D/g, '');
      const ip = ipOf(req), net = subnetOf(ip);
      if (limited('vf:' + ip, 40, 3600e3) || limited('vfn:' + net, 80, 3600e3)) return json(res, 429, { error: 'Bu bağlantıdan çok fazla deneme yapıldı. Biraz sonra tekrar dene.' });
      const uid0 = Object.hasOwn(S.emails, email) ? S.emails[email] : null, safe = trusted(uid0, net);
      if (!safe && (dayCount('vfail:' + email + '|' + net) >= 20 || dayCount('vfe:' + eh(email)) >= 60)) return json(res, 429, { error: 'Çok fazla hatalı kod girildi. 24 saat sonra tekrar dene ya da yöneticiye yaz.' });
      const c = S.codes[email]; const list = c ? (Array.isArray(c.list) ? c.list : c.h ? [c] : []) : [];
      const live = list.filter(x => x.exp >= now() && codeOpen(x, net));
      if (!live.length) return json(res, 400, { error: list.some(x => x.exp >= now()) ? 'Çok fazla hatalı deneme; yeni kod iste.' : 'Kodun süresi doldu; yeni kod iste.' });
      const hc = hash('c', email, code);
      const hit = live.find(x => crypto.timingSafeEqual(Buffer.from(x.h), Buffer.from(hc)));
      if (!hit) {
        live.forEach(x => { if (!x.tn || typeof x.tn !== 'object') x.tn = {}; x.tn[net] = (+x.tn[net] || 0) + 1; x.tw = (+x.tw || 0) + 1; }); dayLimited('vfail:' + email + '|' + net, 1e9); dayLimited('vfe:' + eh(email), 1e9); store.save();
        if (dayCount('vfe:' + eh(email)) === 20 && uid0) alertMail('Adventure İzmir: şüpheli giriş denemeleri', `${email} adresi için 24 saatte 20 hatalı giriş kodu denendi.`, mailHtml('Şüpheli giriş denemeleri', `<p><b>${esc(email)}</b> için 24 saatte 20 hatalı kod denendi. Üye kendi ağından girmeye devam edebilir.</p>`));
        return json(res, 400, { error: 'Kod hatalı.' });
      }
      let uid = uid0;
      if (!uid) {
        const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 60);
        if (name.length < 2) return json(res, 200, { needName: true });
        uid = 'u' + crypto.randomBytes(9).toString('hex');
        S.users[uid] = { email, name, t: now() }; S.emails[email] = uid;
      }
      delete S.codes[email]; trust(uid, net);
      return json(res, 200, { ok: true, uid }, { 'Set-Cookie': newSession(req, uid, 'kod') });
    }
    if (p === '/api/auth/login' && m === 'POST') {
      // e-posta + şifre ile giriş (şifre belirlemiş üyeler için)
      const b = await readBody(req); const email = String(b.email || '').trim().toLowerCase(); const pw = String(b.pw || '');
      if (!EMAIL.test(email) || email.length > 120 || !pw || pw.length > 200) return json(res, 400, { error: 'E-posta adresini ve şifreni yaz.' });
      const ip = ipOf(req), net = subnetOf(ip), n48 = net48Of(ip);
      const pf = powFail(b); if (pf) return json(res, 428, pf);
      if (hits('pwf:' + ip, 3600e3) >= 20 || hits('pwfn:' + net, 3600e3) >= 40 || hits('pwf48:' + n48, 3600e3) >= 80) return json(res, 429, { error: 'Bu bağlantıdan çok fazla hatalı deneme yapıldı. Bir saat sonra tekrar dene ya da kodla gir.' });
      // sayaçlar kayıtlı ve kayıtsız adres için aynı (bellekte, adres yerine özetiyle): yanıtlardan adresin kayıtlı olup olmadığı anlaşılmaz
      const uid = Object.hasOwn(S.emails, email) ? S.emails[email] : null; const x = uid && S.users[uid]; const safe = trusted(uid, net), k = eh(email);
      if (!safe && (hits('pwe:' + k + '|' + net, 864e5) >= 10 || hits('pwall:' + k, 864e5) >= 30)) return json(res, 429, { error: 'Çok fazla hatalı şifre denendi; şifreyle giriş 24 saat kapalı. E-postana kod göndererek girebilirsin.' });
      const ok = await pwOk(pw, x && x.pw ? x.pw : { s: 'sahte-tuz', h: '0'.repeat(64) });   // kayıtlı olmayan adreste de aynı iş ve süre
      if (!x || !x.pw || !ok) {
        limited('pwf:' + ip, 1e9, 3600e3); limited('pwfn:' + net, 1e9, 3600e3); limited('pwf48:' + n48, 1e9, 3600e3);
        limited('pwe:' + k + '|' + net, 1e9, 864e5); limited('pwall:' + k, 1e9, 864e5);
        if (x && hits('pwall:' + k, 864e5) === 20) alertMail('Adventure İzmir: şüpheli şifre denemeleri', `${email} adresi için 24 saatte 20 hatalı şifre denendi.`, mailHtml('Şüpheli şifre denemeleri', `<p><b>${esc(email)}</b> için 24 saatte 20 hatalı şifre denendi. Yabancı bağlantılardan şifreyle giriş kısıtlandı; üye kendi ağından ya da kodla girebilir.</p>`));
        return json(res, 400, { error: 'E-posta ya da şifre hatalı. Şifren yoksa ya da unuttuysan e-postana kod gönder.' });
      }
      trust(uid, net); ipHits.delete('pwe:' + k + '|' + net);
      return json(res, 200, { ok: true, uid }, { 'Set-Cookie': newSession(req, uid, 'sifre') });
    }
    if (p === '/api/auth/password' && m === 'POST') {
      // şifre belirle / değiştir / kaldır. Şifre varsa mevcut şifre istenir; unutulduysa son 15 dakikada kodla girilmiş olmak yeter.
      if (!u) return json(res, 401, { error: 'giriş gerekli' });
      const b = await readBody(req);
      if (limited('pwset:' + u.id, 10, 3600e3)) return json(res, 429, { error: 'Çok fazla deneme. Biraz sonra tekrar dene.' });
      const curH = hash('s', cookies(req)[COOKIE] || ''), sess = S.sessions[curH];
      const rec = S.users[u.id].pw;
      const fresh = sess && sess.via === 'kod' && now() - sess.t < 15 * 60000;
      if (rec) {
        if (!fresh && !(typeof b.cur === 'string' && await pwOk(b.cur, rec))) return json(res, 403, { error: 'Mevcut şifren hatalı. Unuttuysan çıkış yapıp e-postana gelen kodla gir; 15 dakika içinde mevcut şifre sormadan değiştirebilirsin.', needCur: true });
      } else if (!fresh) return json(res, 403, { error: 'Güvenlik için şifreyi, e-postana gelen kodla giriş yaptıktan sonraki 15 dakika içinde belirleyebilirsin. Çıkış yapıp kodla yeniden gir.', needFresh: true });
      const pwMail = what => { if (dayLimited('all:d', DAY_ALL)) return; notifyMail(u.email, `Adventure İzmir: şifren ${what}`, `Adventure İzmir hesabının şifresi ${what}. Bunu sen yapmadıysan hemen e-posta koduyla girip Hesabım'dan şifreni değiştir ve "Tüm cihazlardan çık"a bas; yöneticiye de haber ver.`, mailHtml(`Şifren ${what}`, `<p>Adventure İzmir hesabının şifresi ${what}.</p><p>Bunu sen yapmadıysan hemen e-posta koduyla girip Hesabım'dan şifreni değiştir ve "Tüm cihazlardan çık"a bas; yöneticiye de haber ver.</p>`)); };
      // diğer cihazların telefon bildirimleri de kapanır; bu cihaz açılışta aboneliğini yeniden kaydeder
      const closeOthers = () => { for (const [h, ss] of Object.entries(S.sessions)) if (ss.uid === u.id && h !== curH) delete S.sessions[h]; if (S.ot) delete S.ot[u.id]; if (PUSH) PUSH.dropAll(u.id); };
      if (b.pw === null) { delete S.users[u.id].pw; closeOthers(); store.save(); pwMail('kaldırıldı'); return json(res, 200, { ok: true, hasPw: false }); }
      const pw = String(b.pw || '');
      if (pw.length < 8) return json(res, 400, { error: 'Şifre en az 8 karakter olmalı.' });
      if (pw.length > 200) return json(res, 400, { error: 'Şifre çok uzun.' });
      const local = u.email.split('@')[0].toLowerCase();
      if ((local.length >= 4 && pw.toLowerCase().includes(local)) || /^(.)\1+$|^(12345678|123456789|1234567890|password|sifre123|şifre123|qwerty123|adventure|izmir123)$/i.test(pw)) return json(res, 400, { error: 'Bu şifre kolay tahmin edilir; başka bir şifre seç.' });
      const salt = crypto.randomBytes(16).toString('hex');
      S.users[u.id].pw = { s: salt, h: await pwHash(pw, salt), t: now() };
      closeOthers(); store.save();   // diğer cihazlardaki oturumlar kapanır, bu cihazdaki açık kalır
      pwMail(rec ? 'değiştirildi' : 'belirlendi');
      return json(res, 200, { ok: true, hasPw: true });
    }
    if (p === '/api/auth/logout' && m === 'POST') {
      const tok = cookies(req)[COOKIE]; const b = await readBody(req).catch(() => ({}));
      if (b.all && u) { for (const [h, ss] of Object.entries(S.sessions)) if (ss.uid === u.id) delete S.sessions[h]; if (PUSH) PUSH.dropAll(u.id); store.save(); }
      else if (tok) { delete S.sessions[hash('s', tok)]; store.save(); }
      return json(res, 200, { ok: true }, { 'Set-Cookie': `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${isHttps(req) ? '; Secure' : ''}` });
    }

    const mm = /^\/api\/db\/([a-z]+)(?:\/([^/]+))?$/.exec(p);
    if (mm) {
      const [, c, id] = mm;
      if (!RULES[c]) return json(res, 404, { error: 'koleksiyon yok' });
      if (id !== undefined && !ID.test(id)) return json(res, 400, { error: 'geçersiz kimlik' });
      if (m === 'GET' && id === undefined) {
        const all = coll(c);
        const ok = okOnce(); const docs = Object.entries(all).filter(([k]) => can('read', c, k, u)).map(([k, v]) => ({ id: k, data: suz(c, k, v.data, u, ok) }));
        return json(res, 200, { docs });
      }
      if (m === 'GET') {
        if (!can('read', c, id, u)) return json(res, 403, { error: 'izin yok' });
        const d = Object.hasOwn(coll(c), id) ? coll(c)[id] : null; return json(res, 200, { doc: d ? { id, data: suz(c, id, d.data, u, okOnce()) } : null });
      }
      if (m === 'PUT' || m === 'PATCH' || m === 'DELETE') {
        if (!u) return json(res, 401, { error: 'giriş gerekli' });
        if (!can('write', c, id, u)) return json(res, 403, { error: 'izin yok' });
        if (m === 'DELETE') { delete coll(c)[id]; store.save(); notify(c, id); if (c === 'ppx') gmtSync(); return json(res, 200, { ok: true }); }
        const b = await readBody(req);
        if (!b || typeof b !== 'object' || Array.isArray(b)) return json(res, 400, { error: 'belge bir nesne olmalı' });
        const prev = Object.hasOwn(coll(c), id) ? coll(c)[id] : null;
        const data = m === 'PATCH' ? { ...(prev ? prev.data : {}), ...b } : b;
        // okuma yanıtına konan _ob işareti geri yazılırsa saklanmaz
        if (c === 'ppx' && Array.isArray(data.items)) data.items = data.items.map(it => it && typeof it === 'object' && Object.hasOwn(it, '_ob') ? (({ _ob, ...r }) => r)(it) : it);
        // sınır dolduysa yalnız belgeyi büyütmeyen yazımlar kabul edilir (ör. fotoğraf silerek yer açmak)
        if (store.tooBig() && JSON.stringify(data).length > (prev ? JSON.stringify(prev.data).length : 0)) return json(res, 507, { error: 'sunucu depolama sınırı doldu; yöneticiye haber ver' });
        if (JSON.stringify(data).length > (LIMIT[c] || MAX_DOC)) return json(res, 413, { error: 'belge çok büyük' });
        coll(c)[id] = { data, t: now(), by: u.id };
        store.save(); notify(c, id);
        afterWrite(c, id, prev, data, u);
        if (c === 'ppx') gmtSync();
        if (PUSH) PUSH.afterWrite(c, id, prev, data, u);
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
    setIgNow(fn) { igNow = typeof fn === 'function' ? fn : null; },
    closeStreams() { for (const r of streams) { try { r.end(); } catch (e) { /* */ } } streams.clear(); }
  };
}

module.exports = { createApi, RULES };
