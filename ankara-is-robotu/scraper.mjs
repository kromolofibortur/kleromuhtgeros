import fs from 'fs/promises';

const SERPER_KEY = (process.env.SERPER_API_KEY || '').trim();
const RESEND_KEY = (process.env.RESEND_API_KEY || '').trim();
const TARGET_EMAIL = (process.env.TARGET_EMAIL || '').trim();
const MAIL_WEBHOOK_URL = (process.env.MAIL_WEBHOOK_URL || '').trim();
const DATA_FILE = './jobs.json';

// Belgelerden çıkarılan yetkiler:
// G Sınıfı: Paletli Ekskavatör (105.04) + Lastik Tekerlekli Loder (105.06)
// Ağır Vasıta: CE, C1E, C, C1 + SRC
const QUERIES = [
  {
    cat: 'ekskavator',
    q: 'Ankara ("ekskavatör" OR "paletli kepçe" OR "kepçe operatörü" OR "iş makinesi operatörü") iş ilanı'
  },
  {
    cat: 'loder',
    q: 'Ankara ("loder" OR "lastikli loder" OR "yükleyici operatörü" OR "beko loder") iş ilanı'
  },
  {
    cat: 'tir',
    q: 'Ankara ("CE ehliyet" OR "tır şoförü" OR "çekici şoförü" OR "lowbed" OR "ağır nakliye") SRC iş ilanı'
  },
  {
    cat: 'kamyon',
    q: 'Ankara ("kamyon şoförü" OR "hafriyat kamyonu" OR "damperli kamyon" OR "maden kamyonu" OR "kaya kamyonu" OR "mikser şoförü") SRC iş ilanı'
  }
];

const JOB_SITES =
  '(site:isinolsun.com OR site:eleman.net OR site:kariyer.net OR site:sahibinden.com OR site:tr.jooble.org OR site:tr.indeed.com OR site:iskur.gov.tr OR site:yenibiris.com OR site:elemanonline.com.tr OR site:secretcv.com)';

const ANKARA_DISTRICTS = [
  'Çankaya', 'Ostim', 'İvedik', 'Sincan', 'Gölbaşı', 'Yenimahalle', 'Etimesgut',
  'Mamak', 'Keçiören', 'Altındağ', 'Pursaklar', 'Kahramankazan', 'Kazan',
  'Akyurt', 'Polatlı', 'Elmadağ', 'Temelli', 'Şaşmaz', 'İncek', 'Beypazarı',
  'Çubuk', 'Kızılcahamam', 'Bala', 'Haymana', 'Şereflikoçhisar', 'Ayaş',
  'Güdül', 'Nallıhan', 'Kalecik', 'Evren', 'Çamlıdere', 'Siteler', 'Batıkent',
  'Eryaman', 'Yaşamkent', 'Ümitköy', 'Çayyolu', 'Balgat', 'Macunköy', 'Saray'
];

function normalizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid'].forEach(p =>
      u.searchParams.delete(p)
    );
    return u.toString().replace(/\/$/, '');
  } catch {
    return rawUrl;
  }
}

function extractPhone(text = '') {
  const m = text.match(/(?:\+90|0)?\s*\(?(5\d{2}|312|850|444)\)?[\s.-]*(\d{3})[\s.-]*(\d{2})[\s.-]*(\d{2})/);
  if (!m) return null;
  if (m[1] === '444') return `444${m[2]}${m[3]}`;
  return `0${m[1]}${m[2]}${m[3]}${m[4]}`;
}

function extractDistrict(text = '') {
  const lower = text.toLocaleLowerCase('tr-TR');
  for (const d of ANKARA_DISTRICTS) {
    if (lower.includes(d.toLocaleLowerCase('tr-TR'))) return d;
  }
  return 'Ankara Genel';
}

function extractSalary(text = '') {
  const m = text.match(/(\d{2,3}[.\s]?\d{3}\s*(?:-|\s*ile\s*)?\s*(?:\d{2,3}[.\s]?\d{3})?\s*(?:TL|₺|lira))/i);
  return m ? m[1].trim() : null;
}

function detectCategory(text, fallback) {
  const t = text.toLocaleLowerCase('tr-TR');
  if (t.includes('ekskavatör') || t.includes('paletli')) return 'ekskavator';
  if (t.includes('loder') || t.includes('yükleyici')) return 'loder';
  if (t.includes('tır') || t.includes('tir ') || t.includes('lowbed') || t.includes('çekici') || t.includes('dorse') || t.includes('ce sınıf') || t.includes('ce ehliyet')) {
    return 'tir';
  }
  if (t.includes('kamyon') || t.includes('hafriyat') || t.includes('maden') || t.includes('damper') || t.includes('mikser')) {
    return 'kamyon';
  }
  return fallback;
}

function isRelevantAnkaraJob(title = '', snippet = '') {
  const t = `${title} ${snippet}`.toLocaleLowerCase('tr-TR');
  const blocked = ['forklift', 'vinç operatörü', 'kule vinç', 'forklift operatörü'];
  const hasOwnMachine =
    t.includes('ekskavatör') || t.includes('loder') || t.includes('kepçe') ||
    t.includes('tır') || t.includes('kamyon') || t.includes('çekici') ||
    t.includes('lowbed') || t.includes('hafriyat') || t.includes('maden') ||
    t.includes('iş makinesi') || t.includes('ce ') || t.includes('src');

  // Sadece forklift/kule vinç ilanıysa ve diğer belgelerle örtüşmüyorsa ele
  if (blocked.some(b => t.includes(b)) && !hasOwnMachine) return false;
  return true;
}

async function tryPeekPhone(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
        'Accept-Language': 'tr-TR,tr;q=0.9'
      }
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const html = (await res.text()).slice(0, 60000);
    const telHref = html.match(/href=["']tel:([^"']+)["']/i);
    if (telHref) {
      const cleaned = extractPhone(telHref[1]);
      if (cleaned) return cleaned;
    }
    const visibleText = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ');
    return extractPhone(visibleText);
  } catch {
    return null;
  }
}

async function searchSerper(query) {
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': SERPER_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      q: `${query} ${JOB_SITES}`,
      gl: 'tr',
      hl: 'tr',
      tbs: 'qdr:w', // Son 1 haftadaki güncel ilanlar
      num: 15
    })
  });

  if (!res.ok) {
    console.warn(`Serper uyarısı (${res.status}), yedek taramaya geçiliyor...`);
    return null;
  }
  const data = await res.json();
  return (data.organic || []).map(item => ({
    title: (item.title || '').trim(),
    url: normalizeUrl(item.link || ''),
    snippet: (item.snippet || '').trim(),
    source: (() => {
      try { return new URL(item.link).hostname.replace(/^www\./, ''); } catch { return 'Web'; }
    })(),
    publishedHint: item.date || 'Güncel'
  }));
}

async function searchRssFallback(query) {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query + ' when:7d')}&hl=tr&gl=TR&ceid=TR:tr`;
  try {
    const res = await fetch(url);
    if (!res.ok) return [];
    const xml = await res.text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)];
    return items.slice(0, 10).map(m => {
      const block = m[1];
      const title = (block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim();
      const link = (block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '').trim();
      const desc = (block.match(/<description>([\s\S]*?)<\/description>/)?.[1] || '')
        .replace(/<!\[CDATA\[|\]\]>/g, '')
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const source = (block.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] || 'Web').trim();
      return { title, url: normalizeUrl(link), snippet: desc, source, publishedHint: 'Güncel' };
    }).filter(x => x.url && x.title);
  } catch {
    return [];
  }
}

function buildEmailHtml(newJobs) {
  const labels = {
    ekskavator: 'Paletli Ekskavatör',
    loder: 'Lastikli Loder',
    tir: 'Tır / CE / SRC',
    kamyon: 'Kamyon / SRC'
  };

  const cards = newJobs.map(j => {
    const waClean = j.phone && j.phone.startsWith('05') ? '90' + j.phone.slice(1) : null;
    const waMsg = encodeURIComponent(
      `Merhaba, Ankara "${j.title}" ilanınız için ulaşıyorum. CE-C sınıfı ehliyetim, SRC belgem, Paletli Ekskavatör ve Lastik Tekerlekli Loder operatörlük belgelerim mevcuttur. İlan güncel midir?`
    );

    return `
      <div style="border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin-bottom:12px;background:#ffffff;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
        <div style="font-size:11px;font-weight:700;color:#b45309;text-transform:uppercase;margin-bottom:4px;">
          ${labels[j.category] || j.category} • 📍 ${j.district}
        </div>
        <div style="font-size:16px;font-weight:700;color:#0f172a;margin-bottom:6px;">${j.title}</div>
        <div style="font-size:13px;color:#475569;line-height:1.45;margin-bottom:10px;">${j.snippet || 'İlan detayları için bağlantıya dokunun.'}</div>
        ${j.salary ? `<div style="font-size:12px;font-weight:700;color:#15803d;margin-bottom:8px;">💰 ${j.salary}</div>` : ''}
        <div style="font-size:12px;color:#64748b;margin-bottom:10px;">Kaynak: ${j.source}</div>
        <div>
          ${j.phone ? `<a href="tel:${j.phone}" style="display:inline-block;background:#16a34a;color:#ffffff;padding:8px 14px;border-radius:8px;text-decoration:none;font-size:13px;font-weight:700;margin-right:6px;margin-bottom:6px;">📞 Ara (${j.phone})</a>` : ''}
          ${waClean ? `<a href="https://wa.me/${waClean}?text=${waMsg}" style="display:inline-block;background:#25d366;color:#052e16;padding:8px 14px;border-radius:8px;text-decoration:none;font-size:13px;font-weight:700;margin-right:6px;margin-bottom:6px;">💬 WhatsApp</a>` : ''}
          <a href="${j.url}" style="display:inline-block;background:#2563eb;color:#ffffff;padding:8px 14px;border-radius:8px;text-decoration:none;font-size:13px;font-weight:700;margin-bottom:6px;">🔗 İlana Git</a>
        </div>
      </div>
    `;
  }).join('');

  return `
    <div style="max-width:600px;margin:0 auto;padding:16px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
      <h2 style="margin:0 0 6px;color:#0f172a;">🚜 Ankara'da ${newJobs.length} Yeni İş İlanı</h2>
      <p style="margin:0 0 16px;font-size:13px;color:#475569;">CE • C • G (Paletli Ekskavatör & Lastikli Loder) • SRC profiline uygun yeni ilanlar:</p>
      ${cards}
      <p style="font-size:11px;color:#94a3b8;text-align:center;margin-top:16px;">Ankara İş Arama Robotu tarafından otomatik gönderildi.</p>
    </div>
  `;
}

async function sendNotifications(newJobs) {
  if (!TARGET_EMAIL || newJobs.length === 0) return;
  const subject = `🚜 Ankara'da ${newJobs.length} Yeni İş İlanı (Operatör / Ağır Vasıta)`;
  const html = buildEmailHtml(newJobs);

  // Yöntem 1: Resend API
  if (RESEND_KEY) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${RESEND_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: 'Ankara İş Robotu <onboarding@resend.dev>',
        to: [TARGET_EMAIL],
        subject,
        html
      })
    });
    if (res.ok) {
      console.log('Resend üzerinden mail gönderildi.');
      return;
    } else {
      console.error('Resend hatası:', await res.text());
    }
  }

  // Yöntem 2: Gmail Apps Script Köprüsü (Alternatif / Ücretsiz Limitsiz)
  if (MAIL_WEBHOOK_URL) {
    const res = await fetch(MAIL_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: TARGET_EMAIL, subject, html })
    });
    if (res.ok) {
      console.log('Gmail Apps Script üzerinden mail gönderildi.');
    } else {
      console.error('Gmail Apps Script hatası:', res.status);
    }
  }
}

async function run() {
  let existing = [];
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    existing = JSON.parse(raw).jobs || [];
  } catch {
    existing = [];
  }

  const seenUrls = new Set(existing.map(j => normalizeUrl(j.url)));
  const seenTitles = new Set(existing.map(j => (j.title || '').toLocaleLowerCase('tr-TR').slice(0, 55)));
  const fresh = [];

  for (const item of QUERIES) {
    let results = null;
    if (SERPER_KEY) {
      results = await searchSerper(item.q);
    }
    if (!results) {
      results = await searchRssFallback(item.q);
    }

    for (const r of results) {
      if (!r.url || !r.title) continue;
      const normUrl = normalizeUrl(r.url);
      const normTitle = r.title.toLocaleLowerCase('tr-TR').slice(0, 55);
      if (seenUrls.has(normUrl) || seenTitles.has(normTitle)) continue;
      if (!isRelevantAnkaraJob(r.title, r.snippet)) continue;

      seenUrls.add(normUrl);
      seenTitles.add(normTitle);

      const combined = `${r.title} ${r.snippet}`;
      let phone = extractPhone(combined);
      if (!phone && fresh.length < 10) {
        phone = await tryPeekPhone(normUrl);
      }

      fresh.push({
        id: Buffer.from(normUrl).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 18),
        title: r.title,
        url: normUrl,
        snippet: r.snippet,
        source: r.source,
        category: detectCategory(combined, item.cat),
        district: extractDistrict(combined),
        salary: extractSalary(combined),
        phone,
        publishedHint: r.publishedHint || 'Güncel',
        foundAt: new Date().toISOString()
      });
    }
  }

  const merged = [...fresh, ...existing].slice(0, 200);
  const payload = {
    updatedAt: new Date().toISOString(),
    total: merged.length,
    lastNewCount: fresh.length,
    mode: SERPER_KEY ? 'serper' : 'rss-fallback',
    jobs: merged
  };

  await fs.writeFile(DATA_FILE, JSON.stringify(payload, null, 2), 'utf8');
  console.log(`Tarama tamamlandı. Yeni ilan: ${fresh.length}, Toplam kayıtlı ilan: ${merged.length}`);

  if (fresh.length > 0) {
    await sendNotifications(fresh.slice(0, 15));
  }
}

run().catch(err => {
  console.error('Tarama hatası:', err);
  process.exit(1);
});
