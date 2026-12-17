// Instagram güncelleyici: @adventure.izmir hesabının herkese açık son paylaşımlarını alır,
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
      if (Array.isArray(edges) && edges.length) return edges.map(e => e.node).filter(Boolean);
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

async function run({ dataDir, log = console.log, max = 24 } = {}) {
  const nodes = await fetchPosts();
  const dir = path.join(dataDir, 'igl');
  await fsp.mkdir(dir, { recursive: true });
  const out = [];
  for (const n of nodes.slice(0, max)) {
    const code = String(n.shortcode || '');
    if (!/^[A-Za-z0-9_-]{5,40}$/.test(code)) continue;
    const img = n.thumbnail_src || n.display_url;
    if (!img || !/^https:\/\//.test(img)) continue;
    if (!(await download(img, path.join(dir, code + '.jpg')).catch(() => false))) continue;
    const cap = n.edge_media_to_caption && n.edge_media_to_caption.edges && n.edge_media_to_caption.edges[0] && n.edge_media_to_caption.edges[0].node.text;
    const d = trDate(+n.taken_at_timestamp || 0);
    const v = !!n.is_video;
    out.push({ u: `https://www.instagram.com/${USER}/${v ? 'reel' : 'p'}/${code}/`, i: `img/igl/${code}.jpg`, v, who: 'Adventure İzmir', usr: USER, d: d.iso, t: d.tr, c: shortCap(cap) });
  }
  if (!out.length) throw igErr('küçük resimler indirilemedi');
  const doc = { t: new Date().toISOString(), usr: USER, p: out };
  const f = path.join(dataDir, 'ig.json');
  await fsp.writeFile(f + '.tmp', JSON.stringify(doc)); await fsp.rename(f + '.tmp', f);
  // artık listede olmayan eski resimleri temizle (en fazla 200 dosya tut)
  try { const keep = new Set(out.map(x => path.basename(x.i))); const all = await fsp.readdir(dir); if (all.length > 200) for (const x of all) if (!keep.has(x)) await fsp.unlink(path.join(dir, x)).catch(() => {}); } catch (e) { /* önemsiz */ }
  log(`[instagram] ${out.length} paylaşım yazıldı`);
  return { n: out.length, enYeni: out.reduce((a, x) => (x.d > a ? x.d : a), '') || null };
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
  const d = { deneme: new Date().toISOString(), son: eski.son || null, n: +eski.n || 0, enYeni: eski.enYeni || null, hata: null, ardisik: 0 };
  try {
    const s = await run({ dataDir, log });
    Object.assign(d, { son: d.deneme, n: s.n, enYeni: s.enYeni || d.enYeni, hata: null, ardisik: 0 });
  } catch (e) {
    d.hata = kisaHata(e); d.ardisik = (+eski.ardisik || 0) + 1;
    console.error('[instagram] alınamadı:', d.hata);
  }
  try { await durumYaz(dataDir, d); } catch (e) { console.error('[instagram] durum yazılamadı'); }
  return { ok: !d.hata, ...d };
}

module.exports = { run, guncelle, durumOku, shortCap, trDate, DURUM };

if (require.main === module) {
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'var'));
  guncelle({ dataDir }).then(s => { console.log('bitti', s); if (!s.ok) process.exit(1); });
}
