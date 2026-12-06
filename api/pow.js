'use strict';
/* İşlem kanıtı (proof-of-work): giriş kodu istemeden önce tarayıcı küçük bir hesap yapar.
   İnsan için yarım saniye sürer, binlerce istek atan bir bot için pahalıdır. */
const crypto = require('node:crypto');
function zeroBits(buf) { let n = 0; for (const b of buf) { if (b === 0) { n += 8; continue; } n += Math.clz32(b) - 24; break; } return n; }
function check(c, n, d) { return zeroBits(crypto.createHash('sha256').update(String(c) + ':' + String(n)).digest()) >= d; }
function solve(c, d) { for (let n = 0; ; n++) if (check(c, n, d)) return String(n); }
module.exports = { zeroBits, check, solve };
