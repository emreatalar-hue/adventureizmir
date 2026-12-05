// Bağımlılıksız küçük SMTP istemcisi: 465 = doğrudan TLS, 587/25 = STARTTLS; AUTH PLAIN.
// Ayarlar: SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM (ör. "Adventure İzmir <uyelik@adventureizmir.com>").
// SMTP_HOST yoksa e-posta gönderilmez, yalnızca sunucu günlüğüne yazılır (deneme için).
'use strict';
const net = require('node:net');
const tls = require('node:tls');
const os = require('node:os');
const crypto = require('node:crypto');

const outbox = []; // MAIL_DEV=1 iken testler buradan okur

const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const encHeader = s => (/^[\x20-\x7e]*$/.test(s) ? s : '=?UTF-8?B?' + b64(s) + '?=');
const encAddr = a => { const m = /^(.*)<([^>]+)>\s*$/.exec(a); return m && m[1].trim() ? encHeader(m[1].trim().replace(/^"|"$/g, '')) + ' <' + m[2] + '>' : a; };
const wrap76 = s => s.replace(/.{1,76}/g, '$&\r\n');

function reader(sock) {
  let buf = '', waiters = [], lines = [], err = null;
  const onData = d => {
    buf += d.toString('utf8'); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1);
      lines.push(line);
      const m = /^(\d{3})(?: |$)/.exec(line);
      if (m) { const all = lines; lines = []; const w = waiters.shift(); if (w) w.res({ code: +m[1], text: all.join('\n') }); }
    }
  };
  const onErr = e => { err = e; waiters.splice(0).forEach(w => w.rej(e)); };
  sock.on('data', onData); sock.on('error', onErr); sock.on('close', () => onErr(err || new Error('SMTP bağlantısı kapandı')));
  return {
    next: () => new Promise((res, rej) => { if (err) return rej(err); waiters.push({ res, rej }); }),
    detach: () => { sock.removeListener('data', onData); sock.removeListener('error', onErr); sock.removeAllListeners('close'); }
  };
}

async function smtpSend({ host, port, user, pass, from, to, subject, text, html, timeout = 30000, requireTls = true }) {
  const fromAddr = (/<([^>]+)>/.exec(from) || [null, from])[1];
  const bnd = 'b' + crypto.randomBytes(8).toString('hex');
  const msg = [
    'From: ' + encAddr(from), 'To: ' + to, 'Subject: ' + encHeader(subject), 'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + crypto.randomBytes(12).toString('hex') + '@' + (fromAddr.split('@')[1] || 'localhost') + '>',
    'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="' + bnd + '"', '',
    '--' + bnd, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(text)),
    '--' + bnd, 'Content-Type: text/html; charset=utf-8', 'Content-Transfer-Encoding: base64', '', wrap76(b64(html || text)),
    '--' + bnd + '--', ''
  ].join('\r\n');
  const secure = +port === 465;
  let sock = await new Promise((res, rej) => {
    const s = secure ? tls.connect({ host, port, servername: host }, () => res(s)) : net.connect({ host, port }, () => res(s));
    s.once('error', rej); s.setTimeout(timeout, () => s.destroy(new Error('SMTP bağlantı zaman aşımı')));
  });
  sock.setTimeout(timeout, () => sock.destroy(new Error('SMTP zaman aşımı')));
  let r = reader(sock);
  const cmd = async (line, ok) => {
    if (line != null) sock.write(line + '\r\n');
    const x = await r.next();
    if (!ok.includes(x.code)) throw new Error('SMTP ' + x.code + ': ' + x.text.slice(0, 200));
    return x;
  };
  const me = os.hostname() || 'localhost';
  try {
    await cmd(null, [220]);
    let ehlo = await cmd('EHLO ' + me, [250]);
    if (!secure && (requireTls || /STARTTLS/i.test(ehlo.text))) {
      if (!/STARTTLS/i.test(ehlo.text)) throw new Error('SMTP sunucusu STARTTLS sunmuyor; şifre düz metin gönderilmez (465 portunu deneyin)');
      await cmd('STARTTLS', [220]);
      r.detach();
      sock = await new Promise((res, rej) => { const s = tls.connect({ socket: sock, servername: host }, () => res(s)); s.once('error', rej); });
      sock.setTimeout(timeout, () => sock.destroy(new Error('SMTP zaman aşımı')));
      r = reader(sock);
      ehlo = await cmd('EHLO ' + me, [250]);
    }
    if (user) await cmd('AUTH PLAIN ' + Buffer.from('\0' + user + '\0' + (pass || '')).toString('base64'), [235]);
    await cmd('MAIL FROM:<' + fromAddr + '>', [250]);
    await cmd('RCPT TO:<' + to + '>', [250, 251]);
    await cmd('DATA', [354]);
    await cmd(msg.replace(/^\./gm, '..') + '\r\n.', [250]);
    sock.write('QUIT\r\n');
  } finally { setTimeout(() => sock.destroy(), 500); }
}

async function sendMail({ to, subject, text, html }) {
  if (process.env.MAIL_DEV === '1') { outbox.push({ to, subject, text, html, t: Date.now() }); if (process.env.MAIL_DEV_LOG === '1' || process.env.MAIL_DEV_LOG === '2') console.log('[e-posta-dev]', to, '|', subject, process.env.MAIL_DEV_LOG === '2' ? '| ' + String(text).replace(/\s+/g, ' ').slice(0, 200) : ''); return; }
  const host = process.env.SMTP_HOST;
  if (!host) { console.log(`[e-posta] SMTP ayarlı değil, gönderilmedi → ${to}: ${subject}`); throw new Error('SMTP ayarlı değil'); }
  await smtpSend({ host, port: +process.env.SMTP_PORT || 465, user: process.env.SMTP_USER, pass: process.env.SMTP_PASS || '', from: process.env.MAIL_FROM || process.env.SMTP_USER, to, subject, text, html });
}

module.exports = { sendMail, smtpSend, outbox };
