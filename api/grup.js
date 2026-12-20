// Grup turları: onaylı üyeler tur açar, katılır ve birlikte sürer.
// Canlı konumu yalnız o turun katılımcıları görür. Konumlar yalnız bellekte tutulur, tur bitince silinir.
// Bir üye 5 dakikadan uzun aynı yerde kalırsa haritada "durdu" işareti çıkar; kimseye bildirim gönderilmez.
'use strict';

const STOP_MS = 5 * 60000;      // durma eşiği
const STOP_M = 0.08;            // 80 m içinde kalırsa durmuş sayılır
const TOUR_MS = 18 * 3600e3;    // başlangıçtan 18 saat sonra tur kendiliğinden biter
// Biten tur silinmez (Emre'nin kararı, 2026-12-20): rotası ve katılanları listede kalır, km'si Yol Pasaportu'na eklenir.
// Canlı konumlar yine tur bitince silinir. Belge sınırsız büyümesin diye en eski biten turlar KEEP_MAX'ı aşınca atılır.
const KEEP_MAX = 3000;
const OLD_MS = 7 * 864e5;       // 7 günden eski biten turların çizgisi listede gönderilmez (/api/grup/{id}/rota ile alınır)
const GEO_MAX = 300, PTS_MAX = 25;
const GM_HOST = /^(www\.|maps\.)?google\.com(\.tr)?$/;
const STALE_MS = 2 * 60000;     // bu süredir konum gelmiyorsa "konum gelmiyor" sayılır
const BAD_ACC = 150;            // daha kötü doğruluktaki ölçümler durma hesabına katılmaz
// ppl (katılanlar listesi) tam verilir: PPL_MAX = MAX_PEOPLE, böylece pasaport ve kart notu bütün katılımcıları görür
const MAX_TOURS = 200, MAX_PEOPLE = 1000, PPL_MAX = MAX_PEOPLE;
const SEC_MAX = 40;             // grup turunda haritaya eklenebilecek en çok yer
const SEC_K = /^(g:[A-Za-z0-9_-]{10,200}|c:-?\d{1,3}\.\d{4},-?\d{1,3}\.\d{4})$/;   // Google yer kimliği ya da koordinat
const SEC_IC = ['📍', '🏛', '🍴', '☕', '⛰', '🌲', '🏖', '🏘', '🏞', '🏰', '💧', '🕌', '🖼'];

function kmD(a, b) { const t = Math.PI / 180, dl = (b[1] - a[1]) * t, dg = (b[0] - a[0]) * t; const x = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * t) * Math.cos(b[1] * t) * Math.sin(dg / 2) ** 2; return 12742 * Math.asin(Math.sqrt(x)); }
const num = (v, lo, hi) => { const n = +v; return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
const txt = (v, n) => String(v || '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

function createGrup({ S, save, now = () => Date.now(), crypto = require('node:crypto'), tr = null, isAdm = () => false }) {
  if (!S.grup || typeof S.grup !== 'object') S.grup = {};
  const live = new Map();   // tur id -> Map(uid -> {p, acc, t, a:{p,t}, stops:[]})

  const ended = g => !!g.end || now() > g.start + TOUR_MS;
  function sweep() {
    let ch = false;
    for (const [id, g] of Object.entries(S.grup)) {
      if (ended(g)) {
        live.delete(id);
        if (!g.end) { g.end = Math.min(now(), g.start + TOUR_MS); ch = true; }
        if (g.sec) { delete g.sec; ch = true; }   // tur bitince haritaya eklenen yerler de silinir
      }
    }
    const old = Object.values(S.grup).filter(g => g.end).sort((a, b) => a.end - b.end);
    for (let i = 0; i < old.length - KEEP_MAX; i++) { delete S.grup[old[i].id]; live.delete(old[i].id); ch = true; }
    for (const id of live.keys()) if (!S.grup[id]) live.delete(id);
    if (ch) save();
  }
  setInterval(sweep, 60000).unref();

  // Rota, tarih, km ve katılanların listesi bütün onaylı üyelere (katılmayana da) görünür (Emre'nin kararı, 2026-12-20);
  // canlı konum, katılım zamanı (jt) ve ekleyen (ek) verilmez.
  const pub = (g, uid, lite) => ({ id: g.id, name: g.name, by: g.by, start: g.start, end: g.end || null, rid: g.rid || null, km: g.km || null,
    src: g.src || (g.rid ? 'r' : null), kk: g.kk ? 1 : 0, u: g.u || null, pts: g.pts || null, rn: g.rn || null,
    geo: lite && g.geo ? null : (g.geo || null), ...(lite && g.geo ? { gx: 1 } : {}),
    // ppo: katılanlardan yönetici olanların uid'leri (Emre'nin kararı, 2026-12-20: yönetici onaylı üye listesinde olmasa da grup turu km'siyle sayılır); e-posta verilmez
    ppl: g.people.slice(0, PPL_MAX), ppo: g.people.slice(0, PPL_MAX).filter(x => { try { return !!isAdm(x); } catch (e) { return false; } }), n: g.people.length, t: g.t || null, joined: !!uid && g.people.includes(uid), ot: !!uid && (g.ot || []).includes(uid), live: !ended(g) && now() >= g.start - 3600e3,
    // haritaya eklenen yemek ve görülecek yerler: yalnız katılanlara, tur sürerken (Emre'nin isteği, 2026-12-17)
    ...(uid && g.people.includes(uid) && !ended(g) && g.rid ? { sec: (g.sec || []).map(s => ({ k: s.k, n: s.n, ic: s.ic, p: s.p, by: s.by, t: s.t })) } : {}),
    // turu açana: son katılanlar (🔔 zil için; Emre'nin kararı, 2026-12-11)
    ...(uid && uid === g.by ? { kat: g.people.filter(x => x !== uid && g.jt && g.jt[x]).map(x => ({ uid: x, t: g.jt[x] })).slice(-20) } : {}) });

  function list(uid) { sweep(); return Object.values(S.grup).sort((a, b) => a.start - b.start).map(g => pub(g, uid, !!g.end && now() - g.end > OLD_MS)); }
  // tek turun rotası (eski biten turların önizlemesi için): onaylı her üye; canlı konum yok
  function rota(uid, id) { const g = get(id); if (!g) return { code: 404, error: 'Tur bulunamadı.' }; return { code: 200, tour: pub(g, uid) }; }

  // Turu açanın eklediği rota (Emre'nin kararı, 2026-12-20): Google Haritalar bağlantısı (gm) ya da planlayıcıda kayıtlı rota (pl).
  // Türkiye dışına çıkan rota kabul edilmez; bağlantı Yol Pasaportu'yla aynı okuyucuyla (api/trsinir.js tourPts) okunur.
  const sumKm = P => { let k = 0; for (let i = 1; i < P.length; i++) k += kmD(P[i - 1], P[i]); return k; };
  const thin = (P, n) => P.length <= n ? P : Array.from({ length: n }, (_, i) => P[Math.round(i * (P.length - 1) / (n - 1))]);
  const r5 = p => [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5];
  // km (Emre'nin kararı, 2026-12-20): istemci yol km'sini (OSRM çizgisinden) gönderir; sunucu kuş uçuşu toplamıyla sınar, OSRM'e gitmez.
  // km yoksa ya da sayı değilse kuş uçuşu kullanılır (kk: yaklaşık, sayfada "≈"); varsa max(kuş, min(km, kuş×2,5)), en çok 20000.
  const kmOf = (v, P) => { const kus = sumKm(P); const k = typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
    if (k === null) return { km: Math.min(20000, Math.round(kus)) || null, kk: 1 };
    return { km: Math.min(20000, Math.round(Math.max(kus, Math.min(k, kus * 2.5)))) || null }; };
  const DIS = 'Grup turu rotası Türkiye içinde olmalı.';
  const OKU = 'Bağlantı okunamadı. Google Haritalar\'da yol tarifini açıp “Paylaş” bağlantısını yapıştır; duraklar il, ilçe, yer adı ya da koordinat olmalı.';
  function rotaOf(b) {
    const src = b.src === 'gm' || b.src === 'pl' ? b.src : '';
    if (!src) return { r: {} };
    const T = typeof tr === 'function' ? tr() : tr;
    if (!T) return { code: 503, error: 'Rota denetimi şu an yapılamıyor; biraz sonra tekrar dene.' };
    const rn = txt(b.rn, 60) || null;
    if (src === 'gm') {
      const u = typeof b.u === 'string' ? b.u.trim() : '';
      if (!u) return { code: 400, error: 'Google Haritalar bağlantısını yapıştır.' };
      if (u.length > 600) return { code: 400, error: 'Bağlantı çok uzun (en çok 600 karakter).' };
      let U; try { U = new URL(u); } catch (e) { return { code: 400, error: OKU }; }
      const h = U.hostname.toLowerCase();
      if (U.protocol !== 'https:' || U.username || U.password || U.port || /[\s"'<>]/.test(u) || !(GM_HOST.test(h) || h === 'maps.app.goo.gl'))
        return { code: 400, error: 'Yalnız Google Haritalar bağlantısı eklenebilir (https://maps.app.goo.gl/… ya da https://www.google.com/maps/…).' };
      const P = T.tourPts(S, u);
      if (!P) return { code: 400, error: OKU };
      if (P.some(p => T.inTR(p) === false)) return { code: 400, error: DIS };
      // yol tarifinde durakların ardından data= içindeki aynı durakların koordinatları gelir: ikinci yarı ilkini tekrarlıyorsa atılır
      let Q = P; const hn = P.length / 2;
      if (P.length >= 4 && Number.isInteger(hn) && P.slice(hn).every((p, i) => kmD(p, P[i]) < 5)) Q = P.slice(0, hn);
      Q = Q.filter((p, i) => !i || kmD(p, Q[i - 1]) > 0.05);
      if (Q.length < 2) return { code: 400, error: 'Bağlantıda en az iki durak olmalı (Google Haritalar yol tarifi bağlantısı).' };
      const pts = thin(Q, PTS_MAX).map(r5);
      return { r: { src, u, pts, rn, ...kmOf(b.km, pts) } };
    }
    const G = b.geo;
    if (!Array.isArray(G) || G.length < 2) return { code: 400, error: 'Planlayıcı rotasının çizgisi yok; rotayı planlayıcıda yeniden kaydet.' };
    if (G.length > GEO_MAX) return { code: 400, error: `Rota çizgisi en çok ${GEO_MAX} nokta olabilir.` };
    const geo = [];
    for (const p of G) {
      if (!Array.isArray(p) || p.length !== 2) return { code: 400, error: 'Geçersiz rota çizgisi.' };
      const x = typeof p[0] === 'number' ? num(p[0], -180, 180) : null, y = typeof p[1] === 'number' ? num(p[1], -90, 90) : null;
      if (x === null || y === null) return { code: 400, error: 'Geçersiz rota çizgisi.' };
      geo.push(r5([x, y]));
    }
    if (geo.some(p => T.inTR(p) === false)) return { code: 400, error: DIS };
    return { r: { src, geo, rn, ...kmOf(b.km, geo) } };
  }

  function create(uid, b) {
    sweep();
    const mine = Object.values(S.grup).filter(g => g.by === uid && !ended(g)).length;
    if (mine >= 5) return { code: 429, error: 'Aynı anda en fazla 5 açık turun olabilir.' };
    if (Object.values(S.grup).filter(g => !ended(g)).length >= MAX_TOURS) return { code: 429, error: 'Şu an çok fazla tur var; biraz sonra tekrar dene.' };
    const name = txt(b.name, 80); if (name.length < 3) return { code: 400, error: 'Tura bir ad ver.' };
    const start = num(b.start, now() - 6 * 3600e3, now() + 120 * 864e5); if (start === null) return { code: 400, error: 'Geçerli bir başlangıç zamanı seç.' };
    const ro = rotaOf(b); if (ro.code) return ro;
    const rid = !ro.r.src && b.rid ? txt(b.rid, 40).replace(/[^A-Za-z0-9_-]/g, '') : '';
    // km yalnız sunucunun hesapladığı rotalarda (gm/pl) saklanır; serbest sürüş ve kulüp rotası (rid) için istemcinin km'si alınmaz
    // (rid'in km'si sayfada site verisindeki rotadan okunur)
    const km = ro.r.src ? ro.r.km : null;
    const id = 'g' + crypto.randomBytes(6).toString('hex');
    const R = ro.r.src ? { src: ro.r.src, rn: ro.r.rn, ...(ro.r.kk ? { kk: 1 } : {}), ...(ro.r.u ? { u: ro.r.u, pts: ro.r.pts } : {}) } : {};
    S.grup[id] = { id, name, by: uid, start, rid: rid || null, geo: ro.r.geo || null, km: km ? Math.round(km) : null, ...R, people: [uid], jt: { [uid]: now() }, t: now() };
    save();
    return { code: 200, tour: pub(S.grup[id], uid) };
  }

  const get = id => (typeof id === 'string' && Object.hasOwn(S.grup, id)) ? S.grup[id] : null;

  function join(uid, id) {
    const g = get(id); if (!g || ended(g)) return { code: 404, error: 'Tur bulunamadı ya da bitti.' };
    let yeni = false;
    if (!g.people.includes(uid)) { if (g.people.length >= MAX_PEOPLE) return { code: 429, error: 'Tur dolu.' }; g.people.push(uid); if (!g.jt || typeof g.jt !== 'object') g.jt = {}; g.jt[uid] = now(); yeni = true; save(); }
    return { code: 200, tour: pub(g, uid), yeni };
  }
  function leave(uid, id) {
    const g = get(id); if (!g) return { code: 404, error: 'Tur bulunamadı.' };
    g.people = g.people.filter(x => x !== uid); if (g.jt) delete g.jt[uid]; g.ot = (g.ot || []).filter(x => x !== uid); const L = live.get(id); if (L) L.delete(uid);
    if (!g.people.length && !g.end) { g.end = now(); live.delete(id); }
    else if (g.by === uid) g.by = g.people[0];   // turu açan ayrılırsa yönetim kalan ilk katılımcıya geçer
    save(); return { code: 200, ok: true };
  }
  // Turu açan (ya da yönetici) onaylı üyeleri tura ekler ve çıkarır (Emre'nin isteği, 2026-12-17).
  // Eklenen üyenin konumu yalnız kendisi "Konumumu paylaş" derse görünür; üye "Ayrıl" ile çıkabilir.
  function add(uid, id, uids, admin, isMember) {
    const g = get(id); if (!g || ended(g)) return { code: 404, error: 'Tur bulunamadı ya da bitti.' };
    if (g.by !== uid && !admin) return { code: 403, error: 'Tura üyeyi yalnız turu açan ya da yönetici ekler.' };
    if (!Array.isArray(uids) || !uids.length || uids.length > 50) return { code: 400, error: 'Eklenecek üyeyi seç.' };
    const added = [];
    for (const x of uids) {
      if (typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(x) || g.people.includes(x) || added.includes(x) || !isMember(x)) continue;
      if (g.people.length >= MAX_PEOPLE) break;
      g.people.push(x); if (!g.jt || typeof g.jt !== 'object') g.jt = {}; g.jt[x] = now();
      if (!g.ek || typeof g.ek !== 'object') g.ek = {}; g.ek[x] = uid; added.push(x);
    }
    if (added.length) save();
    return { code: 200, tour: pub(g, uid), added };
  }
  function remove(uid, id, who, admin) {
    const g = get(id); if (!g || ended(g)) return { code: 404, error: 'Tur bulunamadı ya da bitti.' };
    if (g.by !== uid && !admin) return { code: 403, error: 'Turdan üyeyi yalnız turu açan ya da yönetici çıkarır.' };
    if (typeof who !== 'string' || !g.people.includes(who)) return { code: 404, error: 'Bu üye turda değil.' };
    if (who === g.by) return { code: 400, error: 'Turu açan çıkarılamaz; turu bitirebilirsin.' };
    g.people = g.people.filter(x => x !== who); if (g.jt) delete g.jt[who]; if (g.ek) delete g.ek[who]; g.ot = (g.ot || []).filter(x => x !== who);
    const L = live.get(id); if (L) L.delete(who);
    save(); return { code: 200, ok: true };
  }
  // Tur kaydını tamamen siler (Emre'nin isteği, 2026-12-17): yalnız yönetici; süren ya da biten tur listeden kalkar, konumlar silinir
  function del(uid, id, admin) {
    const g = get(id); if (!g) return { code: 404, error: 'Tur bulunamadı.' };
    if (!admin) return { code: 403, error: 'Turu yalnız yönetici silebilir.' };
    delete S.grup[id]; live.delete(id); save(); return { code: 200, ok: true };
  }
  function finish(uid, id, admin) {
    const g = get(id); if (!g) return { code: 404, error: 'Tur bulunamadı.' };
    if (g.by !== uid && !admin) return { code: 403, error: 'Turu yalnız açan üye ya da yönetici bitirebilir.' };
    if (!g.end) g.end = now(); delete g.sec; live.delete(id); save(); return { code: 200, ok: true };
  }

  // Haritaya eklenen yerler (rota üzerinden açılmış turlarda): katılan her üye ekler; yalnız ekleyen ya da turu açan çıkarır.
  // Yalnız haritada işarettir; rota, saatler ve bağlantılar değişmez.
  function secAdd(uid, id, b) {
    const g = get(id); if (!g || ended(g)) return { code: 404, error: 'Tur bulunamadı ya da bitti.' };
    if (!g.people.includes(uid)) return { code: 403, error: 'Yalnız turun katılımcıları yer ekleyebilir.' };
    if (!g.rid) return { code: 409, error: 'Bu tur bir rotaya bağlı değil.' };
    b = b && typeof b === 'object' ? b : {};
    const k = typeof b.k === 'string' && SEC_K.test(b.k) ? b.k : null; if (!k) return { code: 400, error: 'Geçersiz yer.' };
    const n = txt(b.n, 80); if (n.length < 2) return { code: 400, error: 'Yerin adı eksik.' };
    const ic = SEC_IC.includes(b.ic) ? b.ic : '📍';
    const p = Array.isArray(b.p) && b.p.length === 2 ? [num(b.p[0], 25, 45.5), num(b.p[1], 35.5, 42.5)] : [null, null];
    if (p[0] === null || p[1] === null) return { code: 400, error: 'Geçersiz konum.' };
    if (!Array.isArray(g.sec)) g.sec = [];
    if (g.sec.some(s => s.k === k)) return { code: 200, tour: pub(g, uid) };   // çift kayıt yok
    if (g.sec.length >= SEC_MAX) return { code: 429, error: `Bu turda haritaya en çok ${SEC_MAX} yer eklenebilir.` };
    g.sec.push({ k, n, ic, p: [Math.round(p[0] * 1e5) / 1e5, Math.round(p[1] * 1e5) / 1e5], by: uid, t: now() });
    save(); return { code: 200, tour: pub(g, uid) };
  }
  function secDel(uid, id, b) {
    const g = get(id); if (!g || ended(g)) return { code: 404, error: 'Tur bulunamadı ya da bitti.' };
    if (!g.people.includes(uid)) return { code: 403, error: 'Bu turun katılımcısı değilsin.' };
    const k = b && typeof b.k === 'string' ? b.k : '';
    const s = (g.sec || []).find(x => x.k === k); if (!s) return { code: 200, tour: pub(g, uid) };
    if (s.by !== uid && g.by !== uid) return { code: 403, error: 'Bu yeri yalnız ekleyen üye ya da turu açan çıkarabilir.' };
    g.sec = g.sec.filter(x => x !== s); if (!g.sec.length) delete g.sec;
    save(); return { code: 200, tour: pub(g, uid) };
  }

  function pos(uid, id, b) {
    const g = get(id); if (!g || ended(g)) return { code: 404, error: 'Tur bulunamadı ya da bitti.' };
    if (!g.people.includes(uid)) return { code: 403, error: 'Bu turun katılımcısı değilsin.' };
    if (now() < g.start - 3600e3) return { code: 409, error: 'Konum paylaşımı turdan 1 saat önce açılır.' };
    // kalp atışı: telefon yeni konum vermiyor ama sayfa açık ve sürücü yerinde → "hâlâ burada"
    if (b.hb) { const r0 = live.get(id) && live.get(id).get(uid); if (r0) { r0.t = now(); r0.g = r0.t; } return { code: 200, ok: true }; }
    const lon = num(b.lon, -180, 180), lat = num(b.lat, -90, 90), acc = num(b.acc, 0, 100000);
    if (lon === null || lat === null) return { code: 400, error: 'Geçersiz konum.' };
    let L = live.get(id); if (!L) live.set(id, L = new Map());
    const p = [Math.round(lon * 1e5) / 1e5, Math.round(lat * 1e5) / 1e5], t = now();
    let r = L.get(uid);
    if (!r) { r = { p, acc: acc || 0, t, g: t, a: { p, t }, stops: [] }; L.set(uid, r); return { code: 200, ok: true }; }
    if (t - r.t < 2500) return { code: 200, ok: true, skip: true };
    // doğruluğu kötü ölçüm (ör. tünel, kapalı alan) durma hesabını bozmasın: yalnız son konum güncellenir
    if ((acc || 0) > BAD_ACC) {
      // kaba ölçüm durma süresini uzatmaz; ama çapadan belirgin biçimde uzaksa sürücü hareket ediyor demektir
      if (kmD(r.a.p, p) > STOP_M + acc / 1000) { r.a = { p, t }; r.g = t; }
      r.p = p; r.acc = acc; r.t = t; return { code: 200, ok: true };
    }
    const far = kmD(r.a.p, p) > Math.max(STOP_M, (acc || 0) / 1000);
    if (far) {
      // önceki durma 5 dakikayı geçtiyse geçmiş durak olarak saklanır (süre son gelen konuma göre)
      if (r.g - r.a.t >= STOP_MS) { r.stops.push({ p: r.a.p, from: r.a.t, to: r.g }); if (r.stops.length > 30) r.stops.shift(); }
      r.a = { p, t };
    }
    r.p = p; r.acc = acc || 0; r.t = t; r.g = t;
    return { code: 200, ok: true };
  }

  function view(uid, id, admin) {
    const g = get(id); if (!g || ended(g)) return { code: 404, error: 'Tur bitti ya da bulunamadı.' };
    if (!g.people.includes(uid)) return { code: 403, error: 'Canlı konumları yalnız turun katılımcıları görür.' };
    const L = live.get(id) || new Map(), t = now();
    const people = g.people.map(u => {
      const r = L.get(u), jt = (g.jt && g.jt[u]) || null;
      // katılan herkes listede: konumu henüz yoksa adıyla "katıldı" (Emre'nin kararı, 2026-12-11)
      const ek = !!(g.ek && g.ek[u]);   // turu açan ekledi
      if (!r) return { uid: u, jt, katildi: true, ...(ek ? { ek: true } : {}) };
      // durma, son gelen konuma göre hesaplanır: konumu gelmeyen (ekranı kilitli) sürücü "duruyor" görünmez
      const stopNow = r.g - r.a.t >= STOP_MS ? { p: r.a.p, from: r.a.t, to: r.g } : null;
      return { uid: u, jt, p: r.p, acc: r.acc, t: r.t, stale: t - r.t > STALE_MS, stop: stopNow, stops: r.stops };
    });
    return { code: 200, tour: pub(g, uid), people, now: t };
  }

  // OwnTracks (telefon kilitliyken de çalışan uygulama): yalnız üyenin "uygulamadan paylaş" dediği ve şu an süren turlara yazılır;
  // süren tur yoksa konum hiçbir yere kaydedilmez.
  function setOt(uid, id, on) {
    const g = get(id); if (!g || ended(g)) return { code: 404, error: 'Tur bulunamadı ya da bitti.' };
    if (!g.people.includes(uid)) return { code: 403, error: 'Bu turun katılımcısı değilsin.' };
    g.ot = (g.ot || []).filter(x => x !== uid); if (on) g.ot.push(uid);
    save(); return { code: 200, tour: pub(g, uid) };
  }
  function otPos(uid, b) {
    let n = 0;
    for (const g of Object.values(S.grup)) {
      if (ended(g) || !(g.ot || []).includes(uid) || !g.people.includes(uid) || now() < g.start - 3600e3) continue;
      if (pos(uid, g.id, b).code === 200) n++;
    }
    return n;
  }
  return { list, rota, create, join, leave, add, remove, del, finish, pos, view, setOt, otPos, secAdd, secDel, live, sweep, STOP_MS };
}

module.exports = { createGrup, kmD, SEC_MAX, SEC_IC, KEEP_MAX };
