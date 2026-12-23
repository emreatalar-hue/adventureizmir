'use strict';
// Uzun tur kademeleri (Emre'nin genel planlama kuralı, 2026-12-20): kulüp rotaları Ege dışına, çevre illere de çıkabilir.
// Sığan rota 09:00→17:00; sığmazsa 08:00→18:00; o da sığmazsa 07:00→19:00. Öğle her kademede 13:00 (1 saat),
// 100 km/sa, her 100 km'de 10 dk mola. plan.dep / plan.endAt (dakika) yoksa 540/1020 sayılır; eski 76 rota değişmez.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), crypto = require('node:crypto');
const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const line = p => { const i = s.indexOf(p); assert.ok(i >= 0, p); return s.slice(i, s.indexOf('\n', i)); };
const D = (() => { const i = s.indexOf('<script>window.D='), j = s.indexOf('</script>', i); const c = { window: {} }; vm.createContext(c); vm.runInContext(s.slice(i + 8, j), c); return c.window.D; })();
const grab = n => { const i = s.indexOf('function ' + n + '('); assert.ok(i >= 0, n); let d = 0; const j = s.indexOf('{', i); for (let k = j; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}') { d--; if (!d) return s.slice(i, k + 1); } } };
const sha = v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');

const KADEME = [[540, 1020], [480, 1080], [420, 1140]];
const dep = r => r.plan.dep == null ? 540 : r.plan.dep;
const end = r => r.plan.endAt == null ? 1020 : r.plan.endAt;
// uzun turlardan önceki rotalar: 9f1c982'deki 70 rota + main'de eklenen köy rotaları yk07–yk12 (no 71–76).
// Özetler main'in (2f93c62) eski rotalarından ve lokanta listesinden üretildi; main'deki dil/veri işi
// (ör. b15 programı, Koçarlı lokantaları) 9f1c982'deki özeti değiştirdiği için yeniden üretildi.
// Yeni rotalar eklenirken bunlar değişmemeli.
const ESKI = 76, TOPLAM = 82;
const ESKI76 = 'b397ede52fc05bcec8e9f5d03600f966529ec51fa91961407a1c4ff6692abdfe';
const ESKILOK = '9fd29ecb5e63de302e9f4a259e862a664f25498e91d06c2ba2237478299a1d74';
const YENI = ['yu01', 'yu02', 'yu03', 'yu04', 'yu05', 'yu06'];

// plan100.schedule'daki mola dağılımı: her 100 km işareti en yakın durağa 10 dk (öğle ve varış durağı hariç)
function sure(r) {
  const legs = r.legs, n = r.pts.length, li = r.plan.li, cum = [0];
  legs.forEach(l => cum.push(cum[cum.length - 1] + l));
  const dw = Array(n).fill(0);
  for (let mk = 100; mk <= Math.floor(cum[n - 1]); mk += 100) {
    let j = 1; for (let k = 2; k < n; k++) if (Math.abs(cum[k] - mk) < Math.abs(cum[j] - mk)) j = k;
    if (j === li || j === n - 1) continue; dw[j] += 10;
  }
  // plan.gez: programda adı geçen yerlere ayrılmış sabit gezi süresi (dk), 100 km molasını da kapsar
  Object.entries(r.plan.gez || {}).forEach(([k, m]) => { dw[+k] = Math.max(dw[+k], m); });
  let pre = 0, post = 0;
  // yeni rotalar tam dakikalı çizelgeyle kurulur (plan100 whole=True): bacak süresi round(km*0.6)
  const ls = l => r.plan.dep != null ? Math.round(l * 0.6) : l * 0.6;
  for (let k = 0; k < li; k++) pre += ls(legs[k]) + (k > 0 ? dw[k] : 0);
  for (let k = li; k < n - 1; k++) post += ls(legs[k]) + (k > li ? dw[k] : 0);
  return { pre, post };
}
const sigar = (r, k) => { const t = sure(r); return k[0] + t.pre <= 780 + 0.5 && 840 + t.post <= k[1] + 2; };

test('82 rota; yalnız izinli kademe çiftleri; eski rotalarda dep/endAt yok', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  D.routes.forEach((r, i) => {
    assert.ok(KADEME.some(k => k[0] === dep(r) && k[1] === end(r)), r.id + ' ' + dep(r) + '/' + end(r));
    if (i < ESKI) { assert.ok(!('dep' in r.plan) && !('endAt' in r.plan), r.id + ' eski rotaya dep/endAt yazılmamalı'); }
  });
});

test('ilk 76 rota ve mevcut lokanta listesi değişmedi', () => {
  assert.strictEqual(sha(D.routes.slice(0, ESKI)), ESKI76);
  const eski = Object.fromEntries(Object.entries(D.lunch).filter(([k]) => !['İznik', 'Altınoluk', 'Simav'].includes(k)));
  assert.strictEqual(sha(eski), ESKILOK);
});

test('yeni 6 rota: yu01–yu06, no 77–82, aynı yayın günü, uzun kademede, farklı il, halka ve not', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  const N = Array.from(D.routes.slice(ESKI));
  assert.deepStrictEqual(Array.from(N, r => r.id), YENI);
  assert.deepStrictEqual(Array.from(N, r => r.no), ['77', '78', '79', '80', '81', '82']);
  const etiket = new Set(D.routes.slice(0, ESKI).map(r => r.tag));
  N.forEach(r => {
    assert.strictEqual(r.t, '2026-12-20', r.id);
    assert.ok(dep(r) < 540, r.id + ' 09:00–17:00 kademesinde olmamalı');
    assert.strictEqual('dep' in r.plan && 'endAt' in r.plan, true, r.id);
    assert.ok(etiket.has(r.tag), r.id + ' etiket ' + r.tag);
    assert.ok(r.ov < 30, r.id + ' ov ' + r.ov);
    assert.ok((r.unp || 0) <= 3, r.id + ' toprak ' + r.unp);
    assert.ok(r.note.length <= 140 && /Nisan–Ekim/.test(r.note) && /karar/.test(r.note), r.id + ' mevsim/karanlık notu');
    assert.ok(D.lunch[r.plan.lunchKey] && D.lunch[r.plan.lunchKey].length >= 3, r.id + ' lokanta');
  });
  const iller = [['Bursa', 'İznik'], ['Balıkesir', 'Altınoluk'], ['Aizanoi'], ['Uşak'], ['Pamukkale'], ['Akyaka']];
  assert.deepStrictEqual(Array.from(N, r => r.name), ['Bursa ve İznik: Ulu Cami, Ayasofya ve surlar', "Ayvalık'tan Kaz Dağları eteğine: Altınoluk ve Zeytinli",
    'Kula, Gediz ve Simav yollarından Aizanoi', 'Ulubey Kanyonu ve Nysa', 'Pamukkale, Laodikeia ve Sardes', 'Muğla: Akyaka ve Gökova Körfezi']);
  assert.ok(N.every(r => !/Kaz Dağı(?!ları)/.test(JSON.stringify(r))), 'Kaz Dağları');
  N.forEach((r, i) => assert.ok(iller[i].every(n => r.pts.some(p => p[0].includes(n))), r.id + ' ' + iller[i]));
});

// "İl: A, B ve C" kalıbındaki adda iki noktadan sonra sayılan her yer o ilde olmalı (Nysa Aydın'da, Ulubey Uşak'ta…)
const YER_IL = { Akyaka: 'Muğla', 'Gökova Körfezi': 'Muğla', 'Ulubey Kanyonu': 'Uşak', Nysa: 'Aydın', Aizanoi: 'Kütahya', Simav: 'Kütahya', Gediz: 'Kütahya', Kula: 'Manisa',
  Sardes: 'Manisa', Pamukkale: 'Denizli', Laodikeia: 'Denizli', Ayvalık: 'Balıkesir', Altınoluk: 'Balıkesir', Zeytinli: 'Balıkesir', Bursa: 'Bursa', İznik: 'Bursa' };
const ILLER = new Set(Object.values(YER_IL).concat(['İzmir']));
// adda gezilecek yer gibi geçen her yerin programda süresi (dk) ayrılmış satırı (ya da öğle durağı)
const ADYER = { yu01: { Bursa: 'Bursa', 'Ulu Cami': 'Bursa', 'Ayasofya': 'Ayasofya ve İznik surları', surlar: 'Ayasofya ve İznik surları', İznik: 'İznik' },
  yu02: { Ayvalık: 'Ayvalık', Altınoluk: 'Altınoluk', Zeytinli: 'Zeytinli' }, yu03: { Aizanoi: 'Aizanoi · Çavdarhisar', Simav: 'Simav' },
  yu04: { 'Ulubey Kanyonu': 'Ulubey', Nysa: 'Nysa' }, yu05: { Pamukkale: 'Pamukkale', Laodikeia: 'Laodikeia', Sardes: 'Sardes' }, yu06: { Akyaka: 'Akyaka', 'Gökova Körfezi': 'Akyaka' } };
test('ad: il başlığındaki yerler o ilde; adda geçen yerlere programda süre ayrılmış', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  const T = t => { const m = /(\d\d):(\d\d)–(\d\d):(\d\d)/.exec(t); return m ? (+m[3] * 60 + +m[4]) - (+m[1] * 60 + +m[2]) : 0; };
  let il = 0;
  D.routes.slice(ESKI).forEach(r => {
    const m = /^([^:]+): (.+)$/.exec(r.name);
    if (m && !/ /.test(m[1])) {
      assert.ok(ILLER.has(m[1]), r.id + ' adın başı il olmalı: ' + m[1]); il++;
      m[2].split(/, | ve /).forEach(y => assert.strictEqual(YER_IL[y], m[1], r.id + ' ' + y + ' ' + m[1] + ' ilinde değil'));
    }
    Object.entries(ADYER[r.id]).forEach(([ad, sat]) => {
      assert.ok(r.name.includes(ad), r.id + ' adda ' + ad);
      const row = r.plan.rows.find(x => x[1] === sat); assert.ok(row && (row[2] === 'lunch' || T(row[0]) >= 15), r.id + ' ' + ad + ': süre yok');
    });
  });
  assert.strictEqual(il, 1, 'yalnız yu06 il başlıklı');
  assert.ok(!/Uşak'tan/.test(D.routes.find(r => r.id === 'yu04').note), "yu04 notu Uşak'ta gezi izlenimi vermemeli");
});

test('kademe: rotaya sığan en erken dönüş kademesi seçilmiş', () => {
  D.routes.forEach(r => {
    const k = KADEME.findIndex(x => x[0] === dep(r));
    assert.ok(sigar(r, KADEME[k]), r.id + ' seçilen kademeye sığmıyor ' + JSON.stringify(sure(r)));
    for (let a = 0; a < k; a++) assert.ok(!sigar(r, KADEME[a]), r.id + ' daha kısa kademeye (' + KADEME[a] + ') sığıyor');
  });
});

test('yeni lokantalar: kaynak (OpenStreetMap), konum, ilçe; Google kimliği/puanı uydurulmamış', () => {
  ['İznik', 'Altınoluk', 'Simav'].forEach(k => D.lunch[k].forEach(x => {
    assert.ok(/^(node|way)\/\d+$/.test(x.osm), k + ' ' + x.n);
    assert.ok(Array.isArray(x.p) && x.p.length === 2 && x.ilce, k + ' ' + x.n);
    assert.ok(!('id' in x) && !('r' in x) && !('c' in x), k + ' ' + x.n);
    // Pazar saati kaynakla doğrulananlar open:true ve "Pazar HH:MM–HH:MM"; doğrulanamayanlar teyit notuyla kalır.
    // kaynak ve tarih (Google Haritalar, GG.AA.YYYY); doğrulanan saat 13:00–14:00 öğle yemeğini kapsamalı
    assert.match(x.src || '', /^Google Haritalar.*, \d\d\.\d\d\.\d{4}$/, k + ' ' + x.n + ' kaynak');
    if (x.open === true) {
      assert.match(x.sunTxt, /^Pazar (\d\d:\d\d–\d\d:\d\d|24 saat açık)$/, k + ' ' + x.n);
      assert.ok(/^Google Haritalar, /.test(x.src), k + ' ' + x.n);
      const h = /(\d\d):(\d\d)–(\d\d):(\d\d)/.exec(x.sunTxt);
      if (h) { const a = +h[1] * 60 + +h[2], b = +h[3] * 60 + +h[4]; assert.ok(a <= 780 && (b <= a || b >= 840), k + ' ' + x.n + ' 13:00–14:00 açık olmalı: ' + x.sunTxt); }
    }
    else { assert.strictEqual(x.open, null); assert.strictEqual(x.sunTxt, 'Pazar saati teyit edilmeli'); }
  }));
  ['İznik', 'Altınoluk', 'Simav'].forEach(k => assert.ok(D.lunch[k].some(x => x.open === true), k + ': Pazar açık doğrulanmış lokanta olmalı'));
  const saat = Object.fromEntries(['İznik', 'Altınoluk', 'Simav'].flatMap(k => D.lunch[k].map(x => [x.n, x.sunTxt])));
  assert.strictEqual(saat['Köfteci Yusuf'], 'Pazar 06:00–02:00'); assert.strictEqual(saat['Tadım Köfte'], 'Pazar 11:00–00:00');
  assert.strictEqual(saat['Umut Restaurant'], 'Pazar 08:00–00:00');
  assert.ok(!('Angel Restaurant' in saat) && !('Altınoluk Balıkçısı' in saat), 'Pazar 13:00\'te kapalı lokanta listede olmamalı');
  const gmPlace = new Function(line('const gmPlace=') + ';return gmPlace')();
  const u = new URL(gmPlace(D.lunch['İznik'][0]));
  assert.strictEqual(u.searchParams.get('query'), 'Köfteci Yusuf İznik, Bursa'); assert.strictEqual(u.searchParams.get('query_place_id'), null);
  const v = new URL(gmPlace(D.lunch.Milas[0]));
  assert.ok(v.searchParams.get('query_place_id'), 'Google kimlikli kayıtlar eskisi gibi');
});

test('sayfa yardımcıları: rDep/rEnd, rozet ve saat metinleri rotaya özgü', () => {
  const F = new Function([line('const RKADEME='), line('const rDep='), line('const rEnd='), line('const rSaat='), line('const UZUN='), line('const uzunB='), 'return {rDep,rEnd,rSaat,UZUN,uzunB};'].join('\n'))();
  const eski = D.routes[0], u7 = D.routes.find(r => dep(r) === 420), u8 = D.routes.find(r => dep(r) === 480);
  assert.ok(u7 && u8, '07:00 ve 08:00 çıkışlı rota olmalı');
  assert.deepStrictEqual([F.rDep(eski), F.rEnd(eski), F.UZUN(eski), F.uzunB(eski)], [540, 1020, false, '']);
  assert.deepStrictEqual([F.rDep(u7), F.rEnd(u7)], [420, 1140]);
  assert.match(F.uzunB(u7), /Uzun tur · 07:00–19:00/); assert.match(F.uzunB(u8), /Uzun tur · 08:00–18:00/);
  assert.strictEqual(F.rDep({ plan: { dep: 300, endAt: 1020 } }), 540, 'izinsiz çift varsayılana düşer');
  assert.ok(!/09:00 çıkış, 13:00 öğle yemeği, 17:00 Forum Bornova/.test(s), 'WhatsApp/Program metninde sabit saat kalmamalı');
  assert.ok(/rSaat\(rDep\(r\)\)\} çıkış, 13:00 öğle yemeği, \$\{rSaat\(rEnd\(r\)\)\} Forum Bornova/.test(s));
  assert.ok(/\$\{rSaat\(rEnd\(r\)\)\} varışa kadar artan süre/.test(s));
  assert.ok(/'Uzun'/.test(line('const TAGS=')), 'Uzun çipi');
});

test('updater: yeni rotaların ara durakları PTS.routes ile birebir', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  const u = fs.readFileSync(path.join(__dirname, '../updater/live-update.js'), 'utf8');
  const i = u.indexOf('const PTS=') + 10; const P = JSON.parse(u.slice(i, u.indexOf('\n', i)).replace(/;$/, ''));
  D.routes.slice(ESKI).forEach(r => assert.deepStrictEqual(P.routes[r.id], JSON.parse(JSON.stringify(r.pts.slice(1, -1))), r.id));
});

test('saatDe: saatin okunuşuna göre doğru ek', () => {
  const saatDe = new Function(line('const saatDe=') + ';return saatDe')();
  const ok = { '07:00': "07:00'de", '08:00': "08:00'de", '09:00': "09:00'da", '10:00': "10:00'da", '13:00': "13:00'te", '14:00': "14:00'te", '15:00': "15:00'te",
    '16:00': "16:00'da", '17:00': "17:00'de", '18:00': "18:00'de", '19:00': "19:00'da", '20:00': "20:00'de", '12:00': "12:00'de", '00:00': "00:00'da",
    '10:30': "10:30'da", '12:40': "12:40'ta", '11:50': "11:50'de", '09:15': "09:15'te", '13:20': "13:20'de" };
  Object.entries(ok).forEach(([a, b]) => assert.strictEqual(saatDe(a), b, a));
  assert.ok(!/rSaat\([^)]*\)\)'d[ea]/.test(s), "saatten sonra elle yazılmış 'de/'da kalmamalı");
  assert.ok(/\$\{saatDe\(rSaat\(rDep\(r\)\)\)\} çıkılır, \$\{saatDe\(rSaat\(rEnd\(r\)\)\)\} dönülür/.test(s));
});

// eski 76 rotanın zorluk/tempo sonuçlarının değişiklik öncesi özeti
const ESKIZOR = '9ecd7baaebdc274f29e3d7555bc30cd47d28d0ef7d7cfdae58c8f57dc014c29f';
test('zorluk: eski 76 rota değişmedi; 07:00–19:00 ya da 750 km üstü en az Zor', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  const F = new Function([line('const RKADEME='), line('const rDep='), line('const rEnd='), line('const UZUN='), line('const LVTAG='), grab('LVL'), 'return LVL;'].join('\n'))();
  const out = Array.from(D.routes.slice(0, ESKI), r => { const L = F(r); return [r.id, L.k, L.tempo, L.kim, L.tx]; });
  assert.strictEqual(sha(out), ESKIZOR);
  D.routes.slice(ESKI).forEach(r => { if (dep(r) === 420 || r.km > 750) assert.strictEqual(F(r).k, 'zor', r.id); });
  assert.strictEqual(F(D.routes.find(r => r.id === 'yu01')).k, 'zor');
});

test('program: adı ve notu geçen görülecek yerlere süre ayrılmış; boş süre anlamsız molaya yığılmamış', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  const T = t => { const m = /(\d\d):(\d\d)(?:–(\d\d):(\d\d))?/.exec(t); return m[3] ? (+m[3] * 60 + +m[4]) - (+m[1] * 60 + +m[2]) : 0; };
  const need = { yu01: { Bursa: 20, 'Ayasofya ve İznik surları': 30 }, yu02: { 'Ayvalık': 60 }, yu03: { 'Aizanoi · Çavdarhisar': 45 }, yu04: { Ulubey: 40 }, yu05: { Pamukkale: 60, Laodikeia: 20, Sardes: 60 }, yu06: { Akyaka: 60, 'Selçuk': 30 } };
  D.routes.slice(ESKI).forEach(r => {
    Object.entries(need[r.id]).forEach(([n, m]) => { const row = r.plan.rows.find(x => x[1] === n); assert.ok(row && T(row[0]) >= m, r.id + ' ' + n + ' ' + (row && row[0])); });
    r.plan.rows.forEach(x => { if (/ikindi molası/.test(x[3])) assert.fail(r.id + ' adı verilmemiş ikindi molası: ' + x[1]); if (T(x[0]) >= 40) assert.ok(/gezi|serbest zaman|Hierapolis|Öğle/.test(x[3]), r.id + ' ' + x[1] + ' ' + x[3]); });
  });
  ['Susurluk Dinlenme Tesisi (otoyol)', 'Savaştepe Servis Alanı', 'Akhisar Servis Alanı (otoyol)'].forEach(n => assert.ok(D.routes.find(r => r.id === 'yu01').pts.some(p => p[0] === n), n));
});

test('uzun turda zorluk metni gerçeğe uygun; eski rotalarda aynı', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  const F = new Function([line('const RKADEME='), line('const rDep='), line('const rEnd='), line('const UZUN='), line('const LVTAG='), grab('LVL'), 'return LVL;'].join('\n'))();
  D.routes.slice(ESKI).forEach(r => assert.strictEqual(F(r).tx, 'Uzun gün: erken çıkış, gezi süreleri programda.', r.id));
});

// programda 30 dk ve üstü ayrılan her yer adda ya da notta geçer ve Görülecek yerler'de kartı vardır;
// gezi ören yeri/müzenin resmi kapanışından (muze.gov.tr) önce biter, giriş gişe kapanmadan olur
const KART = { yu01: { 'Ayasofya ve İznik surları': ['İznik Ayasofya', 'İznik Surları'] }, yu02: { 'Ayvalık': ['Taksiyarhis Anıt Müzesi'] },
  yu03: { 'Aizanoi · Çavdarhisar': ['Aizanoi Antik Kenti'], Akhisar: ['Akhisar Müzesi'] }, yu04: { Ulubey: ['Ulubey Kanyonu'], Nysa: ['Nysa Antik Kenti'] },
  yu05: { Laodikeia: ['Laodikeia Antik Kenti'], Pamukkale: ['Hierapolis ve Pamukkale Travertenleri'], Sardes: ['Sardes Antik Kenti'] },
  yu06: { Akyaka: ['Akyaka Plajı', 'Azmak Çayı'], 'Selçuk': ['Ayasuluk Kalesi', 'St. Jean Bazilikası'] } };
const ADNOT = { 'Ayasofya ve İznik surları': 'İznik', 'Aizanoi · Çavdarhisar': 'Aizanoi', Akhisar: 'Akhisar Müzesi' };
test('uzun gezi: adda/notta geçer, kartı var, açılış saatleriyle çelişmez', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  const tm = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  D.routes.slice(ESKI).forEach(r => {
    r.plan.rows.forEach(x => {
      const m = /^(\d\d:\d\d)–(\d\d:\d\d)$/.exec(x[0]); if (!m || x[2] === 'lunch') return;
      const d = tm(m[2]) - tm(m[1]); if (d < 30) return;
      const k = KART[r.id][x[1]]; assert.ok(k, r.id + ' ' + x[1] + ' ' + d + ' dk: kartsız uzun durak');
      const ad = ADNOT[x[1]] || x[1]; assert.ok((r.name + ' ' + r.note).includes(ad), r.id + ' ' + ad + ' adda/notta yok');
      k.forEach(n => {
        const p = r.poi.find(z => z.n === n); assert.ok(p, r.id + ' kart ' + n);
        const h = /(\d\d:\d\d)–(\d\d:\d\d) \(gişe (\d\d:\d\d)\)/.exec(p.saat || '');
        if (h) { assert.ok(tm(m[1]) >= tm(h[1]) && tm(m[1]) <= tm(h[3]) && tm(m[2]) <= tm(h[2]), r.id + ' ' + n + ' ' + x[0] + ' / ' + p.saat); assert.match(p.saat, /muze\.gov\.tr/); }
      });
    });
    r.poi.filter(p => !p.id).forEach(p => { assert.ok(/^(node|way|relation)\/\d+$/.test(p.osm) && p.ilce && !('r' in p), r.id + ' ' + p.n); });
  });
  D.routes.slice(0, ESKI).forEach(r => (r.poi || []).forEach(p => assert.ok(p.id && !('saat' in p), r.id + ' eski poi değişmemeli')));
  const gmLink = new Function(line('const gmLink=') + ';return gmLink')();
  const u = new URL(gmLink(D.routes.find(r => r.id === 'yu05').poi.find(p => p.n === 'Laodikeia Antik Kenti')));
  assert.strictEqual(u.searchParams.get('query'), 'Laodikeia Antik Kenti Pamukkale, Denizli');
});

test('özet kutusu: saat aralığı yalnız uzun turda', () => {
  assert.ok(/aynı gün dönüş\$\{UZUN\(r\)\?`&nbsp;· <span class="sumt">/.test(s));
  assert.ok(/\.det \.sum\.sumu strong,\.det \.sum \.sumt\{white-space:nowrap\}/.test(s));
  assert.ok(s.includes('.det .sum.sumu strong{flex:none}'), 'kırılmayan süre yandaki metnin üstüne binmemeli');
  assert.ok(s.includes('<div class="sum${UZUN(r)?\' sumu\':\'\'}">'), 'eski rotalarda özet sınıfı aynı');
});

// Program sekmesi metni 9f1c982 ile aynı (routePlan yer tutucuyla; yakıt verisi var/yok iki durum)
const ESKIPROG = {"b01:0": "<h3 style=\"font-size:15px;margin:4px 0 6px\">Pazar programı · 09:00 çıkış, 13:00 öğle yemeği, 17:00 Forum Bornova</h3>[PLAN]<p class=\"note\" style=\"margin:4px 0 12px\">Saatler ortalama 100 km/sa hıza, her 100 km'de 10 dk molaya ve 13:00–14:00 öğle yemeğine göre hesaplandı; 17:00 varışa kadar artan süre serbest zaman ve ikindi molası olarak gösterildi.</p>", "a07:0": "<h3 style=\"font-size:15px;margin:4px 0 6px\">Pazar programı · 09:00 çıkış, 13:00 öğle yemeği, 17:00 Forum Bornova</h3>[PLAN]<p class=\"note\" style=\"margin:4px 0 12px\">Saatler ortalama 100 km/sa hıza, her 100 km'de 10 dk molaya ve 13:00–14:00 öğle yemeğine göre hesaplandı; 17:00 varışa kadar artan süre serbest zaman ve ikindi molası olarak gösterildi.</p>", "c22:0": "<h3 style=\"font-size:15px;margin:4px 0 6px\">Pazar programı · 09:00 çıkış, 13:00 öğle yemeği, 17:00 Forum Bornova</h3>[PLAN]<p class=\"note\" style=\"margin:4px 0 12px\">Saatler ortalama 100 km/sa hıza, her 100 km'de 10 dk molaya ve 13:00–14:00 öğle yemeğine göre hesaplandı; 17:00 varışa kadar artan süre serbest zaman ve ikindi molası olarak gösterildi.</p>", "b01:1": "<h3 style=\"font-size:15px;margin:4px 0 6px\">Pazar programı · 09:00 çıkış, 13:00 öğle yemeği, 17:00 Forum Bornova</h3>[PLAN]<p class=\"note\" style=\"margin:4px 0 12px\">Saatler ortalama 100 km/sa hıza, her 100 km'de 10 dk molaya ve 13:00–14:00 öğle yemeğine göre hesaplandı; 17:00 varışa kadar artan süre serbest zaman ve ikindi molası olarak gösterildi. Molalar uygunsa yola en çok 500 m uzaklıktaki Shell, Opet, Petrol Ofisi ya da TotalEnergies istasyonunda (bu sırayla) verilir; uygun istasyon yoksa mola ilçede kalır.</p>", "a07:1": "<h3 style=\"font-size:15px;margin:4px 0 6px\">Pazar programı · 09:00 çıkış, 13:00 öğle yemeği, 17:00 Forum Bornova</h3>[PLAN]<p class=\"note\" style=\"margin:4px 0 12px\">Saatler ortalama 100 km/sa hıza, her 100 km'de 10 dk molaya ve 13:00–14:00 öğle yemeğine göre hesaplandı; 17:00 varışa kadar artan süre serbest zaman ve ikindi molası olarak gösterildi. Molalar uygunsa yola en çok 500 m uzaklıktaki Shell, Opet, Petrol Ofisi ya da TotalEnergies istasyonunda (bu sırayla) verilir; uygun istasyon yoksa mola ilçede kalır.</p>", "c22:1": "<h3 style=\"font-size:15px;margin:4px 0 6px\">Pazar programı · 09:00 çıkış, 13:00 öğle yemeği, 17:00 Forum Bornova</h3>[PLAN]<p class=\"note\" style=\"margin:4px 0 12px\">Saatler ortalama 100 km/sa hıza, her 100 km'de 10 dk molaya ve 13:00–14:00 öğle yemeğine göre hesaplandı; 17:00 varışa kadar artan süre serbest zaman ve ikindi molası olarak gösterildi. Molalar uygunsa yola en çok 500 m uzaklıktaki Shell, Opet, Petrol Ofisi ya da TotalEnergies istasyonunda (bu sırayla) verilir; uygun istasyon yoksa mola ilçede kalır.</p>"};
test('eski rotalarda Program sekmesi metni 9f1c982 ile birebir aynı', () => {
  const a = s.indexOf("['prog','Program',"), b = s.indexOf("['hava','Hava'", a); const expr = '[' + s.slice(a, b).trim().replace(/,$/, '') + ']';
  const pre = [line('const RKADEME='), line('const rDep='), line('const rEnd='), line('const rSaat='), line('const UZUN='), line('const saatDe='), line('const uzunB=')].join('\n');
  Object.entries(ESKIPROG).forEach(([k, v]) => {
    const [id, fl] = k.split(':'); const r = D.routes.find(x => x.id === id);
    const f = new Function('r', 'routePlan', 'fuel4', pre + '\nreturn ' + expr + '[0][2]()');
    assert.strictEqual(f(r, () => '[PLAN]', () => +fl ? [1] : []), v, k);
  });
});

test('yeni rotalarda nottaki dakika gösterilen saat aralığıyla aynı; 0 km bacak yok', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  const tm = t => +t.slice(0, 2) * 60 + +t.slice(3, 5);
  D.routes.slice(ESKI).forEach(r => {
    assert.ok(r.legs.every(l => l >= 1), r.id + ' 0 km bacak');
    r.plan.rows.forEach(x => {
      if (x[2]) return;
      const m = /^(\d\d:\d\d)–(\d\d:\d\d)$/.exec(x[0]); const d = m ? tm(m[2]) - tm(m[1]) : 0;
      const dk = [...x[3].matchAll(/(\d+) dk/g)].map(z => +z[1]);
      if (!dk.length) { assert.ok(!m, r.id + ' ' + x[1] + ' aralık var, not yok'); return; }
      const mola = /^10 dk mola · /.test(x[3]) ? 10 : 0;
      const top = /mola dahil/.test(x[3]) ? dk[0] : mola + dk[dk.length - 1];
      if (x[3] === '10 dk mola') { assert.ok(!m, r.id + ' ' + x[1]); return; }
      assert.ok(m, r.id + ' ' + x[1] + ' notlu satırda aralık olmalı: ' + x[3]);
      assert.strictEqual(d, top, r.id + ' ' + x[1] + ' ' + x[0] + ' / ' + x[3]);
    });
  });
});

test('kart saatleri: St. Jean ve Ayasuluk ayrı resmi kayıtlarından; Koza Han lokanta notu taşımaz', () => {
  assert.strictEqual(D.routes.length, TOPLAM);
  const y6 = D.routes.find(r => r.id === 'yu06').poi, y1 = D.routes.find(r => r.id === 'yu01').poi;
  assert.strictEqual(y6.find(p => p.n === 'St. Jean Bazilikası').saat, 'Her gün 08:00–18:00 (gişe 17:30) · muze.gov.tr, 20.12.2026');
  assert.match(y6.find(p => p.n === 'Ayasuluk Kalesi').saat, /Ayasuluk Ören Yeri · Her gün 09:00–16:30 \(gişe 16:00\)/);
  const k = y1.find(p => p.n === 'Koza Han'); assert.ok(k.saat && !/teyit/.test(k.saat), k.saat);
  D.routes.slice(ESKI).forEach(r => r.poi.forEach(p => assert.ok(p.saat || p.sun, r.id + ' ' + p.n + ' saat bilgisi yok')));
});

test('Görülecek yerler notu programdaki satırlara uygun (ikindi/serbest zaman yoksa söylenmez)', () => {
  const poiTx = new Function(line('const poiTx=') + ';return poiTx')();
  D.routes.forEach(r => {
    const n = r.plan.rows.map(x => x[3] || ''), t = poiTx(r);
    if (/ikindi/.test(t)) assert.ok(n.some(x => /ikindi/i.test(x)), r.id + ' ikindi yok');
    if (/Serbest zaman/.test(t)) assert.ok(n.some(x => /serbest zaman/i.test(x)), r.id + ' serbest zaman yok');
  });
  assert.strictEqual(poiTx(D.routes.find(r => r.id === 'yu01')), ' Programdaki gezi sürelerinde bu yerlere uğrayabilirsin.');
});
