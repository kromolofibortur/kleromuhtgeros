# 🚜 Ankara İş Arama Robotu — Hızlı Kurulum Rehberi

Bu paket; **CE, C, G (Paletli Ekskavatör 105.04 & Lastik Tekerlekli Loder 105.06)** ve **SRC** belgelerine göre Ankara iş ilanlarını otomatik tarar, yeni iş düştüğünde mail atar ve iPhone'da uygulama gibi çalışır.

## 1. GitHub'a Yükleme
1. GitHub'da yeni bir repo aç (ör. `ankara-is-robotu`). **Public** seçersen GitHub Actions sınırsız ücretsiz çalışır (içinde kimlik bilgisi yoktur, sadece genel ilanlar tutulur).
2. Bu ZIP'in içindeki tüm dosya ve klasörleri (`.github` klasörü dahil) repoya yükle.

## 2. Tarama API Anahtarı (Serper.dev — Ücretsiz)
1. [serper.dev](https://serper.dev) sitesine girip ücretsiz hesap aç (2.500 ücretsiz Google arama kredisi verir).
2. Panelden **API Key** kodunu kopyala.

## 3. Otomatik Mail Kurulumu (2 Seçenekten Birini Seç)

### Seçenek A: Kendi Gmail'inle (En Kolay, Domain Gerektirmez)
1. [script.google.com](https://script.google.com) adresinde **Yeni Proje** aç.
2. ZIP içindeki `gmail-mail-koprusu.gs` kodunu yapıştırıp kaydet.
3. Sağ üstten **Dağıt > Yeni dağıtım > Tür: Web uygulaması** seç:
   - *Çalıştıracak kullanıcı:* **Ben**
   - *Erişimi olanlar:* **Herkes**
4. Çıkan linki kopyala.

### Seçenek B: Resend.com ile
1. [resend.com](https://resend.com) üzerinden hesap açıp API Key al.
2. **Not:** Resend ücretsiz test adresinde (`onboarding@resend.dev`) sadece Resend'e kayıt olduğun mail adresine gönderim yapar. Ya arkadaşının mailiyle kayıt ol ya da kendi Gmail'inden arkadaşına otomatik yönlendirme koy. (Uğraşmamak için **Seçenek A** çok daha rahattır.)

## 4. GitHub Secrets Ayarları
Repoda **Settings > Secrets and variables > Actions > New repository secret** yolunu izle ve şu bilgileri ekle:
- `SERPER_API_KEY`: Serper'dan aldığın anahtar
- `TARGET_EMAIL`: İlanların gideceği arkadaşının e-posta adresi
- `MAIL_WEBHOOK_URL`: (Seçenek A'yı seçtiysen) Google Apps Script Web App linki
- `RESEND_API_KEY`: (Seçenek B'yi seçtiysen) Resend API anahtarı

## 5. İlk Taramayı Çalıştır
1. Repoda **Actions** sekmesine gir.
2. Sol taraftan **Ankara Is Tarayici** işine tıkla.
3. Sağdaki **Run workflow** butonuna bas. 10–15 saniye içinde `jobs.json` dolacak ve arkadaşının mailine ilk ilanlar gidecek.

## 6. Cloudflare Pages'e Bağla
1. Cloudflare Dashboard > **Workers & Pages > Create > Pages > Connect to Git** yolundan bu repoyu seç.
2. **Build command:** boş bırak.
3. **Build output directory:** `/` (veya boş bırak).
4. **Save and Deploy** de. Çıkan `*.pages.dev` adresini arkadaşına gönder.

## 7. iPhone'a Uygulama Gibi Kurma
1. Arkadaşın linki iPhone'da **Safari** ile açsın.
2. Alt ortadaki **Paylaş (yukarı ok)** simgesine dokunsun.
3. **Ana Ekrana Ekle** seçeneğine bassın. Artık 06 logolu iş makinesi ikonuyla tam ekran uygulama gibi açılır ve açıkken **5 dakikada bir** kendini yeniler.
