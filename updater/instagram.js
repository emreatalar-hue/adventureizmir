// Instagram güncelleyici: @adventure.izmir hesabının son paylaşımlarını alır (anahtar varsa resmi API,
// yoksa yedek olarak giriş yapmadan web_profile_info),
// küçük resimleri DATA_DIR/igl/ altına indirir ve DATA_DIR/ig.json dosyasını yazar.
// Site bu dosyayı (data/ig.json) okur; yeni paylaşımlar ana sayfadaki "Instagram'dan" bölümüne
// ve tarihine göre ilgili turun altına kendiliğinden eklenir.
// Instagram erişimi engellerse eski dosya olduğu gibi kalır; site gömülü listeyle çalışmaya devam eder.
// Elle çalıştırma:  DATA_DIR=./var node updater/instagram.js
'use strict';
const fsp = require('node:fs/promises');
const path = require('node:path');

const USER = process.env.IG_USER || 'adventure.izmir';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const AY = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

function trDate(sec) {
  const d = new Date(sec * 1000);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d).map(x => [x.type, x.value]));
  return { iso: `${p.year}-${p.month}-${p.day}`, tr: `${+p.day} ${AY[+p.month - 1]} ${p.year}` };
}

// Açıklamanın ilk anlamlı satırı, etiketler ve fazlalıklar atılarak kısa başlığa dönüşür
function shortCap(t) {
  const line = String(t || '').split('\n').map(x => x.replace(/#[\p{L}\p{N}_]+/gu, '').replace(/@[\w.]+/g, '').replace(/\s+/g, ' ').trim()).find(x => x.length > 2) || '';
  return line.length > 70 ? line.slice(0, 67).replace(/\s+\S*$/, '') + '…' : line;
}

// Hata türleri ayrı ve kısa yazılır (ig-durum.json, /healthz, yönetici paneli): yanıt gövdesi ya da başlık hiçbir yere yazılmaz
const igErr = (kisa) => Object.assign(new Error(kisa), { kisa });
async function getJson(url, headers) {
  let r;
  try {
    r = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': UA, Accept: 'application/json', 'X-IG-App-ID': '936619743392459', 'X-Requested-With': 'XMLHttpRequest', Referer: `https://www.instagram.com/${USER}/`, ...headers }, signal: AbortSignal.timeout(30000) });
  } catch (e) {
    throw igErr(e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'zaman aşımı' : 'bağlantı kurulamadı');
  }
  if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) throw igErr(`giriş yönlendirmesi (HTTP ${r.status})`);
  if (r.status === 401 || r.status === 403) throw igErr(`Instagram erişimi reddetti (HTTP ${r.status})`);
  if (r.status === 429) throw igErr('Instagram istek sınırı (HTTP 429)');
  if (!r.ok) throw igErr(`HTTP ${r.status}`);
  let txt;
  try { txt = await r.text(); } catch (e) { throw igErr(e && e.name === 'TimeoutError' ? 'zaman aşımı' : 'yanıt okunamadı'); }
  const ct = String(r.headers.get('content-type') || '');
  if (!txt.trim()) throw igErr('boş yanıt');
  if (/text\/html/i.test(ct) || /^\s*</.test(txt)) throw igErr('Instagram giriş istedi (JSON yerine sayfa döndü)');
  try { return JSON.parse(txt); } catch (e) { throw igErr('beklenmeyen yanıt'); }
}

// ---------- Resmi API (Instagram API with Instagram Login) ----------
// Anahtar (uzun ömürlü Instagram User access token, 60 gün) önce DATA_DIR/ig-anahtar.json'dan
// ({token, alindi, bitis, yenilendi, kullanici}; izin 0600), yoksa IG_TOKEN ortam değişkeninden okunur.
// Anahtar hiçbir günlüğe, hata metnine, durum dosyasına ya da istemciye yazılmaz.
const API_VER = 'v26.0';                         // Graph API sürümü yalnız burada
const GRAPH = 'https://graph.instagram.com';
const ANAHTAR = 'ig-anahtar.json';
const FIELDS = 'id,caption,media_type,media_url,thumbnail_url,permalink,timestamp';
const GUN = 864e5;

// Metinlerden anahtarı ve access_token parametresini ayıklar (son savunma hattı)
function temizle(s, token) {
  let t = String(s == null ? '' : s).replace(/access_token=[^&\s"']*/gi, 'access_token=***');
  if (token && token.length >= 8) t = t.split(token).join('***');
  return t;
}

async function anahtarOku(dataDir) {
  try {
    const j = JSON.parse(await fsp.readFile(path.join(dataDir, ANAHTAR), 'utf8'));
    if (j && typeof j.token === 'string' && j.token.length >= 20) return { ...j, kaynak: 'dosya' };
  } catch (e) { /* yok ya da bozuk */ }
  const env = String(process.env.IG_TOKEN || '').trim();
  return env.length >= 20 ? { token: env, alindi: null, bitis: null, yenilendi: null, kaynak: 'ortam' } : null;
}
async function anahtarYaz(dataDir, rec) {
  const f = path.join(dataDir, ANAHTAR);
  await fsp.mkdir(dataDir, { recursive: true });
  const { kaynak, ...doc } = rec;
  await fsp.writeFile(f + '.tmp', JSON.stringify(doc), { mode: 0o600 });
  await fsp.chmod(f + '.tmp', 0o600); await fsp.rename(f + '.tmp', f);
}
async function anahtarSil(dataDir) { await fsp.unlink(path.join(dataDir, ANAHTAR)).catch(() => {}); }

// Graph API isteği: hata kodları kısa ve güvenli metne çevrilir; API'nin kendi hata metni yazılmaz
async function apiGet(url) {
  let r;
  try { r = await fetch(url, { redirect: 'error', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) }); }
  catch (e) { throw igErr(e && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'zaman aşımı' : 'bağlantı kurulamadı'); }
  let j = null;
  try { j = JSON.parse(await r.text()); } catch (e) { if (r.ok) throw igErr('beklenmeyen yanıt'); }
  const er = j && j.error;
  if (er || !r.ok) {
    const code = er ? +er.code || 0 : 0;
    const sinir = [4, 17, 32, 613].includes(code);
    if (code === 190 || (r.status === 401 && !sinir)) throw igErr('Instagram anahtarı geçersiz ya da süresi dolmuş');
    if (sinir || r.status === 429) throw igErr('Instagram API istek sınırı');
    if (code === 10 || code === 200 || r.status === 403) throw igErr('Instagram API izin vermedi');
    throw igErr(code ? `Instagram API hatası (kod ${code})` : `Instagram API HTTP ${r.status}`);
  }
  if (!j || typeof j !== 'object') throw igErr('beklenmeyen yanıt');
  return j;
}
const qs = o => Object.entries(o).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
async function apiMe(token) {
  const j = await apiGet(`${GRAPH}/${API_VER}/me?${qs({ fields: 'user_id,username', access_token: token })}`);
  return { username: typeof j.username === 'string' ? j.username : '', user_id: j.user_id ? String(j.user_id) : '' };
}
async function apiRefresh(token) {
  const j = await apiGet(`${GRAPH}/refresh_access_token?${qs({ grant_type: 'ig_refresh_token', access_token: token })}`);
  if (typeof j.access_token !== 'string' || j.access_token.length < 20) throw igErr('anahtar yenilenemedi');
  return { token: j.access_token, sure: (+j.expires_in || 60 * 86400) * 1000 };
}
// Paylaşımlar ortak biçime çevrilir: { code, img, ts, cap, v }
async function apiPosts(token, max = 24) {
  let url = `${GRAPH}/${API_VER}/me/media?${qs({ fields: FIELDS, limit: max, access_token: token })}`;
  const out = [];
  for (let sayfa = 0; sayfa < 3 && url && out.length < max; sayfa++) {
    const j = await apiGet(url);
    if (!Array.isArray(j.data)) throw igErr('beklenmeyen yanıt');
    for (const m of j.data) {
      if (!m || typeof m !== 'object') continue;
      const code = (/instagram\.com\/(?:[\w.]+\/)?(?:p|reel|reels|tv)\/([A-Za-z0-9_-]{5,40})/.exec(String(m.permalink || '')) || [])[1];
      const v = m.media_type === 'VIDEO';
      const img = v ? m.thumbnail_url : (m.media_url || m.thumbnail_url);
      out.push({ code, img, ts: Math.floor((Date.parse(m.timestamp || '') || 0) / 1000), cap: m.caption, v });
    }
    // sonraki sayfa yalnız graph.instagram.com adresiyse izlenir
    const nx = j.paging && typeof j.paging.next === 'string' ? j.paging.next : '';
    url = /^https:\/\/graph\.instagram\.com\//.test(nx) ? nx : '';
  }
  if (!out.length) throw igErr('paylaşım listesi boş');
  return out;
}

// Anahtar denetimi (günde bir): 7 günden eskiyse yenilenir ve dosyaya yazılır; başarısızsa eski anahtar korunur.
async function anahtarDenetle(dataDir, { log = console.log } = {}) {
  const k = await anahtarOku(dataDir);
  if (!k) return { yenilendi: false, yok: true };
  const yas = Date.now() - (Date.parse(k.yenilendi || k.alindi || '') || 0);
  if (yas < 7 * GUN) return { yenilendi: false };
  try {
    const n = await apiRefresh(k.token);
    const t = new Date().toISOString();
    await anahtarYaz(dataDir, { token: n.token, alindi: k.alindi || t, bitis: new Date(Date.now() + n.sure).toISOString(), yenilendi: t, kullanici: k.kullanici || USER });
    log('[instagram] anahtar yenilendi');
    return { yenilendi: true };
  } catch (e) {
    const hata = kisaHata(e);
    console.error('[instagram] anahtar yenilenemedi:', hata);
    if (k.kaynak === 'dosya') { try { await anahtarYaz(dataDir, { ...k, yenileHata: new Date().toISOString() }); } catch (e2) { /* önemsiz */ } }
    return { yenilendi: false, hata };
  }
}

// İstemciye ve /healthz'e gidebilecek özet: anahtarın kendisi yok, yalnız son 4 karakter
async function anahtarOzet(dataDir) {
  const k = await anahtarOku(dataDir);
  if (!k) return { var: false, kaynak: 'web', anahtarGun: null, son4: null, kullanici: null, uyari: null };
  const b = Date.parse(k.bitis || '');
  const gun = b ? Math.max(0, Math.ceil((b - Date.now()) / GUN)) : null;
  let uyari = null;
  if (gun !== null && gun <= 0) uyari = 'anahtarın süresi doldu';
  else if (gun !== null && (gun < 10 || k.yenileHata)) uyari = `anahtar ${gun} gün sonra bitiyor${k.yenileHata ? ' (yenilenemedi)' : ''}`;
  else if (k.yenileHata) uyari = 'anahtar yenilenemedi';
  return { var: true, kaynak: 'api', yer: k.kaynak, anahtarGun: gun, son4: k.token.slice(-4), kullanici: /^[\w.]{1,30}$/.test(k.kullanici || '') ? k.kullanici : USER, uyari };
}

// Yöneticinin yapıştırdığı anahtar: önce /me ile denenir, yalnız @adventure.izmir hesabınınsa kaydedilir
async function anahtarKaydet(dataDir, token) {
  token = String(token || '').trim();
  if (!/^[A-Za-z0-9._|-]{20,1000}$/.test(token)) throw igErr('Anahtar biçimi geçersiz.');
  let me;
  try { me = await apiMe(token); } catch (e) { throw igErr('Anahtar denenemedi: ' + kisaHata(e)); }
  if (me.username.toLowerCase() !== USER.toLowerCase()) {
    const ad = /^[\w.]{1,30}$/.test(me.username) ? '@' + me.username : 'başka bir';
    throw igErr(`Bu anahtar ${ad} hesabına ait; yalnız @${USER} kabul edilir.`);
  }
  const t = new Date().toISOString();
  await anahtarYaz(dataDir, { token, alindi: t, bitis: new Date(Date.now() + 60 * GUN).toISOString(), yenilendi: null, kullanici: me.username });
  return anahtarOzet(dataDir);
}

async function fetchPosts() {
  const urls = [
    `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(USER)}`,
    `https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(USER)}`
  ];
  let first;   // ilk (www) adresin hatası bildirilir; ikinci adres yalnız yedek
  for (const u of urls) {
    try {
      const j = await getJson(u);
      const edges = j && j.data && j.data.user && j.data.user.edge_owner_to_timeline_media && j.data.user.edge_owner_to_timeline_media.edges;
      if (Array.isArray(edges) && edges.length) return edges.map(e => e.node).filter(Boolean).map(n => ({
        code: n.shortcode, img: n.thumbnail_src || n.display_url, ts: +n.taken_at_timestamp || 0, v: !!n.is_video,
        cap: n.edge_media_to_caption && n.edge_media_to_caption.edges && n.edge_media_to_caption.edges[0] && n.edge_media_to_caption.edges[0].node.text }));
      first = first || igErr(Array.isArray(edges) ? 'paylaşım listesi boş' : 'beklenmeyen yanıt');
    } catch (e) { first = first || e; }
  }
  throw first || igErr('Instagram yanıt vermedi');
}

async function download(url, file) {
  try { const st = await fsp.stat(file); if (st.size > 1000) return true; } catch (e) { /* yok */ }
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) return false;
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 1000 || buf[0] !== 0xff || buf[1] !== 0xd8) return false; // yalnız JPEG
  await fsp.writeFile(file + '.tmp', buf); await fsp.rename(file + '.tmp', file);
  return true;
}

// Okuma: anahtar varsa resmi API, yoksa eski yöntem (web_profile_info). Çıktı biçimi ikisinde de aynıdır.
async function run({ dataDir, log = console.log, max = 24 } = {}) {
  const k = await anahtarOku(dataDir);
  const kaynak = k ? 'api' : 'web';
  const nodes = k ? await apiPosts(k.token, max) : await fetchPosts();
  const dir = path.join(dataDir, 'igl');
  await fsp.mkdir(dir, { recursive: true });
  const out = [];
  for (const n of nodes.slice(0, max)) {
    const code = String(n.code || '');
    if (!/^[A-Za-z0-9_-]{5,40}$/.test(code)) continue;
    const img = n.img;
    if (!img || typeof img !== 'string' || !/^https:\/\//.test(img)) continue;
    if (!(await download(img, path.join(dir, code + '.jpg')).catch(() => false))) continue;
    const cap = n.cap;
    const d = trDate(+n.ts || 0);
    const v = !!n.v;
    out.push({ u: `https://www.instagram.com/${USER}/${v ? 'reel' : 'p'}/${code}/`, i: `img/igl/${code}.jpg`, v, who: 'Adventure İzmir', usr: USER, d: d.iso, t: d.tr, c: shortCap(cap) });
  }
  if (!out.length) throw igErr('küçük resimler indirilemedi');
  const doc = { t: new Date().toISOString(), usr: USER, p: out };
  const f = path.join(dataDir, 'ig.json');
  await fsp.writeFile(f + '.tmp', JSON.stringify(doc)); await fsp.rename(f + '.tmp', f);
  // artık listede olmayan eski resimleri temizle (en fazla 200 dosya tut)
  try { const keep = new Set(out.map(x => path.basename(x.i))); const all = await fsp.readdir(dir); if (all.length > 200) for (const x of all) if (!keep.has(x)) await fsp.unlink(path.join(dir, x)).catch(() => {}); } catch (e) { /* önemsiz */ }
  log(`[instagram] ${out.length} paylaşım yazıldı (${kaynak === 'api' ? 'resmi API' : 'eski yöntem'})`);
  return { n: out.length, kaynak, enYeni: out.reduce((a, x) => (x.d > a ? x.d : a), '') || null };
}

// Durum dosyası (DATA_DIR/ig-durum.json): her denemede yazılır. Hata metni yalnız kısa ve güvenli metinlerden biridir.
const DURUM = 'ig-durum.json';
const kisaHata = e => (e && typeof e.kisa === 'string' ? e.kisa : 'beklenmeyen hata');
async function durumOku(dataDir) {
  try { const j = JSON.parse(await fsp.readFile(path.join(dataDir, DURUM), 'utf8')); return j && typeof j === 'object' ? j : {}; } catch (e) { return {}; }
}
async function durumYaz(dataDir, d) {
  const f = path.join(dataDir, DURUM);
  await fsp.mkdir(dataDir, { recursive: true });
  await fsp.writeFile(f + '.tmp', JSON.stringify(d)); await fsp.rename(f + '.tmp', f);
}
// Bir deneme: run + durum kaydı. Hata fırlatmaz; { ok, n, enYeni, hata, ardisik } döner.
async function guncelle({ dataDir, log = console.log } = {}) {
  const eski = await durumOku(dataDir);
  const d = { deneme: new Date().toISOString(), son: eski.son || null, n: +eski.n || 0, enYeni: eski.enYeni || null, hata: null, ardisik: 0, kaynak: 'web', kDenetim: eski.kDenetim || null };
  // anahtar günde bir kez denetlenir (7 günden eskiyse yenilenir)
  if (Date.now() - (Date.parse(d.kDenetim || '') || 0) >= GUN && await anahtarOku(dataDir)) {
    await anahtarDenetle(dataDir, { log }).catch(() => {});
    d.kDenetim = d.deneme;
  }
  const k = await anahtarOku(dataDir);
  d.kaynak = k ? 'api' : 'web';
  try {
    const s = await run({ dataDir, log });
    Object.assign(d, { son: d.deneme, n: s.n, enYeni: s.enYeni || d.enYeni, hata: null, ardisik: 0, kaynak: s.kaynak });
  } catch (e) {
    d.hata = temizle(kisaHata(e), k && k.token).slice(0, 80); d.ardisik = (+eski.ardisik || 0) + 1;
    console.error('[instagram] alınamadı:', d.hata);
  }
  try { await durumYaz(dataDir, d); } catch (e) { console.error('[instagram] durum yazılamadı'); }
  return { ok: !d.hata, ...d };
}

module.exports = { run, guncelle, durumOku, shortCap, trDate, DURUM, ANAHTAR, API_VER, temizle, anahtarOku, anahtarSil, anahtarDenetle, anahtarOzet, anahtarKaydet, kisaHata };

if (require.main === module) {
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'var'));
  guncelle({ dataDir }).then(s => { console.log('bitti', s); if (!s.ok) process.exit(1); });
}
