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
  let timer = null;
  function flush() {
    timer = null;
    try {
      fs.mkdirSync(dir, { recursive: true });
      const tmp = file + '.tmp-' + process.pid;
      fs.writeFileSync(tmp, JSON.stringify(S));
      try { fs.copyFileSync(file, file + '.bak'); } catch (e) { /* ilk yazım */ }
      fs.renameSync(tmp, file);
    } catch (e) { console.error('[üyelik] kaydedilemedi', e); }
  }
  return {
    get S() { return S; },
    save() { if (!timer) timer = setTimeout(flush, 300); },
    flushNow() { if (timer) { clearTimeout(timer); flush(); } }
  };
}

module.exports = { createStore };
