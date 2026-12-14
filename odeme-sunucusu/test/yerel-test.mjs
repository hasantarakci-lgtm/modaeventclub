// Yerel test: D1 yerine node:sqlite, PayTR yerine sahte sunucu. Çalıştırma: node test/yerel-test.mjs
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import worker from "../src/index.js";

const db = new DatabaseSync(":memory:");
db.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
const conv = s => s; // SQLite ?NNN numaralı parametreleri destekler
const D1 = { prepare(sql) { let args = []; const st = {
  bind(...a) { args = a; return st; },
  async first() { return db.prepare(conv(sql)).get(...args) ?? null; },
  async all() { return { results: db.prepare(conv(sql)).all(...args) }; },
  async run() { return db.prepare(conv(sql)).run(...args); } }; return st; } };

const env = { DB: D1, PAYTR_MERCHANT_ID: "123456", PAYTR_MERCHANT_KEY: "anahtarABC", PAYTR_MERCHANT_SALT: "tuzXYZ",
  YONETIM_SIFRE: "kapi123", TEST_MODU: "1", SITE_ADRESI: "https://www.modaeventclub.com" };
const hmac = s => createHmac("sha256", env.PAYTR_MERCHANT_KEY).update(s).digest("base64");

let sonPaytrIstegi;
const gercekFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  if (String(u).includes("paytr.com")) {
    const p = new URLSearchParams(o.body); sonPaytrIstegi = p;
    const beklenen = hmac(p.get("merchant_id")+p.get("user_ip")+p.get("merchant_oid")+p.get("email")+p.get("payment_amount")+p.get("user_basket")+p.get("no_installment")+p.get("max_installment")+p.get("currency")+p.get("test_mode")+env.PAYTR_MERCHANT_SALT);
    const ok = beklenen === p.get("paytr_token");
    return new Response(JSON.stringify(ok ? { status: "success", token: "TESTTOKEN" } : { status: "failed", reason: "hash" }));
  }
  return gercekFetch(u, o);
};

const cagir = (yol, o = {}) => worker.fetch(new Request("https://api.test" + yol, { headers: { Origin: "https://www.modaeventclub.com", "CF-Connecting-IP": "85.1.2.3", ...(o.headers||{}) }, ...o }), env, { waitUntil(){} });
let hata = 0; const kontrol = (ad, kosul) => { console.log((kosul ? "✓ " : "✗ ") + ad); if (!kosul) hata++; };

// Saati etkinliklerden öncesine sabitle
const RealNow = Date.now; Date.now = () => new Date("2026-12-15T10:00:00+03:00").getTime();

let r = await cagir("/api/etkinlikler"); let j = await r.json();
kontrol("etkinlik listesi 5 seans", j.etkinlikler.length === 5 && j.etkinlikler[0].kalan === 10);
kontrol("CORS başlığı", r.headers.get("Access-Control-Allow-Origin") === "https://www.modaeventclub.com");

const govde = { etkinlik: "cupcake-2026-12-18-1600", adet: 2, ad: "Ayşe Yılmaz", eposta: "ayse@ornek.com", telefon: "0532 111 22 33", sozlesme: true, kvkk: true };
r = await cagir("/api/odeme-baslat", { method: "POST", body: JSON.stringify(govde), headers: { "Content-Type": "application/json" } }); j = await r.json();
kontrol("token alındı (PayTR hash doğru)", r.status === 200 && j.token === "TESTTOKEN");
kontrol("tutar kuruş 220000", sonPaytrIstegi.get("payment_amount") === "220000");
kontrol("sepet base64 UTF-8 çözülüyor", JSON.parse(Buffer.from(sonPaytrIstegi.get("user_basket"), "base64").toString("utf8"))[0][1] === "1100.00");
kontrol("sipariş no yalnız harf/rakam", /^[A-Z0-9]+$/.test(j.siparis));
const no = j.siparis;

r = await cagir("/api/etkinlikler"); j = await r.json();
kontrol("bekleyen sipariş yer tutuyor (kalan 8)", j.etkinlikler[0].kalan === 8);

r = await cagir("/api/odeme-baslat", { method: "POST", body: JSON.stringify({ ...govde, sozlesme: false }) });
kontrol("sözleşme onayı olmadan reddedilir", r.status === 400);
r = await cagir("/api/odeme-baslat", { method: "POST", body: JSON.stringify({ ...govde, adet: 9 }) });
kontrol("en fazla sınırı", r.status === 400);

const bildir = (alan) => worker.fetch(new Request("https://api.test/api/paytr-bildirim", { method: "POST", body: new URLSearchParams(alan) }), env, { waitUntil(){} });
r = await bildir({ merchant_oid: no, status: "success", total_amount: "220000", payment_amount: "220000", hash: "yanlis" });
kontrol("sahte bildirim reddedilir", r.status === 400);
r = await bildir({ merchant_oid: no, status: "success", total_amount: "220000", payment_amount: "220000", hash: hmac(no + env.PAYTR_MERCHANT_SALT + "success" + "220000") });
kontrol("doğru bildirim OK döner", (await r.text()) === "OK");
r = await bildir({ merchant_oid: no, status: "failed", total_amount: "220000", hash: hmac(no + env.PAYTR_MERCHANT_SALT + "failed" + "220000") });
kontrol("tekrar gelen bildirim durumu bozmaz", (await r.text()) === "OK");

r = await cagir("/api/siparis?no=" + no); j = await r.json();
kontrol("sipariş ödendi + bilet linki", j.durum === "odendi" && j.bilet.startsWith("/biletim.html"));
const kod = new URL("https://x" + j.bilet).searchParams.get("kod");
r = await cagir(`/api/bilet?no=${no}&kod=${kod}`); j = await r.json();
kontrol("bilet sayfası verisi", j.ad === "Ayşe Yılmaz" && j.adet === 2);
r = await cagir(`/api/bilet?no=${no}&kod=0000`);
kontrol("yanlış kodla bilet açılmaz", r.status === 404);

const yon = { Authorization: "Bearer kapi123", "Content-Type": "application/json" };
r = await cagir("/api/yonetim/siparisler", { headers: { Authorization: "Bearer yanlis" } });
kontrol("yönetim şifresiz kapalı", r.status === 401);
r = await cagir("/api/yonetim/siparisler", { headers: yon }); j = await r.json();
kontrol("özet: 2 satılan, 2200 TL", j.ozet[0].satilan === 2 && j.ozet[0].ciro === 2200);
r = await cagir("/api/yonetim/giris", { method: "POST", headers: yon, body: JSON.stringify({ no, kod }) }); j = await r.json();
kontrol("kapıda ilk okutma ok", j.sonuc === "ok");
r = await cagir("/api/yonetim/giris", { method: "POST", headers: yon, body: JSON.stringify({ no, kod }) }); j = await r.json();
kontrol("ikinci okutma 'zaten'", j.sonuc === "zaten");

// Kontenjan doldurma
for (let i = 0; i < 2; i++) await cagir("/api/odeme-baslat", { method: "POST", body: JSON.stringify({ ...govde, adet: 4 }) });
r = await cagir("/api/odeme-baslat", { method: "POST", body: JSON.stringify({ ...govde, adet: 1 }) });
kontrol("kontenjan dolunca 409", r.status === 409);

Date.now = () => new Date("2026-12-18T15:30:00+03:00").getTime();
r = await cagir("/api/odeme-baslat", { method: "POST", body: JSON.stringify({ ...govde, etkinlik: "cupcake-2026-12-18-2000", adet: 1 }) });
kontrol("20:00 seansı hâlâ satışta", r.status === 200);
r = await cagir("/api/odeme-baslat", { method: "POST", body: JSON.stringify({ ...govde, adet: 1 }) });
kontrol("başlamaya 1 saatten az kalınca satış kapalı", r.status === 400);

Date.now = RealNow;
console.log(hata ? `\n${hata} HATA` : "\nTüm testler geçti");
process.exit(hata ? 1 : 0);
