// OPSİYONEL: Resend yerine kendi Gmail'inden otomatik mail atmak istersen kullan.
// 1. https://script.google.com adresine gir > Yeni Proje aç.
// 2. Bu kodu yapıştır ve Kaydet.
// 3. Sağ üstten Dağıt (Deploy) > Yeni dağıtım > Web uygulaması seç.
//    - Çalıştıracak kullanıcı: Ben (Me)
//    - Erişimi olanlar: Herkes (Anyone)
// 4. Çıkan Web Uygulaması URL'sini kopyala ve GitHub Secrets'a MAIL_WEBHOOK_URL olarak ekle.

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    GmailApp.sendEmail(data.to, data.subject, 'Yeni Ankara iş ilanları bulundu.', {
      htmlBody: data.html,
      name: 'Ankara İş Robotu'
    });
    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(JSON.stringify({ ok: false, error: err.toString() }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
