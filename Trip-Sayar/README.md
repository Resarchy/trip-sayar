# 🚗✨ Trip Sayar

Sarı & siyah temalı, tek başına çalışan (statik HTML + CSS + JS, build gerektirmez) mikro trip takip uygulaması. GitHub Pages'e yükleyip doğrudan kullanabilirsin.

## ✨ Özellikler

- **Ekran 1 — Ana Sayfa:** "Trip Sayar" başlığı, omuzlarına inen sarı saçlı / yeşil gözlü maskot kartı ve mikro animasyonlu **"Trip Girişi Yap"** butonu.
- **Trip Girişi Modalı:** Sabit kullanıcı adı (`Ezel`), şifre doğrulama (`ezel23`), zorunlu trip sebebi, loading durumlu kaydetme ve toast bildirimi. Kayıtlar **"beklemede"** durumunda yönetici onayına düşer — Ezel karar veremez.
- **Ekran 2 — Takvim:** Parmakla/fareyle yana kaydırılan (scroll-snap + üstte sarı nokta göstergesi) takvim. Kare gün kutucukları: 🟢 mantıklı, 🔴 mantıksız, 🟡 beklemede (gri kare + köşede sarı nokta), ⬛ boş gün, bugün ince sarı çerçeveli.
- **Basılı Tutma:** Bir güne ~450ms basılı tutunca kare yaylanarak öne çıkar ve o günün trip detay modalı açılır (görüntüle / güncelle / sil / **yönetici kararı**).
- **Veritabanı:** Google Sheets + Apps Script Web App. URL girilmezse uygulama **yerel modda** (localStorage) tam çalışır.

## 🛡️ Onay Akışı

1. Ezel trip girer → kayıt `beklemede` olur (takvimde gri kare + köşede sarı nokta).
2. Takvimde bir güne **basılı tut** → detay kartında **"Karar Ver (Yönetici)"** bölümü açılır.
3. Yönetici şifresi (`app.js` içindeki `ADMIN_PASSWORD`) girilir → **Mantıklı / Mantıksız** butonları aktifleşir.
4. Seçim yapıldığı anda kayıt güncellenir, takvim karesi yeşile/kırmızıya döner.

Sheets'teki **Onay** sütunu şu değerleri alır: `beklemede` · `mantikli` · `mantiksiz`.

## 📁 Dosyalar

| Dosya | Açıklama |
|---|---|
| `index.html` | Uygulama iskeleti (2 ekran + 2 modal) |
| `style.css` | Sarı-siyah tema, responsive tasarım, animasyonlar |
| `app.js` | Tüm mantık + `DB_API_URL` / `ADMIN_PASSWORD` yapılandırması (en üstte) |
| `assets/avatar.png` | Maskot görseli — değiştirmek istersen aynı isimle koy |
| `apps-script/Code.gs` | Google Apps Script backend kodu |

## 🚀 GitHub Pages'e Yayınlama

1. Bu klasörün içeriğini bir GitHub deposuna yükle.
2. Depo → **Settings → Pages → Source: Deploy from a branch** → `main` / `(root)` seç.
3. Birkaç dakika sonra `https://kullaniciadi.github.io/depo-adi/` adresinde çalışır.

## 🗄️ Google Sheets Veritabanı Kurulumu

1. Google Drive'da yeni bir **Google E-Tablo** oluştur.
2. **Uzantılar → Apps Script** menüsünü aç.
3. `apps-script/Code.gs` dosyasının içeriğini yapıştır ve kaydet.
4. **Dağıt → Yeni dağıtım → Web uygulaması**
   - *Şu şekilde çalıştır:* **Ben**
   - *Erişimi olan:* **Herkes**
5. Oluşan **Web App URL**'ini kopyala.
6. `app.js` dosyasının en üstündeki satırı güncelle:

```js
const DB_API_URL = "https://script.google.com/macros/s/XXXX/exec";
```

7. Uygulamayı yenile — sağ üstteki rozet **"Sheets bağlı"** olmalı.

> **Beklenen sütun başlıkları** (1. satır; sıra önemli değil, başlıktan eşleşir):
> `id | tarih | kullanici | sebep | onay_durumu | aciklama`
> Uygulama trip metnini **sebep** sütununa yazar; **aciklama** sütununa dokunmaz (varsa mevcut değer korunur). `id` yeni kayıtlarda otomatik (UUID) üretilir.

> Not: Kodu değiştirdiğinde Apps Script'te **"Dağıt → Dağıtımları yönet → Düzen → Sürüm: Yeni sürüm"** ile yeniden yayımlaman gerekir — böylece Web App URL'i değişmez.

## 🔧 Özelleştirme

- **Şifre / kullanıcı adı:** `app.js` içindeki `APP_USER` ve `APP_PASSWORD`.
- **Yönetici şifresi:** `app.js` içindeki `ADMIN_PASSWORD` (varsayılan: `DEGISTIR_BENI` — mutlaka değiştir).
- **Maskot:** `assets/avatar.png` dosyasını aynı isimle değiştir (yoksa yedek SVG gösterilir).
- **Renkler:** `style.css` içindeki `:root` değişkenleri (`--yellow`, `--green`, `--red` …).

## ⚠️ Güvenlik Notu

Şifre kontrolleri istemci tarafındadır (kişisel / dostça kullanım için tasarlandı). Gerçek hassas veriler için sunucu tarafı doğrulama eklenmelidir.
