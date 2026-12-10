// Basit, kalıcı JSON veri deposu. Küçük bir kulüp için yeterli: tüm veri bellekte, değişiklikler
// 300 ms içinde DATA_DIR/uyelik.json dosyasına atomik olarak yazılır (önceki sürüm .bak olarak saklanır).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

function createStore(dir) {
  const file = path.join(dir, 'uyelik.json');
  let S = { v: 1, users: {}, emails: {}, sessions: {}, codes: {}, data: {} };
  try { S = { ...S, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; }
  catch (e) {
    if (e.code !== 'ENOENT') {
      // bozuk dosya: yedekten dene, dosyayı kenara koy
      try { S = { ...S, ...JSON.parse(fs.readFileSync(file + '.bak', 'utf8')) }; console.error('[üyelik] ana dosya okunamadı, yedekten açıldı'); }
      catch (e2) { console.error('[üyelik] veri dosyası okunamadı', e); }
      try { fs.renameSync(file, file + '.bozuk-' + Date.now()); } catch (e3) { /* yok */ }
    }
  }
  let timer = null, lastError = null, size = 0;
  const MAX_TOTAL = +process.env.UYELIK_MAX_MB > 0 ? +process.env.UYELIK_MAX_MB * 1048576 : 150 * 1048576;   // 1024 MB'lık konteyner için güvenli üst sınır
  function flush() {
    timer = null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = file + '.tmp-' + process.pid;
      const text = JSON.stringify(S); size = Buffer.byteLength(text);
      const fd = fs.openSync(tmp, 'w'); try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      try { fs.copyFileSync(file, file + '.bak'); } catch (e) { /* ilk yazım */ }
      fs.renameSync(tmp, file);
      // günlük yedek (son 14 gün)
      const day = new Date().toISOString().slice(0, 10), daily = path.join(dir, `uyelik-${day}.json`);
      if (!fs.existsSync(daily)) {
        fs.copyFileSync(file, daily);
        fs.readdirSync(dir).filter(f => /^uyelik-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -14).forEach(f => { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { /* */ } });
      }
      lastError = null;
    } catch (e) { lastError = String(e && e.message || e); console.error('[üyelik] kaydedilemedi', e); }
  }
  return {
    get S() { return S; },
    save() { if (!timer) timer = setTimeout(flush, 300); },
    flushNow() { if (timer) { clearTimeout(timer); flush(); } },
    get lastError() { return lastError; },
    tooBig() { return size > MAX_TOTAL; }
  };
}

module.exports = { createStore };
