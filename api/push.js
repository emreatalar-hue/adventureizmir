// Telefona anlık bildirim (Web Push). Bağımlılık yok: şifreleme (RFC 8291, aes128gcm) ve VAPID (RFC 8292)
// Node'un yerleşik crypto modülüyle yapılır. Yalnız onaylı üyelere gönderilir; her üye hangi türleri
// alacağını seçer (uye, tur, foto, kgm, hava, bul, geri). Gece 22:30–07:00 arası bildirimler sabaha bekletilir.
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { createTr } = require('./trsinir');

const CATS = ['uye', 'tur', 'foto', 'kgm', 'hava', 'bul', 'geri'];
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
// ---------- geri çağırma eşleştirmesi (index.html'deki hbEsles / hbBikeList ile birebir aynı; test ikisini karşılaştırır) ----------
function hbEsles(H,u){if(!Array.isArray(H)||!u||typeof u!=='object')return [];
 /* Türkçe ek kesme işaretiyle atılır (NC750X'im, nc750x’in → nc750x); ardından küçük harf, aksansız, yalnız harf/rakam */
 const AP=/([0-9A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû])['’‘´ʼ`][A-Za-zÇĞİÖŞÜçğıöşüÂÎÛâîû]*/g;
 const N=s=>String(s||'').toLocaleLowerCase('tr').replace(AP,'$1').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').replace(/[^a-z0-9]+/g,' ').trim();
 /* SEP: motorları her zaman ayıran bağlaçlar; SW: yok sayılan sözcükler; HEP: yılı bütün motorlara uygulayan sözcükler; EK: yalnız bu model ekleri "başka sürüm olabilir" sayılır; DON: donanım sözcükleri (DCT, ABS) atlanır */
 const SEP=new Set(['ve','ile','veya','yada','ya','hem']),HEP=new Set(['ikisi','ikiside','hepsi','hepside','her']),SW=new Set(['de','da','ki','mi','mu','bir','iki','var','benim','motorum','motorumun','model','modeli','yil','yili','yilli','olan','eskiden','simdi','vardi','onceden','artik',...HEP]),
  EK=new Set(['r','s','rr','sp','gt','gtl','xd','se','st','rs','x','l','c','n','f','v','ra','rx','sx','tr','gs','xr','cx','cs','lc','xt','xe','dx']),DON=new Set(['dct','abs','cbs','tcs']),YR=/^(199\d|20[0-4]\d)$/;
 /* 0 yok, 1 tam sözcük, 2 ardından model eki var (başka bir model olabilir) */
 const has=(t,k)=>{const ks=N(k).replace(/ /g,'');if(!ks||!t)return 0;const tk=t.split(' ');let r=0;for(let i=0;i<tk.length;i++){let j=i,c='';while(j<tk.length&&c.length<ks.length)c+=tk[j++];if(c===ks){while(DON.has(tk[j]||''))j++;if(!EK.has(tk[j]||''))return 1;r=2}}return r};
 const MK=[['honda'],['yamaha'],['kawasaki'],['suzuki'],['bmw','bmw motorrad'],['ktm'],['ducati'],['triumph'],['harley davidson','harley','h d'],['indian'],['cfmoto','cf moto'],['aprilia'],['moto guzzi','guzzi'],['mv agusta'],['benelli'],['royal enfield','enfield'],['husqvarna'],['gasgas','gas gas'],['voge'],['kymco'],['sym'],['qj motor','qjmotor'],['zontes'],['bajaj'],['tvs'],['hero'],['mondial'],['rks'],['kuba'],['piaggio'],['vespa'],['peugeot'],['hyosung'],['can am','canam'],['polaris'],['bimota'],['beta'],['sherco'],['fantic'],['arora'],['yuki'],['brixton'],['keeway'],['daelim'],['lifan'],['loncin'],['zongshen'],['norton'],['cagiva'],['gilera'],['derbi'],['rieju'],['kanuni'],['super soco'],['moto morini','morini'],['swm'],['ural'],['jawa'],['kove'],['benda'],['colove'],['mash'],['husaberg']];
 const ES=it=>it&&Array.isArray(it.eslesme)?it.eslesme.filter(e=>e&&typeof e==='object'):[],cn=s=>{const t=N(s);for(const a of MK)if(a.some(k=>has(t,k)))return a[0];return t};
 const mf=N(u.marka),M0=mf?cn(mf):'',BR=[...MK,...H.flatMap(it=>ES(it).map(e=>[N(e.marka)]))],yu=parseInt(u.yil,10),YU=yu>=1950&&yu<=2100;
 const KEYS=H.flatMap(it=>ES(it).flatMap(e=>Array.isArray(e.model)?e.model:[])),VOC=new Set([...KEYS,...H.flatMap(it=>ES(it).flatMap(e=>Array.isArray(e.haric)?e.haric:[]))].flatMap(k=>N(k).split(' '))),own=t=>{const B=new Set();for(const a of BR)if(a[0]&&a.some(k=>has(t,k)))B.add(cn(a[0]));return B};
 /* birden çok motor: "ve/ile/veya/ya da" her zaman ayırır; "," "/" "+" ";" ile ayrılan parça yalnız sürüm eki gibiyse soldakine katılır ("Panigale V4 / R", "MT-09, Y-AMT", "Road Glide/3"):
    kendi markası, bir haber anahtarı, harf+rakamlı ham sözcük (MT-07), yıl olmayan 2–4 basamaklı sayı (390, 1250) ya da haber verisinde (anahtar/haric) geçmeyen bir sözcük (Monster) varsa kendi motorudur;
    yalnız yıl/dolgu sözcüğünden oluşan parça da soldakine katılır ("NC750X, 2024 model", "NC750X 2023 ve 2025") */
 const sub=[];String(u.model||'').split(/[,;\/|&\n]|\s\+/).forEach((p,pi)=>{let c={w:[],r:[],f:pi>0,o:false};for(const rw of p.split(/\s+/)){const w=N(rw).split(' ').filter(Boolean);if(!w.length)continue;if(w.length===1&&SEP.has(w[0])){sub.push(c);c={w:[],r:[],f:false,o:false}}else{if(/[A-Za-zÇĞİÖŞÜçğıöşü]/.test(rw)&&/\d/.test(rw))c.o=true;c.w.push(...w);c.r.push(rw)}}sub.push(c)});
 const sg=[];let cr=null;for(const s of sub){if(!s.w.length)continue;const t=s.w.join(' '),triv=s.w.every(w=>SW.has(w)||YR.test(w)),weak=s.f&&!s.o&&!own(t).size&&!KEYS.some(k=>has(t,k))&&!s.w.some(w=>(/^\d{2,4}$/.test(w)&&!YR.test(w))||!(VOC.has(w)||EK.has(w)||DON.has(w)||SW.has(w)||YR.test(w)));
  if((triv||weak)&&sg.length){const L=sg[sg.length-1];L.w.push(...s.w);L.r.push(...s.r)}else if(triv){cr=cr?{w:[...cr.w,...s.w],r:[...cr.r,...s.r]}:{w:[...s.w],r:[...s.r]}}else{sg.push(cr?{w:[...cr.w,...s.w],r:[...cr.r,...s.r]}:{w:[...s.w],r:[...s.r]});cr=null}}
 if(!sg.length)sg.push(cr||{w:[],r:[]});
 /* "ikisi de 2025", "hepsi 2024": yıl, yılı yazılmamış bütün motorlara uygulanır */
 const yrs=s=>s.w.filter(w=>YR.test(w)).map(Number),G=sg.filter(s=>s.w.some(w=>HEP.has(w))).flatMap(yrs);
 /* marka tahmininde yalnız ayırt edici kodlar: rakam içeren, boşluksuz en az 4 karakter */
 const ayirt=k=>{const s=N(k).replace(/ /g,'');return /\d/.test(s)&&s.length>=4};
 const hit=(e,tx,tah)=>{if((Array.isArray(e.haric)?e.haric:[]).some(k=>has(tx,k)))return 0;let r=0;for(const k of (Array.isArray(e.model)?e.model:[])){if(tah&&!ayirt(k))continue;const h=has(tx,k);if(h===1)return 1;if(h)r=2}return r};
 /* bir haberin birden çok kaydı ya da yazıda birden çok motor varsa en kesin sonuç alınır: kesin > yilYok > ek */
 const RK={kesin:3,yilYok:2,ek:1};
 /* gösterim: yalnız eşleşen parça, markası yazıda yoksa haberdeki marka başta (dolgu sözcükleri ve kesme işaretli ek atılır) */
 const ad=(s,ob,e,gy)=>{let p=s.r.map(x=>x.replace(AP,'$1').replace(/[()[\]"]/g,'')).filter(x=>{const w=N(x).split(' ').filter(Boolean);return w.length&&!w.every(v=>SW.has(v)||SEP.has(v))}).join(' ');if(!ob)p=String(e.marka||'')+' '+p;if(YU&&!yrs(s).includes(yu))p+=' ('+yu+')';else if(gy)p+=' ('+[...new Set(gy)].join(', ')+')';return p.replace(/\s+/g,' ').trim().slice(0,60)};
 let LB=null;
 const one=s=>{const tx=s.w.join(' '),OB=own(tx),B=new Set(OB);if(M0)B.add(M0);let tah=false;
  /* marka sırası: yazıdaki marka ve Hesabım'daki marka; yoksa ayırt edici kodla tahmin (tek marka çıkarsa); o da yoksa soldaki en yakın markalı parçanın markası */
  if(OB.size)LB=new Set(OB);
  if(!B.size){const C=new Set();H.forEach(it=>ES(it).forEach(e=>{if(hit(e,tx,true)===1)C.add(cn(e.marka))}));if(C.size===1){tah=true;C.forEach(x=>B.add(x))}else if(LB)LB.forEach(x=>B.add(x))}
  if(!B.size)return null;let ys=YU?[yu]:yrs(s),gy=false;if(!ys.length&&G.length){ys=G;gy=true}
  return H.map(it=>{let best=null;for(const e of ES(it)){if(!B.has(cn(e.marka)))continue;const h=hit(e,tx,tah);if(!h)continue;const Y=Array.isArray(e.yil)?e.yil:null;if(ys.length&&Y&&!ys.some(y=>y>=Y[0]&&y<=Y[1]))continue;
   const neden=h===2||e.ek===true?'ek':(Y&&!ys.length)?'yilYok':'kesin';if(!best||RK[neden]>RK[best.neden])best={it,kesin:neden==='kesin',neden,p:ad(s,OB.size>0,e,gy?G:null)}}return best})};
 const R=sg.map(one).filter(Boolean);
 return H.map((it,i)=>{let b=null;for(const r of R){const x=r[i];if(x&&(!b||RK[x.neden]>RK[b.neden]))b=x}return b}).filter(Boolean)}
function hbBikeList(u,rb){const a=[],S=(v,n)=>{const s=String(v||'').trim();if(s.length<=n)return s;const c=s.slice(0,n+1),i=c.lastIndexOf(' ');return (i>0?c.slice(0,i):s.slice(0,n)).trim()};/* uzun yazı sözcük sınırında kesilir */if(u&&typeof u==='object'){if(u.marka||u.model)a.push({marka:S(u.marka,30),model:S(u.model,40),yil:S(u.yil,4)});(Array.isArray(u.diger)?u.diger:[]).slice(0,4).forEach(b=>{if(b&&(b.marka||b.model))a.push({marka:S(b.marka,30),model:S(b.model,40),yil:S(b.yil,4)})})}
 if(!a.length&&typeof rb==='string'&&rb.trim())a.push({marka:'',model:S(rb,80),yil:'',reg:1});return a}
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
  const quiet = t => { if (process.env.PUSH_QUIET === 'off') return false; const hm = istHM(t); return hm >= '22:30' || hm < '07:00'; };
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
  const QUOTA = { tur: 3, grup: 3, katil: 3, foto: 5, geri: 3 };   // geri: alıcı üye başına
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

  // Geri çağırma (Emre'nin kararı, 2026-12-21; tür: geri): public/data/haber.json'daki geri çağırma haberleri, motoru eşleşen
  // onaylı üyeye (Hesabım'daki motorlar, yoksa tur kaydındaki serbest metin; eşleştirme sitedekiyle aynı: hbEsles) haber × üye başına
  // bir kez gider. Yalnız tarihi son 14 gün içindeki haberler gönderilir (ilk çalışmada eski haberler gönderilmez). Gece beklenir
  // (sabah 07:00'den sonraki ilk denetimde gider), üye başına günde en çok 3. Yalnız neden 'kesin' ya da 'yilYok' olan eşleşmeler gider ('ek' gitmez). Gönderilenler S.hbs'de ('haber|uid' → zaman; 30 gün, en çok 5000).
  if (!S.hbs || typeof S.hbs !== 'object' || Array.isArray(S.hbs)) S.hbs = {};
  const haberFile = path.join(path.dirname(indexFile), 'data', 'haber.json');
  let HBJ = { m: -1, items: [] };
  function readHaber() {
    let st; try { st = fs.statSync(haberFile); } catch (e) { HBJ = { m: -1, items: [] }; return HBJ.items; }
    if (st.mtimeMs !== HBJ.m) { try { const j = JSON.parse(fs.readFileSync(haberFile, 'utf8')); HBJ = { m: st.mtimeMs, items: j && Array.isArray(j.items) ? j.items : [] }; } catch (e) { HBJ = { m: st.mtimeMs, items: [] }; log.warn('[push] haber.json okunamadı'); } }
    return HBJ.items;
  }
  const HB_GUN = 14, HB_KEEP = 30 * 864e5, HB_MAX = 5000;
  const hbNorm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();
  const docOf = (c, uid) => { const col = S.data[c]; const d = col && Object.hasOwn(col, uid) && col[uid]; return d && d.data && typeof d.data === 'object' ? d.data : null; };
  function checkHaber(now = Date.now()) {
    let ch = false;
    for (const [k, t] of Object.entries(S.hbs)) if (!(now - t < HB_KEEP)) { delete S.hbs[k]; ch = true; }
    const ks = Object.keys(S.hbs); if (ks.length > HB_MAX) { ks.sort((a, b) => S.hbs[a] - S.hbs[b]).slice(0, ks.length - HB_MAX).forEach(k => delete S.hbs[k]); ch = true; }
    if (ch) save();
    if (quiet(now)) return 0;
    const U = ds => Date.UTC(+ds.slice(0, 4), +ds.slice(5, 7) - 1, +ds.slice(8, 10)), today = U(istDay(now));
    const fresh = readHaber().filter(it => { if (!it || it.tur !== 'geri' || typeof it.id !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(String(it.t))) return false; const d = Math.round((today - U(it.t)) / 864e5); return d >= 0 && d <= HB_GUN; });
    if (!fresh.length) return 0;
    let n = 0;
    for (const [uid, x] of Object.entries(S.push)) {
      if (!x || !Array.isArray(x.subs) || !x.subs.length || !member(uid) || (x.pr && x.pr.geri === 0)) continue;
      const rd = docOf('reg', uid), bikes = hbBikeList(docOf('uye', uid), rd && rd.bike);
      const done = new Set(); let full = false;
      for (const b of bikes) {
        for (const m of hbEsles(fresh, b)) {
          // sürümü belirsiz eşleşme (ek) telefona gitmez; zilde ve sayfada "kesin değil" olarak görünür
          const it = m.it, k = it.id + '|' + uid; if (m.neden === 'ek' || done.has(it.id) || Object.hasOwn(S.hbs, k)) continue;
          if (!quota(uid, 'geri')) { full = true; break; }
          done.add(it.id); S.hbs[k] = now; save();
          // başlıkta yalnız eşleşen motor (m.p, hbEsles), yazının tamamı değil
          const lb = [b.marka, b.model].filter(Boolean).join(' ').trim(), nm = (m.p || (hbNorm(lb).includes(hbNorm(it.marka)) ? lb : String(it.marka || '') + ' ' + lb)).trim().slice(0, 60);
          broadcast({ cat: 'geri', title: '⚠ Geri çağırma: ' + nm, body: String(it.baslik || '').slice(0, 140) + (it.surme ? ' · ⛔ Onarımdan önce sürmeyin uyarısı (ABD/Kanada)' : '') + (m.neden === 'yilYok' ? ' · Model yılın yazılı değil: motorun kapsamda olabilir, şasi numaranla yetkili servise sor.' : ''), url: '/#git/haber/' + encodeURIComponent(it.id), tag: 'hb-' + it.id, to: uid, now: 1 });
          n++;
        }
        if (full) break;
      }
    }
    return n;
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
  setTimeout(() => { try { checkSite(); checkLive(); checkBul(); checkHaber(); } catch (e) { log.warn('[push]', e.message); } }, +process.env.PUSH_START_MS || 20000).unref();
  setInterval(() => { try { checkLive(); flushQuiet(); checkBul(); checkHaber(); const t = Date.now(); let ch = false; for (const [k, v] of Object.entries(S.pushSeen)) if (t - v > 40 * 864e5 && !/^(rt|pz)\|/.test(k)) { delete S.pushSeen[k]; ch = true; } if (ch) save(); } catch (e) { log.warn('[push]', e.message); } }, 5 * 60000).unref();

  function dropAll(uid) { if (S.push[uid]) { S.push[uid].subs = []; save(); } }
  return { api, afterWrite, dropAll, groupCreated, groupJoined, groupAdded, broadcast, checkSite, checkLive, checkBul, checkHaber, flushQuiet, publicKey: V.pub, _site: () => SITE, _yer: r => (readSite(), yer(r)) };
}

module.exports = { createPush, encrypt, CATS, nbIn, nbIzKgm, nbWxDays, BUL_ATLA, bulGun, hbEsles, hbBikeList };
