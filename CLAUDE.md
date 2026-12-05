# Adventure İzmir – çalışma kuralları

Site Türkçedir; tüm metin, commit mesajı ve rapor Türkçe yazılır. Yer adları Türkçe yazılır.

## Yapı
- Alan adı: https://adventureizmir.com (Easypanel, `batipro` projesi, `adventureizmir` servisi). Sağlık/veri durumu: https://adventureizmir.com/healthz
- Sitenin tamamı `public/index.html` içindedir: tek sayfa, `#anasayfa`, `#turlar`, `#rotalar`, `#planla`, `#pasaport`, `#kulup`, `#hesap` görünümleri.
- Veri dosyaları `public/data/`, görseller `public/img/` altındadır.
- Aynı site claude.ai'de bir artifact olarak da yayındadır: slug `4889c90b-e91f-4d52-98ad-f9e9dbea0f88`, herkese açık.
  - `index.html`'deki bir değişiklik iki yerde de çalışmalıdır.
  - `window.claude` varsa üyelik özellikleri açıktır (claude.ai). Yoksa (`SOLO` modu, bu sunucu) üyelik bölümleri "yakında" olarak görünür.
- `updater/live-update.js`, artifact'teki `data/update.js` ile aynı dosyadır; biri değişirse diğeri de güncellenir.

## Değişiklik yaparken
- Gönderimden önce `npm test` geçmelidir. Ayrıca her `<script>` bloğu `new Function` ile sözdizimi açısından denetlenir (test bunu yapar).
- Konsepti ve tasarımı bozmayan, küçük ve hedefli değişiklikler yapılır. Büyük kararlar Emre'ye sorulur.
- Commit mesajları Türkçe ve açıklayıcı olur. `main`'e gönderim Easypanel'de yayına çıkar (Auto Deploy açıksa).

## Tur kuralları (Emre'nin kalıcı kuralları)
- Ortalama hız 100 km/sa. Google Maps rotalarının kendi başlangıç ve bitişi kullanılır, çıkış 09:00. Her böyle haritada konvoy gösterilir.
- Lokantaya varış 13:00, orada 1 saat kalınır. Forum Bornova dönüşü 17:00. Her 100 km'de 10 dakikalık bir mola verilir.
- Ödemiş durağında ve yemek satırlarında Kültür Cafe "Adventure İzmir Üyesidir" rozetiyle gösterilir.
- Perşembe buluşmaları iki haftada bir yapılır; ilki 2026-12-03, yer 288 Pub & Kitchen (Bayraklı).
- Üyelerin kişisel ve acil durum bilgileri yalnızca yönetici içindir.
