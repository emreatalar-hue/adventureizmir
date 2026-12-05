// Canlı veri güncelleyici: updater/live-update.js betiğini (sitedeki tarayıcı betiğinin aynısı)
// Node içinde çalıştırır ve sonucu doğrulayıp DATA_DIR/live.json (pazartesileri osm.json) olarak yazar.
// Elle çalıştırma:  node updater/run.js            (hava + KGM)
//                   node updater/run.js --osm      (OSM'yi de zorla)
'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const vm = require('node:vm');

const KGM = 'https://yol.kgm.gov.tr';
const UA = 'Mozilla/5.0 (compatible; AdventureIzmirBot/1.0; +https://www.instagram.com/adventure.izmir/)';

function makeFetch() {
  return (url, opt = {}) => {
    let u = String(url);
    const headers = { 'User-Agent': UA, ...(opt.headers || {}) };
    if (u.startsWith('/')) { u = KGM + u; headers.Referer = KGM + '/KapaliYollar/'; headers.Accept = 'application/json, text/plain, */*'; }
    return fetch(u, { ...opt, headers, signal: opt.signal || AbortSignal.timeout(300000) });
  };
}

// KGM ulaşılamazsa hava verisi yine yayınlansın: KGM satırını hataya dayanıklı hâle getir.
function patchSource(src) {
  const a = "const kj=await fetch('/KapaliYollar/api/workings/search').then(r=>r.json());";
  const b = "const kgm=kj.data.map(";
  const c = "window.__LIVE={v:2,d0,wt:stamp,kt:stamp,";
  if (!src.includes(a) || !src.includes(b) || !src.includes(c)) return src; // biçim değiştiyse olduğu gibi çalıştır
  return src
    .replace(a, "let kj=null;try{kj=await fetch('/KapaliYollar/api/workings/search').then(r=>r.json())}catch(e){}const KOK=!!(kj&&Array.isArray(kj.data));if(!KOK)kj={data:[]};")
    .replace(c, "window.__LIVE={v:2,d0,wt:stamp,kt:KOK?stamp:((window.__PREV&&window.__PREV.kt)||stamp),kgmOk:KOK,")
    .replace("const now=new Date();", "if(!KOK&&window.__PREV&&Array.isArray(window.__PREV.kgm))kgm.push(...window.__PREV.kgm);const now=new Date();");
}

function validLive(L, prev) {
  if (!L || typeof L !== 'object') return 'boş sonuç';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(L.d0 || '')) return 'tarih yok';
  const n = prev && Array.isArray(prev.tw) ? prev.tw.length : 162;
  if (!Array.isArray(L.tw) || L.tw.length !== n) return `tw ${L.tw && L.tw.length} (beklenen ${n})`;
  const nr = prev && prev.rwx ? Object.keys(prev.rwx).length : 0;
  if (!L.rwx || Object.keys(L.rwx).length < Math.max(1, nr)) return 'rota havası eksik';
  if (!L.dwx || !L.rh) return 'tur noktası havası eksik';
  return null;
}

async function writeAtomic(file, text) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  await fsp.writeFile(tmp, text);
  await fsp.rename(tmp, file);
}

async function readJSON(...files) {
  for (const f of files) { try { return JSON.parse(await fsp.readFile(f, 'utf8')); } catch (e) { /* sıradaki */ } }
  return null;
}

async function waitFlag(win, key, ms) {
  const t0 = Date.now();
  while (!win[key]) { if (Date.now() - t0 > ms) throw new Error(key + ' zaman aşımı'); await new Promise(r => setTimeout(r, 200)); }
}

async function run({ dataDir, publicDir, forceOsm = false, log = console.log, fetchImpl, fast = false } = {}) {
  dataDir = dataDir || process.env.DATA_DIR || path.join(__dirname, '..', 'var');
  publicDir = publicDir || path.join(__dirname, '..', 'public');
  const src = patchSource(fs.readFileSync(path.join(__dirname, 'live-update.js'), 'utf8'));
  const prev = await readJSON(path.join(dataDir, 'live.json'), path.join(publicDir, 'data', 'live.json'));
  const win = { __FORCE_OSM: !!forceOsm, __PREV: prev };
  const st = fast ? (f, ms) => setTimeout(f, Math.min(ms, 2)) : setTimeout; // fast: yalnızca testler için
  const ctx = vm.createContext({ window: win, fetch: fetchImpl || makeFetch(), setTimeout: st, clearTimeout, AbortController, URL, URLSearchParams, encodeURIComponent, console });
  vm.runInContext(src, ctx, { filename: 'live-update.js' });

  const status = { t: new Date().toISOString() };
  try { await waitFlag(win, '__LIVEdone', 20 * 60000); } catch (e) { win.__LIVEerr = win.__LIVEerr || 'zaman aşımı'; }
  if (win.__LIVEerr) { status.live = 'hata: ' + win.__LIVEerr; }
  else {
    const bad = validLive(win.__LIVE, prev);
    if (bad) status.live = 'geçersiz: ' + bad;
    else {
      delete win.__LIVE.kgmOk;
      await writeAtomic(path.join(dataDir, 'live.json'), JSON.stringify(win.__LIVE));
      status.live = `tamam ${win.__LIVE.d0} · KGM ${win.__LIVE.kgm.length} kayıt`;
    }
  }
  log('live:', status.live);

  try {
    await waitFlag(win, '__OSMdone', 15 * 60000);
    if (win.__OSMerr === 'skip') status.osm = 'bugün değil';
    else if (win.__OSMerr) status.osm = 'hata: ' + win.__OSMerr;
    else {
      const o = JSON.parse(win.__OSMJ);
      if (!Array.isArray(o.fuel) || o.fuel.length < 5000) status.osm = 'geçersiz';
      else { await writeAtomic(path.join(dataDir, 'osm.json'), win.__OSMJ); status.osm = `tamam ${o.fuel.length} istasyon`; }
    }
  } catch (e) { status.osm = 'hata: ' + (e && e.message || e); }
  finally { log('osm:', status.osm); await writeAtomic(path.join(dataDir, 'status.json'), JSON.stringify(status)).catch(() => {}); }
  return status;
}

module.exports = { run, patchSource, validLive };

if (require.main === module) {
  run({ forceOsm: process.argv.includes('--osm') }).then(s => { process.exitCode = /^tamam/.test(s.live) ? 0 : 1; }).catch(e => { console.error(e); process.exitCode = 1; });
}
