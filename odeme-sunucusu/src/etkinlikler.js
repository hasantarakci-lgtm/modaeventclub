// BİLETLİ ETKİNLİKLER
// Fiyat ve kontenjan BURADAN okunur (sitedeki yazı değil). Böylece kimse tarayıcıda fiyatı değiştirip ucuza bilet alamaz.
//
// Yeni biletli etkinlik eklemek için bu listeye bir satır ekleyin, sonra index.html'deki etkinliğe aynı kimliği
// `bilet: "..."` olarak yazın. Bu dosyayı değiştirdikten sonra sunucuyu yeniden yayınlayın: npx wrangler deploy
//
// id        : yalnızca küçük harf, rakam ve tire (ör. "cupcake-2026-12-18-1600")
// tarih     : "YIL-AY-GÜN"
// saat      : "16:00–18:00" gibi; satış başlangıç saatinden SATIS_KAPANIS_DK dakika önce kapanır
// fiyat     : bir biletin fiyatı, TL (KDV dahil)
// bilet_adi : biletin ne kapsadığı (ör. "Ebeveyn + Çocuk")
// kontenjan : satılabilecek toplam bilet
// en_fazla  : tek siparişte alınabilecek en fazla bilet

export const SATIS_KAPANIS_DK = 60;

export const ETKINLIKLER = [
  { id: "cupcake-2026-12-18-1600", ad: "Ebeveyn & Çocuk Cupcake Atölyesi", tarih: "2026-12-18", saat: "16:00–18:00", yer: "Nevada Coffee Moda", fiyat: 1100, bilet_adi: "Ebeveyn + Çocuk", kontenjan: 10, en_fazla: 4 },
  { id: "cupcake-2026-12-18-2000", ad: "Ebeveyn & Çocuk Cupcake Atölyesi", tarih: "2026-12-18", saat: "20:00–22:00", yer: "Nevada Coffee Moda", fiyat: 1100, bilet_adi: "Ebeveyn + Çocuk", kontenjan: 10, en_fazla: 4 },
  { id: "cupcake-2026-12-26-1300", ad: "Ebeveyn & Çocuk Cupcake Atölyesi", tarih: "2026-12-26", saat: "13:00–15:00", yer: "Nevada Coffee Moda", fiyat: 1100, bilet_adi: "Ebeveyn + Çocuk", kontenjan: 10, en_fazla: 4 },
  { id: "cupcake-2026-12-26-1600", ad: "Ebeveyn & Çocuk Cupcake Atölyesi", tarih: "2026-12-26", saat: "16:00–18:00", yer: "Nevada Coffee Moda", fiyat: 1100, bilet_adi: "Ebeveyn + Çocuk", kontenjan: 10, en_fazla: 4 },
  { id: "cupcake-2026-12-26-2000", ad: "Ebeveyn & Çocuk Cupcake Atölyesi", tarih: "2026-12-26", saat: "20:00–22:00", yer: "Nevada Coffee Moda", fiyat: 1100, bilet_adi: "Ebeveyn + Çocuk", kontenjan: 10, en_fazla: 4 },
];
