// Adventure İzmir – statik site sunucusu + günlük veri güncelleyici.
// Bağımlılık yok: yalnızca Node.js 20+ yerleşik modülleri.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');

const PORT = +process.env.PORT || 3000;
const PUBLIC = path.resolve(process.env.PUBLIC_DIR || path.join(__dirname, 'public'));
// Sunucunun ürettiği canlı veri (live.json, osm.json) buraya yazılır. Easypanel'de kalıcı disk (volume) bağlayın.
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'var'));
const LIVE_FILES = new Set(['data/live.json', 'data/osm.json', 'data/ig.json']);
// Üyelik arka ucu (UYELIK=off ile kapatılabilir; kapalıysa site üyelik bölümlerini "yakında" gösterir)
const API = process.env.UYELIK === 'off' ? null : require('./api').createApi({ dataDir: DATA_DIR, publicUrl: process.env.PUBLIC_URL || 'https://adventureizmir.com' });

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};
const COMPRESSIBLE = /\.(html|js|json|css|svg|txt|xml|webmanifest)$/;

function cacheControl(rel) {
  if (rel === 'index.html' || rel === 'sw.js' || rel === 'manifest.webmanifest' || LIVE_FILES.has(rel)) return 'no-cache';
  if (rel.startsWith('img/')) return 'public, max-age=2592000';            // 30 gün
  if (rel.startsWith('data/')) return 'public, max-age=86400';              // 1 gün
  return 'public, max-age=3600';
}

// Sıkıştırılmış içerik önbelleği (dosya yolu + değişiklik zamanı ile)
const gzCache = new Map();
async function gzipped(file, st) {
  const k = file + ':' + st.mtimeMs + ':' + st.size;
  const hit = gzCache.get(file);
  if (hit && hit.k === k) return hit.buf;
  const raw = await readMaybeInjected(file);
  const buf = zlib.brotliCompressSync ? { br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }), gz: zlib.gzipSync(raw, { level: 9 }) } : { gz: zlib.gzipSync(raw, { level: 9 }) };
  gzCache.set(file, { k, buf });
  return buf;
}

async function resolveFile(rel) {
  if (LIVE_FILES.has(rel)) {
    const live = path.join(DATA_DIR, path.basename(rel));
    try { const st = await fsp.stat(live); if (st.isFile()) return { file: live, st }; } catch (e) { /* paketlenmiş sürüme düş */ }
  }
  // Instagram güncelleyicisinin indirdiği küçük resimler (DATA_DIR/igl)
  const ig = /^img\/igl\/([A-Za-z0-9_-]{5,40}\.jpg)$/.exec(rel);
  if (ig) { const f = path.join(DATA_DIR, 'igl', ig[1]); try { const st = await fsp.stat(f); if (st.isFile()) return { file: f, st }; } catch (e) { /* yok */ } return null; }
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep) && file !== PUBLIC) return null;
  try { const st = await fsp.stat(file); if (st.isFile()) return { file, st }; } catch (e) { /* yok */ }
  return null;
}

// index.html'e üyelik istemcisini ekle (sitenin kendi betiklerinden önce çalışmalı)
async function readMaybeInjected(file) {
  const raw = await fsp.readFile(file);
  if (!API || path.basename(file) !== 'index.html' || path.dirname(file) !== PUBLIC) return raw;
  return Buffer.from(raw.toString('utf8').replace(/<head>/i, '<head>\n<script src="/api/client.js"></script>'), 'utf8');
}

const SEC = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
  // Yalnız rapor modu (engellemez; ihlaller tarayıcı konsolunda görünür). Haritalar SVG ile çizilir (döşeme yok);
  // fontlar Google Fonts; Instagram küçük resimleri sunucudan (img/igl), haber/üye görselleri başka sitelerden ve data: olarak gelebilir;
  // OSRM yalnız claude.ai kopyasında doğrudan çağrılır; telefon bildirimleri sw.js ile aynı kökenden. Satır içi betik ve olay öznitelikleri var.
  'Content-Security-Policy-Report-Only': [
    "default-src 'self'", "script-src 'self' 'unsafe-inline'", "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:", "img-src 'self' data: blob: https:", "connect-src 'self' https://router.project-osrm.org",
    "worker-src 'self'", "manifest-src 'self'", "frame-src 'none'", "form-action 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'self'"
  ].join('; ')
};

async function handle(req, res) {
  const host = String(req.headers.host || '');
  if (/^www\./i.test(host)) { const base = String(process.env.PUBLIC_URL || 'https://' + host.slice(4)).replace(/\/+$/, ''); res.writeHead(301, { Location: base + req.url }); return res.end(); }
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
  if (p === '/healthz') {
    let live = null; try { live = JSON.parse(await fsp.readFile(path.join(DATA_DIR, 'status.json'), 'utf8')); } catch (e) { /* henüz yok */ }
    // Instagram okuma durumu (updater/instagram.js yazar): yalnız kısa alanlar
    let ig = {}; try { ig = JSON.parse(await fsp.readFile(path.join(DATA_DIR, 'ig-durum.json'), 'utf8')) || {}; } catch (e) { /* henüz yok */ }
    // kaynak: 'api' (resmi API anahtarı var) ya da 'web' (eski yöntem); anahtarGun: kalan gün. Anahtarın kendisi asla yazılmaz.
    let ka = { kaynak: 'web', anahtarGun: null }; try { ka = await require('./updater/instagram').anahtarOzet(DATA_DIR); } catch (e) { /* önemsiz */ }
    const instagram = { son: ig.son || null, enYeni: ig.enYeni || null, hata: typeof ig.hata === 'string' ? ig.hata.slice(0, 80) : null, ardisik: +ig.ardisik || 0, kaynak: ka.kaynak, anahtarGun: ka.anahtarGun };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    const se = API && API.store.lastError;
    const mem = process.memoryUsage();
    return res.end(JSON.stringify({ ok: !se, guncelleme: live, instagram, bellekMB: Math.round(mem.rss / 1048576), ...(API ? { uyelikMB: API.store.sizeMB } : {}), ...(se ? { uyelikHata: true } : {}) }));   // hata ayrıntısı (dosya yolu vb.) yalnız günlükte (api/store.js)
  }
  if (p.startsWith('/api/')) { if (API) return API.handle(req, res, p); res.writeHead(404); return res.end(); }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }); return res.end(); }
  if (p.includes('\0') || p.split('/').includes('..')) { res.writeHead(400); return res.end(); }
  let rel = p.replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const f = await resolveFile(rel);
  if (!f) {
    // Bilinmeyen sayfa adresleri tek sayfalık siteye düşer (site #bağlantılarla çalışır).
    if (!path.extname(rel)) { res.writeHead(302, { Location: '/' }); return res.end(); }
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SEC }); return res.end('Bulunamadı');
  }
  const ext = path.extname(f.file).toLowerCase();
  const etag = 'W/"' + f.st.size.toString(36) + '-' + Math.floor(f.st.mtimeMs).toString(36) + '"';
  const h = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': cacheControl(rel), ETag: etag, 'Last-Modified': f.st.mtime.toUTCString(), Vary: 'Accept-Encoding', ...SEC };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, h); return res.end(); }
  const ae = String(req.headers['accept-encoding'] || '');
  if (COMPRESSIBLE.test(ext) && f.st.size > 1024 && /\b(br|gzip)\b/.test(ae)) {
    const z = await gzipped(f.file, f.st);
    const useBr = z.br && /\bbr\b/.test(ae);
    const body = useBr ? z.br : z.gz;
    res.writeHead(200, { ...h, 'Content-Encoding': useBr ? 'br' : 'gzip', 'Content-Length': body.length });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  if (API && rel === 'index.html') { const b = await readMaybeInjected(f.file); res.writeHead(200, { ...h, 'Content-Length': b.length }); return res.end(req.method === 'HEAD' ? undefined : b); }
  res.writeHead(200, { ...h, 'Content-Length': f.st.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(f.file).on('error', () => res.destroy()).pipe(res);
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(e => { console.error('istek hatası', e); if (!res.headersSent) res.writeHead(500); res.end(); });
});

if (require.main === module) {
  server.listen(PORT, () => console.log(`Adventure İzmir ${PORT} portunda yayında (public: ${PUBLIC}, veri: ${DATA_DIR})`));
  if (process.env.UPDATER !== 'off') { const sch = require('./updater/scheduler').start({ dataDir: DATA_DIR, publicDir: PUBLIC }); if (API) API.setIgNow(sch.igNow); }
  const stop = () => { if (API) { API.store.flushNow(); API.closeStreams(); } server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 3000).unref(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
  // bellek gözcüsü: 1024 MB'lık konteyner sınırına yaklaşılırsa günlüğe uyarı yazılır
  setInterval(() => { const mb = process.memoryUsage().rss / 1048576; if (mb > 850) console.warn(`[bellek] yüksek kullanım: ${Math.round(mb)} MB (sınır 1024 MB)`); }, 60000).unref();
}

module.exports = { server, handle, API };
