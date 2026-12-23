# Köy rotası kuyruğu (5 günde bir)

Rota Önerilerimiz'deki "Köy" rotaları `public/index.html` içindeki `window.D.routes` dizisindedir. Her birinin `t` alanı (YYYY-AA-GG) vardır. Site rotayı o tarihten itibaren gösterir ve ilk 5 gün "Yeni" rozetiyle listenin başına koyar (`const R=D.routes.filter(...)`, `YENI(r)`).

## Kurallar
- Çıkış ve dönüş İzmir · Forum Bornova (38.4497, 27.2116). Rota halka olur, dönüş farklı yoldan yapılır; `ov` (tekrar eden km) 30'un altında tutulur.
- Köy yollarından geçer ve asfalt ağırlıklıdır: toprak/stabilize bölümler toplam 3 km'yi geçmez.
- Uzunluk 250–380 km arasındadır. Program `plan100.schedule` ile kurulur: 13:00 lokanta (1 saat), çıkış/dönüş kademesi `pick_dep` ile seçilir (09:00→17:00; sığmazsa 08:00→18:00; o da sığmazsa 07:00→19:00; CLAUDE.md "Çıkış ve dönüş saati"), 100 km'de 10 dk mola, ortalama 100 km/sa (`min = km*0.6`).
- Öğle durağı `D.lunch` içinde bulunan bir kasaba olur. Yoksa Pazar açık 3 lokanta eklenir: `{n,id,r,c,sunTxt:"Pazar 09:00–21:00",open:true,few:c<50}`.
- Önceki köy rotalarındaki köy ve güzergâhlar tekrarlanmaz.
- `id`: `yk07`, `yk08`… sırayla. `no`: listenin son numarasından devam eder. `tag: 'Köy'`. Yayın tarihleri son `t`'den itibaren 5'er gün ekleyerek verilir.

## Veri (yerleşik tarayıcıdan, kabuk ağı kapalı)
- Güzergâh ve bacak km'leri: `router.project-osrm.org/route/v1/driving/...?overview=full&geometries=geojson`
- Yükseklik: `api.open-meteo.com/v1/elevation`. Km başına bir nokta, `el.length = km+1`.
- Hava: `api.open-meteo.com/v1/forecast` ile ara duraklar için 10 gün. Günlük toplama `ornek_build_yk.py` içindeki `sev` mantığıyla yapılır. Sitedeki gömülü `wx` 3 Aralık 2026 tabanlıdır (`DAYS`); canlı veri `live.json` `rwx` ile günlük güncellenir.
- Yüzey: Overpass (`overpass.kumi.systems`), `surface` unpaved/gravel/dirt/ground/track → `useg [{a,b,s:'unpaved',h}]`, `unp`.
- `geo`: 3 ondalık `[lon,lat]`, ardışık tekrarlar atılır. `tw` = km başına yön değişimi (°).
- Alan listesi ve hesaplar için `ornek_build_yk.py` örnek alınır (`ov`, `up`, `emax`, `emaxkm`, `steep`, `diff`, `poi`).

## Yayın
1. Rotaları `D.routes` sonuna ekle. Ara durakları `updater/live-update.js` içindeki `PTS.routes`'a da ekle.
2. `npm test`.
3. Kontrol ajanıyla denetle.
4. Commit (Türkçe) ve `git push origin <dal>:main`.
5. claude.ai artifact'ini (slug `4889c90b-e91f-4d52-98ad-f9e9dbea0f88`) üç yollu birleştirme ile yayınla. Artifact'teki diğer oturumun özellikleri korunur. Artifact'teki `data/update.js` `live-update.js` ile aynı tutulur.
