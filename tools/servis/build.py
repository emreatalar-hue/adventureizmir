"""Resmi yetkili servis listelerini sitedeki D.srv biçimine çevirir.

D.srv kaydı: [ad, [markalar], lat, lon, puan, yorum, adres, tel, place_id, yaklaşık(1|0), kaynak]
Kaynaklar: korlas.com.tr (Triumph, Ducati), kawasaki.com.tr, honda.com.tr,
bmw-motorrad.com.tr (borusanotomotiv), spormoto.com (KTM, Husqvarna; iki liste aynı),
yamaha-motor.eu (Türkiye bayi bulucu, motosiklet servisi olanlar), k-rides.com.tr (MV Agusta, Royal Enfield), rksmotor.com.tr (QJ Motor, Zontes, RKS; yalnız 'RKS Motor Servisi' olanlar).
Kullanım: python3 tools/servis/build.py public/index.html
Koordinatı olmayanlar Nominatim (OpenStreetMap) ile bulundu; 'n' işletme düzeyi,
diğerleri (sokak/mahalle/ilçe) yaklaşık. Yaklaşık kayıtlar, mevcut Google kaydıyla
aynı markada ve 1,5 km içinde eşleşirse o kaydın kesin konumunu alır.
"""
import json, math, re, sys, unicodedata

import os
D = os.path.dirname(os.path.abspath(__file__)) + '/'
SRC = [('honda', ['honda'], 'Honda Türkiye'), ('bmw', ['bmw'], 'BMW Motorrad Türkiye'),
       ('kawasaki', ['kawasaki'], 'Kawasaki Türkiye'), ('korlas', ['triumph', 'ducati'], 'Korlas'),
       ('ktm', ['ktm', 'husqvarna'], 'Spormoto'), ('yamaha', ['yamaha'], 'Yamaha Motor Türkiye'), ('kmotor', ['mv', 'enfield'], 'K-Rides'), ('rks', ['qj', 'zontes', 'rks'], 'RKS Motor')]
geo = {(f, i): (c, lv) for f, i, c, lv in json.load(open(D + 'geo.json'))}


def km(a, b):
    R = 6371; la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * R * math.asin(math.sqrt(h))


def norm(s):
    s = s.replace('İ', 'i').replace('I', 'ı').lower()
    s = unicodedata.normalize('NFKD', s.replace('ı', 'i'))
    return re.sub(r'[^a-z0-9]', '', ''.join(c for c in s if not unicodedata.combining(c)))


def title(s):
    """Büyük harfle yazılmış adı düzeltir. Türkçe harf içeren sözcükte I→ı, İ→i; içermeyende (RIDES, KAIZEN) I→i.
    3 harf ve altındaki sözcükler kısaltma sayılır (AG, ENG, KTM)."""
    if s.upper() != s:
        return s
    out = []
    for w in s.split(' '):
        core = re.sub(r'[^A-ZÇĞİÖŞÜ]', '', w)
        if len(core) <= 3 or not core:
            out.append(w); continue
        tr = bool(re.search('[ÇĞİÖŞÜ]', w))
        l = w.replace('I', 'ı').replace('İ', 'i').lower() if tr else w.replace('İ', 'i').lower()
        i = next((k for k, c in enumerate(l) if c.isalpha()), 0)
        first = {'i': 'İ', 'ı': 'I'}.get(l[i], l[i].upper()) if tr else l[i].upper()
        out.append(l[:i] + first + l[i + 1:])
    return ' '.join(out)


ABBR = {'Cr', 'Ckf', 'Td', 'Gzd', 'Mbk', 'Nvs', 'Clk', 'Ykm', 'Ns', 'Bkf', 'Efk', 'Ht', 'Tr', 'Mk', 'Ogz', 'Hsn', 'Mstf'}


def rks_name(n):
    n = re.sub(r'\s*(Ltd\.?\s*Şti\.?|Limited Şirketi|A\.Ş\.?|Anonim Şirketi|D\.T\.M\.?|A\.V\.M\.?|Adi Ortaklığı|San\. ve Tic\.|Tic\.)\s*$', '', n).strip(' -')
    n = re.sub(r'\s*(Ltd\.?\s*Şti\.?|A\.Ş\.?)\s*$', '', n).strip(' -')
    return ' '.join(w.upper() if w in ABBR else w for w in n.split())


def tel(t):
    t = re.sub(r'[^0-9]', '', t or '')
    if not t:
        return None
    if t.startswith('90'):
        t = t[2:]
    if t.startswith('0'):
        t = t[1:]
    if len(t) == 7 and t.startswith('444'):
        return '444 ' + t[3:5] + ' ' + t[5:]
    if len(t) == 10:
        return '0' + t[:3] + ' ' + t[3:6] + ' ' + t[6:8] + ' ' + t[8:]
    return t


RKS_MAX = 3  # Emre'nin kararı (2026-12-10): yalnız RKS kaynaklı (QJ Motor/Zontes/RKS) servislerden her ilde en çok 3


def il_of(adr):
    p = [x.strip() for x in (adr or '').split('/') if x.strip()]
    return p[-1] if p else ''


def rks_limit(out):
    """Yalnız RKS kaynaklı servislerde her il için en çok RKS_MAX kayıt bırakır. Önce Google puanı (puan, yorum sayısı);
    puan yoksa servisin en çok olduğu ilçelerden birer tane (kesin konumlu kayıt önce)."""
    only = lambda o: o[10] == 'RKS Motor' and set(o[1]) <= {'qj', 'zontes', 'rks'}
    groups = {}
    for o in out:
        if only(o): groups.setdefault(il_of(o[6]), []).append(o)
    drop = set()
    for il, L in groups.items():
        if len(L) <= RKS_MAX: continue
        rated = sorted([o for o in L if o[4]], key=lambda o: (-(o[4] or 0), -(o[5] or 0), o[0]))
        pick = rated[:RKS_MAX]
        rest = sorted([o for o in L if o not in pick], key=lambda o: o[0])
        if len(pick) < RKS_MAX and rest:
            # puan yoksa: servisin en çok olduğu ilçelerden (genellikle merkez) birer tane; kesin konumlu kayıt önce
            ilce = lambda o: ((o[6] or '').split('/')[-2].strip().split()[-1:] or [''])[0] if (o[6] or '').count('/') >= 1 else ''
            cnt = {}
            for o in L: cnt[ilce(o)] = cnt.get(ilce(o), 0) + 1
            used = {ilce(o) for o in pick}
            for o in sorted(rest, key=lambda o: (-cnt[ilce(o)], ilce(o), o[9], o[0])):
                if len(pick) >= RKS_MAX: break
                if ilce(o) in used: continue
                pick.append(o); used.add(ilce(o))
            for o in sorted(rest, key=lambda o: (o[9], o[0])):
                if len(pick) >= RKS_MAX: break
                if o not in pick: pick.append(o)
        drop.update(id(o) for o in L if o not in pick)
    kept = [o for o in out if id(o) not in drop]
    print('RKS: il başına en çok', RKS_MAX, '→', sum(1 for o in kept if only(o)), 'kayıt kaldı,', len(drop), 'çıkarıldı', file=sys.stderr)
    return kept


def main(html):
    s = open(html).read()
    i = s.index('"srv":[') + 6; dep = 0
    for k in range(i, len(s)):
        if s[k] == '[': dep += 1
        elif s[k] == ']':
            dep -= 1
            if dep == 0: break
    old = json.load(open(D + 'google.json'))  # eski Google Haritalar kayıtları (puan + kesin konum için)
    covered = {'honda', 'bmw', 'kawasaki', 'triumph', 'ducati', 'ktm', 'yamaha', 'mv'}
    keep = [x for x in old if not set(x[1]) & covered]
    gold = [x for x in old if set(x[1]) & covered]
    out = []
    for f, brands, src in SRC:
        for j, r in enumerate(json.load(open(D + f + '.json'))):
            name, adr, t, c = r[0], r[1], r[2], r[3]
            ap = 0
            if not c:
                g = geo.get((f, j))
                if not g:
                    print('konum yok', f, name, file=sys.stderr); continue
                c, lv = g
                ap = 0 if lv == 'n' else 1
            lat, lon = c[1], c[0]
            if f == 'rks': name = rks_name(name)
            rec = [title(name), list(brands), round(lat, 5), round(lon, 5), None, 0, adr, tel(t), None, ap, src]
            # mevcut Google kaydıyla eşleştir (puan + kesin konum)
            best = None
            for x in gold:
                if not set(x[1]) & set(brands): continue
                d = km((lat, lon), (x[2], x[3]))
                nm = norm(name)[:6] and norm(name)[:6] in norm(x[0])
                lim = 6 if nm else (1.5 if not ap else 0)
                if d <= lim and (best is None or d < best[0]): best = (d, x)
            if best:
                x = best[1]; rec[4], rec[5], rec[8] = x[4], x[5], x[8]
                if ap: rec[2], rec[3], rec[9] = x[2], x[3], 0
            # resmi kaynaklar arası tekrarları birleştir (aynı ad, 3 km)
            tn = re.sub(r'\D', '', rec[7] or '')[-10:]
            dup = next((o for o in out if src not in o[10] and ((norm(o[0])[:8] == norm(rec[0])[:8] and km((o[2], o[3]), (rec[2], rec[3])) < 3) or (len(tn) == 10 and re.sub(r'\D', '', o[7] or '')[-10:] == tn and km((o[2], o[3]), (rec[2], rec[3])) < 5))), None)
            if dup:
                dup[1] = sorted(set(dup[1]) | set(brands), key=lambda b: ['yamaha','honda','bmw','kawasaki','triumph','ducati','ktm','husqvarna','mv','enfield','qj','zontes','rks'].index(b))
                dup[10] = dup[10] + ', ' + src if src not in dup[10] else dup[10]
                if dup[9] and not rec[9]: dup[2], dup[3], dup[9] = rec[2], rec[3], 0
                if not dup[4] and rec[4]: dup[4], dup[5], dup[8] = rec[4], rec[5], rec[8]
                continue
            out.append(rec)
    out = rks_limit(out)
    seen = {}
    for o in out:
        if True:
            pk = (o[2], o[3]); n = seen.get(pk, 0); seen[pk] = n + 1
            if n: o[2] = round(o[2] + 0.0018 * n, 5)
    for x in keep:
        out.append(list(x) + [0, 'Google Haritalar'])
    new = json.dumps(out, ensure_ascii=False, separators=(',', ':'))
    s = s[:i] + new + s[k + 1:]
    open(html, 'w').write(s)
    from collections import Counter
    print('eski', len(old), 'yeni', len(out), 'yaklaşık', sum(1 for x in out if x[9]), 'puanlı', sum(1 for x in out if x[4]))
    print(Counter(b for x in out for b in x[1]))


main(sys.argv[1])
