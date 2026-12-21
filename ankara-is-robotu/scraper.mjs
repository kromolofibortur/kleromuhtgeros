import fs from 'fs/promises';

const SERPER_KEY = (process.env.SERPER_API_KEY || '').trim();
const RESEND_KEY = (process.env.RESEND_API_KEY || '').trim();
const TARGET_EMAIL = (process.env.TARGET_EMAIL || '').trim();
const MAIL_WEBHOOK_URL = (process.env.MAIL_WEBHOOK_URL || '').trim();
const DATA_FILE = './jobs.json';

// Kısa OR sorguları (Google 32 kelime sınırının altında, yüksek isabetli)
const QUERIES = [
  { cat: 'ekskavator', q: 'Ankara (ekskavatör OR kepçe) operatörü iş ilanı' },
  { cat: 'loder', q: 'Ankara (loder OR yükleyici) operatörü iş ilanı' },
  { cat: 'tir', q: 'Ankara ("tır şoförü" OR lowbed OR çekici) iş ilanı' },
  { cat: 'kamyon', q: 'Ankara ("kamyon şoförü" OR hafriyat OR "maden kamyonu") iş ilanı' },
  {
    cat: 'ekskavator',
    q: 'Ankara (ekskavatör OR loder OR "tır şoförü" OR "kamyon şoförü") aranıyor site:facebook.com',
    customSite: true
  }
];

const JOB_SITES =
  '(site:isinolsun.com OR site:eleman.net OR site:kariyer.net OR site:tr.jooble.org OR site:sahibinden.com)';

const ALLOWED_JOB_DOMAINS = [
  'isinolsun.com',
  'eleman.net',
  'kariyer.net',
  'sahibinden.com',
  'jooble.org',
  'indeed.com',
  'iskur.gov.tr',
  'yenibiris.com',
  'elemanonline.com.tr',
  'secretcv.com',
  'isbul.net',
  'linkedin.com',
  'facebook.com'
];

const ANKARA_DISTRICTS = [
  'Çankaya', 'Ostim', 'İvedik', 'Sincan', 'Gölbaşı', 'Yenimahalle', 'Etimesgut',
  'Mamak', 'Keçiören', 'Altındağ', 'Pursaklar', 'Kahramankazan', 'Kazan',
  'Akyurt', 'Polatlı', 'Elmadağ', 'Temelli', 'Şaşmaz', 'İncek', 'Beypazarı',
  'Çubuk', 'Kızılcahamam', 'Bala', 'Haymana', 'Şereflikoçhisar', 'Ayaş',
  'Güdül', 'Nallıhan', 'Kalecik', 'Evren', 'Çamlıdere', 'Siteler', 'Batıkent',
  'Eryaman', 'Yaşamkent', 'Ümitköy', 'Çayyolu', 'Balgat', 'Macunköy', 'Saray'
];

const BLOCKED_WORDS = [
  'haber', 'son dakika', 'kaza', 'devrildi', 'çarptı', 'yaralandı', 'hayatını kaybetti',
  'feci', 'gözaltı', 'tutuklandı', 'belediye başkanı', 'maaşları ne kadar', 'ne kadar maaş',
  'nasıl olunur', 'ehliyeti nasıl alınır', 'nedir?', 'şartları neler', 'sınav soruları',
  'kurs ücretleri', 'satılık', 'ikinci el', 'kiralık ekskavatör', 'kiralık kepçe', 'kiralık kamyon'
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

function isRealJobUrl(rawUrl = '') {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase().replace(/^(www|m|mbasic|tr-tr)\./, '');
    const path = u.pathname.toLowerCase();

    if (!ALLOWED_JOB_DOMAINS.some(d => host === d || host.endsWith('.' + d))) {
      return false;
    }
    if (/\/(haber|haberler|blog|rehber|makale|kariyer-rehberi|sozluk|nedir|nasil-olunur|pozisyonlar)\b/.test(path)) {
      return false;
    }
    if (host.endsWith('sahibinden.com') && !path.includes('is-ilanlari') && !path.includes('is-ilani')) {
      return false;
    }
    if (host.endsWith('facebook.com') && /^\/(login|help|policies|watch|reel|marketplace)\b/.test(path)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function isRelevantAnkaraJob(title = '', snippet = '', url = '') {
  if (!isRealJobUrl(url)) return false;

  const t = `${title} ${snippet}`.toLocaleLowerCase('tr-TR');
  if (BLOCKED_WORDS.some(w => t.includes(w))) return false;

  const blockedMachines = ['forklift', 'vinç operatörü', 'kule vinç', 'forklift operatörü'];
  const hasOwnMachine =
    t.includes('ekskavatör') || t.includes('loder') || t.includes('kepçe') ||
    t.includes('tır') || t.includes('kamyon') || t.includes('çekici') ||
    t.includes('lowbed') || t.includes('hafriyat') || t.includes('maden') ||
    t.includes('iş makinesi') || t.includes('ce ') || t.includes('src');

  if (blockedMachines.some(b => t.includes(b)) && !hasOwnMachine) return false;
  return true;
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

async function searchSerper(item) {
  const fullQuery = item.customSite ? item.q : `${item.q} ${JOB_SITES}`;
  const res = await fetch('https://google.serper.dev/search', {
    method: 'POST',
    headers: { 'X-API-KEY': SERPER_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q: fullQuery, gl: 'tr', hl: 'tr', tbs: 'qdr:m', num: 20 })
  });
  if (!res.ok) {
    console.error(`Serper hata (${res.status}):`, await res.text());
    return [];
  }
  const data = await res.json();
  const organic = data.organic || [];
  console.log(`[${item.q}] Serper ham sonuç: ${organic.length}`);
  return organic.map(r => ({
    title: r.title || '',
    url: normalizeUrl(r.link || ''),
    snippet: r.snippet || '',
    source: new URL(r.link).hostname.replace(/^(www|m|mbasic|tr-tr)\./, ''),
    date: r.date || 'Yeni'
  }));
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
    return extractPhone(html);
  } catch {
    return null;
  }
}

async function sendEmail(newJobs) {
  if (!TARGET_EMAIL || newJobs.length === 0) return;

  const htmlList = newJobs.map(j => `
    <div style="border:1px solid #ddd;border-radius:8px;padding:12px;margin-bottom:10px;font-family:sans-serif;">
      <div style="font-weight:bold;font-size:15px;">${j.title}</div>
      <div style="color:#555;font-size:13px;margin:6px 0;">${j.snippet}</div>
      <div style="font-size:12px;color:#777;">İlçe: ${j.district} | Kaynak: ${j.source} | Kategori: ${j.category.toUpperCase()}</div>
      <div style="margin-top:8px;">
        <a href="${j.url}" style="background:#111;color:#fff;padding:6px 12px;border-radius:6px;text-decoration:none;font-size:13px;">İlana Git</a>
        ${j.phone ? `<a href="tel:${j.phone}" style="background:#16a34a;color:#fff;padding:6px 12px;border-radius:6px;text-decoration:none;font-size:13px;margin-left:6px;">Ara: ${j.phone}</a>` : ''}
      </div>
    </div>
  `).join('');

  const subject = `🚜 Ankara'da ${newJobs.length} Yeni İş İlanı Bulundu`;
  const html = `<h3>Ankara Operatör & Ağır Vasıta Yeni İlanlar</h3>${htmlList}`;

  if (MAIL_WEBHOOK_URL) {
    await fetch(MAIL_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to: TARGET_EMAIL, subject, html, jobs: newJobs })
    }).catch(() => {});
  } else if (RESEND_KEY) {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: 'Ankara İş Robotu <onboarding@resend.dev>',
        to: [TARGET_EMAIL],
        subject,
        html
      })
    }).catch(() => {});
  }
}

async function run() {
  if (!SERPER_KEY) {
    console.error('SERPER_API_KEY tanımlı değil!');
    process.exit(1);
  }

  let existing = [];
  try {
    const raw = await fs.readFile(DATA_FILE, 'utf8');
    existing = JSON.parse(raw).jobs || [];
  } catch {}

  existing = existing.filter(j => isRelevantAnkaraJob(j.title, j.snippet, j.url));

  const seenUrls = new Set(existing.map(j => normalizeUrl(j.url)));
  const fresh = [];

  for (const item of QUERIES) {
    const results = await searchSerper(item);
    for (const r of results) {
      if (!r.url || seenUrls.has(r.url)) continue;
      if (!isRelevantAnkaraJob(r.title, r.snippet, r.url)) continue;
      seenUrls.add(r.url);

      const combined = `${r.title} ${r.snippet}`;
      let phone = extractPhone(combined);
      if (!phone && fresh.length < 10 && !r.source.includes('facebook.com')) {
        phone = await tryPeekPhone(r.url);
      }

      fresh.push({
        id: Buffer.from(r.url).toString('base64').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16),
        title: r.title,
        url: r.url,
        snippet: r.snippet,
        source: r.source,
        category: detectCategory(combined, item.cat),
        district: extractDistrict(combined),
        salary: extractSalary(combined),
        phone,
        foundAt: new Date().toISOString()
      });
    }
  }

  const merged = [...fresh, ...existing].slice(0, 150);
  await fs.writeFile(
    DATA_FILE,
    JSON.stringify({ updatedAt: new Date().toISOString(), count: merged.length, jobs: merged }, null, 2)
  );

  if (fresh.length > 0) {
    await sendEmail(fresh);
    console.log(`${fresh.length} yeni iş ilanı eklendi (toplam ${merged.length}).`);
  } else {
    console.log(`Yeni ilan yok (mevcut temiz ilan: ${merged.length}).`);
  }
}

run();
