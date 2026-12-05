'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { run } = require('../updater/run');

const PUB = path.join(__dirname, '..', 'public');
const days = n => Array.from({ length: n }, (_, i) => `2026-12-${String(7 + i).padStart(2, '0')}`);
function meteo(u) {
  const q = new URL(u).searchParams; const n = q.get('latitude').split(',').length;
  const one = q.has('daily')
    ? { daily: { time: days(10), weathercode: Array(10).fill(3), temperature_2m_max: Array(10).fill(14.4), temperature_2m_min: Array(10).fill(4.6), precipitation_probability_max: Array(10).fill(20), precipitation_sum: Array(10).fill(0.4), snowfall_sum: Array(10).fill(0), windspeed_10m_max: Array(10).fill(12), windgusts_10m_max: Array(10).fill(30), sunrise: days(10).map(d => d + 'T07:40'), sunset: days(10).map(d => d + 'T17:20') } }
    : { hourly: { weathercode: Array(96).fill(1), temperature_2m: Array(96).fill(9), precipitation_probability: Array(96).fill(5), windspeed_10m: Array(96).fill(8), windgusts_10m: Array(96).fill(20) } };
  return n === 1 ? one : Array(n).fill(one);
}
const resp = j => ({ ok: true, json: async () => j, text: async () => JSON.stringify(j) });

for (const kgmOk of [true, false]) {
  test('güncelleyici: sahte veriyle live.json üretir, KGM ' + (kgmOk ? 'açık' : 'kapalı'), async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advu-'));
    const fetchImpl = async (u) => {
      u = String(u);
      if (u.includes('open-meteo')) return resp(meteo(u));
      if (u.includes('KapaliYollar')) { if (!kgmOk) throw new Error('kgm kapalı'); return resp({ data: [{ shortDescription: 'Test yolu', reason: 'Kar ve Tipi', workingStatus: 'Kapalı', roadNo: 'D-550', startKm: 1, endKm: 2, explanation: 'x', workTime: '', updateTime: '2026-12-07T06:00:00', winterProgram: true, extent: [27.1, 38.4, 27.2, 38.5] }] }); }
      throw new Error('beklenmeyen ' + u);
    };
    const s = await run({ dataDir: dir, publicDir: PUB, fetchImpl, fast: true, log: () => {} });
    assert.match(s.live, /^tamam 2026-12-07/);
    const L = JSON.parse(fs.readFileSync(path.join(dir, 'live.json'), 'utf8'));
    assert.strictEqual(L.d0, '2026-12-07');
    if (kgmOk) assert.strictEqual(L.kgm.length, 1);
    else { const prev = JSON.parse(fs.readFileSync(path.join(PUB, 'data', 'live.json'), 'utf8')); assert.strictEqual(L.kgm.length, prev.kgm.length, 'KGM yoksa önceki liste korunur'); assert.strictEqual(L.kt, prev.kt); }
    assert.ok(fs.existsSync(path.join(dir, 'status.json')));
  });
}

test('güncelleyici: hava servisi bozuksa eski veri korunur', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'advu-'));
  fs.writeFileSync(path.join(dir, 'live.json'), fs.readFileSync(path.join(PUB, 'data', 'live.json')));
  const before = fs.readFileSync(path.join(dir, 'live.json'), 'utf8');
  const s = await run({ dataDir: dir, publicDir: PUB, fetchImpl: async () => resp({ error: true }), fast: true, log: () => {} });
  assert.doesNotMatch(s.live, /^tamam/);
  assert.strictEqual(fs.readFileSync(path.join(dir, 'live.json'), 'utf8'), before);
});
