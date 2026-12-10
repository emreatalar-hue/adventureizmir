#!/usr/bin/env node
// Dağıtım öncesi denetim: Easypanel'e göndermeden önce `npm run kontrol` ile çalıştırılır (GitHub Actions'ta da çalışır).
// 1) bütün .js dosyalarının sözdizimi, 2) Dockerfile'ın kopyaladığı dosyalar ve .dockerignore, 3) testler,
// 4) sunucunun konteyner ayarlarıyla (640 MB yığın) açılıp başlıca adresleri yanıtlaması ve bellek kullanımı.
'use strict';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { spawnSync, spawn } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
const LIMIT_MB = 1024, HEAP_MB = 640, RSS_WARN_MB = 400;
let bad = 0;
const ok = m => console.log('✓ ' + m), fail = m => { bad++; console.error('✗ ' + m); };

// 1) sözdizimi
const js = [];
(function walk(d) { for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', '.git', 'var'].includes(f.name)) continue; const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.name.endsWith('.js')) js.push(p); } })(ROOT);
const se = js.filter(f => spawnSync(process.execPath, ['--check', f]).status !== 0);
se.length ? se.forEach(f => fail('sözdizimi hatası: ' + path.relative(ROOT, f))) : ok(`${js.length} JS dosyasının sözdizimi geçerli`);

// 2) Dockerfile
const df = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8');
const ign = fs.readFileSync(path.join(ROOT, '.dockerignore'), 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
for (const m of df.matchAll(/^COPY\s+(.+)\s+\S+$/gm)) for (const src of m[1].split(/\s+/)) {
  if (!fs.existsSync(path.join(ROOT, src))) fail('Dockerfile kopyalıyor ama yok: ' + src);
  else if (ign.includes(src)) fail('.dockerignore dışarıda bırakıyor: ' + src);
}
for (const need of ['public/index.html', 'public/sw.js', 'public/manifest.webmanifest', 'api/push.js', 'api/client.js']) if (!fs.existsSync(path.join(ROOT, need))) fail('eksik dosya: ' + need);
const heap = /--max-old-space-size=(\d+)/.exec(df);
if (!heap) fail('Dockerfile NODE_OPTIONS --max-old-space-size içermiyor');
else if (+heap[1] > LIMIT_MB * 0.7) fail(`Node yığını (${heap[1]} MB) ${LIMIT_MB} MB sınırına çok yakın`);
else ok(`Dockerfile: Node yığını ${heap[1]} MB (konteyner sınırı ${LIMIT_MB} MB)`);
const umax = /UYELIK_MAX_MB=(\d+)/.exec(df);
// açılışta veri dosyası bütünüyle okunur: yığının yaklaşık beşte biri güvenli üst sınır
if (!umax) fail('Dockerfile UYELIK_MAX_MB içermiyor'); else if (heap && +umax[1] > +heap[1] / 5) fail(`UYELIK_MAX_MB (${umax[1]}) yığına (${heap[1]} MB) göre çok büyük`);
if (/RUN\s+npm\s+(i|install|ci)\b/.test(df)) fail('Dockerfile npm install içeriyor; proje bağımlılıksız olmalı');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
if (pkg.dependencies && Object.keys(pkg.dependencies).length) fail('package.json bağımlılık içeriyor: ' + Object.keys(pkg.dependencies).join(', '));
if (!bad) ok('Dockerfile, .dockerignore ve package.json uygun');

// 3) testler
if (!process.argv.includes('--testsiz')) {
  const t = spawnSync(process.execPath, ['--test', ...fs.readdirSync(path.join(ROOT, 'tests')).filter(f => f.endsWith('.test.js')).map(f => path.join(ROOT, 'tests', f))], { encoding: 'utf8', cwd: ROOT });
  const pass = /# pass (\d+)/.exec(t.stdout), fl = /# fail (\d+)/.exec(t.stdout);
  if (t.status !== 0 || !fl || +fl[1] > 0) { fail(`testler başarısız (${fl ? fl[1] : '?'} hata)`); console.error(t.stdout.split('\n').filter(l => /^not ok|error/.test(l)).slice(0, 20).join('\n')); }
  else ok(`${pass[1]} test geçti`);
}

// 4) açılış ve bellek
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advkontrol-'));
  const port = 39000 + Math.floor(Math.random() * 900);
  const env = { ...process.env, PORT: String(port), DATA_DIR: dir, UPDATER: 'off', COOKIE_SECURE: '0', SECRET: 'kontrol', PUSH_START_MS: '1000' };
  const p = spawn(process.execPath, [`--max-old-space-size=${heap ? heap[1] : HEAP_MB}`, 'server.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let errOut = ''; p.stderr.on('data', d => { errOut += d; });
  const base = 'http://127.0.0.1:' + port, wait = ms => new Promise(r => setTimeout(r, ms));
  const realFetch = global.fetch; global.fetch = (u, o = {}) => realFetch(u, { ...o, signal: AbortSignal.timeout(15000) });
  const closed = new Promise(r => p.on('exit', r));
  try {
    let up = false; for (let i = 0; i < 50 && !up; i++) { await wait(200); try { up = (await fetch(base + '/healthz')).ok; } catch (e) { /* açılıyor */ } }
    if (!up) throw new Error('sunucu açılmadı: ' + errOut.slice(0, 500));
    const checks = [['/', 200, /text\/html/], ['/sw.js', 200, /javascript/], ['/manifest.webmanifest', 200, /manifest/], ['/api/client.js', 200, /javascript/], ['/data/tr.json', 200, /json/], ['/api/push/durum', 401, /json/], ['/api/me', 200, /json/]];
    for (const [u, code, type] of checks) {
      const r = await fetch(base + u, { headers: { 'Accept-Encoding': 'br, gzip' } }); await r.arrayBuffer();
      if (r.status !== code || !type.test(r.headers.get('content-type') || '')) fail(`${u} → ${r.status} ${r.headers.get('content-type')}`);
    }
    const html = await (await fetch(base + '/')).text();
    if (!html.includes('/api/client.js') || !html.includes('function pshLoad')) fail('index.html sunucuda beklenen biçimde değil');
    for (let i = 0; i < 30; i++) await (await fetch(base + '/', { headers: { 'Accept-Encoding': i % 2 ? 'br' : 'gzip' } })).arrayBuffer();
    await wait(1500);
    const h = await (await fetch(base + '/healthz')).json();
    if (!h.ok) fail('healthz ok değil: ' + JSON.stringify(h));
    if (!(h.bellekMB > 0)) fail('healthz bellek bilgisi yok');
    else if (h.bellekMB > RSS_WARN_MB) fail(`açılışta bellek yüksek: ${h.bellekMB} MB`);
    else ok(`sunucu açıldı, adresler yanıt veriyor, bellek ${h.bellekMB} MB (sınır ${LIMIT_MB} MB)`);
    if (/Error|hata/i.test(errOut)) fail('sunucu hata yazdı: ' + errOut.slice(0, 400));
  } catch (e) { fail(e.message); }
  finally { p.kill(); await Promise.race([closed, wait(5000)]); fs.rmSync(dir, { recursive: true, force: true }); }
  // büyük veriyle açılış ve yazım: 1024 MB sınırının altında kalmalı
  if (!process.argv.includes('--hizli')) await bigData(heap ? +heap[1] : HEAP_MB, umax ? +umax[1] : 100);
  console.log(bad ? `\n${bad} sorun var: dağıtmadan önce düzelt.` : '\nDağıtıma hazır.');
  process.exitCode = bad ? 1 : 0;
})();

async function bigData(heapMB, maxMB) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advbuyuk-'));
  try {
    const target = Math.round(maxMB * 0.95) * 1048576;
    const img = 'data:image/jpeg;base64,' + Buffer.alloc(600000, 7).toString('base64');
    const parts = ['{"v":1,"users":{},"emails":{},"sessions":{},"codes":{},"data":{"fa":{'];
    let n = 0, len = parts[0].length;
    while (len < target) { const p = (n ? ',' : '') + JSON.stringify('u' + n) + ':' + JSON.stringify({ data: { items: [{ id: 'f' + n, r: 'b01', c: 'Şöğüç açıklama', img, t: 1 }] }, t: 1 }); parts.push(p); len += p.length; n++; }
    parts.push('}}}'); fs.writeFileSync(path.join(dir, 'uyelik.json'), parts.join(''));
    const code = `const {createStore}=require(${JSON.stringify(path.join(ROOT, 'api/store.js'))});const st=createStore(${JSON.stringify(dir)});for(let i=0;i<3;i++){st.S.users['x'+i]={name:'Ali'};st.save();st.flushNow()}console.log(Math.round(+require('fs').readFileSync('/proc/self/status','utf8').match(/VmHWM:\\s+(\\d+)/)[1]/1024))`;
    const r = spawnSync(process.execPath, [`--max-old-space-size=${heapMB}`, '-e', code], { encoding: 'utf8', timeout: 120000 });
    const hwm = +String(r.stdout).trim();
    if (r.status !== 0 || !hwm) fail(`${maxMB} MB veriyle açılış/yazım başarısız: ${String(r.stderr).slice(0, 300)}`);
    else if (hwm > LIMIT_MB * 0.75) fail(`${maxMB} MB veriyle en yüksek bellek ${hwm} MB: 1024 MB sınırına çok yakın`);
    else ok(`${Math.round(len / 1048576)} MB üyelik verisiyle açılış ve yazım: en yüksek bellek ${hwm} MB`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
