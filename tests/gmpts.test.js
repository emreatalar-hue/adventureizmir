'use strict';
// Üye turlarının Google Maps bağlantısından durak okuma (gmPts): adlarda kodlu '/' (%2F) durakları kaydırmamalı.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), path = require('node:path');
const s = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
const grab = n => { const i = s.indexOf('function ' + n + '('); let d = 0; const j = s.indexOf('{', i); for (let k = j; k < s.length; k++) { if (s[k] === '{') d++; else if (s[k] === '}') { d--; if (!d) return s.slice(i, k + 1); } } };
const TR = JSON.parse(fs.readFileSync(path.join(__dirname, '../public/data/tr.json'), 'utf8'));
const gmPts = new Function('TR', grab('gmNames') + '\n' + grab('gmPts') + ';return gmPts')(TR);

test('adında %2F olan duraklar sırayla okunur', () => {
  const u = 'https://www.google.com/maps/dir/DoubleTree+by+Hilton+Afyonkarahisar,+03030+Afyonkarahisar+Merkez%2FAfyonkarahisar/Merzifon,+Amasya/B%C3%BCy%C3%BCk+Amasya+Oteli,+05200+Amasya+Merkez%2FAmasya/@39.69,27.90,1443787m/data=!3m1!1e3!4m20!4m19!1m5!1m1!1s0x1:0x2!2m2!1d30.5428714!2d38.7710031!1m5!1m1!1s0x3:0x4!2m2!1d35.461753!2d40.87477!1m5!1m1!1s0x5:0x6!2m2!1d35.8340977!2d40.6564731!3e0';
  assert.deepStrictEqual(gmPts(u), [[30.5428714, 38.7710031], [35.461753, 40.87477], [35.8340977, 40.6564731]]);
});
test('koordinatlı başlangıç + adlı varış', () => {
  const u = 'https://www.google.com/maps/dir/38.450124,27.192552/DoubleTree,+Afyonkarahisar+Merkez%2FAfyonkarahisar/@38.28,26.22,7z/data=!3m1!4b1!4m10!4m9!1m1!4e1!1m5!1m1!1s0x1:0x2!2m2!1d30.5428714!2d38.7710031!3e0';
  assert.deepStrictEqual(gmPts(u), [[27.192552, 38.450124], [30.5428714, 38.7710031]]);
});
test('data bölümü olmayan karışık bağlantı: koordinat + ad', () => {
  const a = gmPts('https://www.google.com/maps/dir/38.450124,27.192552/%C3%96demi%C5%9F/');
  assert.strictEqual(a.length, 2); assert.deepStrictEqual(a[0], [27.192552, 38.450124]);
  const b = gmPts('https://www.google.com/maps/dir/%C4%B0zmir/38.2,27.96/');
  assert.strictEqual(b.length, 2); assert.deepStrictEqual(b[1], [27.96, 38.2]);
});
