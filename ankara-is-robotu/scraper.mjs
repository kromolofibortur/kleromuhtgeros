import fs from 'fs/promises';

const SERPER_KEY = (process.env.SERPER_API_KEY || '').trim();
const RESEND_KEY = (process.env.RESEND_API_KEY || '').trim();
const TARGET_EMAIL = (process.env.TARGET_EMAIL || '').trim();
const MAIL_WEBHOOK_URL = (process.env.MAIL_WEBHOOK_URL || '').trim();
const DATA_FILE = './jobs.json';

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
  'linkedin.com'
];

const JOB_SITES =
  '(site:isinolsun.com OR site:eleman.net OR site:kariyer.net OR site:sahibinden.com/is-ilanlari OR site:tr.jooble.org OR site:tr.indeed.com OR site:iskur.gov.tr OR site:yenibiris.com OR site:elemanonline.com.tr OR site:secretcv.com OR site:isbul.net)';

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
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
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
    return true;
  } catch {
    return false;
  }
}

function isRelevantAnkaraJob(title = '', snippet = '', url = '') {
  if (!isRealJobUrl(url)) return false;

  const t = `${title} ${snippet}`.toLocaleLowerCase('tr-TR'); if (BLOCKED_WORDS.some(w => t.includes(w))) return false;  const blockedMachines = ['forklift', 'vinç operatörü', 'kule vinç', 'forklift operatörü']; const hasOwnMachine = t.includes('ekskavatör') \vert{}\vert{} t.includes('loder') \vert{}\vert{} t.includes('kepçe') \vert{}\vert{} t.includes('tır') \vert{}\vert{} t.includes('kamyon') \vert{}\vert{} t.includes('çekici') \vert{}\vert{} t.includes('lowbed') \vert{}\vert{} t.includes('hafriyat') \vert{}\vert{} t.includes('maden') \vert{}\vert{} t.includes('iş makinesi') \vert{}\vert{} t.includes('ce ') \vert{}\vert{} t.includes('src');  if (blockedMachines.some(b => t.includes(b)) && !hasOwnMachine) return false; return true; }  function extractPhone(text = '') { const m = text.match(/(?:\+90\vert{}0)?\s*\(?(5\d{2}\vert{}312\vert{}850\vert{}444)\)?[\s.-]*(\d{3})[\s.-]*(\d{2})[\s.-]*(\d{2})/); if (!m) return null; if (m[1] === '444') return `444${m[2]}${m[3]}`; return `0${m[1]}${m[2]}${m[3]}${m[4]}`; }  function extractDistrict(text = '') { const lower = text.toLocaleLowerCase('tr-TR'); for (const d of ANKARA_DISTRICTS) { if (lower.includes(d.toLocaleLowerCase('tr-TR'))) return d; } return 'Ankara Genel'; }  function extractSalary(text = '') { const m = text.match(/(\d{2,3}[.\s]?\d{3}\s*(?:-\vert{}\s*ile\s*)?\s*(?:\d{2,3}[.\s]?\d{3})?\s*(?:TL\vert{}₺\vert{}lira))/i); return m ? m[1].trim() : null; }  function detectCategory(text, fallback) { const t = text.toLocaleLowerCase('tr-TR'); if (t.includes('ekskavatör') \vert{}\vert{} t.includes('paletli')) return 'ekskavator'; if (t.includes('loder') \vert{}\vert{} t.includes('yükleyici')) return 'loder'; if (t.includes('tır') \vert{}\vert{} t.includes('tir ') \vert{}\vert{} t.includes('lowbed') \vert{}\vert{} t.includes('çekici') \vert{}\vert{} t.includes('dorse') \vert{}\vert{} t.includes('ce sınıf') \vert{}\vert{} t.includes('ce ehliyet')) { return 'tir'; } if (t.includes('kamyon') \vert{}\vert{} t.includes('hafriyat') \vert{}\vert{} t.includes('maden') \vert{}\vert{} t.includes('damper') \vert{}\vert{} t.includes('mikser')) { return 'kamyon'; } return fallback; }  function decodeHtml(str = '') { return str .replace(/<[^>]+>/g, ' ') .replace(/&amp;/g, '&') .replace(/&quot;/g, '"') .replace(/&#39;/g, "'") .replace(/&lt;/g, '<') .replace(/&gt;/g, '>') .replace(/\s+/g, ' ') .trim(); }  async function searchSerper(query) { const res = await fetch('https://google.serper.dev/search', { method: 'POST', headers: { 'X-API-KEY': SERPER_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ q: `${query} ${JOB_SITES}`, gl: 'tr', hl: 'tr', tbs: 'qdr:w', num: 20 }) }); if (!res.ok) return []; const data = await res.json(); return (data.organic \vert{}\vert{} []).map(item => ({ title: item.title \vert{}\vert{} '', url: normalizeUrl(item.link \vert{}\vert{} ''), snippet: item.snippet \vert{}\vert{} '', source: new URL(item.link).hostname.replace(/^www\./, ''), date: item.date \vert{}\vert{} 'Yeni' })); }  async function searchJobBoardsFallback(query) { const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`${query} ${JOB_SITES}`)}`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Accept-Language': 'tr-TR,tr;q=0.9'
    }
  });
  if (!res.ok) return [];
  const html = await res.text();
  const blocks = html.split('class="result__body"').slice(1);
  const results = [];

  for (const block of blocks) {
    const linkMatch = block.match(/class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    let rawHref = linkMatch[1].replace(/&amp;/g, '&');
    if (rawHref.startsWith('//')) rawHref = 'https:' + rawHref;
    try {
      const parsed = new URL(rawHref);
      const uddg = parsed.searchParams.get('uddg');
      if (uddg) rawHref = uddg;
    } catch {}

    const cleanUrl = normalizeUrl(rawHref);
    if (!isRealJobUrl(cleanUrl)) continue;

    const title = decodeHtml(linkMatch[2]);
    const snipMatch = block.match(/class="result__snippet"[^>]*>([\s\S]*?)<\/a>|class="result__snippet"[^>]*>([\s\S]*?)<\/div>/i);
    const snippet = decodeHtml((snipMatch?.[1] || snipMatch?.[2] || ''));
    const source = new URL(cleanUrl).hostname.replace(/^www\./, '');
    results.push({ title, url: cleanUrl, snippet, source, date: 'Yeni' });
  }
  return results;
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
      <div style="color
