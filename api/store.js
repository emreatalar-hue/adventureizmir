// Basit, kalıcı JSON veri deposu. Küçük bir kulüp için yeterli: tüm veri bellekte, değişiklikler
// 300 ms içinde DATA_DIR/uyelik.json dosyasına atomik olarak yazılır (önceki sürüm .bak olarak saklanır).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

// S'yi JSON.stringify(S) ile aynı metin olarak dosyaya yazar; data koleksiyonları belge belge dizgiye çevrilir
function writeJson(fd, S) {
  let buf = [], len = 0, total = 0;
  const out = () => { if (!buf.length) return; const b = Buffer.from(buf.join(''), 'utf8'); fs.writeSync(fd, b); total += b.length; buf = []; len = 0; };
  const w = s => { buf.push(s); len += s.length; if (len > 1 << 20) out(); };
  const ents = o => Object.keys(o).filter(k => o[k] !== undefined && typeof o[k] !== 'function' && typeof o[k] !== 'symbol');
  const plain = o => o && typeof o === 'object' && !Array.isArray(o) && Object.getPrototypeOf(o) === Object.prototype && typeof o.toJSON !== 'function';
  w('{'); ents(S).forEach((k, i) => {
    w((i ? ',' : '') + JSON.stringify(k) + ':');
    const v = S[k];
    if (k === 'data' && plain(v)) {
      w('{'); ents(v).forEach((c, j) => {
        const C = v[c]; w((j ? ',' : '') + JSON.stringify(c) + ':');
        if (plain(C)) { w('{'); let m = 0; ents(C).forEach(id => { const x = JSON.stringify(C[id]); if (x === undefined) return; w((m++ ? ',' : '') + JSON.stringify(id) + ':' + x); }); w('}'); }
        else w(JSON.stringify(C));
      }); w('}');
    } else w(JSON.stringify(v));
  }); w('}'); out();
  return total;
}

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
  try { size = fs.statSync(file).size; } catch (e) { /* henüz yok */ }
  // 1024 MB'lık konteyner için güvenli üst sınır: açılışta dosyanın tamamı okunur (JSON.parse), bu yüzden 100 MB
  const MAX_TOTAL = +process.env.UYELIK_MAX_MB > 0 ? +process.env.UYELIK_MAX_MB * 1048576 : 100 * 1048576;
  function flush() {
    timer = null;
    const tmp = file + '.tmp-' + process.pid;
    try {
      fs.mkdirSync(dir, { recursive: true });
      // parça parça yazılır: bütün veri tek dizgiye çevrilmez, bellekte en çok bir belge kadar yer tutar
      const fd = fs.openSync(tmp, 'w'); try { const n = writeJson(fd, S); fs.fsyncSync(fd); if (fs.fstatSync(fd).size !== n) throw new Error('dosya eksik yazıldı (disk dolu olabilir)'); size = n; } finally { fs.closeSync(fd); }
      try { fs.copyFileSync(file, file + '.bak'); } catch (e) { /* ilk yazım */ }
      fs.renameSync(tmp, file);
      // günlük yedek (son 14 gün)
      const day = new Date().toISOString().slice(0, 10), daily = path.join(dir, `uyelik-${day}.json`);
      if (!fs.existsSync(daily)) {
        fs.copyFileSync(file, daily);
        fs.readdirSync(dir).filter(f => /^uyelik-\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort().slice(0, -14).forEach(f => { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { /* */ } });
      }
      lastError = null;
    } catch (e) { lastError = String(e && e.message || e); console.error('[üyelik] kaydedilemedi', e); try { fs.unlinkSync(tmp); } catch (x) { /* yok */ } }
  }
  return {
    get S() { return S; },
    save() { if (!timer) timer = setTimeout(flush, 300); },
    flushNow() { if (timer) { clearTimeout(timer); flush(); } },
    get lastError() { return lastError; },
    tooBig() { return size > MAX_TOTAL; },
    get sizeMB() { return Math.round(size / 104857.6) / 10; }
  };
}

module.exports = { createStore, writeJson };
