/**
 * ============================================================
 * TRIP SAYAR — Google Apps Script backend (v2)
 * ============================================================
 * Beklenen tablo sütunları (1. satır başlıkları — büyük/küçük
 * harf duyarsız, sütun sırası önemli DEĞİL, başlıktan eşleşir):
 *
 *   id | tarih | kullanici | sebep | onay_durumu | aciklama
 *
 * DÜZELTMELER (v2):
 *  - Tarih hücresi Date objesine dönüşirse JSON'a girmeden
 *    ÖNCE "YYYY-MM-DD" metnine normalize edilir (saat dilimi
 *    Script'in saat dilimine göreUtilities.formatDate ile çözülür).
 *  - Sütunlar sabit konumdan değil, BAŞLIK ADINDAN bulunur
 *    (id/tarih/... sırası farklı olsa bile çalışır).
 *  - "tarih" + "onay_durumu" başlıkları olan sayfa otomatik
 *    bulunur; yoksa doğru başlıklarla "Trips" sayfası oluşturulur.
 *
 * ⚠️ YENİDEN YAYINLAMA GEREKLİ:
 * Bu kodu Apps Script editörüne yapıştırdıktan sonra:
 *   Dağıt > Dağıtimleri yönet > (dağıtım) Düzen > Sürüm: Yeni sürüm > Dağıt
 * Böylece Web App URL'i değişmez; app.js'teki DB_API_URL aynı kalır.
 * ============================================================
 */

const SHEET_NAME = "Trips"; // eşleşen sayfa bulunamazsa oluşturulacak ad
const HEADERS = ["id", "tarih", "kullanici", "sebep", "onay_durumu", "aciklama"];

/* ---------- GET: ?action=list ---------- */
function doGet(e) {
  const action = ((e && e.parameter && e.parameter.action) || "list").toLowerCase();
  try {
    if (action === "list") return json_({ ok: true, data: listAll_() });
    return json_({ ok: false, error: "Bilinmeyen istek: " + action });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/* ---------- POST: {action:"save"|"delete", ...} ---------- */
function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);

    if (body.action === "save") {
      upsert_(body);
      return json_({ ok: true });
    }
    if (body.action === "delete") {
      remove_(String(body.tarih || body.date || ""));
      return json_({ ok: true });
    }
    return json_({ ok: false, error: "Bilinmeyen istek" });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/* ============================================================
   SAYFA / SÜTUN BULMA
   ============================================================ */

/** "tarih" + "onay_durumu" başlıkları olan sayfayı bul; yoksa oluştur. */
function findSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();

  // 1) Başlık imzası eşleşen sayfa (kullanıcının mevcut tablosu)
  for (let i = 0; i < sheets.length; i++) {
    const sh = sheets[i];
    if (sh.getLastRow() < 1) continue;
    const headers = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1))
      .getValues()[0]
      .map((h) => String(h).trim().toLowerCase());
    if (headers.indexOf("tarih") !== -1 && headers.indexOf("onay_durumu") !== -1) {
      return sh;
    }
  }

  // 2) İsimle eşleşen
  let sh = ss.getSheetByName(SHEET_NAME);
  if (sh) return sh;

  // 3) Yoksa doğru başlıklarla oluştur
  sh = ss.insertSheet(SHEET_NAME);
  sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]).setFontWeight("bold");
  sh.setFrozenRows(1);
  return sh;
}

/** Başlık satırından sütun indeksi haritası çıkar (sütun sırasından bağımsız). */
function getColMap_(sh) {
  const lastCol = Math.max(sh.getLastColumn(), HEADERS.length);
  const headers = sh.getRange(1, 1, 1, lastCol).getValues()[0]
    .map((h) => String(h).trim().toLowerCase());

  const map = {};
  HEADERS.forEach((name) => {
    map[name] = headers.indexOf(name); // -1 → sütun yok
  });

  if (map["tarih"] === -1) throw new Error('"tarih" sütun başlığı bulunamadı');
  if (map["onay_durumu"] === -1) throw new Error('"onay_durumu" sütun başlığı bulunamadı');
  return map;
}

/* ============================================================
   TARİH NORMALİZASYONU
   Sheets bir tarihi Date objesine çevirebiliyor; JSON'a
   girmeden ÖNCE her zaman "YYYY-MM-DD" metnine çevir.
   ============================================================ */
function normalizeDate_(value) {
  if (value === null || value === undefined || value === "") return "";

  // Date objesi (hücre tipi "Tarih") → Script saat diliminde yerel tarih
  if (value instanceof Date) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }

  const s = String(value).trim();
  if (!s) return "";

  // ISO zaman damgalı metin (ör. 2026-12-29T21:00:00.000Z) → Script TZ'inde yerel tarih
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM-dd");
    }
  }

  // Tam tarih: "2026-12-30"
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // "30.12.2026"
  const m2 = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (m2) return `${m2[3]}-${pad2_(m2[2])}-${pad2_(m2[1])}`;

  // Serbest tarih metni (ör. "Wed Dec 30 2026 00:00:00 GMT+0300")
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return Utilities.formatDate(d, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }

  return s; // tanınmıyorsa olduğu gibi bırak
}

function pad2_(n) { return ("0" + n).slice(-2); }

/* ============================================================
   İŞLEMLER
   ============================================================ */

function listAll_() {
  const sh = findSheet_();
  if (sh.getLastRow() < 2) return []; // sadece başlık satırı var

  const map = getColMap_(sh);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  const get = (row, name) => (map[name] >= 0 ? String(row[map[name]] || "") : "");
  const out = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const tarih = normalizeDate_(row[map["tarih"]]);
    if (!tarih) continue;
    out.push({
      id: get(row, "id"),
      tarih: tarih,
      kullanici: get(row, "kullanici"),
      sebep: get(row, "sebep"),
      onay_durumu: get(row, "onay_durumu"),
      aciklama: get(row, "aciklama"),
    });
  }
  return out;
}

/** Tarihe göre ekle/güncelle (upsert). */
function upsert_(rec) {
  const sh = findSheet_();
  const map = getColMap_(sh);
  const tarih = normalizeDate_(rec.tarih || rec.date);
  if (!tarih) throw new Error("Tarih zorunlu");

  if (sh.getLastRow() >= 2) {
    const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
    for (let i = 0; i < rows.length; i++) {
      if (normalizeDate_(rows[i][map["tarih"]]) !== tarih) continue;

      // Mevcut satırı güncelle — id ve aciklama korunur
      const rowIdx = i + 2;
      const rowValues = sh.getRange(rowIdx, 1, 1, sh.getLastColumn()).getValues()[0];
      if (map["kullanici"] >= 0) rowValues[map["kullanici"]] = String(rec.kullanici || "");
      if (map["sebep"] >= 0) rowValues[map["sebep"]] = String(rec.sebep || "");
      if (map["onay_durumu"] >= 0) rowValues[map["onay_durumu"]] = String(rec.onay_durumu || "beklemede");
      if (map["aciklama"] >= 0 && rec.aciklama !== undefined) rowValues[map["aciklama"]] = String(rec.aciklama);
      sh.getRange(rowIdx, 1, 1, rowValues.length).setValues([rowValues]);
      return;
    }
  }

  // Yeni kayıt
  if (HEADERS.every((h) => map[h] >= 0)) {
    sh.appendRow([
      Utilities.getUuid(),
      tarih,
      String(rec.kullanici || ""),
      String(rec.sebep || ""),
      String(rec.onay_durumu || "beklemede"),
      String(rec.aciklama || ""),
    ]);
  } else {
    // Eksik sütun varsa hücre hücre yaz (sütunlar kaymasın)
    const rowIdx = sh.getLastRow() + 1;
    const set = (name, val) => { if (map[name] >= 0) sh.getRange(rowIdx, map[name] + 1).setValue(val); };
    set("id", Utilities.getUuid());
    set("tarih", tarih);
    set("kullanici", String(rec.kullanici || ""));
    set("sebep", String(rec.sebep || ""));
    set("onay_durumu", String(rec.onay_durumu || "beklemede"));
    if (rec.aciklama !== undefined) set("aciklama", String(rec.aciklama));
  }
}

/** Tarihe göre sil (aynı tarihe ait birden fazla satır varsa hepsini siler). */
function remove_(tarih) {
  const key = normalizeDate_(tarih);
  if (!key) return;

  const sh = findSheet_();
  if (sh.getLastRow() < 2) return;

  const map = getColMap_(sh);
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  for (let i = rows.length - 1; i >= 0; i--) {
    if (normalizeDate_(rows[i][map["tarih"]]) === key) {
      sh.deleteRow(i + 2);
    }
  }
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
