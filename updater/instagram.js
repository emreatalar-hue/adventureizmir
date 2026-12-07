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

async function getJson(url, headers) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', 'X-IG-App-ID': '936619743392459', 'X-Requested-With': 'XMLHttpRequest', Referer: `https://www.instagram.com/${USER}/`, ...headers }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

async function fetchPosts() {
  const urls = [
    `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(USER)}`,
    `https://i.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(USER)}`
  ];
  let last;
  for (const u of urls) {
    try {
      const j = await getJson(u);
      const edges = j && j.data && j.data.user && j.data.user.edge_owner_to_timeline_media && j.data.user.edge_owner_to_timeline_media.edges;
      if (Array.isArray(edges)) return edges.map(e => e.node).filter(Boolean);
      last = new Error('beklenmeyen yanıt');
    } catch (e) { last = e; }
  }
  throw last || new Error('Instagram yanıt vermedi');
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
    if (!(await download(img, path.join(dir, code + '.jpg')))) continue;
    const cap = n.edge_media_to_caption && n.edge_media_to_caption.edges && n.edge_media_to_caption.edges[0] && n.edge_media_to_caption.edges[0].node.text;
    const d = trDate(+n.taken_at_timestamp || 0);
    const v = !!n.is_video;
    out.push({ u: `https://www.instagram.com/${USER}/${v ? 'reel' : 'p'}/${code}/`, i: `img/igl/${code}.jpg`, v, who: 'Adventure İzmir', usr: USER, d: d.iso, t: d.tr, c: shortCap(cap) });
  }
  if (!out.length) throw new Error('paylaşım bulunamadı');
  const doc = { t: new Date().toISOString(), usr: USER, p: out };
  const f = path.join(dataDir, 'ig.json');
  await fsp.writeFile(f + '.tmp', JSON.stringify(doc)); await fsp.rename(f + '.tmp', f);
  // artık listede olmayan eski resimleri temizle (en fazla 200 dosya tut)
  try { const keep = new Set(out.map(x => path.basename(x.i))); const all = await fsp.readdir(dir); if (all.length > 200) for (const x of all) if (!keep.has(x)) await fsp.unlink(path.join(dir, x)).catch(() => {}); } catch (e) { /* önemsiz */ }
  log(`[instagram] ${out.length} paylaşım yazıldı`);
  return { n: out.length };
}

module.exports = { run, shortCap, trDate };

if (require.main === module) {
  const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'var'));
  run({ dataDir }).then(s => console.log('bitti', s)).catch(e => { console.error('hata', e.message); process.exit(1); });
}
