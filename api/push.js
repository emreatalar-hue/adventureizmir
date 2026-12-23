// Telefona anlık bildirim (Web Push). Bağımlılık yok: şifreleme (RFC 8291, aes128gcm) ve VAPID (RFC 8292)
// Node'un yerleşik crypto modülüyle yapılır. Yalnız onaylı üyelere gönderilir; her üye hangi türleri
// alacağını seçer (uye, tur, foto, kgm, hava, bul). Gece 22:30–07:00 arası bildirimler sabaha bekletilir.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createTr } = require('./trsinir');

const CATS = ['uye', 'tur', 'foto', 'kgm', 'hava', 'bul'];
const b64u = b => Buffer.from(b).toString('base64url');
const unb64u = s => Buffer.from(String(s || ''), 'base64url');
// yalnız bilinen tarayıcı bildirim servislerine gönderilir (sunucu başka adreslere istek atmasın)
const PUSH_HOST = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/;

// ---------- Perşembe buluşması: atlanan günler (Emre'nin kararı, 2026-12-21; index.html'deki BUL_ATLA / bulGun ile aynı; test ikisini karşılaştırır).
// Yeni atlama ya da buluşma Emre yazmadan eklenmez.
const BUL_ATLA=['2026-12-31'];
function bulGun(ds,base,atla){const A=Array.isArray(atla)?atla:[],U=x=>Date.UTC(+x.slice(0,4),+x.slice(5,7)-1,+x.slice(8,10)),D=864e5,F=t=>new Date(t).toISOString().slice(0,10),b=U(base),d=Math.round((U(ds)-b)/D);let k=d<=0?0:Math.ceil(d/14)*14;while(A.includes(F(b+k*D)))k+=14;let j=k-14;while(j>=0&&A.includes(F(b+j*D)))j-=14;return {n:F(b+k*D),p:F(b+j*D)}}
// ---------- İzmir uyarıları (index.html'deki nbIn / nbIzKgm / nbWxDays ile aynı; test ikisini karşılaştırır) ----------
function nbIn(x,y){const P=[[26.8,39.17],[27.0,39.28],[27.15,39.4],[27.5,39.22],[27.5,38.95],[27.25,38.75],[27.35,38.55],[27.5,38.42],[27.75,38.4],[28.0,38.42],[28.2,38.44],[28.45,38.3],[28.4,38.05],[28,38.02],[27.6,37.98],[27.35,37.88],[27,37.95],[26.6,38.05],[26.2,38.25],[26.25,38.75],[26.6,38.85],[26.75,39.1]];let c=false;for(let i=0,j=P.length-1;i<P.length;j=i++){const [a,b]=P[i],[p,q]=P[j];if((b>y)!==(q>y)&&x<(p-a)*(y-b)/(q-b)+a)c=!c}return c}
function nbIzKgm(k){const b=Array.isArray(k)&&k[10];if(!Array.isArray(b)||b.length<4||!b.slice(0,4).every(v=>typeof v==='number'&&isFinite(v)))return false;return [[b[0],b[1]],[b[2],b[3]],[b[0],b[3]],[b[2],b[1]],[(b[0]+b[2])/2,(b[1]+b[3])/2]].some(p=>nbIn(p[0],p[1]))}
function nbWxDays(w,d0s,today,tourD){const out=[];if(!Array.isArray(w)||!Array.isArray(w[0])||!/^\d{4}-\d{2}-\d{2}$/.test(String(d0s)))return out;const N=n=>typeof n==='number'&&isFinite(n)?n:null;
 const D0=Date.UTC(+d0s.slice(0,4),+d0s.slice(5,7)-1,+d0s.slice(8,10)),ti=Math.round((Date.UTC(+today.slice(0,4),+today.slice(5,7)-1,+today.slice(8,10))-D0)/864e5);
 for(let i=Math.max(0,ti);i<Math.min(10,w[0].length);i++){const ds=new Date(D0+i*864e5).toISOString().slice(0,10),isT=(tourD||[]).includes(ds);if(i>ti+2&&!isT)continue;
  const c=N(w[0][i]),tn=N(w[1]&&w[1][i]),pp=N(w[3]&&w[3][i])||0,mm=N(w[4]&&w[4][i])||0,sn=N(w[5]&&w[5][i])||0;if(c===null)continue;
  const kar=sn>0||(c>=71&&c<=77)||c===85||c===86,buz=tn!==null&&tn<=1,gg=c>=95,yag=!kar&&(mm>=3||(((c>=51&&c<=67)||(c>=80&&c<=82)||gg)&&pp>=50));
  if(kar||buz||yag)out.push({ds,rel:i-ti,tour:isT,kar,buz,yag,gg,tn,mm,pp,sn})}return out}
const wxText = x => { const p = []; if (x.kar) p.push('kar' + (x.sn > 0 ? ' (' + x.sn + ' cm)' : '')); if (x.buz) p.push((x.tn <= 0 ? 'don ve buzlanma' : 'buzlanma riski') + ' (en düşük ' + x.tn + ' °C)'); if (x.yag) p.push((x.gg ? 'gök gürültülü sağanak' : 'yağmur') + ' (' + [x.mm ? x.mm + ' mm' : '', x.pp ? '%' + x.pp : ''].filter(Boolean).join(', ') + ')'); return p.join(' · '); };

const istDay = (t = Date.now()) => new Date(t).toLocaleDateString('sv', { timeZone: 'Europe/Istanbul' });
const istHM = (t = Date.now()) => { const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(t)); return p.replace(/^24/, '00'); };
const trDate = ds => { const d = new Date(ds + 'T12:00:00Z'); return isNaN(d) ? '' : d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long', timeZone: 'UTC' }); };

// metindeki JSON nesnesinin bittiği yer (dizgi içindeki ayraçlar sayılmaz)
function jsonEnd(s, i) { let d = 0, q = false; for (let k = i; k < s.length; k++) { const c = s[k]; if (q) { if (c === '\\') k++; else if (c === '"') q = false; continue; } if (c === '"') q = true; else if (c === '{' || c === '[') d++; else if (c === '}' || c === ']') { d--; if (!d) return k + 1; } } return s.length; }

// ---------- şifreleme ----------
function encrypt(payload, sub) {
  const ua = unb64u(sub.keys.p256dh), auth = unb64u(sub.keys.auth);
  if (ua.length !== 65 || auth.length < 16) throw new Error('geçersiz abonelik anahtarı');
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const asPub = ecdh.getPublicKey(), shared = ecdh.computeSecret(ua);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload, 'utf8'), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPub.length]), asPub, body]);
}

function createPush({ S, save, publicUrl, levelOf, indexFile, liveFile, log = console }) {
  if (!S.push) S.push = {};          // uid → { subs:[{endpoint,keys,t}], pr:{uye:1,…} }
  if (!S.pushSeen) S.pushSeen = {};  // gönderilmiş olay anahtarları (30 gün)
  if (!Array.isArray(S.pushQ)) S.pushQ = [];  // gece bekleyenler
  // VAPID anahtarı: ortam değişkeni ya da ilk açılışta üretilip veri dosyasında saklanır
  let V = null;
  if (process.env.VAPID_PUBLIC && process.env.VAPID_PRIVATE) V = { pub: process.env.VAPID_PUBLIC, d: process.env.VAPID_PRIVATE };
  else {
    if (!S.vapid) { const k = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }); const j = k.privateKey.export({ format: 'jwk' }); S.vapid = { pub: b64u(Buffer.concat([Buffer.from([4]), unb64u(j.x), unb64u(j.y)])), d: j.d }; save(); }
    V = S.vapid;
  }
  // Türkiye sınırı (public/data/tr.json; sayfadaki inTR ile aynı mantık)
  const TRB = createTr(path.join(path.dirname(indexFile), 'data', 'tr.json'), log);
  const pxOkd = (uid, t) => { const d = S.data.pub && Object.hasOwn(S.data.pub, 'pxok') && S.data.pub.pxok.data; return !!(d && Array.isArray(d.k) && d.k.includes(uid + '|' + (+t || 0))); };
  const P = unb64u(V.pub);
  const vKey = crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: V.d, x: b64u(P.subarray(1, 33)), y: b64u(P.subarray(33, 65)) }, format: 'jwk' });
  const jwtC = new Map();
  function vapidAuth(aud) {
    const c = jwtC.get(aud); if (c && c.exp - Date.now() > 3600e3) return c.h;
    const exp = Date.now() + 12 * 3600e3;
    const data = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + b64u(JSON.stringify({ aud, exp: Math.floor(exp / 1000), sub: publicUrl }));
    const sig = crypto.sign('sha256', Buffer.from(data), { key: vKey, dsaEncoding: 'ieee-p1363' });
    const h = `vapid t=${data}.${b64u(sig)}, k=${V.pub}`; jwtC.set(aud, { h, exp }); return h;
  }
  const okSub = s => { try { const u = new URL(s.endpoint); return u.protocol === 'https:' && u.port === '' && !u.username && !u.password && PUSH_HOST.test(u.hostname) && s.keys && unb64u(s.keys.p256dh).length === 65 && unb64u(s.keys.auth).length >= 16; } catch (e) { return false; } };

  let sending = 0; const queue = [];
  async function sendOne(uid, sub, msg) {
    const u = new URL(sub.endpoint);
    try {
      const r = await fetch(sub.endpoint, { method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(15000), body: encrypt(JSON.stringify(msg), sub),
        headers: { Authorization: vapidAuth(u.origin), TTL: '86400', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', Urgency: msg.u || 'normal' } });
      if (r.status === 404 || r.status === 410) { const x = S.push[uid]; if (x) { x.subs = x.subs.filter(s => s.endpoint !== sub.endpoint); save(); } }
      else if (!r.ok) log.warn('[push] gönderilemedi', u.hostname, r.status, r.status === 403 ? '(VAPID anahtarı ya da imza reddedildi)' : '');
      return r.status;
    } catch (e) { log.warn('[push] hata', u.hostname, e && e.message); return 0; }
  }
  function enq(j) { if (queue.length < 5000) queue.push(j); }
  function pump() { while (sending < 4 && queue.length) { const j = queue.shift(); sending++; sendOne(...j).finally(() => { sending--; pump(); }); } }
  const member = uid => !!(S.users[uid] && levelOf({ id: uid, ...S.users[uid] }) >= 2);
  const quiet = () => { if (process.env.PUSH_QUIET === 'off') return false; const hm = istHM(); return hm >= '22:30' || hm < '07:00'; };
  // msg: { cat, title, body, url, tag }; except: olayı yapan üye
  function broadcast(msg, except) {
    if (!CATS.includes(msg.cat)) return 0;
    if (quiet() && !msg.now) { S.pushQ.push({ msg, except: except || null, t: Date.now() }); S.pushQ = S.pushQ.slice(-60); save(); return 0; }
    let n = 0;
    for (const [uid, x] of Object.entries(S.push)) {
      if (uid === except || (msg.to && uid !== msg.to) || !x || !Array.isArray(x.subs) || !x.subs.length || !member(uid)) continue;
      if (x.pr && x.pr[msg.cat] === 0) continue;
      for (const s of x.subs) { enq([uid, s, { title: msg.title, body: msg.body, url: msg.url || '/', tag: msg.tag || msg.cat }]); n++; }
    }
    pump(); return n;
  }
  function flushQuiet() {
    if (quiet() || !S.pushQ.length) return;
    const Q = S.pushQ.filter(j => Date.now() - j.t < 18 * 3600e3); S.pushQ = []; save();
    // aynı türden çok bekleyen varsa tek özet bildirimde toplanır
    const by = {}; Q.forEach(j => { const k = j.msg.cat + '|' + (j.msg.to || ''); (by[k] = by[k] || []).push(j); });   // yalnız bir üyeye gidenler (msg.to) ayrı toplanır
    for (const L of Object.values(by)) {
      if (L.length <= 3) L.forEach(j => broadcast({ ...j.msg, now: 1 }, j.except));
      else { const ex = new Set(L.map(j => j.except)); broadcast({ ...L[L.length - 1].msg, body: L[L.length - 1].msg.body + ` (gece ${L.length - 1} bildirim daha birikti; ayrıntılar sitede)`, now: 1 }, ex.size === 1 ? L[0].except : undefined); }
    }
  }
  // olayı yapan üye başına günlük üst sınır (istenmeyen bildirim seline karşı)
  if (!S.pushLim) S.pushLim = {};
  const QUOTA = { tur: 3, grup: 3, katil: 3, foto: 5 };
  function quota(uid, cat) { const k = cat + '|' + uid, d = istDay(); let c = S.pushLim[k]; if (!c || c.d !== d) c = S.pushLim[k] = { d, n: 0 }; if (c.n >= (QUOTA[cat] || 1e9)) return false; c.n++; save(); return true; }
  const seen = k => Object.hasOwn(S.pushSeen, k);
  const mark = k => { S.pushSeen[k] = Date.now(); save(); };
  const once = (k, msg, except) => { if (seen(k)) return 0; mark(k); return broadcast(msg, except); };
  const nameOf = uid => String((S.users[uid] && S.users[uid].name) || 'Bir üye');

  // ---------- sitedeki sabit veriler (kulüp turu, rota önerileri, yer adları) ----------
  let SITE = { pz: [], routes: [], arch: {}, etk: [], bul: null };
  function readSite() {
    try {
      const s = fs.readFileSync(indexFile, 'utf8');
      const pz = [];
      for (const m of s.matchAll(/const (PZ2?)=\{id:'([^']+)',name:'([^']+)',date:'(\d{4}-\d{2}-\d{2})',d:'(\d+)',m:'([^']+)',dow:'([^']+)'/g)) pz.push({ v: m[1], id: m[2], name: m[3], date: m[4], txt: `${m[5]} ${m[6]} ${m[7]}` });
      let routes = [];
      const i = s.indexOf('window.D='); if (i > 0) { const j = jsonEnd(s, i + 9); try { const D = JSON.parse(s.slice(i + 9, j)); routes = (D.routes || []).map(r => ({ id: r.id, name: r.name, t: r.t || null, km: r.km || null })); } catch (e) { /* biçim değişti */ } }
      const arch = {}; const a0 = s.indexOf(' const arch=['); if (a0 > 0) for (const m of s.slice(a0, a0 + 20000).matchAll(/\['(t-[a-z0-9-]+)','([^']+)'/g)) arch[m[1]] = m[2];
      const bm = /const BUL=\{yer:'([^']+)',adr:'([^']*)',id:'([^']*)'[^}]*?base:'(\d{4}-\d{2}-\d{2})'/.exec(s);
      // kulübün sabit etkinlikleri (ETK0; sahip 'kulup'): fotoğraf bildiriminde adı için
      const etk = []; const e0 = /const ETK0=\[([^\]]*)\]/.exec(s); if (e0) for (const m of e0[1].matchAll(/\{id:'([^']+)',ad:'([^']+)'/g)) etk.push({ id: m[1], ad: m[2] });
      SITE = { pz, routes, arch, etk, bul: bm ? { yer: bm[1], adr: bm[2], id: bm[3], base: bm[4] } : null };
    } catch (e) { log.warn('[push] site verisi okunamadı', e.message); }
  }
  // üye turu fotoğraf anahtarı (px|sahip|t ya da pr|sahip|kimlik): tur var mı, adı ve konumu duyurulabilir mi
  // (Google Maps turunda koordinatlar Türkiye kutusu dışındaysa ya da okunamıyorsa duyurulmaz: onay bekleyen yurt dışı tur olabilir)
  function mtour(r) {
    const m = /^(px|pr)\|([^|]+)\|(.+)$/.exec(String(r || '')); if (!m) return { it: null, ok: true, member: false };
    const col = S.data[m[1] === 'px' ? 'ppx' : 'rota'], d = col && col[m[2]], L = d && d.data && Array.isArray(d.data.items) ? d.data.items : [];
    const it = L.find(x => x && (m[1] === 'px' ? String(+x.t || 0) === m[3] : x.id === m[3])) || null;
    const ok = !!it && (m[1] === 'pr' || pxOkd(m[2], it.t) || !TRB.disOrUnknown(S, it.u));
    return { it, ok, member: true };
  }
  // genel etkinlik fotoğraf anahtarı (ev|sahip|kimlik): etkinlik var mı, sahibi onaylı mı (sahip 'kulup' = sitedeki ETK0)
  function evt(r) {
    const m = /^ev\|([^|]+)\|(.+)$/.exec(String(r || '')); if (!m) return null;
    let it = null;
    if (m[1] === 'kulup') it = SITE.etk.find(x => x.id === m[2]) || null;
    else { const col = S.data.etk, d = col && Object.hasOwn(col, m[1]) && col[m[1]], L = d && d.data && Array.isArray(d.data.items) ? d.data.items : []; it = L.find(x => x && x.id === m[2]) || null; }
    return { it, ok: !!it && (m[1] === 'kulup' || member(m[1])), url: '/#git/etk/' + encodeURIComponent(m[1]) + '/' + encodeURIComponent(m[2]) };
  }
  const yer = r => { r = String(r || ''); { const ev = evt(r); if (ev) return [ev.it && ev.ok && typeof ev.it.ad === 'string' ? '“' + ev.it.ad.slice(0, 50) + '” etkinliği' : 'bir etkinlik', ev.url]; } const rt = SITE.routes.find(x => x.id === r); if (rt) return [rt.name + ' rotası', '/#rota-' + r]; for (const p of SITE.pz) if (r === (p.v === 'PZ' ? 'pz-' : 'pz2-') + p.date) return [p.name, '/#turlar']; if (r.startsWith('a-')) return [SITE.arch[r.slice(2)] || 'geçmiş bir tur', '/#turlar'];
    const m = /^(px|pr)\|([^|]+)\|(.+)$/.exec(r);
    if (m) { const { it, ok } = mtour(r);
      return [it && typeof it.ad === 'string' && ok ? '“' + it.ad.slice(0, 50) + '” turu' : 'bir üye turu', m[1] === 'px' ? '/#git/tur/' + encodeURIComponent(m[2]) + '/' + m[3] : '/#pasaport']; }
    return ['bir rota', '/#rotalar']; };

  // yeni kulüp turu ve yeni rota önerisi: ilk açılışta yalnız taban kaydı alınır, sonraki sürümlerde yeniler duyurulur
  function checkSite() {
    readSite(); const base = !S.pushSiteBase; const today = istDay();
    for (const p of SITE.pz) { const k = 'pz|' + p.id + '|' + p.date; if (base || p.date < today || seen(k)) { S.pushSeen[k] = Date.now(); continue; } once(k, { cat: 'tur', title: '🏍️ Kulüp turu', body: `${p.name} · ${p.txt}`, url: '/#git/pz/' + encodeURIComponent(p.id), tag: 'pz-' + p.id }); }
    for (const r of SITE.routes) { const k = 'rt|' + r.id; if (base || seen(k)) { S.pushSeen[k] = Date.now(); continue; } once(k, { cat: 'tur', title: '🧭 Yeni rota önerisi', body: r.name + (r.km ? ` · ${r.km} km` : ''), url: '/#rota-' + r.id, tag: 'rt-' + r.id }); }
    S.pushSiteBase = S.pushSiteBase || Date.now(); save();
  }

  // KGM (İzmir) ve İzmir hava uyarıları: live.json değiştikçe
  let liveM = 0;
  function checkLive() {
    let st; try { st = fs.statSync(liveFile); } catch (e) { return; }
    if (st.mtimeMs === liveM) return; liveM = st.mtimeMs;
    let L; try { L = JSON.parse(fs.readFileSync(liveFile, 'utf8')); } catch (e) { return; }
    const today = istDay(), now = Date.now();
    if (Array.isArray(L.kgm)) {
      const recs = L.kgm.filter(nbIzKgm), lastT = Math.max(0, ...L.kgm.map(k => Date.parse(k && k[8]) || 0));
      const base = !S.pushKgmBase;
      if (now - lastT < 48 * 3600e3) for (const k of recs.slice(0, 10)) { const key = 'kgm|' + k[0] + '|' + k[7]; if (base || seen(key)) { S.pushSeen[key] = now; continue; } once(key, { cat: 'kgm', title: '⚠️ Karayolları uyarısı · İzmir', body: `${String(k[0] || '').trim()}: ${k[1]}${k[6] ? ' – ' + String(k[6]).trim().slice(0, 120) : ''}`, url: 'https://yol.kgm.gov.tr/kapaliyollar', tag: 'kgm' }); }
      if (base && now - lastT < 48 * 3600e3) S.pushKgmBase = now; save();
    }
    const age = L.d0 ? (Date.parse(today) - Date.parse(L.d0)) / 864e5 : 99;
    if (Array.isArray(L.tw) && age <= 2) {
      // telefona yalnız bugün, yarın ve tur günü (en çok 3 gün önceden) gönderilir
      for (const x of nbWxDays(L.tw[34], L.d0, today, SITE.pz.map(p => p.date))) {
        if (!(x.rel <= 1 || (x.tour && x.rel <= 3))) continue;
        const lb = (x.rel === 0 ? 'Bugün' : x.rel === 1 ? 'Yarın' : 'Tur günü') + ' (' + trDate(x.ds) + ')';
        once('hv|' + x.ds + '|' + (+x.kar) + (+x.buz) + (+x.yag), { cat: 'hava', title: (x.kar ? '❄️' : x.buz ? '🧊' : '🌧️') + ' İzmir hava uyarısı', body: `${lb}: ${wxText(x)}`, url: '/#git/hava/' + x.ds, tag: 'hava-' + x.ds });
      }
    }
  }

  // Perşembe buluşması (Emre'nin kararı, 2026-12-14): sitedeki zil bildirimi (nbBul) ile aynı kural; 3, 2, 1 gün kala ve buluşma günü,
  // sabah 07:00'den sonra bir kez, mekan adı ve konumuyla; mekan son buluşmadan sonra değiştiyse başlıkta belirtilir. Tür: bul.
  function checkBul(now = Date.now()) {
    const B = SITE.bul; if (!B || quiet()) return;
    const today = istDay(now), DAY = 864e5, U = ds => Date.UTC(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8, 10));
    const d = Math.round((U(today) - U(B.base)) / DAY); if (!(d >= -3)) return;
    const bg = bulGun(today, B.base, BUL_ATLA), nT = U(bg.n), left = Math.round((nT - U(today)) / DAY); if (left > 3) return;
    const bi = (S.data && S.data.pub && S.data.pub.bilgi && S.data.pub.bilgi.data) || {}, St = x => String(x || '').trim().slice(0, 160);
    const yer = St(bi.yer) || B.yer, saat = St(bi.saat), eski = St(bi.yerEski);
    const prevEnd = Date.parse(bg.p + 'T23:59:59+03:00'), ch = !!(eski && eski !== yer && +bi.yerT > prevEnd);
    const url = /^https:\/\//.test(bi.harita || '') ? St(bi.harita) : St(bi.yer) ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(yer + ' İzmir') : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(B.yer + ' Bayraklı') + (B.id ? '&query_place_id=' + B.id : '');
    const t0 = left === 0 ? '🎉 Beklenen gün geldi! Bu akşam Perşembe buluşması' : left === 1 ? '🔔 Yarın Perşembe buluşması' : '⏳ Perşembe buluşmasına ' + left + ' gün kaldı';
    const yerTx = yer + (St(bi.yer) ? '' : (B.adr ? ' (' + B.adr + ')' : '')) + (saat ? ' · ' + saat : '');
    const body = (ch ? '⚠️ Mekan değişti (önceki: ' + eski + '). ' : '') + '📍 ' + yerTx + (left === 0 ? ' · Yol arkadaşlarınla buluşma zamanı, seni de bekliyoruz!' : ' · ' + trDate(new Date(nT).toISOString().slice(0, 10)));
    once('bl|' + today + '|' + left + '|' + yer, { cat: 'bul', title: (ch ? '⚠️ Mekan değişti · ' : '') + t0, body, url, tag: 'bul-' + today });
  }

  // fotoğraflar: aynı üyenin aynı yere eklediği fotoğraflar 10 dakika toplanıp tek bildirimde gider
  const FP = new Map();
  function photos(uid, r, n, kind, last) {
    let g = FP.get(uid);
    if (!g) { g = { ft: 0, ig: 0, rs: new Set() }; FP.set(uid, g); g.to = setTimeout(() => { FP.delete(uid); if (!quota(uid, 'foto')) return;
      const one = g.rs.size === 1 ? yer([...g.rs][0]) : null, lb = one ? one[0] + ' için' : 'birkaç yere', url = one && one[1].startsWith('/#git/etk/') ? one[1] : g.last ? '/#git/foto/' + encodeURIComponent(uid) + '/' + encodeURIComponent(g.last) : one ? one[1] : '/#rotalar';
      const what = [g.ft ? (g.ft > 1 ? g.ft + ' fotoğraf' : 'fotoğraf') : '', g.ig ? (g.ig > 1 ? g.ig + ' Instagram paylaşımı' : 'Instagram paylaşımı') : ''].filter(Boolean).join(' ve ');
      broadcast({ cat: 'foto', title: g.ft ? '📷 Yeni fotoğraf' : '📸 Yeni paylaşım', body: `${nameOf(uid)}, ${lb} ${what} ekledi`, url, tag: 'foto-' + uid }, uid); }, +process.env.PUSH_FOTO_MS || 600000); if (g.to.unref) g.to.unref(); }
    if (g.rs.size < 20) g.rs.add(String(r).slice(0, 64)); g[kind] += n; if (last) g.last = last;
  }

  // veritabanı yazımlarından sonra (api/index.js afterWrite)
  function afterWrite(c, id, prev, data, u) {
    try {
      const pd = prev && prev.data;
      if (c === 'onay' && data && data.ok === true && !(pd && pd.ok === true) && S.users[id]) {
        once('uy|' + id, { cat: 'uye', title: '🆕 Yeni üye', body: `${nameOf(id)} kulübe katıldı`, url: '/#git/uye/' + encodeURIComponent(id), tag: 'uye-' + id }, id);
      }
      if (/^f[a-d]$/.test(c) && u && id === u.id && member(id)) {
        const old = new Set(((pd && Array.isArray(pd.items)) ? pd.items : []).map(x => x && x.id));
        const by = {}, lastOf = {}; (Array.isArray(data.items) ? data.items : []).forEach(x => { if (x && x.id && !old.has(x.id) && Math.abs(Date.now() - (+x.t || 0)) < 3600e3) { by[x.r] = (by[x.r] || 0) + 1; lastOf[x.r] = String(x.id).slice(0, 64); } });
        for (const [r, n] of Object.entries(by)) { const t = mtour(r); if (t.member && !t.ok) continue; const ev = evt(r); if (ev && !ev.ok) continue; photos(id, r, n, 'ft', lastOf[r]); }
      }
      if (c === 'gal' && u && id === u.id && member(id)) {
        const old = new Set(((pd && Array.isArray(pd.items)) ? pd.items : []).map(x => x && x.u));
        (Array.isArray(data.items) ? data.items : []).forEach(x => { if (x && typeof x.r === 'string' && !old.has(x.u) && Math.abs(Date.now() - (+x.t || 0)) < 3600e3) { const t = mtour(x.r); if (t.member && !t.ok) return; photos(id, x.r, 1, 'ig'); } });
      }
    } catch (e) { log.warn('[push] olay hatası', e && e.message); }
  }
  // grup turu açıldı
  function groupCreated(uid, g) {
    if (!g || seen('gr|' + g.id) || !quota(uid, 'grup')) return; const when = new Date(g.start).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'long', weekday: 'long', hour: '2-digit', minute: '2-digit' });
    once('gr|' + g.id, { cat: 'tur', title: '👥 Grup turu', body: `${nameOf(uid)} grup turu açtı: ${g.name} · ${when}`, url: '/#git/grup/' + encodeURIComponent(g.id), tag: 'gr-' + g.id }, uid);
  }
  // grup turuna katılım: yalnız turu açana (kendi katılımı hariç); bir kez, katılan başına günde en çok 3
  function groupJoined(uid, g) {
    if (!g || !g.by || g.by === uid) return; const k = 'grk|' + g.id + '|' + uid;
    if (seen(k) || !quota(uid, 'katil')) return;
    once(k, { cat: 'tur', title: '👥 Grup turuna katılım', body: `${nameOf(uid)} grup turuna katıldı: ${String(g.name || '').slice(0, 60)}`, url: '/#git/grup/' + encodeURIComponent(g.id), tag: 'grk-' + g.id, to: g.by }, uid);
  }
  // grup turuna eklenme: yalnız eklenen üyeye, bir kez
  function groupAdded(by, g, uid) {
    if (!g || !uid || uid === by) return; const k = 'gre|' + g.id + '|' + uid;
    if (seen(k)) return;
    once(k, { cat: 'tur', title: '👥 Grup turuna eklendin', body: `${nameOf(by)} seni grup turuna ekledi: ${String(g.name || '').slice(0, 60)}`, url: '/#git/grup/' + encodeURIComponent(g.id), tag: 'gre-' + g.id, to: uid }, by);
  }
  // üye turu: Türkiye denetimini site yapar (pxDis); sunucu turun gerçekten yeni eklendiğini doğrular
  function memberTour(uid, t) {
    const d = S.data.ppx && S.data.ppx[uid] && S.data.ppx[uid].data; const it = d && Array.isArray(d.items) && d.items.find(x => x && +x.t === +t);
    if (!it || typeof it.ad !== 'string' || !member(uid)) return false;
    const age = Date.now() - +it.t; if (!(age >= -60000 && age < 3600e3)) return false;
    if (seen('px|' + uid + '|' + it.t)) return true;
    // Türkiye denetimi sitede (pxDis); sunucu da tr.json sınırına bakar: onaysız yurt dışı ya da bağlantısı okunamayan tur hiç duyurulmaz
    if (!pxOkd(uid, it.t) && TRB.disOrUnknown(S, it.u)) return false;
    if (!quota(uid, 'tur')) return false;
    once('px|' + uid + '|' + it.t, { cat: 'tur', title: '🗺️ Yeni tur', body: `${nameOf(uid)} yeni tur ekledi: ${it.ad.slice(0, 60)}${+it.k ? ' · ' + Math.round(+it.k) + ' km' : ''}`, url: '/#git/tur/' + encodeURIComponent(uid) + '/' + it.t, tag: 'px-' + uid + '-' + it.t }, uid);
    return true;
  }

  // ---------- üye uçları ----------
  const cleanPr = b => { const o = {}; CATS.forEach(k => { o[k] = b && b[k] === 0 || (b && b[k] === false) ? 0 : 1; }); return o; };
  function api(u, p, b) {
    const me = S.push[u.id] || (S.push[u.id] = { subs: [], pr: cleanPr({}) });
    if (p === 'durum') return { code: 200, key: V.pub, pr: cleanPr(me.pr), n: me.subs.length, cats: CATS };
    if (p === 'abone') {
      const s = b && b.sub; if (!s || typeof s.endpoint !== 'string' || s.endpoint.length > 800 || !okSub(s)) return { code: 400, error: 'Bu tarayıcının bildirim aboneliği kabul edilmedi.' };
      const eski = b && typeof b.eski === 'string' ? b.eski : ''; if (eski && eski !== s.endpoint) me.subs = me.subs.filter(x => x.endpoint !== eski);
      me.subs = [{ endpoint: s.endpoint, keys: { p256dh: String(s.keys.p256dh), auth: String(s.keys.auth) }, t: Date.now() }, ...me.subs.filter(x => x.endpoint !== s.endpoint)].slice(0, 6);
      // aynı cihaz başka üyeyle kayıtlıysa oradan kaldırılır (ortak telefon / hesap değişimi)
      for (const [k, x] of Object.entries(S.push)) if (k !== u.id && x && Array.isArray(x.subs)) x.subs = x.subs.filter(y => y.endpoint !== s.endpoint);
      if (b.pr) me.pr = cleanPr(b.pr); save(); return { code: 200, ok: true, n: me.subs.length, pr: me.pr };
    }
    if (p === 'sil') { const e = b && String(b.endpoint || ''); me.subs = e ? me.subs.filter(x => x.endpoint !== e) : []; save(); return { code: 200, ok: true, n: me.subs.length }; }
    if (p === 'tercih') { me.pr = cleanPr(b && b.pr); save(); return { code: 200, ok: true, pr: me.pr }; }
    if (p === 'dene') { const e = b && String(b.endpoint || ''); const L = me.subs.filter(x => !e || x.endpoint === e); if (!L.length) return { code: 404, error: 'Bu cihaz kayıtlı değil.' }; L.forEach(s => enq([u.id, s, { title: 'Adventure İzmir', body: 'Deneme bildirimi: telefon bildirimleri çalışıyor 🏍️', url: '/#anasayfa', tag: 'dene' }])); pump(); return { code: 200, ok: true }; }
    if (p === 'olay') { if (b && b.tip === 'tur') return { code: 200, ok: memberTour(u.id, b.t) }; return { code: 400, error: 'bilinmeyen olay' }; }
    return { code: 404, error: 'bulunamadı' };
  }

  // açılış ve dönemsel denetimler
  setTimeout(() => { try { checkSite(); checkLive(); checkBul(); } catch (e) { log.warn('[push]', e.message); } }, +process.env.PUSH_START_MS || 20000).unref();
  setInterval(() => { try { checkLive(); flushQuiet(); checkBul(); const t = Date.now(); let ch = false; for (const [k, v] of Object.entries(S.pushSeen)) if (t - v > 40 * 864e5 && !/^(rt|pz)\|/.test(k)) { delete S.pushSeen[k]; ch = true; } if (ch) save(); } catch (e) { log.warn('[push]', e.message); } }, 5 * 60000).unref();

  function dropAll(uid) { if (S.push[uid]) { S.push[uid].subs = []; save(); } }
  return { api, afterWrite, dropAll, groupCreated, groupJoined, groupAdded, broadcast, checkSite, checkLive, checkBul, flushQuiet, publicKey: V.pub, _site: () => SITE, _yer: r => (readSite(), yer(r)) };
}

module.exports = { createPush, encrypt, CATS, nbIn, nbIzKgm, nbWxDays, BUL_ATLA, bulGun };
