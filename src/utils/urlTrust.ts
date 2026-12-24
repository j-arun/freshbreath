export type UrlTrustLevel = 'official' | 'trusted' | 'blocked';

export interface UrlTrustResult {
  trusted: boolean;
  level: UrlTrustLevel;
  href?: string;
  hostname?: string;
  reason?: string;
}

const BLOCKED_SHORTENERS = new Set([
  'bit.ly',
  'bitly.com',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'rebrand.ly',
  'cutt.ly',
  'rb.gy',
  'shorturl.at',
  'linktr.ee',
  'tiny.cc',
  'buff.ly',
  't.ly',
  's.id',
  'v.gd',
  'bl.ink',
  'short.io',
  'u.to',
  'lnkd.in',
  'fb.me',
  'amzn.to',
  'youtu.be',
]);

const BLOCKED_TLDS = [
  '.tk',
  '.ml',
  '.ga',
  '.cf',
  '.gq',
  '.zip',
  '.mov',
  '.click',
  '.buzz',
  '.loan',
  '.work',
  '.rest',
  '.cfd',
  '.sbs',
  '.top',
  '.xyz',
  '.cam',
  '.icu',
  '.vip',
  '.shop',
  '.site',
  '.online',
  '.fun',
  '.monster',
  '.quest',
];

const REDIRECT_OR_AFFILIATE_PARAMS = new Set([
  'redirect',
  'redirect_url',
  'redirect_uri',
  'goto',
  'dest',
  'destination',
  'adurl',
  'clickid',
  'aff',
  'aff_id',
  'affiliate',
  'affiliate_id',
  'target',
  'out',
]);

const OFFICIAL_DOMAIN_SUFFIXES = [
  '.gov',
  '.gov.in',
  '.nic.in',
  '.res.in',
  '.ac.in',
  '.edu',
  '.edu.in',
  '.mil',
  '.int',
];

const OFFICIAL_HOST_ALLOWLIST = new Set([
  'irctc.co.in',
  'indianrailways.gov.in',
  'enquiry.indianrail.gov.in',
  'ntes.indianrail.gov.in',
  'ksrtc.in',
  'tgsrtc.telangana.gov.in',
  'apsrtconline.in',
  'tnstc.in',
  'msrtc.maharashtra.gov.in',
  'bmrc.co.in',
  'hmrl.co.in',
  'delhimetrorail.com',
  'maps.google.com',
  'google.com',
  'wikipedia.org',
  'en.wikipedia.org',
  'incredibleindia.gov.in',
  'karnatakatourism.org',
  'telanganatourism.gov.in',
  'keralatourism.org',
  'tourism.gov.in',
  'tnega.tn.gov.in',
  'imd.gov.in',
  'mausam.imd.gov.in',
  'who.int',
  'cdc.gov',
  'nhs.uk',
  'reuters.com',
  'apnews.com',
  'bbc.com',
  'thehindu.com',
  'indianexpress.com',
  'timesofindia.indiatimes.com',
  'ndtv.com',
  'goindigo.in',
  'airindia.com',
  'spicejet.com',
  'akasaair.com',
  'redbus.in',
  'makemytrip.com',
  'booking.com',
  'airbnb.com',
  'airbnb.co.in',
  'agoda.com',
  'tripadvisor.com',
  'tripadvisor.in',
  'uber.com',
  'olacabs.com',
  'rapido.bike',
  'nammayatri.in',
  'amazon.in',
  'amazon.com',
  'flipkart.com',
  'blinkit.com',
  'zeptonow.com',
  'zepto.com',
  'swiggy.com',
  'bigbasket.com',
  'croma.com',
  'reliancedigital.in',
  'vijaysales.com',
  'tatacliq.com',
  'myntra.com',
  'ajio.com',
  'nykaa.com',
  'lenskart.com',
  'decathlon.in',
  'ikea.com',
  'jiomart.com',
  'apple.com',
  'samsung.com',
  'logitech.com',
  'apollopharmacy.in',
  'apollo247.com',
  'apollohospitals.com',
  '1mg.com',
  'pharmeasy.in',
  'netmeds.com',
  'medplusmart.com',
  'truemeds.in',
  'manipalhospitals.com',
  'fortishealthcare.com',
  'narayanahealth.org',
  'maxhealthcare.in',
  'asterhospitals.in',
  'yashodahospitals.com',
  'kimshealth.org',
  'cloudninecare.com',
  'sakraworldhospital.com',
  'practo.com',
  'mohfw.gov.in',
]);

function isIpOrLocalhost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.startsWith('[') ||
    lower.includes(':')
  ) {
    return true;
  }
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(lower);
}

function matchesDomainSet(hostname: string, set: Set<string>): boolean {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  if (set.has(clean)) return true;
  for (const domain of set) {
    if (clean.endsWith(`.${domain}`)) return true;
  }
  return false;
}

/**
 * Validates outbound URLs extracted from AI responses before rendering clickable links.
 * Rejects non-HTTPS, IP hosts, shorteners, punycode homographs, suspicious TLDs,
 * embedded credentials, and open-redirect / affiliate links.
 */
export function evaluateUrlTrust(rawUrl: string): UrlTrustResult {
  const cleaned = rawUrl.trim().replace(/[.,;!?]+$/, '');
  if (!cleaned) {
    return { trusted: false, level: 'blocked', reason: 'Empty URL' };
  }

  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { trusted: false, level: 'blocked', reason: 'Invalid URL' };
  }

  if (parsed.protocol !== 'https:') {
    return { trusted: false, level: 'blocked', reason: 'Non-HTTPS link blocked' };
  }

  if (parsed.username || parsed.password) {
    return { trusted: false, level: 'blocked', reason: 'Embedded credentials blocked' };
  }

  const host = parsed.hostname.toLowerCase();
  const displayHost = host.replace(/^www\./, '');

  if (!host || !host.includes('.') || isIpOrLocalhost(host)) {
    return { trusted: false, level: 'blocked', reason: 'Untrusted host blocked' };
  }

  if (host.includes('xn--')) {
    return { trusted: false, level: 'blocked', reason: 'Homograph domain blocked' };
  }

  if (matchesDomainSet(host, BLOCKED_SHORTENERS)) {
    return { trusted: false, level: 'blocked', reason: 'Shortened link blocked' };
  }

  if (BLOCKED_TLDS.some((tld) => host.endsWith(tld))) {
    return { trusted: false, level: 'blocked', reason: 'Untrusted domain ending blocked' };
  }

  for (const [key, val] of parsed.searchParams.entries()) {
    const lk = key.toLowerCase();
    if (REDIRECT_OR_AFFILIATE_PARAMS.has(lk)) {
      return { trusted: false, level: 'blocked', reason: 'Redirect or affiliate link blocked' };
    }
    if ((lk === 'url' || lk === 'next' || lk === 'u') && /^https?:\/\//i.test(val)) {
      return { trusted: false, level: 'blocked', reason: 'Open redirect link blocked' };
    }
  }

  const isOfficialSuffix = OFFICIAL_DOMAIN_SUFFIXES.some((s) => host.endsWith(s));
  const isOfficialHost = matchesDomainSet(host, OFFICIAL_HOST_ALLOWLIST);

  // Google Search / redirect wrapper links are only safe if not pointing off-site
  if (displayHost === 'google.com' && (parsed.pathname === '/url' || parsed.pathname === '/aclk')) {
    return { trusted: false, level: 'blocked', reason: 'Redirect wrapper blocked' };
  }

  return {
    trusted: true,
    level: isOfficialSuffix || isOfficialHost ? 'official' : 'trusted',
    href: parsed.toString(),
    hostname: displayHost,
  };
}

/**
 * Produces a safe `tel:` href only when the input contains a realistic public phone number
 * (7 to 15 digits, optional leading +). Rejects arbitrary schemes or injection strings.
 */
export function sanitizePhoneHref(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, '');
  const normalized = digits.startsWith('+')
    ? `+${digits.slice(1).replace(/\+/g, '')}`
    : digits.replace(/\+/g, '');
  const digitCount = normalized.replace(/\D/g, '').length;
  if (digitCount < 7 || digitCount > 15) return null;
  return `tel:${normalized}`;
}

/**
 * Produces a safe `https://wa.me/` link from a public phone/WhatsApp number.
 */
export function sanitizeWhatsAppHref(raw: string): string | null {
  const onlyDigits = raw.replace(/\D/g, '');
  if (onlyDigits.length < 10 || onlyDigits.length > 15) return null;
  return `https://wa.me/${onlyDigits}`;
}

