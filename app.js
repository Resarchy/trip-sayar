/* ============================================================
   TRIP SAYAR — app.js
   Statik mikro uygulama · GitHub Pages uyumlu · build gerektirmez
   ============================================================ */

/* ================= 1) VERİTABANI AYARI ======================
   Google Apps Script Web App URL'i (README.md'deki kurulum adımları).
   Bu satırı temizleyip "BURAYA_WEB_APP_LINKI_GELECEK" yazarsan
   uygulama yerel modda (localStorage) çalışmaya devam eder. */
const DB_API_URL = "https://script.google.com/macros/s/AKfycbx4NdirSqLDIteDppIgrRo7HUgWP1gQfjrs2psMWPfGaEU8raymd2W2OjiFkhAr6e4k/exec";

/* Giriş bilgileri (istemci tarafı kontrol — kişisel kullanım içindir) */
const APP_USER = "Ezel";
const APP_PASSWORD = "ezel23";

/* Yönetici şifresi — gün detayında onay kararı verebilmek için gerekli.
   Örnek:  const ADMIN_PASSWORD = "benPatronum42"; */
const ADMIN_PASSWORD = "DEGISTIR_BENI";

/* ============================================================
   2) ALAN ADLARI — Google E-Tablo sütun başlıklarıyla birebir:
      id | tarih | kullanici | sebep | onay_durumu | aciklama

   Not: Uygulama trip metnini "sebep" sütununa yazar;
        "aciklama" sütununa dokunmaz (varsa mevcut değer korunur).
   ============================================================ */

const $ = (sel) => document.querySelector(sel);

const isRemote = /^https?:\/\//.test(DB_API_URL) && !DB_API_URL.includes("BURAYA");
const LS_KEY = "tripsayar_records_v1";
const APPROVAL_LABEL = { beklemede: "Beklemede", mantikli: "Mantıklı", mantiksiz: "Mantıksız" };
const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"];

/* ---------------- Yardımcılar ---------------- */
const pad2 = (n) => String(n).padStart(2, "0");
const dateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const todayKey = () => dateKey(new Date());

function fmtDateTR(key) {
  const [y, m, d] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("tr-TR", {
    day: "numeric", month: "long", year: "numeric", weekday: "long",
  }).format(new Date(y, m - 1, d));
}

/* Google Sheets tarih hücresi Date objesi, ISO zaman damgası veya
   GG.AA.YYYY metni dönebilir → hepsini yerel "YYYY-MM-DD" anahtarına
   çevir. (ISO damgalarda tarayıcı yerel saati kullanılır; bu sayede
   "2026-12-29T21:00:00.000Z" değeri Türkiye'de "2026-12-30" olur.) */
function normalizeDateKey(value) {
  if (!value) return "";
  if (value instanceof Date) return dateKey(value);

  const s = String(value).trim();
  if (!s) return "";

  // Tam tarih: "2026-12-30"
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // ISO zaman damgası: "2026-12-29T21:00:00.000Z" → TARAYICI YEREL tarihi
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    if (!isNaN(d.getTime())) return dateKey(d);
  }

  // "30.12.2026"
  const m2 = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (m2) return `${m2[3]}-${pad2(m2[2])}-${pad2(m2[1])}`;

  // Serbest tarih metni (ör. "Wed Dec 30 2026 00:00:00 GMT+0300")
  const d = new Date(s);
  if (!isNaN(d.getTime())) return dateKey(d);

  return s; // tanınmıyorsa olduğu gibi bırak
}

/* Onay durumunu uygulama anahtarlarına çevir ("Mantıklı" → "mantikli") */
function normalizeApproval(value) {
  const s = String(value || "").trim().toLowerCase()
    .replace(/ı/g, "i")   // "Mantıklı" → "mantikli"
    .replace(/\s+/g, "");
  if (!s) return "beklemede"; // boş onay = beklemede
  if (s === "mantikli" || s === "onaylandi") return "mantikli";
  if (s === "mantiksiz" || s === "reddedildi") return "mantiksiz";
  if (s === "beklemede" || s === "bekliyor" || s === "pending") return "beklemede";
  return s;
}

/* ============================================================
   VERİ KATMANI — Google Sheets (Apps Script) veya yerel mod
   Kayıt alanları (Sheets sütunlarıyla birebir):
   { tarih, kullanici, sebep, onay_durumu, aciklama, createdAt }
   ============================================================ */
let records = {}; // { "2026-12-30": {tarih, kullanici, sebep, onay_durumu, aciklama, createdAt} }
let lastSync = 0;

/* Yerel kayıt oku — eski format (date/username/reason/approval) otomatik taşınır */
function localRead() {
  try {
    const list = JSON.parse(localStorage.getItem(LS_KEY)) || [];
    return list
      .map((r) => ({
        tarih: normalizeDateKey(r.tarih || r.date || ""),
        kullanici: r.kullanici || r.username || "",
        sebep: r.sebep || r.reason || "",
        onay_durumu: normalizeApproval(r.onay_durumu || r.approval),
        aciklama: r.aciklama || "",
        createdAt: r.createdAt || "",
      }))
      .filter((r) => r.tarih);
  } catch {
    return [];
  }
}
function localWrite(list) {
  localStorage.setItem(LS_KEY, JSON.stringify(list));
}

/* Ortak POST — HTML/bozuk yanıtta bile GERÇEK hatayı fırlatır
   (sessiz "başarılı" sayma hatasını önler) */
async function apiPost(payload) {
  let res;
  try {
    res = await fetch(DB_API_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" }, // CORS preflight'ı tetiklemez
      body: JSON.stringify(payload),
    });
  } catch (netErr) {
    throw new Error("Ağ hatası — bağlantını kontrol et (" + netErr.message + ")");
  }

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Sunucu beklenmedik yanıt döndü (${res.status}): ${text.slice(0, 100)}`);
  }
  if (!data.ok) throw new Error(data.error || "Sunucu isteği işleyemedi");
  return data;
}

/* Tüm kayıtları getir */
async function apiList() {
  if (!isRemote) return localRead();

  let res;
  try {
    res = await fetch(`${DB_API_URL}?action=list&t=${Date.now()}`, { cache: "no-store" });
  } catch (netErr) {
    throw new Error("Ağ hatası — bağlantını kontrol et (" + netErr.message + ")");
  }

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Sunucu beklenmedik yanıt döndü (${res.status}): ${text.slice(0, 100)}`);
  }
  if (!data.ok) throw new Error(data.error || "Veri alınamadı");
  return data.data || [];
}

/* Kaydet / güncelle (tarihe göre upsert) */
async function apiSave(rec) {
  if (!isRemote) {
    const list = localRead().filter((r) => r.tarih !== rec.tarih);
    list.push({ ...rec, createdAt: new Date().toISOString() });
    localWrite(list);
    return;
  }
  return apiPost({ action: "save", ...rec });
}

/* Kayıt sil */
async function apiDelete(tarih) {
  if (!isRemote) {
    localWrite(localRead().filter((r) => r.tarih !== tarih));
    return;
  }
  return apiPost({ action: "delete", tarih });
}

/* Verileri çek + takvimi yeniden çiz */
async function refreshData() {
  try {
    const list = await apiList();
    records = {};
    for (const r of list) {
      // Tarih her durumda yerel "YYYY-MM-DD" anahtarına normalize edilir
      const key = normalizeDateKey(r.tarih || r.date);
      if (!key) continue;
      records[key] = {
        tarih: key,
        kullanici: r.kullanici || r.username || "",
        sebep: r.sebep || r.reason || "",
        onay_durumu: normalizeApproval(r.onay_durumu || r.approval),
        aciklama: r.aciklama || "",
        createdAt: r.createdAt || "",
      };
    }
    renderCalendar();
    updateDbBadge(true);
    lastSync = Date.now();
  } catch (err) {
    console.error(err);
    updateDbBadge(false);
    showToast("Veriler alınamadı: " + err.message, "error");
  }
}

/* ============================================================
   EKRANLAR — yana kaydırma + nokta göstergesi
   ============================================================ */
const screens = $("#screens");
const dots = [...document.querySelectorAll(".dot")];

dots.forEach((d) =>
  d.addEventListener("click", () => {
    screens.scrollTo({ left: Number(d.dataset.index) * screens.clientWidth, behavior: "smooth" });
  })
);

let scrollRaf = null;
screens.addEventListener("scroll", () => {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => {
    scrollRaf = null;
    const idx = Math.round(screens.scrollLeft / screens.clientWidth);
    dots.forEach((d, i) => d.classList.toggle("active", i === idx));
    // Takvim ekranına dönüldüyse verileri tazele (30 sn'den eskiyse)
    if (idx === 1 && Date.now() - lastSync > 30000) refreshData();
  });
});

/* ============================================================
   TAKVİM
   ============================================================ */
const calGrid = $("#calGrid");
const monthLabel = $("#monthLabel");
const statMantikli = $("#statMantikli");
const statMantiksiz = $("#statMantiksiz");
const statBeklemede = $("#statBeklemede");

const now = new Date();
let viewYear = now.getFullYear();
let viewMonth = now.getMonth(); // 0-11

function renderCalendar() {
  monthLabel.textContent = new Intl.DateTimeFormat("tr-TR", {
    month: "long", year: "numeric",
  }).format(new Date(viewYear, viewMonth, 1));

  const first = new Date(viewYear, viewMonth, 1);
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const leading = (first.getDay() + 6) % 7; // Pazartesi'den başla
  const today = todayKey();
  let nMantikli = 0, nMantiksiz = 0, nBeklemede = 0;

  const frag = document.createDocumentFragment();

  WEEKDAYS.forEach((w) => {
    const el = document.createElement("div");
    el.className = "dow";
    el.textContent = w;
    frag.appendChild(el);
  });

  for (let i = 0; i < leading; i++) {
    const el = document.createElement("div");
    el.className = "day empty";
    frag.appendChild(el);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`;
    const rec = records[key];
    const cell = document.createElement("div");
    cell.className = "day";
    cell.dataset.date = key;
    cell.textContent = d;

    if (rec) {
      if (rec.onay_durumu === "mantikli") { cell.classList.add("mantikli"); nMantikli++; }
      else if (rec.onay_durumu === "mantiksiz") { cell.classList.add("mantiksiz"); nMantiksiz++; }
      else { cell.classList.add("beklemede"); nBeklemede++; } // beklemede (veya tanınmayan durum)
      cell.title = rec.sebep || "";
    }
    if (key === today) cell.classList.add("today");

    frag.appendChild(cell);
  }

  calGrid.replaceChildren(frag);
  statMantikli.textContent = nMantikli;
  statMantiksiz.textContent = nMantiksiz;
  statBeklemede.textContent = nBeklemede;
}

$("#prevMonth").addEventListener("click", () => {
  viewMonth--;
  if (viewMonth < 0) { viewMonth = 11; viewYear--; }
  renderCalendar();
});
$("#nextMonth").addEventListener("click", () => {
  viewMonth++;
  if (viewMonth > 11) { viewMonth = 0; viewYear++; }
  renderCalendar();
});

/* ============================================================
   BASILI TUTMA (LONG PRESS) — ~450ms, dokunmatik + fare
   ============================================================ */
let pressTimer = null;
let pressCell = null;
let pressStart = null;

function cancelPress() {
  if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
  pressCell = null;
  pressStart = null;
}

calGrid.addEventListener("pointerdown", (e) => {
  const cell = e.target.closest(".day");
  if (!cell || cell.classList.contains("empty")) return;
  pressCell = cell;
  pressStart = { x: e.clientX, y: e.clientY };
  pressTimer = setTimeout(() => {
    pressTimer = null;
    if (!pressCell) return;
    if (navigator.vibrate) navigator.vibrate(15); // mobilde hafif titreşim
    pressCell.classList.remove("pop");
    void pressCell.offsetWidth; // animasyonu sıfırla
    pressCell.classList.add("pop");
    openDayModal(pressCell.dataset.date);
    pressCell = null;
  }, 450);
});

calGrid.addEventListener("pointermove", (e) => {
  // Parmak kayarsa basılı tutma iptal olsun (kaydırma hareketi)
  if (!pressTimer || !pressStart) return;
  if (Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 12) cancelPress();
});
["pointerup", "pointercancel", "pointerleave"].forEach((ev) =>
  calGrid.addEventListener(ev, cancelPress)
);
window.addEventListener("blur", cancelPress);
calGrid.addEventListener("contextmenu", (e) => e.preventDefault()); // uzun basışta menü açılmasın

/* ============================================================
   MODAL YARDIMCILARI
   ============================================================ */
function openModal(el) { el.classList.add("open"); }
function closeModal(el) { el.classList.remove("open"); }

/* Bildirim (toast) */
const toast = $("#toast");
let toastTimer = null;
function showToast(msg, type = "success") {
  toast.textContent = msg;
  toast.classList.toggle("error", type === "error");
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}

/* Buton loading durumu */
function setBtnLoading(btn, on, label) {
  btn.classList.toggle("loading", on);
  btn.disabled = on;
  btn.querySelector(".btn-label").textContent = label;
}

/* Alan hataları */
function showFieldError(errEl, input, msg) {
  errEl.textContent = msg;
  errEl.hidden = false;
  if (input) {
    input.classList.remove("invalid");
    void input.offsetWidth;
    input.classList.add("invalid");
  }
}

/* Mantıklı / Mantıksız seçim grubu (onChange ile anında aksiyon) */
function makeSegmented(rootEl, onChange) {
  let value = null;
  const btns = [...rootEl.querySelectorAll(".seg")];
  btns.forEach((b) =>
    b.addEventListener("click", () => {
      if (b.disabled) return;
      value = b.dataset.value;
      btns.forEach((x) => x.classList.toggle("selected", x === b));
      if (onChange) onChange(value);
    })
  );
  return {
    get: () => value,
    set: (v) => {
      value = v || null;
      btns.forEach((x) => x.classList.toggle("selected", x.dataset.value === value));
    },
    clear: () => {
      value = null;
      btns.forEach((x) => x.classList.remove("selected"));
    },
  };
}

/* ============================================================
   MODAL 1 — TRİP GİRİŞİ
   Ezel trip girer; onay kararı veremez → kayıt "beklemede" olur.
   ============================================================ */
const tripModal = $("#tripModal");
const fUsername = $("#fUsername");
const fPassword = $("#fPassword");
const fDate = $("#fDate");
const fReason = $("#fReason");
const passwordError = $("#passwordError");
const reasonError = $("#reasonError");
const saveTripBtn = $("#saveTripBtn");

function hideTripErrors() {
  passwordError.hidden = true;
  reasonError.hidden = true;
}

function openTripModal() {
  fUsername.value = APP_USER; // sabit, readonly
  fPassword.value = "";
  fDate.value = todayKey();
  fReason.value = "";
  hideTripErrors();
  setBtnLoading(saveTripBtn, false, "Kaydet");
  openModal(tripModal);
  setTimeout(() => fPassword.focus(), 280);
}

$("#openTripBtn").addEventListener("click", openTripModal);
$("#cancelTripBtn").addEventListener("click", () => closeModal(tripModal));

[fPassword, fReason, fDate].forEach((el) =>
  el.addEventListener("input", () => el.classList.remove("invalid"))
);

saveTripBtn.addEventListener("click", async () => {
  hideTripErrors();

  // 1) Şifre kontrolü
  if (fPassword.value !== APP_PASSWORD) {
    showFieldError(passwordError, fPassword, "Şifre hatalı 🚫 Tekrar dene.");
    return;
  }
  // 2) Tarih
  const tarih = fDate.value;
  if (!tarih) {
    showToast("Lütfen bir trip tarihi seç ✋", "error");
    return;
  }
  // 3) Trip sebebi — boşsa asla kaydetme
  const sebep = fReason.value.trim();
  if (!sebep) {
    showFieldError(reasonError, fReason, "Trip sebebi boş olamaz ✋ Kaydetmek için doldur.");
    return;
  }
  // 4) Onay — Ezel karar veremez, kayıt yönetici onayına düşer
  const onay = "beklemede";

  // 5) ÖNCE yerel hafıza + takvim anında güncellenir
  const prev = records[tarih] || null;
  records[tarih] = {
    tarih,
    kullanici: fUsername.value,
    sebep,
    onay_durumu: onay,
    aciklama: "",
    createdAt: new Date().toISOString(),
  };
  renderCalendar();

  // 6) Ardından sunucuya gönder + yanıtı doğrula
  setBtnLoading(saveTripBtn, true, "Kaydediliyor…");
  try {
    await apiSave({ tarih, kullanici: fUsername.value, sebep, onay_durumu: onay });
    showToast("Trip kaydedildi ✔ Yönetici onayına gönderildi");
    closeModal(tripModal);
    refreshData(); // sunucuyla sessiz senkron
  } catch (err) {
    // Sunucu başarısız → yerel değişikliği geri al, GERÇEK hatayı göster
    if (prev) records[tarih] = prev;
    else delete records[tarih];
    renderCalendar();
    showToast("Kaydedilemedi: " + err.message, "error");
  } finally {
    setBtnLoading(saveTripBtn, false, "Kaydet");
  }
});

/* ============================================================
   MODAL 2 — GÜN DETAYI (basılı tutma ile açılır)
   İçinde "Karar Ver (Yönetici)" bölümü vardır: doğru şifre
   girilmeden Mantıklı/Mantıksız butonları aktifleşmez.
   ============================================================ */
const dayModal = $("#dayModal");
const dayDateLabel = $("#dayDateLabel");
const dayBadge = $("#dayBadge");
const dayMeta = $("#dayMeta");
const dayReason = $("#dayReason");
const dayReasonError = $("#dayReasonError");
const adminSection = $("#adminSection");
const adminPassword = $("#adminPassword");
const adminUnlockBtn = $("#adminUnlockBtn");
const adminError = $("#adminError");
const adminNote = $("#adminNote");
const dayUpdateBtn = $("#dayUpdateBtn");
const dayDeleteBtn = $("#dayDeleteBtn");

const daySeg = makeSegmented($("#segDay"), (value) => applyDecision(value));
const segDayBtns = [...$("#segDay").querySelectorAll(".seg")];

let dayModalDate = null;
let adminUnlocked = false;
let deleteArmed = false;
let deleteTimer = null;

function setSegsEnabled(on) {
  segDayBtns.forEach((b) => (b.disabled = !on));
}

function setDayBadge(approval) {
  if (!approval) { dayBadge.hidden = true; return; }
  dayBadge.hidden = false;
  dayBadge.textContent = APPROVAL_LABEL[approval] || approval;
  dayBadge.className = "badge " + approval;
}

/* Yönetici kilidini sıfırla (modal her açılışta kilitli başlar) */
function resetAdmin() {
  adminUnlocked = false;
  adminPassword.value = "";
  adminPassword.disabled = false;
  adminUnlockBtn.textContent = "Kilidi Aç";
  adminUnlockBtn.disabled = false;
  adminError.hidden = true;
  adminNote.hidden = true;
  adminSection.classList.remove("unlocked");
  setSegsEnabled(false);
}

function resetDeleteBtn() {
  deleteArmed = false;
  clearTimeout(deleteTimer);
  dayDeleteBtn.classList.remove("danger-armed");
  dayDeleteBtn.textContent = "Sil";
}

function openDayModal(date) {
  dayModalDate = date;
  const rec = records[date];
  resetAdmin();
  resetDeleteBtn();

  dayDateLabel.textContent = fmtDateTR(date);
  dayReason.value = rec ? rec.sebep || "" : "";
  dayReasonError.hidden = true;

  if (rec) {
    setDayBadge(rec.onay_durumu);
    const when = rec.createdAt ? new Date(rec.createdAt).toLocaleString("tr-TR") : "";
    dayMeta.textContent = `Kullanıcı: ${rec.kullanici}${when ? " · Kayıt: " + when : ""}`;
    adminSection.hidden = false;
    daySeg.set(rec.onay_durumu || null); // mevcut karar sönük gösterilir (kilitli)
  } else {
    setDayBadge(null);
    dayMeta.textContent = "Bu gün için kayıt yok — yeni trip girebilirsin.";
    adminSection.hidden = true;
    daySeg.clear();
  }

  openModal(dayModal);
}

$("#dayCloseBtn").addEventListener("click", () => closeModal(dayModal));
dayReason.addEventListener("input", () => dayReason.classList.remove("invalid"));

/* --- Yönetici kilidi --- */
function tryUnlock() {
  if (adminUnlocked) return;
  if (adminPassword.value === ADMIN_PASSWORD) {
    adminUnlocked = true;
    adminError.hidden = true;
    adminPassword.disabled = true;
    adminUnlockBtn.textContent = "🔓 Açık";
    adminNote.hidden = false;
    adminSection.classList.add("unlocked");
    setSegsEnabled(true);
    showToast("Yönetici modu açıldı 🛡️");
  } else {
    showFieldError(adminError, adminPassword, "Yönetici şifresi hatalı 🚫");
  }
}
adminUnlockBtn.addEventListener("click", tryUnlock);
adminPassword.addEventListener("keydown", (e) => { if (e.key === "Enter") tryUnlock(); });
adminPassword.addEventListener("input", () => adminPassword.classList.remove("invalid"));

/* --- Yönetici kararı: önce takvim anında güncellenir, sonra sunucu doğrulanır --- */
async function applyDecision(value) {
  const date = dayModalDate;
  const rec = records[date];
  if (!date || !rec) return;

  // 1) Önce yerel hafıza + takvim + rozet anında güncellenir
  const prev = { ...rec };
  records[date] = { ...rec, onay_durumu: value };
  renderCalendar();
  setDayBadge(value);

  // 2) Ardından sunucuya gönder + yanıtı doğrula
  setSegsEnabled(false); // kayıt sürerken tekrar tıklamayı engelle
  try {
    await apiSave({
      tarih: date,
      kullanici: rec.kullanici,
      sebep: rec.sebep,
      onay_durumu: value,
      aciklama: rec.aciklama, // mevcut açıklama korunur
    });
    showToast(`Karar kaydedildi ✔ ${APPROVAL_LABEL[value]}`);
  } catch (err) {
    // Sunucu başarısız → geri al, GERÇEK hatayı göster
    records[date] = prev;
    renderCalendar();
    setDayBadge(prev.onay_durumu);
    daySeg.set(prev.onay_durumu || null);
    showToast("Karar kaydedilemedi: " + err.message, "error");
  } finally {
    setSegsEnabled(adminUnlocked);
  }
}

/* --- Sebebi güncelle (onay durumu korunur; yeni kayıt → beklemede) --- */
dayUpdateBtn.addEventListener("click", async () => {
  if (!dayModalDate) return;
  dayReasonError.hidden = true;

  const sebep = dayReason.value.trim();
  if (!sebep) {
    showFieldError(dayReasonError, dayReason, "Trip sebebi boş olamaz ✋");
    return;
  }

  const existing = records[dayModalDate];
  const onay = (existing && existing.onay_durumu) || "beklemede";

  // 1) Önce yerel hafıza + takvim anında güncellenir
  const prev = existing ? { ...existing } : null;
  records[dayModalDate] = {
    tarih: dayModalDate,
    kullanici: APP_USER,
    sebep,
    onay_durumu: onay,
    aciklama: existing ? existing.aciklama : "",
    createdAt: new Date().toISOString(),
  };
  renderCalendar();

  // 2) Ardından sunucuya gönder + yanıtı doğrula
  setBtnLoading(dayUpdateBtn, true, "Güncelleniyor…");
  try {
    await apiSave({ tarih: dayModalDate, kullanici: APP_USER, sebep, onay_durumu: onay });
    showToast("Trip güncellendi ✔");
    closeModal(dayModal);
    refreshData();
  } catch (err) {
    // Sunucu başarısız → geri al, GERÇEK hatayı göster
    if (prev) records[dayModalDate] = prev;
    else delete records[dayModalDate];
    renderCalendar();
    showToast("Güncellenemedi: " + err.message, "error");
  } finally {
    setBtnLoading(dayUpdateBtn, false, "Güncelle");
  }
});

/* Sil — iki adımlı onay (yanlışlıkla silmeyi önler) */
dayDeleteBtn.addEventListener("click", async () => {
  if (!dayModalDate) return;

  if (!deleteArmed) {
    deleteArmed = true;
    dayDeleteBtn.classList.add("danger-armed");
    dayDeleteBtn.textContent = "Emin misin? Tekrar dokun";
    clearTimeout(deleteTimer);
    deleteTimer = setTimeout(resetDeleteBtn, 3000);
    return;
  }

  resetDeleteBtn();
  const tarih = dayModalDate;
  setBtnLoading(dayUpdateBtn, true, "Siliniyor…");
  try {
    await apiDelete(tarih);
    delete records[tarih];
    renderCalendar();
    showToast("Trip silindi 🗑️");
    closeModal(dayModal);
    refreshData();
  } catch (err) {
    console.error(err);
    showToast("Silinemedi: " + err.message, "error");
  } finally {
    setBtnLoading(dayUpdateBtn, false, "Güncelle");
  }
});

/* Backdrop'a tıklayınca ve Escape ile kapatma */
[tripModal, dayModal].forEach((m) =>
  m.addEventListener("click", (e) => { if (e.target === m) closeModal(m); })
);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { closeModal(tripModal); closeModal(dayModal); }
});

/* ============================================================
   DB DURUM ROZETİ
   ============================================================ */
const dbBadge = $("#dbBadge");
const dbText = $("#dbText");

function updateDbBadge(ok) {
  dbBadge.classList.toggle("ok", ok);
  dbBadge.classList.toggle("err", !ok);
  dbText.textContent = !isRemote ? "Yerel mod" : ok ? "Sheets bağlı" : "Bağlantı hatası";
  dbBadge.title = !isRemote
    ? "DB_API_URL girilmedi — veriler bu tarayıcıda saklanıyor"
    : ok ? "Google Sheets bağlantısı çalışıyor" : "Google Sheets bağlantısı kurulamadı";
}

/* ============================================================
   BAŞLANGIÇ
   ============================================================ */
renderCalendar();
updateDbBadge(true);
refreshData();

if (!isRemote) {
  setTimeout(() => {
    showToast("💡 Veritabanı bağlı değil — veriler bu tarayıcıda saklanıyor (yerel mod)");
  }, 900);
}
