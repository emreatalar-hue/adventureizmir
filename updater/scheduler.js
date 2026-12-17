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
  // Instagram: hesabın son paylaşımları her saat (INSTAGRAM=off ile kapatılır). Üst üste hatada bekleme 1→2→4→6 saate çıkar
  // (engel büyümesin). Açılışta ig.json 50 dakikadan yeniyse ya da hata beklemesi sürüyorsa atlanır.
  // igNow: yönetici düğmesi (/api/ig/yenile) de bunu çağırır; aynı anda tek çekme olur, çalışıyorsa onun sonucu beklenir.
  let igP = null, igTimer = null;
  const igPlan = (ms) => { clearTimeout(igTimer); igTimer = setTimeout(() => igNow('saatlik'), ms); igTimer.unref(); };
  const igNow = (why) => {
    if (process.env.INSTAGRAM === 'off') return Promise.resolve({ ok: false, hata: 'Instagram güncellemesi kapalı', ardisik: 0 });
    if (igP) return igP;
    igP = (async () => {
      console.log(`[instagram] okuma (${why})`);
      const d = await instagram.guncelle({ dataDir, log: (...a) => console.log(...a) });
      igPlan(igBekleme(d.ardisik));
      return d;
    })().catch(e => { console.error('[instagram] beklenmeyen hata'); igPlan(3600e3); return { ok: false, hata: 'beklenmeyen hata', ardisik: 0 }; })
      .finally(() => { igP = null; });
    return igP;
  };
  setTimeout(async () => {
    if (process.env.INSTAGRAM === 'off') return;
    try {
      const d = await instagram.durumOku(dataDir), t = Date.parse(d.deneme || '') || 0;
      if (d.ardisik > 0 && Date.now() - t < igBekleme(d.ardisik)) return igPlan(igBekleme(d.ardisik) - (Date.now() - t));
      const st = await fsp.stat(path.join(dataDir, 'ig.json'));
      if (!d.ardisik && Date.now() - st.mtimeMs < 50 * 60e3) return igPlan(3600e3 - (Date.now() - st.mtimeMs));
    } catch (e) { /* dosya yok */ }
    igNow('açılış');
  }, 60000).unref();
  // açılışta: veri eski mi?
  (async () => {
    try { const st = await fsp.stat(path.join(dataDir, 'live.json')); if (Date.now() - st.mtimeMs < 20 * 3600e3) return goFirsat('açılış'); } catch (e) { /* yok */ }
    go('açılış');
  })();
  setInterval(() => { const n = istanbulNow(); if (n.hm === at && lastDay !== n.day) { lastDay = n.day; go('günlük ' + at); } }, 30000).unref();
  console.log(`[veri] zamanlayıcı kuruldu: her gün ${at} (Europe/Istanbul)`);
  return { igNow };
}

// Instagram denemeleri arası bekleme: hata yoksa 1 saat; üst üste 1, 2, 3, 4+ hatada 1, 2, 4, 6 saat
const igBekleme = (ardisik) => Math.min(6, 2 ** Math.max(0, (+ardisik || 0) - 1)) * 3600e3;

module.exports = { start, istanbulNow, igBekleme };
