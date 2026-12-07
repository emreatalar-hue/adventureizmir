// Günlük zamanlayıcı: her gün UPDATE_TIME (İstanbul saati, varsayılan 07:43) canlı veriyi yeniler.
// Sunucu açıldığında veri 20 saatten eskiyse hemen bir kez çalışır. OSM pazartesileri ya da dosya yoksa yenilenir.
'use strict';
const fsp = require('node:fs/promises');
const path = require('node:path');
const { run } = require('./run');
const firsat = require('./firsat');
const instagram = require('./instagram');

function istanbulNow() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}

function start({ dataDir, publicDir }) {
  const at = /^\d{2}:\d{2}$/.test(process.env.UPDATE_TIME || '') ? process.env.UPDATE_TIME : '07:43';
  let running = false, lastDay = null;
  const go = async (why) => {
    if (running) return; running = true;
    try {
      let osmMissing = false; try { await fsp.access(path.join(dataDir, 'osm.json')); } catch (e) { osmMissing = true; }
      console.log(`[veri] güncelleme başladı (${why})`);
      const s = await run({ dataDir, publicDir, forceOsm: osmMissing, log: (...a) => console.log('[veri]', ...a) });
      console.log('[veri] bitti', JSON.stringify(s));
    } catch (e) { console.error('[veri] hata', e); }
    finally { running = false; }
    goFirsat(why);
  };
  // Ekipman fırsatları (mağaza indirimleri): günde bir, hava güncellemesinden sonra
  let fRunning = false, fLast = 0;
  const goFirsat = async (why) => {
    if (process.env.FIRSAT === 'off' || fRunning || Date.now() - fLast < 12 * 3600e3) return; fRunning = true;
    try {
      try {
        const f = path.join(dataDir, 'firsat.json'), st = await fsp.stat(f);
        // mağaza listesi değiştiyse (eklendi/kaldırıldı) dosya eski sayılmaz, hemen yeniden taranır
        const ks = (JSON.parse(await fsp.readFile(f, 'utf8')).shops || []).map(x => x.k).join();
        if (ks === firsat.SHOPS.map(x => x.k).join() && Date.now() - st.mtimeMs < 20 * 3600e3) return;
      } catch (e) { /* yok ya da bozuk */ }
      fLast = Date.now();
      console.log(`[fırsat] tarama başladı (${why})`);
      const s = await firsat.run({ dataDir, log: (...a) => console.log(...a) });
      console.log('[fırsat] bitti', JSON.stringify(s));
    } catch (e) { console.error('[fırsat] hata', e); }
    finally { fRunning = false; }
  };
  // Instagram: hesabın son paylaşımları 6 saatte bir (INSTAGRAM=off ile kapatılır)
  let iRunning = false;
  const goIg = async (why) => {
    if (process.env.INSTAGRAM === 'off' || iRunning) return; iRunning = true;
    try {
      try { const st = await fsp.stat(path.join(dataDir, 'ig.json')); if (why === 'açılış' && Date.now() - st.mtimeMs < 5 * 3600e3) return; } catch (e) { /* yok */ }
      await instagram.run({ dataDir, log: (...a) => console.log(...a) });
    } catch (e) { console.error('[instagram] alınamadı:', e.message); }
    finally { iRunning = false; }
  };
  setTimeout(() => goIg('açılış'), 60000).unref();
  setInterval(() => goIg('6 saatlik'), 6 * 3600e3).unref();
  // açılışta: veri eski mi?
  (async () => {
    try { const st = await fsp.stat(path.join(dataDir, 'live.json')); if (Date.now() - st.mtimeMs < 20 * 3600e3) return goFirsat('açılış'); } catch (e) { /* yok */ }
    go('açılış');
  })();
  setInterval(() => { const n = istanbulNow(); if (n.hm === at && lastDay !== n.day) { lastDay = n.day; go('günlük ' + at); } }, 30000).unref();
  console.log(`[veri] zamanlayıcı kuruldu: her gün ${at} (Europe/Istanbul)`);
}

module.exports = { start, istanbulNow };
