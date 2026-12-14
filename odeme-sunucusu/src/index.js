// Moda Event Club — PayTR bilet satış sunucusu (Cloudflare Worker)
//
// Uçlar:
//   GET  /api/etkinlikler            satıştaki biletli etkinlikler ve kalan yer
//   POST /api/odeme-baslat           sipariş açar, PayTR'den iframe token alır
//   POST /api/paytr-bildirim         PayTR'nin ödeme sonucunu bildirdiği adres (PayTR paneline bu yazılır)
//   GET  /api/siparis?no=            ödeme sonrası sayfanın sipariş durumunu sorması
//   GET  /api/bilet?no=&kod=         bilet sayfası
//   GET  /api/yonetim/siparisler     (şifreli) satış listesi
//   POST /api/yonetim/giris          (şifreli) kapıda bilet okutma

import { ETKINLIKLER, SATIS_KAPANIS_DK } from "./etkinlikler.js";

const PAYTR_TOKEN_URL = "https://www.paytr.com/odeme/api/get-token";
const BEKLEME_DK = 35; // ödeme sayfası açık kalan siparişler bu süre boyunca yer tutar (PayTR zaman aşımı 30 dk)

export default {
  async fetch(istek, env, ctx) {
    const url = new URL(istek.url);
    const yol = url.pathname.replace(/\/+$/, "");

    // PayTR bildirimi: CORS yok, her durumda düz metin döner
    if (yol === "/api/paytr-bildirim" && istek.method === "POST") {
      return paytrBildirim(istek, env, ctx);
    }

    const cors = corsBasliklari(istek, env);
    if (istek.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    try {
      let yanit;
      if (yol === "/api/etkinlikler" && istek.method === "GET") yanit = await etkinlikListesi(env);
      else if (yol === "/api/odeme-baslat" && istek.method === "POST") yanit = await odemeBaslat(istek, env);
      else if (yol === "/api/siparis" && istek.method === "GET") yanit = await siparisDurumu(url, env);
      else if (yol === "/api/bilet" && istek.method === "GET") yanit = await biletGetir(url, env);
      else if (yol === "/api/yonetim/siparisler" && istek.method === "GET") yanit = await yonetimListe(istek, url, env);
      else if (yol === "/api/yonetim/giris" && istek.method === "POST") yanit = await yonetimGiris(istek, env);
      else yanit = json({ hata: "Bulunamadı" }, 404);
      for (const [k, v] of Object.entries(cors)) yanit.headers.set(k, v);
      return yanit;
    } catch (e) {
      console.error(e);
      return json({ hata: "Beklenmeyen bir hata oluştu. Lütfen tekrar deneyin." }, 500, cors);
    }
  },
};

// ---------------------------------------------------------------- etkinlikler

function etkinlikBaslangic(e) {
  const saat = (e.saat || "00:00").match(/(\d{1,2}):(\d{2})/);
  const hh = saat ? saat[1].padStart(2, "0") : "00";
  const mm = saat ? saat[2] : "00";
  return new Date(`${e.tarih}T${hh}:${mm}:00+03:00`).getTime(); // İstanbul saati
}

function satistaMi(e, simdi = Date.now()) {
  return etkinlikBaslangic(e) - SATIS_KAPANIS_DK * 60000 > simdi;
}

async function doluluk(env, etkinlikId) {
  const sinir = Date.now() - BEKLEME_DK * 60000;
  const r = await env.DB.prepare(
    `SELECT COALESCE(SUM(adet),0) AS n FROM siparisler
     WHERE etkinlik = ?1 AND (durum = 'odendi' OR (durum = 'bekliyor' AND olusturma > ?2))`
  ).bind(etkinlikId, sinir).first();
  return Number(r?.n || 0);
}

async function etkinlikListesi(env) {
  const liste = [];
  for (const e of ETKINLIKLER) {
    const dolu = await doluluk(env, e.id);
    liste.push({
      id: e.id, ad: e.ad, tarih: e.tarih, saat: e.saat, yer: e.yer,
      fiyat: e.fiyat, bilet_adi: e.bilet_adi, en_fazla: e.en_fazla,
      kalan: Math.max(0, e.kontenjan - dolu),
      satista: satistaMi(e),
    });
  }
  return json({ etkinlikler: liste });
}

// ---------------------------------------------------------------- ödeme başlat

async function odemeBaslat(istek, env) {
  let g;
  try { g = await istek.json(); } catch { return json({ hata: "Geçersiz istek." }, 400); }

  const e = ETKINLIKLER.find(x => x.id === g.etkinlik);
  if (!e) return json({ hata: "Etkinlik bulunamadı." }, 400);
  if (!satistaMi(e)) return json({ hata: "Bu seansın bilet satışı kapandı." }, 400);

  const adet = parseInt(g.adet, 10);
  if (!(adet >= 1 && adet <= e.en_fazla)) return json({ hata: `En az 1, en fazla ${e.en_fazla} bilet alabilirsiniz.` }, 400);

  const ad = temizle(g.ad, 80);
  const eposta = temizle(g.eposta, 120).toLowerCase();
  const telefon = temizle(g.telefon, 20).replace(/[^\d+]/g, "");
  const notlar = temizle(g.notlar, 300);
  if (ad.length < 3) return json({ hata: "Lütfen adınızı ve soyadınızı yazın." }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(eposta)) return json({ hata: "E-posta adresi geçersiz görünüyor." }, 400);
  if (telefon.replace(/\D/g, "").length < 10) return json({ hata: "Telefon numarası geçersiz görünüyor." }, 400);
  if (g.sozlesme !== true || g.kvkk !== true) return json({ hata: "Devam etmek için sözleşmeyi ve aydınlatma metnini onaylayın." }, 400);

  const kalan = e.kontenjan - (await doluluk(env, e.id));
  if (adet > kalan) {
    return json({ hata: kalan > 0 ? `Bu seansta yalnızca ${kalan} yer kaldı.` : "Bu seansın biletleri tükendi." }, 409);
  }

  const no = "MEC" + Date.now().toString(36).toUpperCase() + rastgeleHex(4).toUpperCase();
  const tutarKurus = Math.round(e.fiyat * 100) * adet;
  const ip = istek.headers.get("CF-Connecting-IP") || "127.0.0.1";

  await env.DB.prepare(
    `INSERT INTO siparisler (no, etkinlik, adet, tutar_kurus, ad, eposta, telefon, notlar, durum, ip, olusturma)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'bekliyor', ?9, ?10)`
  ).bind(no, e.id, adet, tutarKurus, ad, eposta, telefon, notlar || null, ip, Date.now()).run();

  const site = (env.SITE_ADRESI || "https://www.modaeventclub.com").replace(/\/+$/, "");
  const sepet = base64Utf8(JSON.stringify([[`${e.ad} · ${tarihYazi(e)} · ${e.bilet_adi}`, (e.fiyat).toFixed(2), adet]]));
  const testModu = env.TEST_MODU === "1" ? "1" : "0";
  const taksitYok = "1";
  const azamiTaksit = "0";
  const paraBirimi = "TL";

  const hashMetni = env.PAYTR_MERCHANT_ID + ip + no + eposta + tutarKurus + sepet + taksitYok + azamiTaksit + paraBirimi + testModu;
  const paytrToken = await hmacBase64(env.PAYTR_MERCHANT_KEY, hashMetni + env.PAYTR_MERCHANT_SALT);

  const form = new URLSearchParams({
    merchant_id: env.PAYTR_MERCHANT_ID,
    user_ip: ip,
    merchant_oid: no,
    email: eposta,
    payment_amount: String(tutarKurus),
    paytr_token: paytrToken,
    user_basket: sepet,
    debug_on: testModu,
    no_installment: taksitYok,
    max_installment: azamiTaksit,
    user_name: ad,
    user_address: "Etkinlik katılımı — Moda, Kadıköy / İstanbul",
    user_phone: telefon,
    merchant_ok_url: `${site}/odeme-basarili.html?s=${no}`,
    merchant_fail_url: `${site}/odeme-hata.html?s=${no}`,
    timeout_limit: "30",
    currency: paraBirimi,
    test_mode: testModu,
    lang: "tr",
  });

  const r = await fetch(env.PAYTR_TOKEN_URL || PAYTR_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  let sonuc;
  try { sonuc = await r.json(); } catch { sonuc = { status: "failed", reason: `PayTR yanıtı okunamadı (HTTP ${r.status})` }; }

  if (sonuc.status !== "success" || !sonuc.token) {
    await env.DB.prepare(`UPDATE siparisler SET durum='basarisiz', hata=?2 WHERE no=?1`).bind(no, String(sonuc.reason || "token alınamadı")).run();
    console.error("PayTR token hatası", sonuc.reason);
    return json({ hata: "Ödeme sayfası açılamadı. Lütfen biraz sonra tekrar deneyin." }, 502);
  }

  return json({ siparis: no, token: sonuc.token, tutar: tutarKurus / 100 });
}

// ---------------------------------------------------------------- PayTR bildirimi

async function paytrBildirim(istek, env, ctx) {
  const metin = (s, d = 200) => new Response(s, { status: d, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  const f = await istek.formData();
  const no = String(f.get("merchant_oid") || "");
  const durum = String(f.get("status") || "");
  const toplam = String(f.get("total_amount") || "");
  const gelenHash = String(f.get("hash") || "");

  const beklenen = await hmacBase64(env.PAYTR_MERCHANT_KEY, no + env.PAYTR_MERCHANT_SALT + durum + toplam);
  if (!esitMi(beklenen, gelenHash)) {
    console.error("PayTR bildirimi: hash tutmadı", no);
    return metin("PAYTR notification failed: bad hash", 400);
  }

  const s = await env.DB.prepare(`SELECT * FROM siparisler WHERE no=?1`).bind(no).first();
  if (!s) return metin("OK"); // bilinmeyen sipariş: tekrar tekrar gelmesin
  if (s.durum !== "bekliyor") return metin("OK"); // aynı bildirim ikinci kez geldi

  if (durum === "success") {
    const odenen = parseInt(String(f.get("payment_amount") || toplam), 10);
    if (odenen !== s.tutar_kurus) {
      await env.DB.prepare(`UPDATE siparisler SET hata=?2 WHERE no=?1`).bind(no, `Tutar uyuşmazlığı: ${odenen} ≠ ${s.tutar_kurus}`).run();
      console.error("Tutar uyuşmazlığı", no, odenen, s.tutar_kurus);
      // Para çekildi ama tutar farklı: elle kontrol için 'odendi' yapmadan bırakıyoruz, PayTR'ye yine OK dönüyoruz.
      return metin("OK");
    }
    const kod = rastgeleHex(8);
    await env.DB.prepare(`UPDATE siparisler SET durum='odendi', bilet_kodu=?2, odeme_zamani=?3, hata=NULL WHERE no=?1 AND durum='bekliyor'`)
      .bind(no, kod, Date.now()).run();
    ctx?.waitUntil?.(biletEpostasi(env, { ...s, bilet_kodu: kod }).catch(e => console.error("E-posta gönderilemedi", e)));
  } else {
    const neden = [f.get("failed_reason_code"), f.get("failed_reason_msg")].filter(Boolean).join(" · ");
    await env.DB.prepare(`UPDATE siparisler SET durum='basarisiz', hata=?2 WHERE no=?1 AND durum='bekliyor'`).bind(no, neden || "ödeme başarısız").run();
  }
  return metin("OK");
}

// ---------------------------------------------------------------- sipariş / bilet

async function siparisDurumu(url, env) {
  const no = (url.searchParams.get("no") || "").replace(/[^A-Za-z0-9]/g, "");
  const s = await env.DB.prepare(`SELECT no, etkinlik, adet, durum, bilet_kodu FROM siparisler WHERE no=?1`).bind(no).first();
  if (!s) return json({ hata: "Sipariş bulunamadı." }, 404);
  const e = ETKINLIKLER.find(x => x.id === s.etkinlik);
  const yanit = { durum: s.durum, etkinlik: e ? `${e.ad} · ${tarihYazi(e)}` : s.etkinlik, adet: s.adet };
  if (s.durum === "odendi") yanit.bilet = biletYolu(s.no, s.bilet_kodu);
  return json(yanit);
}

async function biletGetir(url, env) {
  const no = (url.searchParams.get("no") || "").replace(/[^A-Za-z0-9]/g, "");
  const kod = (url.searchParams.get("kod") || "").replace(/[^a-f0-9]/g, "");
  const s = await env.DB.prepare(`SELECT * FROM siparisler WHERE no=?1`).bind(no).first();
  if (!s || s.durum !== "odendi" || !esitMi(s.bilet_kodu || "", kod)) return json({ hata: "Bilet bulunamadı." }, 404);
  const e = ETKINLIKLER.find(x => x.id === s.etkinlik) || {};
  return json({
    no: s.no, ad: s.ad, adet: s.adet, tutar: s.tutar_kurus / 100,
    etkinlik: e.ad, tarih: e.tarih, saat: e.saat, yer: e.yer, bilet_adi: e.bilet_adi,
    giris_zamani: s.giris_zamani || null,
  });
}

// ---------------------------------------------------------------- yönetim (kapı)

function yetkiliMi(istek, env) {
  const b = istek.headers.get("Authorization") || "";
  return !!env.YONETIM_SIFRE && esitMi(b, `Bearer ${env.YONETIM_SIFRE}`);
}

async function yonetimListe(istek, url, env) {
  if (!yetkiliMi(istek, env)) return json({ hata: "Şifre hatalı." }, 401);
  const etkinlik = url.searchParams.get("etkinlik");
  const sorgu = etkinlik
    ? env.DB.prepare(`SELECT no, etkinlik, adet, tutar_kurus, ad, eposta, telefon, notlar, durum, hata, olusturma, odeme_zamani, giris_zamani FROM siparisler WHERE etkinlik=?1 ORDER BY olusturma DESC LIMIT 500`).bind(etkinlik)
    : env.DB.prepare(`SELECT no, etkinlik, adet, tutar_kurus, ad, eposta, telefon, notlar, durum, hata, olusturma, odeme_zamani, giris_zamani FROM siparisler ORDER BY olusturma DESC LIMIT 500`);
  const { results } = await sorgu.all();
  const ozet = ETKINLIKLER.map(e => {
    const odenen = results.filter(s => s.etkinlik === e.id && s.durum === "odendi");
    return {
      id: e.id, ad: e.ad, tarih: e.tarih, saat: e.saat, kontenjan: e.kontenjan,
      satilan: odenen.reduce((t, s) => t + s.adet, 0),
      ciro: odenen.reduce((t, s) => t + s.tutar_kurus, 0) / 100,
      giris: odenen.filter(s => s.giris_zamani).reduce((t, s) => t + s.adet, 0),
    };
  });
  return json({ ozet, siparisler: results });
}

async function yonetimGiris(istek, env) {
  if (!yetkiliMi(istek, env)) return json({ hata: "Şifre hatalı." }, 401);
  let g; try { g = await istek.json(); } catch { return json({ hata: "Geçersiz istek." }, 400); }
  const no = String(g.no || "").replace(/[^A-Za-z0-9]/g, "");
  const s = await env.DB.prepare(`SELECT * FROM siparisler WHERE no=?1`).bind(no).first();
  if (!s) return json({ sonuc: "yok", mesaj: "Bilet bulunamadı." }, 404);
  if (s.durum !== "odendi") return json({ sonuc: "gecersiz", mesaj: `Bu siparişin ödemesi tamamlanmamış (${s.durum}).` }, 409);
  if (g.kod !== undefined && !esitMi(s.bilet_kodu || "", String(g.kod))) return json({ sonuc: "gecersiz", mesaj: "Bilet kodu tutmuyor." }, 409);
  const e = ETKINLIKLER.find(x => x.id === s.etkinlik) || {};
  const bilgi = { no: s.no, ad: s.ad, adet: s.adet, etkinlik: `${e.ad} · ${tarihYazi(e)}`, bilet_adi: e.bilet_adi };
  if (s.giris_zamani) return json({ sonuc: "zaten", mesaj: "Bu bilet daha önce okutuldu.", giris_zamani: s.giris_zamani, ...bilgi });
  if (g.sadece_kontrol) return json({ sonuc: "ok", ...bilgi });
  const simdi = Date.now();
  await env.DB.prepare(`UPDATE siparisler SET giris_zamani=?2 WHERE no=?1 AND giris_zamani IS NULL`).bind(no, simdi).run();
  return json({ sonuc: "ok", mesaj: "Giriş onaylandı.", giris_zamani: simdi, ...bilgi });
}

// ---------------------------------------------------------------- e-posta (isteğe bağlı, Resend)

async function biletEpostasi(env, s) {
  if (!env.RESEND_API_KEY || !env.GONDEREN_EPOSTA) return;
  const e = ETKINLIKLER.find(x => x.id === s.etkinlik) || {};
  const site = (env.SITE_ADRESI || "https://www.modaeventclub.com").replace(/\/+$/, "");
  const link = site + biletYolu(s.no, s.bilet_kodu);
  const html = `<div style="font-family:Arial,sans-serif;color:#1b2333;max-width:520px">
    <h2 style="color:#14233f">Biletin hazır! 🎉</h2>
    <p>Merhaba ${kacis(s.ad)},</p>
    <p><b>${kacis(e.ad)}</b><br>${kacis(tarihYazi(e))}<br>📍 ${kacis(e.yer || "")}</p>
    <p>${s.adet} × ${kacis(e.bilet_adi || "Bilet")} · Toplam ${(s.tutar_kurus / 100).toLocaleString("tr-TR")} TL · Sipariş no: ${s.no}</p>
    <p><a href="${link}" style="display:inline-block;background:#14233f;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none">QR biletimi aç</a></p>
    <p style="color:#6b7385;font-size:13px">Girişte bu sayfadaki QR kodu göstermen yeterli. İptal ve iade koşulları: ${site}/iade-iptal.html</p>
    <p>Görüşmek üzere,<br>Moda Event Club</p></div>`;
  const gonder = (to, subject, body) => fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.GONDEREN_EPOSTA, to: [to], subject, html: body }),
  });
  await gonder(s.eposta, `Biletin: ${e.ad} · ${tarihYazi(e)}`, html);
  if (env.BILDIRIM_EPOSTA) {
    await gonder(env.BILDIRIM_EPOSTA, `Yeni satış: ${s.adet} bilet · ${e.ad} ${tarihYazi(e)}`,
      `<p>${kacis(s.ad)} · ${kacis(s.telefon)} · ${kacis(s.eposta)}<br>${s.adet} × ${kacis(e.bilet_adi || "")} · ${(s.tutar_kurus / 100).toLocaleString("tr-TR")} TL<br>Not: ${kacis(s.notlar || "-")}<br>Sipariş: ${s.no}</p>`);
  }
}

// ---------------------------------------------------------------- yardımcılar

function corsBasliklari(istek, env) {
  const izinli = (env.IZINLI_ADRESLER || "https://www.modaeventclub.com,https://modaeventclub.com").split(",").map(s => s.trim());
  const koken = istek.headers.get("Origin") || "";
  const h = { "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Access-Control-Allow-Headers": "Content-Type,Authorization", "Vary": "Origin" };
  if (izinli.includes(koken) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(koken)) h["Access-Control-Allow-Origin"] = koken;
  return h;
}

function json(veri, durum = 200, ek = {}) {
  return new Response(JSON.stringify(veri), { status: durum, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...ek } });
}

function temizle(v, enFazla) {
  return String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, enFazla);
}

function kacis(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

const AYLAR = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
function tarihYazi(e) {
  if (!e?.tarih) return "";
  const [y, a, g] = e.tarih.split("-").map(Number);
  return `${g} ${AYLAR[a - 1]} ${y}${e.saat ? " · " + e.saat : ""}`;
}

function biletYolu(no, kod) { return `/biletim.html?no=${no}&kod=${kod}`; }

function rastgeleHex(bayt) {
  const b = new Uint8Array(bayt); crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

function base64Utf8(s) {
  const b = new TextEncoder().encode(s);
  let ikili = ""; for (const x of b) ikili += String.fromCharCode(x);
  return btoa(ikili);
}

async function hmacBase64(anahtar, metin) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(anahtar), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const imza = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(metin)));
  let ikili = ""; for (const x of imza) ikili += String.fromCharCode(x);
  return btoa(ikili);
}

function esitMi(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let fark = 0; for (let i = 0; i < a.length; i++) fark |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return fark === 0;
}
