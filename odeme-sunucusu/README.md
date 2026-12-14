# Moda Event Club — PayTR bilet satışı kurulumu

Site GitHub Pages'te statik çalışıyor. PayTR'nin gizli anahtarı sitede duramayacağı için ödeme işlemleri bu klasördeki küçük sunucuda (Cloudflare Worker) yapılır. Sipariş kayıtları da Cloudflare D1 veritabanında tutulur. Ücretsiz katman bu iş için yeterli.

```
Müşteri → bilet.html → [Worker] /api/odeme-baslat → PayTR token → PayTR ödeme ekranı (iframe)
PayTR → [Worker] /api/paytr-bildirim → sipariş "ödendi" → bilet e-postası
Müşteri → odeme-basarili.html → biletim.html (QR) → kapıda kapi.html ile okutulur
```

## 1. PayTR başvurusu

1. paytr.com üzerinden **Moda Park Gıda Tur. Tic. Ltd. Şti.** adına üye işyeri başvurusu yapın.
2. Başvuruda site adresi olarak `www.modaeventclub.com` yazın. PayTR şu sayfaları kontrol eder; hepsi hazır:
   - Mesafeli satış ve ön bilgilendirme: `/mesafeli-satis.html`
   - İptal ve iade: `/iade-iptal.html`
   - KVKK / gizlilik: `/gizlilik.html`
3. **Önce** bu iki sayfadaki sarı `[...]` alanlarını doldurun: vergi dairesi/no, MERSİS no, telefon, varsa KEP adresi.
4. Onaydan sonra PayTR Mağaza Paneli → **Bilgi** sayfasından `Mağaza No`, `Mağaza Parola` (merchant_key) ve `Mağaza Gizli Anahtar` (merchant_salt) bilgilerini alın.

## 2. Cloudflare kurulumu (bir kez)

Bilgisayarınızda Node.js kurulu olmalı. Bu klasörde:

```bash
npx wrangler login                                   # Cloudflare hesabınızla giriş (ücretsiz hesap yeterli)
npx wrangler d1 create mec-bilet                     # çıkan database_id'yi wrangler.toml'a yazın
npx wrangler d1 execute mec-bilet --remote --file=schema.sql

npx wrangler secret put PAYTR_MERCHANT_ID            # Mağaza No
npx wrangler secret put PAYTR_MERCHANT_KEY           # Mağaza Parola
npx wrangler secret put PAYTR_MERCHANT_SALT          # Mağaza Gizli Anahtar
npx wrangler secret put YONETIM_SIFRE                # kapi.html için uzun bir şifre belirleyin

npx wrangler deploy                                  # çıkan adresi not edin: https://mec-odeme.modaeventclub.workers.dev
```

## 3. PayTR panel ayarı

PayTR Mağaza Paneli → **Destek & Kurulum → Ayarlar → Bildirim URL**:

```
https://mec-odeme.modaeventclub.workers.dev/api/paytr-bildirim
```

Bu adres doğru girilmezse ödeme alınır ama bilet "ödendi" olmaz.

## 4. Siteyi açma

`odeme-ayar.js` dosyasında:

```js
aktif: true,
api: "https://mec-odeme.modaeventclub.workers.dev",
```

GitHub'a gönderdiğiniz anda sitedeki "Yer ayır" butonları, bilet kimliği olan etkinliklerde **🎟️ Bilet al**'a döner. Bilet kimliği olmayan etkinlikler Instagram DM'e gitmeye devam eder.

## 5. Test → canlı

- `wrangler.toml` içinde `TEST_MODU = "1"` iken PayTR test kartlarıyla deneyin (PayTR panelinde listelidir). Gerçek para çekilmez.
- Her şey yolundaysa `TEST_MODU = "0"` yapın, `npx wrangler deploy` ile yeniden yayınlayın. PayTR panelinde mağazayı da canlı moda almanız gerekir.

## Yeni biletli etkinlik ekleme

1. `src/etkinlikler.js` listesine bir satır ekleyin (id, tarih, saat, fiyat, kontenjan…), sonra `npx wrangler deploy`.
2. `index.html` içindeki etkinlik satırına aynı kimliği yazın: `bilet: "kimlik"`.

Fiyat ve kontenjan yalnızca `etkinlikler.js`'ten okunur. Sitedeki yazı ("1.100 TL") yalnızca bilgi amaçlıdır.

## Bilet e-postası (isteğe bağlı)

PayTR bilet e-postası göndermez. Müşteriye bilet linki ödeme sonrası ekranda zaten gösterilir. E-postayla da gitmesi için:

1. resend.com'da ücretsiz hesap açın ve `modaeventclub.com` alan adını doğrulayın (DNS'e birkaç kayıt eklenir).
2. `npx wrangler secret put RESEND_API_KEY`
3. `wrangler.toml` içindeki `GONDEREN_EPOSTA` ve `BILDIRIM_EPOSTA` değerlerini kontrol edin, sonra `npx wrangler deploy`.

Her satışta size de `BILDIRIM_EPOSTA` adresine bir bildirim gelir.

## Kapıda kontrol

`www.modaeventclub.com/kapi.html` → yönetim şifresi. Bu sayfada:
- Android Chrome'da **QR okut** ile biletler kameradan okutulur, aynı bilet ikinci kez okutulursa uyarı verir.
- iPhone'da QR okuma tarayıcı tarafından desteklenmez. Sipariş numarasını elle girin ya da listeden **Giriş**'e basın.
- Seans bazında satılan, giriş yapan ve ciro görünür.

## İade

İadeyi PayTR Mağaza Paneli'nden yaparsınız. Bilet otomatik iptal olmaz. Şimdilik iade edilen siparişi kapı listesinde not alın. Gerekirse sonraki adımda "iade" düğmesi eklenebilir.

## Yerel test

```bash
node test/yerel-test.mjs
```

Sahte PayTR ve geçici veritabanıyla token, bildirim, kontenjan, bilet ve kapı akışlarını dener.
