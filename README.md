# Adventure İzmir – motosiklet kulübü sitesi

İzmir çıkışlı Pazar turları, 64 Ege rota önerisi, Türkiye geneli rota planlayıcı, hava ve Karayolları (KGM) yol durumu.

Bağımlılığı olmayan tek bir Node.js konteyneri:

- `server.js`: `public/` klasörünü sıkıştırarak (brotli/gzip) ve önbellek başlıklarıyla sunar.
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

### Ortam değişkenleri (isteğe bağlı)

| Değişken | Varsayılan | Açıklama |
|---|---|---|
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

## Üyelik bölümü

Sitenin üyelik özellikleri şu an yalnızca claude.ai'deki sürümde çalışıyor; bu özellikler katılım listesi, haritaya fotoğraf, yorumlar, yol pasaportu ve yönetici paneli. Bu sunucuda bu bölümler "Üyelik yakında" olarak görünür.

İkinci aşamada aynı sunucuya küçük bir arka uç eklenecek: e-posta koduyla şifresiz giriş ve veritabanı. O zaman veriler Türkiye'deki sunucuda tutulacak ve KVKK metni buna göre güncellenecek.
