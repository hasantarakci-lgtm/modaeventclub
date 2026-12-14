// BİLET SATIŞ AYARI
// aktif: false iken sitedeki butonlar eskisi gibi Instagram DM'e gider.
// Ödeme sunucusu kurulup PayTR onayı gelince:
//   1) api adresine Cloudflare'in verdiği adresi yazın (sonunda / olmadan)
//   2) aktif: true yapın
window.MEC_ODEME = {
  aktif: false,
  api: "https://mec-odeme.modaeventclub.workers.dev",
};
