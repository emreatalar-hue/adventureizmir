# Adventure İzmir – motosiklet kulübü sitesi

İzmir çıkışlı Pazar turları, 64 Ege rota önerisi, Türkiye geneli rota planlayıcı, hava ve Karayolları (KGM) yol durumu.

Bağımlılığı olmayan tek bir Node.js konteyneri:

- `server.js`: `public/` klasörünü sıkıştırarak (brotli/gzip) ve önbellek başlıklarıyla sunar.
- `api/`: üyelik arka ucu. E-postaya gelen 6 haneli kodla şifresiz giriş, başvuru ve yönetici onayı, katılım listeleri, yorumlar, haritaya fotoğraf, yol pasaportu. Veriler `DATA_DIR/uyelik.json` dosyasında, yani sunucunun kendi diskinde tutulur.
- `updater/`: her sabah 07:43'te (İstanbul) Open-Meteo hava tahminini ve KGM kapalı yollar listesini çeker ve `live.json` dosyasını yeniler. Pazartesileri OpenStreetMap akaryakıt, hastane ve jandarma noktalarını da yeniler (`osm.json`).

```
public/            sitenin kendisi (index.html, data/, img/)
  data/live.json   paketle gelen ilk veri; sunucu güncel sürümü DATA_DIR'e yazar
  data/osm.json    akaryakıt / hastane / jandarma (OSM)
  data/tr.json     planlayıcının Türkiye yol ağı (planlayıcı açılınca yüklenir)
  data/yer/NN.json il › ilçe › köy/mahalle listeleri
updater/
  live-update.js   veri betiği (claude.ai sürümündeki data/update.js ile aynı)
  run.js           betiği Node'da çalıştırır, doğrular, DATA_DIR'e yazar
  scheduler.js     günlük zamanlayıcı
tests/             npm test
```

## Easypanel'de yayına alma

1. **Servis:** `batipro` projesinde **+ Service → App** ile yeni bir uygulama oluşturun, adı `adventureizmir`.
2. **Kaynak:** **Source → GitHub**, depo `emreatalar-hue/adventureizmir`, dal `main`, Build Path `/`.
3. **Derleme:** **Build → Dockerfile** (dosya adı `Dockerfile`).
4. **Kalıcı disk:** Bu adım önemli; yoksa her yeniden yayında hava verisi paketle gelen eski sürüme döner. **Mounts → Add Volume**:
   - Name: `adventureizmir-var`
   - Mount Path: `/app/var`
5. **Alan adı:**
   - **Domains**'te alan adını ekleyin `adventureizmir.com` ve `www.adventureizmir.com` (ikisini de ekleyin; sunucu www'yu ana adrese 301 ile yönlendirir).
   - Port `3000`, HTTPS açık. Easypanel Let's Encrypt sertifikasını kendi alır.
6. **DNS:** Alan adının yönetim panelinde `A` kaydını (`@` ve `www`) sunucunun IP adresine yönlendirin.
7. **Otomatik yayın:** **Deploy**'a basın. **Auto Deploy**'u açarsanız `main`'e her gönderimde site kendiliğinden güncellenir.
8. **Kontrol:**
   - `https://adventureizmir.com/healthz` sayfası `{"ok":true,...}` döndürmeli.
   - Konteyner açıldıktan birkaç dakika sonra `guncelleme.live` alanında `tamam …` görünmeli.

### Ortam değişkenleri

Easypanel'de **Environment** sekmesine yazılır, ardından **Deploy** yapılır.

**Üyelik için gerekli:**

| Değişken | Örnek | Açıklama |
|---|---|---|
| `ADMIN_EMAILS` | *(boş bırakılabilir)* | Ek yönetici e-posta adresleri (virgülle ayrılabilir). `emreatalar@gmail.com` kodda kurucu yönetici olarak tanımlıdır; ayrıca yazmaya gerek yok. |
| `SMTP_HOST` | `smtp.gmail.com` | Giriş kodlarını gönderecek e-posta sunucusu |
| `SMTP_PORT` | `465` | 465 (SSL) ya da 587 (STARTTLS) |
| `SMTP_USER` | `uyelik@adventureizmir.com` | E-posta kullanıcı adı |
| `SMTP_PASS` | `…` | E-posta şifresi. Gmail'de normal şifre çalışmaz; Google Hesabı → Güvenlik → **Uygulama şifreleri**'nden alınan 16 haneli şifre yazılır. |
| `MAIL_FROM` | `Adventure İzmir <uyelik@adventureizmir.com>` | Gönderen adı ve adresi (SMTP hesabıyla aynı adres olmalı) |

SMTP ayarlanmazsa site açılır ama kimse giriş yapamaz: kod isteyen kişi "E-posta gönderilemedi" uyarısı görür.

**İsteğe bağlı:**

| Değişken | Varsayılan | Açıklama |
|---|---|---|
| `PUBLIC_URL` | `https://adventureizmir.com` | E-postalardaki bağlantılar |
| `UYELIK` | açık | `off` yazılırsa üyelik kapanır, bölümler "yakında" görünür |
| `PORT` | `3000` | Dinlenen port |
| `DATA_DIR` | `/app/var` | Canlı verinin yazıldığı kalıcı klasör |
| `UPDATE_TIME` | `07:43` | Günlük güncelleme saati (İstanbul) |
| `UPDATER` | açık | `off` yazılırsa güncelleyici çalışmaz |

## Yerelde çalıştırma

```
npm start            # http://localhost:3000
npm test             # testler (sunucu, veri dosyaları, güncelleyici; ağ gerektirmez)
npm run veri         # hava + KGM verisini şimdi yenile (internet gerekir)
npm run veri:osm     # OSM noktalarını da yenile (uzun sürer)
```

## Üyelik nasıl çalışır

1. **Giriş:** Ziyaretçi Hesabım sayfasında e-posta adresini yazar ve gelen 6 haneli kodu girer. Kod 10 dakika geçerlidir, tek kullanımlıktır; her ağ (IPv4 /24, IPv6 /64) bir kod için en çok 3 hatalı deneme yapabilir, sonra kod o ağdan geçersiz olur (başka ağdan yapılan yanlış denemeler üyenin kendi ağındaki hakkını yakmaz). Ağlardan bağımsız olarak bir koda toplam 10 yanlış girilince kod yalnız onu isteyen ağdan kullanılabilir. İlk girişte ad soyad istenir; oturum 60 gün açık kalır.
2. **Başvuru:** Üye motor bilgisini ve isteğe bağlı acil durum bilgilerini doldurup başvurur. Yöneticiye "Yeni üyelik başvurusu" e-postası gider.
3. **Onay:** Yönetici, Hesabım sayfasındaki yönetici panelinden onaylar. Üyeye "Üyeliğin onaylandı" e-postası gider ve şunlar açılır: tura katılım, haritaya fotoğraf, yorum, galeri, yol pasaportu ve kendi turları.
4. **Erişim kuralları sunucuda uygulanır:**
   - Onaysız kişi yalnızca kendi başvurusunu ve kişisel bilgilerini yazabilir.
   - Kişisel ve acil durum bilgilerini yalnızca kişinin kendisi ve yönetici görür.
   - E-posta adreslerini yalnızca yönetici görür.
   - Diğer kurallar `api/index.js` dosyasının başındaki `RULES` tablosundadır.
   - Onay bekleyen yurt dışı üye turları (Yol Pasaportu) ve bunlara eklenen fotoğraflar okuma yanıtlarından sunucuda da çıkarılır (`suz`, api/index.js): Türkiye sınırı `public/data/tr.json`'dan (`api/trsinir.js`, sayfadaki `inTR` ile aynı mantık); bağlantısı okunamayan (ör. sunucuda henüz çözülmemiş kısa bağlantı ya da tanınmayan adlı durak; adlar yalnız tam il/ilçe/yer adıyla eşleşir; koordinat ve adlar yalnız google.com/google.com.tr adresinin yol bölümünden okunur, sorgu ve # okunmaz) onaysız tur da gizlenir. Turlarda kullanılan kısa bağlantıların çözümü `S.gmt`'de noktalar olarak kalıcı tutulur (500 kayıtlık `S.gmc` önbelleğinden silinse de); tur silinince kaydı da silinir. Tur sahibi, yönetici ve fotoğrafı ekleyen her şeyi görür; telefon bildirimleri de aynı denetimi kullanır.
5. **Yedek:** `/app/var/uyelik.json` tüm üyelik verisidir; her kayıtta bir önceki sürüm `uyelik.json.bak` olarak saklanır. Easypanel'in volume yedeği ya da bu dosyanın düzenli kopyası yeterlidir.

Aynı `index.html` claude.ai'de de çalışır: orada üyelik claude.ai hesabıyla, burada e-posta koduyla yapılır. İki sürümün üye verileri ayrıdır.

## Giriş kodu koruması
- Kod istemeden önce tarayıcı küçük bir işlem kanıtı (proof-of-work) hesaplar: normalde ~0,2 sn, saldırı anında telefonda birkaç saniye. `AUTH_POW_BITS` (varsayılan 16) ve `AUTH_POW_HARD` (20).
- Formda görünmez bir bot tuzağı alanı vardır; dolduran isteğe kod gönderilmez.
- **Güvenilir ağlar:** üyenin daha önce başarıyla girdiği son 10 ağ bloğu (IPv4 /24, IPv6 /64) hesabına yazılır. Bu ağlardan gelen istekler adres başına tavanlara ve hatalı deneme kilitlerine takılmaz; böylece adresi bilen biri üyeyi dışarıda bırakamaz.
- Sınırlar: aynı adrese aynı ağdan 1 dk ara ve günde 3 kod; yabancı ağlardan adres başına günde 10; IP başına saatte 60, /64 (ya da /24) başına 120, IPv6 /48 başına 240; yeni (kayıtsız) adreslere IP başına saatte 10 (`AUTH_NEW_IP`), site geneli saatte 30 (`AUTH_NEW_H`), günde 200; toplam günde 400 e-posta (`AUTH_DAY_CAP`). Günlük sayaçlar dosyada tutulur; e-posta gönderilemezse sayaçlar geri alınır.
- Yeni istek, üyenin elindeki geçerli kodu geçersiz kılmaz (adres başına en çok 6 bekleyen kod, her biri 10 dk).
- Hatalı kod: aynı ağdan adres başına günde 20, adres başına günde 60 (güvenilir ağlar hariç); bu sayaçlar dosyada tutulur, yeniden başlatmada sıfırlanmaz. Kod doğrulamada IP ve ağ sınırı vardır. Bellekteki saatlik sayaç tablosu 200.000 anahtarı geçerse en uzun süredir kullanılmayanlar atılır.
- Kayıtsız adresler için yeni adres sınırı dolarsa yanıt kayıtlı adresle aynıdır (hangi adresin kayıtlı olduğu anlaşılmaz); günde 10 kez olursa yöneticiye uyarı gider.
- Kısa sürede çok sayıda kayıtsız adrese kod istenirse koruma moduna geçilir. Yönetici uyarı e-postaları günde en fazla 6.
- `TRUST_PROXY_HOPS`: önündeki güvenilen vekil sayısı (Easypanel/Traefik için 1, önüne Cloudflare eklenirse 2; geçersiz değerde 1). Konteyner portu dışarı açık olmamalı.
- `SECRET` ortam değişkenine uzun rastgele bir değer verilmesi önerilir; verilmezse sunucu kendi üretip veri dosyasında saklar.

## İsteğe bağlı şifre
- Üye ilk girişini e-posta koduyla yapar; isterse Hesabım → "🔑 Şifre"den bir şifre belirler, sonra başka cihazlarda "Üye girişi" sekmesinden e-posta + şifreyle girer. Kodla giriş her zaman yedek olarak kalır.
- Şifreler scrypt ile tuzlanıp saklanır; düz şifre hiçbir yerde tutulmaz. Şifre belirlenince diğer cihazlardaki oturumlar kapanır.
- Şifre denemesi de işlem kanıtı ister; IP başına saatte 20, ağ bloğu başına 40, IPv6 /48 başına 80 hatalı deneme. Aynı adrese aynı ağdan 24 saatte 10, toplamda 30 hatalı şifrede yabancı ağlardan şifreyle giriş 24 saat kapanır; üyenin güvenilir ağları ve kodla giriş açık kalır. Sayaçlar kayıtlı ve kayıtsız adreste aynı davranır.
- İlk şifre, e-posta koduyla girildikten sonraki 15 dakika içinde belirlenir. Değiştirme ve kaldırma mevcut şifreyi ister; şifresini unutan üye kodla girdikten sonra 15 dakika içinde mevcut şifre sorulmadan değiştirebilir. Şifre belirlenince, değişince ya da kaldırılınca üyeye e-posta gider. Değiştirme ve kaldırma diğer cihazlardaki oturumları kapatır; Hesabım'da 'Tüm cihazlardan çık' vardır.
- scrypt eşzamansız çalışır; aynı anda 2 hesap, fazlası 20 kişilik kuyrukta en çok 4 sn bekler.

## Üyelere özel: lastik seçici ve ekipman fırsatları
- **Lastik seçici** (Kulüp sayfası, onaylı üyelere): marka → model seçilince motolastik.com'un o motora ait lastik sayfası, ölçü seçilince ölçü arama sayfası açılır. Marka/model listesi `public/data/lastik.json` dosyasındadır (motolastik.com'dan alındı); yeni modeller için dosyanın yenilenmesi yeterlidir.
- **Ekipman fırsatları**: `updater/firsat.js` her gün hava güncellemesinden sonra Mototaş, Motomax, Motoruma, DRD Motorbikes ve ARS Motor'un marka/kategori liste sayfalarını gezer, en az %10 indirimli ürünleri `DATA_DIR/firsat.json` dosyasına yazar. Liste yalnızca onaylı üyelere ve yöneticiye `/api/firsat` üzerinden verilir; dosya henüz yoksa `updater/firsat-seed.json` gösterilir.
- Bir mağaza o gün okunamazsa önceki günün kayıtları tarihiyle birlikte gösterilir. Taramayı kapatmak için `FIRSAT=off`. Elle çalıştırma: `DATA_DIR=... node updater/firsat.js`.
- claude.ai sürümünde aynı liste artifact'teki `data/firsat.json` dosyasından okunur; o sürümde günlük tarama yoktur ve liste yalnızca arayüzde üyelere gösterilir (dosya bağlantıyla açılabilir; içerik mağazaların herkese açık fiyatlarıdır). Bu dosyayı `public/` altına koyma: sunucuda üyelik denetimi olmadan yayına çıkar.
