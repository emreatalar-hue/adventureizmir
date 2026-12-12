# Adventure İzmir – çalışma kuralları

Site Türkçedir; tüm metin, commit mesajı ve rapor Türkçe yazılır. Yer adları Türkçe yazılır.

## Yapı
- Alan adı: https://adventureizmir.com (Easypanel, `batipro` projesi, `adventureizmir` servisi). Sağlık/veri durumu: https://adventureizmir.com/healthz
- Sitenin tamamı `public/index.html` içindedir: tek sayfa, `#anasayfa`, `#turlar`, `#rotalar`, `#planla`, `#pasaport`, `#kulup`, `#hesap` görünümleri.
- Veri dosyaları `public/data/`, görseller `public/img/` altındadır.
- Aynı site claude.ai'de bir artifact olarak da yayındadır: slug `4889c90b-e91f-4d52-98ad-f9e9dbea0f88`, herkese açık.
  - `index.html`'deki bir değişiklik iki yerde de çalışmalıdır.
  - Bu sunucuda `index.html`'e `/api/client.js` eklenir. Bu betik `window.claude.use('db'|'user')` arayüzünü `api/` arka ucuyla sağlar ve `window.__ADVSRV` bayrağını koyar; sitede bu `SRV` modudur (e-posta koduyla giriş).
  - claude.ai'de `window.claude` platformdan gelir. İkisi de yoksa (`SOLO`, örneğin yalnız statik barındırma) üyelik bölümleri "yakında" görünür.
  - Erişim kuralları `api/index.js` içindeki `RULES` tablosundadır; artifact'in db kurallarıyla aynı anlamı taşır. Kural değişirse ikisi de güncellenir.
  - Üyelik verisi `DATA_DIR/uyelik.json` dosyasındadır; bu dosyayı elle düzenleme, sunucu çalışırken üzerine yazar.
- `updater/live-update.js`, artifact'teki `data/update.js` ile aynı dosyadır; biri değişirse diğeri de güncellenir.

## Değişiklik yaparken
- Gönderimden önce `npm run kontrol` çalıştırılır (sözdizimi, Dockerfile, testler, sunucu açılışı, 95 MB veriyle bellek); `npm test` de geçmelidir.
- Bellek (Emre'nin kararı, 2026-12-10): Easypanel'de servis bellek limiti 1024 MB. Dockerfile'da Node yığını 640 MB (`NODE_OPTIONS`), üyelik verisi en çok 100 MB (`UYELIK_MAX_MB`); sınır dolunca yalnız belgeyi büyütmeyen yazımlar kabul edilir. Veri parça parça yazılır (`writeJson`). Durum: /healthz `bellekMB`, `uyelikMB`.
- Gönderimden önce `npm test` geçmelidir. Ayrıca her `<script>` bloğu `new Function` ile sözdizimi açısından denetlenir (test bunu yapar).
- Konsepti ve tasarımı bozmayan, küçük ve hedefli değişiklikler yapılır. Büyük kararlar Emre'ye sorulur.
- Commit mesajları Türkçe ve açıklayıcı olur. `main`'e her gönderim Easypanel'de kendiliğinden yayına çıkar: GitHub deposundaki webhook (yalnız push, JSON) Easypanel'in "Dağıtım Tetikleyicisi" adresini çağırır (2026-12-10'da kuruldu). Easypanel dağıtımları sıraya alır; başka servisler dağıtılıyorsa birkaç dakika sürebilir.

## Tur kuralları (Emre'nin kalıcı kuralları)
- Ortalama hız 100 km/sa. Google Maps rotalarının kendi başlangıç ve bitişi kullanılır, çıkış 09:00. Her böyle haritada konvoy gösterilir.
- Lokantaya varış 13:00, orada 1 saat kalınır. Forum Bornova dönüşü 17:00. Her 100 km'de 10 dakikalık bir mola verilir.
- Ödemiş durağında ve yemek satırlarında Kültür Cafe "Adventure İzmir Üyesidir" rozetiyle gösterilir.
- Perşembe buluşmaları iki haftada bir yapılır; ilki 2026-12-03, yer 288 Pub & Kitchen (Bayraklı).
- Üyelerin kişisel ve acil durum bilgileri yalnızca yönetici içindir. İstisna (Emre'nin kararı, 2026-12-07): telefon numarası, adventureizmir.com'daki Üyeler listesinde onaylı üyelere görünür (`uye/{uid}.tel`, yalnız SRV modunda yazılır; claude.ai kopyasında telefon gösterilmez çünkü oradaki db kuralları onaylı üye sınırı koyamaz).
- Grup turları (Emre'nin kararı, 2026-12-08): onaylı her üye tur açar, katılım sınırı yok. Katılan herkes görünür (Emre'nin kararı, 2026-12-11): yeni katılımcı canlı haritadaki listede konumu yokken de adıyla "katıldı" olarak çıkar ve turu açana 🔔/telefon bildirimi gider (kendi katılımı hariç; gece bekletilir, katılan başına günde en çok 3). Canlı konumu yalnız o turun katılımcıları görür (yönetici de katılmadan göremez). Konumlar yalnız sunucu belleğinde tutulur, tur bitince silinir. 5 dakikadan uzun durma haritada işaretlenir, bildirim gönderilmez. Yalnız SRV modunda çalışır (`api/grup.js`, `/api/grup`); claude.ai kopyasında bilgi notu görünür. Site ekran açıkken çalışır. Telefon kilitliyken paylaşım ücretsiz OwnTracks uygulamasıyla yapılır (Emre'nin kararı, 2026-12-08): `/api/ot` (HTTP Basic, üyeye özel anahtar), konum yalnız üyenin "uygulamadan paylaş"ı açtığı ve süren turlara yazılır, tur yoksa atılır.
- Kulüp turlarında kontenjan ve yedek liste yoktur (Emre'nin kararı, 2026-12-12); katılan herkes listede görünür (`regRender`). Eski `pub/kontenjan` belgesi okunmaz.
- Kulüp kuralları: günübirlik sürüş her ayın ilk Pazarı; ana gruba geçiş en az 3 organizasyon (2'si sürüş) ve eğitimle olur.
- Instagram: sunucu 6 saatte bir @adventure.izmir paylaşımlarını `DATA_DIR/ig.json`'a yazar (`updater/instagram.js`); her turun altında Instagram kutusu (`igTourHTML`) bulunur.
- Ana sayfadaki "Grubun Tavsiyesi" (`TAV` / `tavHTML()` in `index.html`): sıradaki tur yokken (`PZDONE()`) gösterilir; Ege'de bir antik kent, yakınındaki lokantalar (site verisindeki `D.lunch` kayıtları) ve altında grubun blog yazısı. Yeni bir tur eklenince kendiliğinden gizlenir; o turdan sonra eski tavsiye kaldırılır ve yerine yenisi (farklı bir antik kent) yazılır. Grubun yazısı (blog) sayfada tam genişlikte yazılır; sonraki tüm tavsiye yazıları da aynı düzende olur ve her yeni turdan sonra daha önce tanıtılmamış farklı bir yer tanıtılır.
- Üye turları (Yol Pasaportu, Emre'nin kararları, 2026-12-08):
  - Tur tek yön eklenir; uyarı "Kendi turların" bölümündedir.
  - Katılımcı sayısında sınır yoktur (Emre'nin kararı, 2026-12-11); yalnız onaylı üyeler eklenir, tek üst sınır pasaport belgesinin boyutudur (`LIMIT.ppx`, aşılınca `pxErrTx` uyarısı).
  - Tura sonradan üye eklenebilir. Tur sahibi ve yönetici "👥 Üyeler" ile ekler ya da çıkarır (`item.w`, çıkarılanlar `item.wx`). Üye "🙋 Ben de vardım" ile kendini ekler (`ppx/{uid}.kt`, "sahip|t").
  - Yalnız Türkiye içi turlar serbesttir. Türkiye dışına çıkan tur, yönetici onaylayana dek yalnız sahibine ve yöneticiye görünür. Onaylar `pub/pxok.k` belgesindedir, yalnız yönetici yazar. Denetim için `inTR`, `pxDis` kullanılır. Sunucu da süzer (`suz`, api/index.js): `pub/pxok`'ta onayı olmayan Türkiye dışı turlar ve bunlara ait fotoğraflar, sahip/yönetici/(fotoğrafta) ekleyen dışındakilere verilmez; sınır `public/data/tr.json`'dan (`api/trsinir.js`, `inTR` ile aynı), bağlantısı okunamayan onaysız tur da gizlenir (varsayılan red: yalnız google.com/google.com.tr adreslerinin dir/place/search/@ biçimleri ve yol bölümü okunur, sorgu ve # okunmaz, resmi api=1 yalnız izinli parametrelerle, api=1'de yer kimliği (`*_place_id`) varsa okunamayan; data içindeki yer kimliği (`!1s`) tek başına engel değildir, karar koordinatlara göre verilir (Emre'nin kararı, 2026-12-11); adlı duraklar yalnız tam il/ilçe/yer adıyla eşleşir, tanınmayan ad varsa tur gizlenir; turlarda kullanılan kısa bağlantıların çözümü `S.gmt`'de kalıcıdır); telefon bildirimleri (`mtour`, `memberTour`) aynı denetimi kullanır, onaysız yurt dışı tur hiç duyurulmaz. Sunucunun gizlediği turlar sahibine ve yöneticiye `_ob` işaretiyle gelir (yazımda saklanmaz); sayfada `pxDis` bunları da onay bekleyen sayar: sahibi "⏳ Yönetici onayı bekliyor" notunu, yönetici "✓ Onayla" düğmesini ve "🔍 Tur denetimi"nde kaydını görür (claude.ai kopyasında `_ob` yoktur).
  - Üye turlarına fotoğraf (Emre'nin isteği, 2026-12-10): kartta "📷 Fotoğraf" → tam ekran harita (`pxFotoOpen`, `#pxfo`). Anahtar `px|sahip|t` (Google Maps turu) ya da `pr|sahip|kimlik` (planlayıcı rotası). Bu fotoğraflar yalnız onaylı üyelere görünür; tur silinmişse gizli; onay bekleyen yurt dışı turunkiler yalnız sahibine, ekleyene ve yöneticiye (`fotoVis`); duyurulamayan turlara telefon bildirimi gitmez (`mtour`, api/push.js).
  - Relive bağlantısından rota okunamaz; turda yalnız "▶ Relive" düğmesi olarak saklanır (`item.r`).
- Bildirimler (Emre'nin kararları, 2026-12-10): yalnız sağ üstteki 🔔 zilde (`#nbBtn`, `#nbPanel`); ana sayfada kart yok. Zil herkese görünür: kulüp turu, rota önerisi, İzmir ilindeki KGM kayıtları ve İzmir için kar/buzlanma/yağmur uyarıları herkese; yeni üye, üye turu, grup turu ve fotoğraf bildirimleri yalnız onaylı üyelere. Olay bildirimleri yalnız olduğu gün görünür (günü geçince kalkar); hava ve kulüp turu o gün geçince kalkar. Bildirime tıklayınca içeriğe gidilir (`#git/…`, `nbDeep`). Kod `nbItems`/`nbBuild` (index.html); okundu bilgisi tarayıcıda (`store.nbK`). "Tümünü okundu say"dan sonra hava, KGM, kulüp turu ve rota önerisi panelden kalkar (`store.nbH`), yalnız üyelerin hareketleri tarih sırasıyla (yeni üstte) kalır; okunmamış yeni bir genel bildirim en üstte çıkar (Emre'nin kararı, 2026-12-11). Perşembe buluşması (Emre'nin kararı, 2026-12-12): buluşma haftasında 3, 2, 1 gün kala ve buluşma günü ("Beklenen gün geldi!" + motive metin) her sabah 07:00'den itibaren zilde, mekan adı, adres/saat ve harita bağlantısıyla, herkese (`nbBul`); mekan son buluşmadan sonra değiştiyse kırmızı satır (`pub/bilgi.yerEski`/`yerT`, yönetici kaydederken yazılır; `yerEski` hep son buluşmadaki mekandır). Onay zamanları `pub/onayli.at`'ta (son 45 gün, saate yuvarlanmış). Hava/KGM verisi 2 günden eskiyse uyarı gösterilmez.
- Telefona anlık bildirim (Emre'nin kararı, 2026-12-10): Web Push, yalnız SRV modunda (`api/push.js`, `/api/push/*`, `public/sw.js`). Üye türleri seçer: uye, tur, foto, kgm, hava (`S.push[uid].pr`, bütün cihazlarda geçerli). Yalnız onaylı üyelere gider; olayı yapan kendi bildirimini almaz. Gece 22:30–07:00 bekletilir. Üye başına günlük sınır: tur 3, grup turu 3, fotoğraf 5. VAPID anahtarı `uyelik.json`'da (`S.vapid`) ya da `VAPID_PUBLIC`/`VAPID_PRIVATE` ortamında; değişirse eski abonelikler çalışmaz. `nbIn`/`nbIzKgm`/`nbWxDays` index.html ve api/push.js'de birebir aynı tutulur (test denetler). iPhone'da site ana ekrana eklenmeden push çalışmaz.
- RKS servisleri (Emre'nin kararı, 2026-12-10): yalnız RKS kaynaklı (QJ Motor/Zontes/RKS) servislerden her ilde en çok 3 gösterilir (`rks_limit`, tools/servis/build.py). Önce Google puanı; RKS kayıtlarında puan olmadığı için şimdilik servisin en yoğun olduğu ilçelerden birer tane (Emre: "şimdilik ilçeye göre kalsın"). Başka markayla birleşik kayıtlar sınıra girmez.
- Fotoğraflar (Emre'nin kararı, 2026-12-11): haritaya yüklenen bütün fotoğraflar (`fa`–`fd`) yalnız onaylı üyelere görünür. Sunucuda `FOTOM` kuralı (okuma `member`, kişi kendi belgesini okur); claude.ai kopyasında okuma `interact` (giriş yapan) çünkü orada onaylı üye düzeyi yok; sayfada `fotoVis` onaysızlara göstermez. Galeri (Instagram) bağlantıları (`gal`) ve kulübün Instagram kutusu herkese açık kalır.
- Yetkili servisler resmi marka listelerinden alınır. Kaynaklar ve üretim `tools/servis/` altındadır (`python3 tools/servis/build.py public/index.html`).
- Yol Pasaportu ve üye turları alanında yapılan her değişiklikten sonra denetim ajanı çalıştırılır; bulduğu sorunlar düzeltilmeden yayınlanmaz (Emre'nin kararı, 2026-12-08). Sitede yönetici için "🔍 Tur denetimi" paneli (`pxAudit`) her açılışta bütün üye turlarını denetler.

<!-- EKIP-MODU:BASLANGIC -->
## Ekip modu (Emre'nin kalıcı kuralı)

Bu depodaki her iş aşağıdaki zincirle yapılır. Ana oturum **şef ajandır**; alt ajanlar `.claude/agents/` altındadır.

1. **Şef:** İşin boyutunu belirler. Küçük iş (tek metin, tek düzeltme) → PM atlanır. Büyük iş (birden çok sayfa, yeni bölüm, yeniden tasarım, veri/entegrasyon) → tam zincir. Geri alınması zor kararlar Emre'ye sorulur.
2. **PM (`pm`):** Görevleri, sorumlu uzmanı, ölçülebilir kabul kriterlerini ve paralel çalışabilecek işleri çıkarır.
3. **Uzmanlar:** `gelistirici` (kod, veri, yönlendirme), `icerik-seo` (metin, SEO, çeviri), `tasarim` (düzen, görsel, mobil). Birbirinden bağımsız görevler paralel yürütülür. Uzmanlar yayınlamaz.
4. **Kontrol (`kontrol`), zorunlu:** İşi yapan ajandan ayrı, onun çalışmasını görmemiş taze bir ajan; yalnız talep, kabul kriterleri ve değişiklik verilir. **ONAY** ya da **RET + gerekçe** döner. RET → uzmana geri, düzelt, yeni bir kontrol ajanıyla tekrar. En çok 3 tur; geçmezse Emre'ye bildirilir.
5. **Yayın:** Yalnız ONAY alan değişiklik `main`'e gönderilir (her push otomatik yayına çıkar). Gönderimden önce depo kontrolü: `npm run kontrol && npm test`.
6. **Kapanış:** Emre'ye kısa özet: ne değişti, kontrol sonucu, yayında mı.

Her ajan sıfırdan başlar: ona bu dosyadaki site kurallarını ve görevi eksiksiz ama öz ver. Kontrol aşaması hiçbir zaman atlanmaz.
<!-- EKIP-MODU:BITIS -->
