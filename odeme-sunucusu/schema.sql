-- Moda Event Club bilet satış veritabanı (Cloudflare D1)
-- Kurulum: npx wrangler d1 execute mec-bilet --remote --file=schema.sql

CREATE TABLE IF NOT EXISTS siparisler (
  no            TEXT PRIMARY KEY,          -- PayTR merchant_oid (yalnızca harf ve rakam)
  etkinlik      TEXT NOT NULL,             -- etkinlikler.js içindeki id
  adet          INTEGER NOT NULL,
  tutar_kurus   INTEGER NOT NULL,          -- toplam tutar x 100
  ad            TEXT NOT NULL,
  eposta        TEXT NOT NULL,
  telefon       TEXT NOT NULL,
  notlar        TEXT,
  durum         TEXT NOT NULL DEFAULT 'bekliyor',  -- bekliyor | odendi | basarisiz | iade
  bilet_kodu    TEXT,                      -- ödeme onaylanınca üretilir; QR ve bilet linkinde kullanılır
  hata          TEXT,
  ip            TEXT,
  olusturma     INTEGER NOT NULL,          -- unix ms
  odeme_zamani  INTEGER,
  giris_zamani  INTEGER                    -- kapıda okutulduğu an
);

CREATE INDEX IF NOT EXISTS ix_siparis_etkinlik ON siparisler (etkinlik, durum);
