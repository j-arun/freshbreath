import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BadgePercent,
  Box,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  ExternalLink,
  GripHorizontal,
  LayoutGrid,
  MapPin,
  MessageCircle,
  PackageCheck,
  Pause,
  Phone,
  Play,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Tag,
  TrendingUp,
  Truck,
  X,
  Zap,
} from 'lucide-react';
import { EscalationRecord } from '../types/planner';
import {
  evaluateUrlTrust,
  sanitizePhoneHref,
  sanitizeWhatsAppHref,
} from '../utils/urlTrust';

export interface BuyerChoiceVerdict {
  onlineWeight: number;
  offlineWeight: number;
  onlineRating: string;
  offlineRating: string;
  bestChannel: string;
  why: string;
  budgetVerdict: string;
  stretchTip: string;
  saveTip: string;
}

export interface BuyerChoiceAlert {
  category: string;
  window: string;
  title: string;
  detail: string;
  link?: { label: string; href: string; official: boolean };
}

export interface BuyerChoiceLink {
  label: string;
  href: string;
  hostname: string;
  official: boolean;
}

export interface BuyerChoicePhone {
  label: string;
  raw: string;
  telHref: string;
  waHref: string | null;
}

export interface OnlineProductPick {
  store: string;
  item: string;
  code: string;
  qty: string;
  topPick: boolean;
  topPickReason?: string;
  rating: string;
  price: string;
  mrp: string;
  discount: string;
  delivery: string;
  quickCommerce: boolean;
  authCheck: string;
  imageUrl?: string;
  link?: { label: string; href: string; official: boolean };
}

export interface OfflineStorePick {
  store: string;
  item: string;
  code: string;
  qty: string;
  topPick: boolean;
  topPickReason?: string;
  area: string;
  hours: string;
  rating: string;
  price: string;
  mrp: string;
  offer: string;
  offerValid: string;
  checkInStore: string;
  contact?: {
    raw: string;
    telHref: string;
    waHref: string | null;
  };
  imageUrl?: string;
  link?: { label: string; href: string; official: boolean };
}

export interface ParsedBuyerChoiceBlueprint {
  isStructured: boolean;
  verdict: BuyerChoiceVerdict | null;
  alerts: BuyerChoiceAlert[];
  online: OnlineProductPick[];
  offline: OfflineStorePick[];
  links: BuyerChoiceLink[];
  phones: BuyerChoicePhone[];
  blockedLinkCount: number;
}

const DEFAULT_BUY_SAFE_ALERTS: BuyerChoiceAlert[] = [
  {
    category: 'Fake / Duplicate Risk',
    window: 'Before Paying',
    title: 'Verify authorized seller & seal integrity',
    detail:
      'Online: prefer fulfilled-by-platform or official brand stores. Offline: check unbroken hologram seal and match box serial number before billing.',
  },
  {
    category: 'Warranty Warning',
    window: 'At Delivery / Counter',
    title: 'Confirm GST invoice & return window',
    detail:
      'Insist on a proper GST invoice showing item model/serial number. Avoid open-box acceptance unless you verify contents on camera first.',
  },
];

function validateSafeUrl(raw: string | undefined): {
  href: string;
  hostname: string;
  official: boolean;
} | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || /^(blank|none|n\/a|omit|-)$/i.test(trimmed)) return null;
  const check = evaluateUrlTrust(trimmed);
  if (!check.trusted || !check.href) return null;
  return {
    href: check.href,
    hostname: check.hostname || 'Official Link',
    official: check.level === 'official',
  };
}

function parsePercent(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const m = raw.match(/(\d{1,3})/);
  if (!m) return fallback;
  const num = Number(m[1]);
  if (Number.isNaN(num)) return fallback;
  return Math.max(0, Math.min(100, num));
}

function splitPipeFields(raw: string): string[] {
  return raw.split('|').map((s) => s.trim());
}

function parseKeyValueFields(block: string): Record<string, string> {
  const fields: Record<string, string> = {};
  const lines = block.split('\n');
  let lastKey = '';
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^\(/.test(line)) continue;
    const cleaned = line.replace(/^[-*•]\s*/, '').replace(/\*\*/g, '');
    const m = cleaned.match(/^([A-Z_ ]{3,24}):\s*(.*)$/);
    if (m) {
      const key = m[1].trim().toUpperCase().replace(/\s+/g, '_');
      fields[key] = m[2].trim();
      lastKey = key;
    } else if (lastKey && fields[lastKey]) {
      fields[lastKey] = `${fields[lastKey]} ${line}`;
    } else if (lastKey) {
      fields[lastKey] = line;
    }
  }
  return fields;
}

function detectQuickCommerce(store: string, delivery: string, flag?: string): boolean {
  if (flag && /^yes\b/i.test(flag)) return true;
  const combined = `${store} ${delivery}`.toLowerCase();
  if (
    combined.includes('blinkit') ||
    combined.includes('zepto') ||
    combined.includes('instamart') ||
    combined.includes('bbnow') ||
    combined.includes('bigbasket now') ||
    combined.includes('dunzo')
  ) {
    return true;
  }
  const minMatch = delivery.toLowerCase().match(/(\d{1,2})\s*(?:-\s*\d{1,2}\s*)?min/);
  if (minMatch && Number(minMatch[1]) <= 30) return true;
  return false;
}

function countBlockedRawUrls(text: string): number {
  let blocked = 0;
  const regex = /https?:\/\/[^\s<>"')\]]+/g;
  for (const m of text.matchAll(regex)) {
    const check = evaluateUrlTrust(m[0]);
    if (!check.trusted) blocked += 1;
  }
  return blocked;
}

function extractUrlsAndCountBlocked(
  rawText: string,
  seen: Set<string>,
  outLinks: BuyerChoiceLink[],
): number {
  let blocked = 0;
  const mdRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  for (const m of rawText.matchAll(mdRegex)) {
    const check = evaluateUrlTrust(m[2]);
    if (!check.trusted || !check.href) {
      blocked += 1;
      continue;
    }
    if (!seen.has(check.href)) {
      seen.add(check.href);
      outLinks.push({
        label: m[1].trim() || check.hostname || 'Verified Link',
        href: check.href,
        hostname: check.hostname || 'link',
        official: check.level === 'official',
      });
    }
  }
  const urlRegex = /https?:\/\/[^\s<>"')\]]+/g;
  for (const m of rawText.matchAll(urlRegex)) {
    const check = evaluateUrlTrust(m[0]);
    if (!check.trusted || !check.href) {
      blocked += 1;
      continue;
    }
    if (!seen.has(check.href)) {
      seen.add(check.href);
      outLinks.push({
        label: check.hostname || 'Verified Link',
        href: check.href,
        hostname: check.hostname || 'link',
        official: check.level === 'official',
      });
    }
  }
  return blocked;
}

export function parseBuyerChoiceBlueprint(
  rawText: string,
  groundingLinks?: Array<{ title: string; uri: string }>,
): ParsedBuyerChoiceBlueprint {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  const result: ParsedBuyerChoiceBlueprint = {
    isStructured: false,
    verdict: null,
    alerts: [],
    online: [],
    offline: [],
    links: [],
    phones: [],
    blockedLinkCount: 0,
  };

  const seenUrls = new Set<string>();
  const seenPhones = new Set<string>();

  const pushSafeLink = (label: string, rawUrl: string | undefined) => {
    const safe = validateSafeUrl(rawUrl);
    if (!safe) {
      if (rawUrl && /https?:\/\//i.test(rawUrl)) result.blockedLinkCount += 1;
      return undefined;
    }
    if (!seenUrls.has(safe.href)) {
      seenUrls.add(safe.href);
      result.links.push({
        label: label.trim() || safe.hostname,
        href: safe.href,
        hostname: safe.hostname,
        official: safe.official,
      });
    }
    return safe;
  };

  const pushSafePhone = (label: string, rawPhone: string | undefined) => {
    if (!rawPhone) return;
    const trimmed = rawPhone.trim();
    if (!trimmed || /^(none|n\/a|omit|blank|-)$/i.test(trimmed)) return;
    const telHref = sanitizePhoneHref(trimmed);
    if (!telHref || seenPhones.has(telHref)) return;
    seenPhones.add(telHref);
    result.phones.push({
      label: label.trim() || 'Store Helpline',
      raw: trimmed,
      telHref,
      waHref: sanitizeWhatsAppHref(trimmed),
    });
  };

  const sectionRegex = /^===\s*([^=]+?)\s*===\s*$/gm;
  const matches = Array.from(text.matchAll(sectionRegex));

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const heading = matches[i][1].trim();
      const start = (matches[i].index ?? 0) + matches[i][0].length;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
      const body = text.slice(start, end).trim();
      const upper = heading.toUpperCase();

      if (upper.startsWith('VERDICT')) {
        const f = parseKeyValueFields(body);
        let onlineW = parsePercent(f.ONLINE_WEIGHT, 50);
        let offlineW = parsePercent(f.OFFLINE_WEIGHT, 100 - onlineW);
        const total = onlineW + offlineW;
        if (total > 0 && total !== 100) {
          onlineW = Math.round((onlineW / total) * 100);
          offlineW = 100 - onlineW;
        }
        result.verdict = {
          onlineWeight: onlineW,
          offlineWeight: offlineW,
          onlineRating: f.ONLINE_RATING || '',
          offlineRating: f.OFFLINE_RATING || '',
          bestChannel: f.BEST_CHANNEL || (onlineW >= offlineW ? 'Online' : 'Offline Store'),
          why: f.WHY || '',
          budgetVerdict: f.BUDGET_VERDICT || '',
          stretchTip: f.STRETCH_TIP || '',
          saveTip: f.SAVE_TIP || '',
        };
        continue;
      }

      if (upper.startsWith('ALERT') || upper.startsWith('BUY-SAFE') || upper.startsWith('WARNING')) {
        for (const rawLine of body.split('\n')) {
          const line = rawLine.trim();
          if (!line || /^\(/.test(line)) continue;
          const cleaned = line.replace(/^ALERT:\s*/i, '').replace(/^[-*•]\s*/, '');
          const parts = splitPipeFields(cleaned);
          if (parts.length >= 3) {
            const [category, windowStr, title, detail = '', maybeUrl = ''] = parts;
            const urlMatch = maybeUrl.match(/https?:\/\/[^\s<>"')\]]+/);
            const safe = urlMatch ? pushSafeLink(title || category, urlMatch[0]) : undefined;
            if (!urlMatch && /https?:\/\//i.test(maybeUrl)) {
              result.blockedLinkCount += 1;
            }
            result.alerts.push({
              category: category || 'Buy-Safe Check',
              window: windowStr || 'Before Buying',
              title: title || category,
              detail: detail || windowStr,
              link: safe
                ? { label: safe.hostname, href: safe.href, official: safe.official }
                : undefined,
            });
          } else if (cleaned.length > 10) {
            // Friendly fallback when an LLM writes bullet-style alerts without pipes
            result.alerts.push({
              category: 'Buy-Safe Check',
              window: 'Before Buying',
              title: cleaned.slice(0, 68),
              detail: cleaned,
            });
          }
        }
        continue;
      }

      if (upper.startsWith('ONLINE')) {
        const chunks = body.split(/(?=^(?:[-*•]\s*)?(?:\*\*)?STORE\s*:)/im).filter((c) => c.trim());
        for (const chunk of chunks) {
          if (result.online.length >= 5) break;
          const f = parseKeyValueFields(chunk);
          if (!f.STORE && !f.ITEM && !f.PRICE) continue;
          const store = f.STORE || 'Online Store';
          const item = f.ITEM || 'Suggested Item';
          const topRaw = f.TOP_PICK || '';
          const topPick = /^yes\b/i.test(topRaw);
          const topPickReason = topPick
            ? topRaw.replace(/^yes\s*[—–\-:]\s*/i, '').trim()
            : undefined;
          const delivery = f.DELIVERY || '';
          const urlMatch = (f.LINK || f.URL || '').match(/https?:\/\/[^\s<>"')\]]+/);
          const safe = urlMatch ? pushSafeLink(`${store} — ${item}`, urlMatch[0]) : undefined;
          if (!urlMatch && /https?:\/\//i.test(f.LINK || f.URL || '')) {
            result.blockedLinkCount += 1;
          }
          const imgMatch = (f.IMAGE || '').match(/https:\/\/[^\s<>"')\]]+/);
          const safeImg = imgMatch ? validateSafeUrl(imgMatch[0]) : null;
          result.online.push({
            store,
            item,
            code: f.CODE || f.SKU || f.MODEL || '',
            qty: f.QTY || f.QUANTITY || '',
            topPick,
            topPickReason: topPickReason || undefined,
            rating: f.RATING || '',
            price: f.PRICE || '',
            mrp: f.MRP || '',
            discount: f.DISCOUNT || f.OFFER || '',
            delivery,
            quickCommerce: detectQuickCommerce(store, delivery, f.QUICK_COMMERCE),
            authCheck: f.AUTH_CHECK || f.AUTHENTICITY || '',
            imageUrl: safeImg?.href,
            link: safe
              ? { label: safe.hostname, href: safe.href, official: safe.official }
              : undefined,
          });
        }
        continue;
      }

      if (upper.startsWith('OFFLINE') || upper.startsWith('STORE')) {
        const chunks = body.split(/(?=^(?:[-*•]\s*)?(?:\*\*)?STORE\s*:)/im).filter((c) => c.trim());
        for (const chunk of chunks) {
          if (result.offline.length >= 5) break;
          const f = parseKeyValueFields(chunk);
          if (!f.STORE && !f.ITEM && !f.AREA) continue;
          const store = f.STORE || 'Local Store';
          const item = f.ITEM || 'Suggested Item';
          const topRaw = f.TOP_PICK || '';
          const topPick = /^yes\b/i.test(topRaw);
          const topPickReason = topPick
            ? topRaw.replace(/^yes\s*[—–\-:]\s*/i, '').trim()
            : undefined;
          const urlMatch = (f.LINK || f.URL || '').match(/https?:\/\/[^\s<>"')\]]+/);
          const safe = urlMatch ? pushSafeLink(`${store} (${f.AREA || 'Store'})`, urlMatch[0]) : undefined;
          if (!urlMatch && /https?:\/\//i.test(f.LINK || f.URL || '')) {
            result.blockedLinkCount += 1;
          }
          const imgMatch = (f.IMAGE || '').match(/https:\/\/[^\s<>"')\]]+/);
          const safeImg = imgMatch ? validateSafeUrl(imgMatch[0]) : null;
          let contact: OfflineStorePick['contact'];
          if (f.CONTACT || f.PHONE) {
            const rawNum = (f.CONTACT || f.PHONE).trim();
            if (rawNum && !/^(none|n\/a|omit|blank|-)$/i.test(rawNum)) {
              const telHref = sanitizePhoneHref(rawNum);
              if (telHref) {
                const waHref = sanitizeWhatsAppHref(rawNum);
                contact = { raw: rawNum, telHref, waHref };
                pushSafePhone(store, rawNum);
              }
            }
          }
          result.offline.push({
            store,
            item,
            code: f.CODE || f.SKU || f.MODEL || '',
            qty: f.QTY || f.QUANTITY || '',
            topPick,
            topPickReason: topPickReason || undefined,
            area: f.AREA || f.LOCATION || '',
            hours: f.HOURS || '',
            rating: f.RATING || '',
            price: f.PRICE || '',
            mrp: f.MRP || '',
            offer: f.OFFER || f.DISCOUNT || '',
            offerValid: f.OFFER_VALID || f.VALIDITY || '',
            checkInStore: f.CHECK_IN_STORE || f.AUTH_CHECK || '',
            contact,
            imageUrl: safeImg?.href,
            link: safe
              ? { label: safe.hostname, href: safe.href, official: safe.official }
              : undefined,
          });
        }
        continue;
      }

      if (
        upper.startsWith('CONTACT') ||
        upper.startsWith('LINK') ||
        upper.startsWith('USEFUL') ||
        upper.startsWith('RESOURCE')
      ) {
        for (const rawLine of body.split('\n')) {
          const line = rawLine.trim();
          if (!line || /^\(/.test(line)) continue;
          const cleaned = line.replace(/^[-*•]\s*/, '');
          if (/^PHONE\s*:/i.test(cleaned)) {
            const parts = splitPipeFields(cleaned.replace(/^PHONE\s*:\s*/i, ''));
            if (parts.length >= 2) {
              pushSafePhone(parts[0], parts[1]);
            }
          } else if (/^(?:LINK|RESOURCE)\s*:/i.test(cleaned)) {
            const parts = splitPipeFields(cleaned.replace(/^(?:LINK|RESOURCE)\s*:\s*/i, ''));
            if (parts.length >= 2) {
              const urlMatch = parts[1].match(/https?:\/\/[^\s<>"')\]]+/);
              if (urlMatch) {
                pushSafeLink(parts[0], urlMatch[0]);
              } else {
                result.blockedLinkCount += countBlockedRawUrls(parts[1]);
              }
            }
          } else {
            result.blockedLinkCount += extractUrlsAndCountBlocked(cleaned, seenUrls, result.links);
          }
        }
      }
    }
  }

  if (groundingLinks && groundingLinks.length > 0) {
    for (const gl of groundingLinks) {
      pushSafeLink(gl.title || gl.uri, gl.uri);
    }
  }

  result.isStructured =
    Boolean(result.verdict) ||
    result.alerts.length > 0 ||
    result.online.length > 0 ||
    result.offline.length > 0;

  return result;
}

function getAlertTone(category: string): { dot: string; badge: string } {
  const lower = category.toLowerCase();
  if (
    lower.includes('fake') ||
    lower.includes('duplicate') ||
    lower.includes('forgery') ||
    lower.includes('counterfeit') ||
    lower.includes('gray')
  ) {
    return { dot: 'bg-rose-400', badge: 'text-rose-200' };
  }
  if (
    lower.includes('offer') ||
    lower.includes('expir') ||
    lower.includes('discount') ||
    lower.includes('deal') ||
    lower.includes('warranty')
  ) {
    return { dot: 'bg-amber-400', badge: 'text-amber-200' };
  }
  return { dot: 'bg-sky-400', badge: 'text-sky-200' };
}

interface MovingCardStripProps {
  playing: boolean;
  direction?: 'left' | 'right';
  itemCount: number;
  renderItems: (duplicate: boolean) => React.ReactNode;
  ariaLabel: string;
}

const MovingCardStrip: React.FC<MovingCardStripProps> = ({
  playing,
  direction = 'left',
  itemCount,
  renderItems,
  ariaLabel,
}) => {
  const stripRef = useRef<HTMLDivElement>(null);

  const scrollStrip = (dir: 'left' | 'right') => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir === 'left' ? -330 : 330, behavior: 'smooth' });
  };

  if (playing && itemCount >= 2) {
    return (
      <div className="fb-marquee-viewport py-2" aria-label={ariaLabel}>
        <div
          className={
            direction === 'right' ? 'fb-marquee-track-right' : 'fb-marquee-track-left'
          }
        >
          {renderItems(false)}
          {renderItems(true)}
        </div>
      </div>
    );
  }

  return (
    <div className="relative">
      <div
        ref={stripRef}
        aria-label={ariaLabel}
        className="flex gap-4 overflow-x-auto pb-2 pt-1 snap-x snap-mandatory"
      >
        {renderItems(false)}
      </div>
      {itemCount > 1 && (
        <div className="flex items-center justify-end gap-2 mt-1">
          <button
            type="button"
            aria-label={`Scroll ${ariaLabel} left`}
            onClick={() => scrollStrip('left')}
            className="w-8 h-8 rounded-full bg-white/80 hover:bg-white border border-slate-200 flex items-center justify-center text-slate-800 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Scroll ${ariaLabel} right`}
            onClick={() => scrollStrip('right')}
            className="w-8 h-8 rounded-full bg-white/80 hover:bg-white border border-slate-200 flex items-center justify-center text-slate-800 cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};

/**
 * Product thumbnail slot that falls back to a sleek translucent Quick-Inspect tile
 * whenever the image URL is missing or fails to load.
 */
const ProductThumbnailSlot: React.FC<{
  imageUrl?: string;
  store: string;
  item: string;
  code?: string;
  qty?: string;
  link?: { label: string; href: string; official: boolean };
  tone?: 'online' | 'offline';
  duplicate?: boolean;
}> = ({ imageUrl, store, item, code, qty, link, tone = 'online', duplicate = false }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [imageUrl]);

  const showImg = Boolean(imageUrl && !failed);

  if (showImg) {
    return (
      <div className="relative h-32 w-full rounded-2xl bg-white/85 border border-white/80 overflow-hidden flex items-center justify-center p-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.95)]">
        <img
          src={imageUrl}
          alt={item}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-contain rounded-xl"
        />
      </div>
    );
  }

  return (
    <div
      className={`min-h-[108px] w-full rounded-2xl border p-3 flex flex-col justify-between gap-2 backdrop-blur-sm ${
        tone === 'online'
          ? 'bg-gradient-to-br from-sky-100/55 via-white/55 to-teal-100/45 border-white/75'
          : 'bg-gradient-to-br from-amber-100/55 via-white/55 to-orange-100/45 border-white/75'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600">
            {tone === 'online' ? (
              <ShoppingBag className="w-3 h-3 text-teal-700 shrink-0" aria-hidden="true" />
            ) : (
              <Store className="w-3 h-3 text-amber-700 shrink-0" aria-hidden="true" />
            )}
            <span className="truncate">{store}</span>
          </div>
          <div className="text-xs font-bold text-slate-900 leading-snug line-clamp-2 mt-0.5">
            {item}
          </div>
        </div>
        <span className="w-7 h-7 rounded-xl bg-white/75 border border-white/80 flex items-center justify-center text-slate-500 shrink-0">
          <Box className="w-3.5 h-3.5" aria-hidden="true" />
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px] text-slate-700">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {code && (
            <span className="font-mono font-semibold text-slate-800 truncate max-w-[130px]">
              {code}
            </span>
          )}
          {code && qty && <span className="text-slate-400">·</span>}
          {qty && <span className="font-medium text-slate-600">{qty}</span>}
        </div>
        {link && !duplicate && (
          <a
            href={link.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex items-center gap-1 text-[10.5px] font-bold text-teal-900 hover:underline shrink-0"
          >
            {link.official ? (
              <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
            ) : (
              <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
            )}
            <span>Inspect</span>
          </a>
        )}
      </div>
    </div>
  );
};

interface BuyerChoiceDashboardProps {
  record: EscalationRecord;
}

export const BuyerChoiceDashboard: React.FC<BuyerChoiceDashboardProps> = ({
  record,
}) => {
  const parsed = useMemo(
    () => parseBuyerChoiceBlueprint(record.responseText, record.groundingLinks),
    [record.responseText, record.groundingLinks],
  );

  // Merge parsed alerts with concise fallback buy-safe checks so the floating pane is always useful
  const displayAlerts = useMemo(
    () => (parsed.alerts.length > 0 ? parsed.alerts : DEFAULT_BUY_SAFE_ALERTS),
    [parsed.alerts],
  );
  const usingFallbackAlerts = parsed.alerts.length === 0;

  // Floating draggable right-hand Buy-Safe Alerts pane (default OPEN, aligned with Trips & Commute)
  const [showAlerts, setShowAlerts] = useState(true);
  const [alertIndex, setAlertIndex] = useState(0);
  const alertPaneRef = useRef<HTMLElement>(null);
  const [alertPos, setAlertPos] = useState<{ x: number; y: number } | null>(null);
  const dragStateRef = useRef<{
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      const pane = alertPaneRef.current;
      if (!drag || drag.pointerId !== e.pointerId || !pane) return;
      const rect = pane.getBoundingClientRect();
      const maxX = Math.max(8, window.innerWidth - rect.width - 8);
      const maxY = Math.max(8, window.innerHeight - rect.height - 8);
      setAlertPos({
        x: Math.min(Math.max(8, e.clientX - drag.offsetX), maxX),
        y: Math.min(Math.max(8, e.clientY - drag.offsetY), maxY),
      });
    };
    const handleUp = (e: PointerEvent) => {
      if (dragStateRef.current?.pointerId === e.pointerId) {
        dragStateRef.current = null;
      }
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, []);

  const handleAlertDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, a')) return;
    const pane = alertPaneRef.current;
    if (!pane) return;
    const rect = pane.getBoundingClientRect();
    if (!alertPos) {
      setAlertPos({ x: rect.left, y: rect.top });
    }
    dragStateRef.current = {
      pointerId: e.pointerId,
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
    };
  };

  // Default to whichever channel has higher weightage (or has picks)
  const initialTab: 'online' | 'offline' =
    parsed.offline.length > 0 &&
    (parsed.online.length === 0 ||
      (parsed.verdict && parsed.verdict.offlineWeight > parsed.verdict.onlineWeight))
      ? 'offline'
      : 'online';
  const [activeTab, setActiveTab] = useState<'online' | 'offline'>(initialTab);
  const [viewMode, setViewMode] = useState<'strip' | 'grid'>('strip');
  const [stripPlaying, setStripPlaying] = useState(true);

  const safeAlertIdx = displayAlerts.length > 0 ? alertIndex % displayAlerts.length : 0;
  const currentAlert = displayAlerts[safeAlertIdx];

  const isStretchVerdict = Boolean(
    parsed.verdict?.budgetVerdict &&
      /stretch|tight|above|underfund|more|upgrade/i.test(parsed.verdict.budgetVerdict),
  );

  const renderOnlineCard = (pick: OnlineProductPick, idx: number, duplicate = false) => {
    const toneStyle = pick.quickCommerce
      ? {
          bg: 'linear-gradient(145deg, rgba(236, 253, 245, 0.84) 0%, rgba(255, 255, 255, 0.72) 52%, rgba(204, 251, 241, 0.62) 100%)',
          border: 'border-emerald-200/80',
          accent: 'text-emerald-800',
        }
      : pick.topPick
        ? {
            bg: 'linear-gradient(145deg, rgba(240, 253, 250, 0.88) 0%, rgba(255, 255, 255, 0.74) 55%, rgba(224, 242, 254, 0.65) 100%)',
            border: 'border-teal-200/85',
            accent: 'text-teal-800',
          }
        : {
            bg: 'linear-gradient(145deg, rgba(248, 250, 252, 0.84) 0%, rgba(255, 255, 255, 0.72) 55%, rgba(241, 245, 249, 0.68) 100%)',
            border: 'border-white/85',
            accent: 'text-slate-700',
          };

    return (
      <article
        key={`${pick.store}-${pick.item}-${idx}-${duplicate ? 'dup' : 'orig'}`}
        aria-hidden={duplicate || undefined}
        style={{ background: toneStyle.bg }}
        className={`${
          viewMode === 'strip' ? 'w-[300px] sm:w-[328px] shrink-0 snap-start' : 'w-full'
        } rounded-3xl backdrop-blur-2xl border ${toneStyle.border} p-4 sm:p-5 flex flex-col gap-3 relative overflow-hidden shadow-[0_22px_44px_-22px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.88)]`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-white/45 to-transparent"
        />

        {/* Header row: Platform + crisp inline status + rating */}
        <div className="flex items-center justify-between gap-2 relative z-10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-xl bg-white/80 border border-white/90 flex items-center justify-center text-teal-800 shrink-0 shadow-[0_4px_10px_-6px_rgba(15,23,42,0.28)]">
              {pick.quickCommerce ? (
                <Zap className="w-3.5 h-3.5 text-emerald-700" aria-hidden="true" />
              ) : (
                <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 truncate">{pick.store}</div>
              {(pick.quickCommerce || pick.topPick) && (
                <div className={`text-[10px] font-bold uppercase tracking-wider ${toneStyle.accent}`}>
                  {[pick.topPick ? 'Top Pick' : '', pick.quickCommerce ? 'Express' : '']
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
          </div>

          {pick.rating && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900 shrink-0 tabular-nums">
              <Star className="w-3 h-3 text-amber-500 fill-amber-400 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[92px]">{pick.rating}</span>
            </span>
          )}
        </div>

        <div className="relative z-10">
          <ProductThumbnailSlot
            imageUrl={pick.imageUrl}
            store={pick.store}
            item={pick.item}
            code={pick.code}
            qty={pick.qty}
            link={pick.link}
            tone="online"
            duplicate={duplicate}
          />
        </div>

        {/* Item Title */}
        <div className="min-w-0 relative z-10">
          <h4 className="text-[13.5px] font-extrabold text-slate-900 leading-snug line-clamp-2">
            {pick.item}
          </h4>
          {pick.topPick && pick.topPickReason && (
            <p className="text-[11px] font-semibold text-teal-800 mt-0.5 line-clamp-1">
              {pick.topPickReason}
            </p>
          )}
        </div>

        {/* Translucent Price & Delivery Row */}
        <div className="rounded-2xl bg-white/62 border border-white/85 p-3 flex flex-col gap-1.5 relative z-10 shadow-[0_0_0_1px_rgba(15,23,42,0.04)]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-1.5">
              <span className="text-lg font-extrabold text-slate-950 tabular-nums">
                {pick.price || 'Check price'}
              </span>
              {pick.mrp && (
                <span className="text-xs text-slate-400 line-through tabular-nums">
                  {pick.mrp}
                </span>
              )}
            </div>
            {pick.delivery && (
              <span
                className={`inline-flex items-center gap-1 text-[10.5px] font-bold ${
                  pick.quickCommerce ? 'text-emerald-800' : 'text-sky-800'
                }`}
              >
                <Truck className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{pick.delivery}</span>
              </span>
            )}
          </div>
          {pick.discount && (
            <div className="inline-flex items-start gap-1.5 text-[11px] font-semibold text-emerald-900">
              <BadgePercent className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="line-clamp-2">{pick.discount}</span>
            </div>
          )}
        </div>

        {/* Authenticity check */}
        {pick.authCheck && (
          <div className="flex items-start gap-1.5 text-[11px] text-slate-700 leading-relaxed relative z-10">
            <PackageCheck className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="line-clamp-2">{pick.authCheck}</span>
          </div>
        )}

        {/* Footer link */}
        <div className="mt-auto pt-2.5 border-t border-slate-900/8 flex items-center justify-between gap-2 relative z-10">
          <span className="text-[10.5px] text-slate-500 font-medium truncate">
            {pick.code ? `SKU ${pick.code}` : pick.qty || 'Online listing'}
          </span>
          {pick.link && !duplicate && (
            <a
              href={pick.link.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-teal-800 text-white text-[11px] font-semibold transition-colors shrink-0"
            >
              {pick.link.official ? (
                <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
              ) : (
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span>Open</span>
            </a>
          )}
        </div>
      </article>
    );
  };

  const renderOfflineCard = (shop: OfflineStorePick, idx: number, duplicate = false) => {
    const toneStyle = shop.topPick
      ? {
          bg: 'linear-gradient(145deg, rgba(254, 243, 199, 0.78) 0%, rgba(255, 255, 255, 0.74) 55%, rgba(204, 251, 241, 0.56) 100%)',
          border: 'border-amber-200/85',
        }
      : {
          bg: 'linear-gradient(145deg, rgba(255, 247, 237, 0.80) 0%, rgba(255, 255, 255, 0.74) 55%, rgba(254, 243, 199, 0.52) 100%)',
          border: 'border-white/85',
        };

    return (
      <article
        key={`${shop.store}-${shop.area}-${idx}-${duplicate ? 'dup' : 'orig'}`}
        aria-hidden={duplicate || undefined}
        style={{ background: toneStyle.bg }}
        className={`${
          viewMode === 'strip' ? 'w-[300px] sm:w-[328px] shrink-0 snap-start' : 'w-full'
        } rounded-3xl backdrop-blur-2xl border ${toneStyle.border} p-4 sm:p-5 flex flex-col gap-3 relative overflow-hidden shadow-[0_22px_44px_-22px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.88)]`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-12 bg-gradient-to-b from-white/45 to-transparent"
        />

        {/* Header row */}
        <div className="flex items-center justify-between gap-2 relative z-10">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-xl bg-white/80 border border-white/90 flex items-center justify-center text-amber-800 shrink-0 shadow-[0_4px_10px_-6px_rgba(15,23,42,0.28)]">
              <Store className="w-3.5 h-3.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 truncate">{shop.store}</div>
              {shop.topPick && (
                <div className="text-[10px] font-bold uppercase tracking-wider text-teal-800">
                  Top Pick
                </div>
              )}
            </div>
          </div>

          {shop.rating && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900 shrink-0 tabular-nums">
              <Star className="w-3 h-3 text-amber-500 fill-amber-400 shrink-0" aria-hidden="true" />
              <span>{shop.rating}</span>
            </span>
          )}
        </div>

        <div className="relative z-10">
          <ProductThumbnailSlot
            imageUrl={shop.imageUrl}
            store={shop.store}
            item={shop.item}
            code={shop.code}
            qty={shop.qty}
            link={shop.link}
            tone="offline"
            duplicate={duplicate}
          />
        </div>

        {/* Item + Area + Hours */}
        <div className="min-w-0 flex flex-col gap-1 relative z-10">
          <h4 className="text-[13.5px] font-extrabold text-slate-900 leading-snug line-clamp-2">
            {shop.item}
          </h4>
          {shop.area && (
            <div className="inline-flex items-start gap-1 text-[11px] font-medium text-slate-700">
              <MapPin className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="line-clamp-1">{shop.area}</span>
            </div>
          )}
          {shop.hours && (
            <div className="inline-flex items-center gap-1 text-[11px] text-slate-600">
              <Clock className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
              <span className="truncate">{shop.hours}</span>
            </div>
          )}
        </div>

        {/* In-store price + Offer + Validity */}
        <div className="rounded-2xl bg-white/62 border border-white/85 p-3 flex flex-col gap-1.5 relative z-10 shadow-[0_0_0_1px_rgba(15,23,42,0.04)]">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="text-lg font-extrabold text-slate-950 tabular-nums">
              {shop.price || 'Call for price'}
            </span>
            {shop.mrp && (
              <span className="text-xs text-slate-400 line-through tabular-nums">
                {shop.mrp}
              </span>
            )}
          </div>
          {shop.offer && (
            <div className="inline-flex items-start gap-1.5 text-[11px] font-semibold text-amber-950">
              <BadgePercent className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
              <span className="line-clamp-2">{shop.offer}</span>
            </div>
          )}
          {shop.offerValid && (
            <div className="inline-flex items-center gap-1 text-[10.5px] font-bold text-rose-800">
              <CalendarClock className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{shop.offerValid}</span>
            </div>
          )}
        </div>

        {shop.checkInStore && (
          <div className="flex items-start gap-1.5 text-[11px] text-slate-700 leading-relaxed relative z-10">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="line-clamp-2">{shop.checkInStore}</span>
          </div>
        )}

        {/* Footer actions */}
        <div className="mt-auto pt-2.5 border-t border-slate-900/8 flex items-center justify-between gap-2 relative z-10">
          <div className="flex items-center gap-1.5 min-w-0">
            {shop.contact && !duplicate && (
              <a
                href={shop.contact.telHref}
                title={`Call ${shop.store}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/80 hover:bg-white border border-slate-200/90 text-[11px] font-semibold text-slate-800"
              >
                <Phone className="w-3 h-3 text-teal-700 shrink-0" aria-hidden="true" />
                <span className="font-mono tabular-nums truncate max-w-[96px]">
                  {shop.contact.raw}
                </span>
              </a>
            )}
            {shop.contact?.waHref && !duplicate && (
              <a
                href={shop.contact.waHref}
                target="_blank"
                rel="noopener noreferrer nofollow"
                aria-label={`WhatsApp ${shop.store}`}
                className="w-7 h-7 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 flex items-center justify-center text-emerald-800 shrink-0"
              >
                <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            )}
            {!shop.contact && (
              <span className="text-[10.5px] text-slate-500 font-medium truncate">
                {shop.code ? `SKU ${shop.code}` : 'Walk-in store'}
              </span>
            )}
          </div>
          {shop.link && !duplicate && (
            <a
              href={shop.link.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-teal-800 text-white text-[11px] font-semibold transition-colors shrink-0"
            >
              {shop.link.official ? (
                <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
              ) : (
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span>Open</span>
            </a>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-7">
      {/* Floating Right-Hand Draggable Buy-Safe Alerts Pane (matches Trips & Commute) */}
      {!showAlerts ? (
        <button
          type="button"
          onClick={() => setShowAlerts(true)}
          aria-expanded={false}
          className="fixed top-20 right-0 z-40 inline-flex items-center gap-2 pl-3.5 pr-4 py-2.5 rounded-l-2xl bg-slate-900/92 hover:bg-slate-900 backdrop-blur-xl text-white border border-r-0 border-amber-300/40 shadow-[0_14px_34px_-10px_rgba(15,23,42,0.5)] cursor-pointer transition-colors"
        >
          <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <span className="text-xs font-semibold whitespace-nowrap">
            View Alerts ({displayAlerts.length})
          </span>
        </button>
      ) : (
        <aside
          ref={alertPaneRef}
          aria-label="Buy-Safe Alerts, Counterfeit Risks and Checks"
          style={
            alertPos
              ? { left: `${alertPos.x}px`, top: `${alertPos.y}px` }
              : { right: '16px', top: '80px' }
          }
          className="fixed z-40 w-[min(360px,calc(100vw-2rem))] max-h-[calc(100vh-7rem)] overflow-y-auto rounded-3xl bg-slate-900/90 backdrop-blur-2xl border border-white/18 text-white p-4 sm:p-5 shadow-[0_28px_64px_-20px_rgba(15,23,42,0.62),inset_0_1px_0_rgba(255,255,255,0.16)] flex flex-col gap-3.5"
        >
          <div
            onPointerDown={handleAlertDragStart}
            title="Drag to move anywhere on screen"
            className="flex items-start justify-between gap-2.5 cursor-grab active:cursor-grabbing select-none touch-none"
          >
            <div className="flex items-start gap-2">
              <div className="flex flex-col items-center gap-0.5 pt-0.5 shrink-0">
                <GripHorizontal className="w-3.5 h-3.5 text-white/45" aria-hidden="true" />
                <ShieldAlert className="w-4 h-4 text-amber-400" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white leading-snug">
                  Alerts &amp; Buy-Safe Checks
                </h3>
                <p className="text-[11px] text-white/65 mt-0.5">
                  {usingFallbackAlerts
                    ? 'Standard checks · drag to move'
                    : `${displayAlerts.length} flagged · drag to move`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowAlerts(false)}
              aria-label="Hide alerts pane"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-[11px] font-semibold text-white cursor-pointer shrink-0"
            >
              <span>Hide</span>
              <X className="w-3 h-3" aria-hidden="true" />
            </button>
          </div>

          {currentAlert && (
            <div className="flex flex-col gap-3">
              <div className="rounded-2xl bg-slate-950/55 border border-white/14 p-3.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${getAlertTone(currentAlert.category).dot}`}
                      aria-hidden="true"
                    />
                    <span
                      className={`text-[11px] font-bold ${getAlertTone(currentAlert.category).badge}`}
                    >
                      {currentAlert.category}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono font-semibold tabular-nums text-amber-300">
                    {currentAlert.window}
                  </span>
                </div>

                <h4 className="text-xs font-bold text-white leading-snug">{currentAlert.title}</h4>
                <p className="text-[11.5px] text-white/82 leading-relaxed">{currentAlert.detail}</p>

                {currentAlert.link && (
                  <a
                    href={currentAlert.link.href}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-300 hover:text-teal-100 underline underline-offset-2 pt-0.5"
                  >
                    {currentAlert.link.official ? (
                      <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
                    ) : (
                      <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">{currentAlert.link.label}</span>
                  </a>
                )}
              </div>

              {displayAlerts.length > 1 && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {displayAlerts.map((al, idx) => (
                      <button
                        key={`${al.title}-${idx}`}
                        type="button"
                        aria-label={`View alert ${idx + 1}: ${al.title}`}
                        onClick={() => setAlertIndex(idx)}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          idx === safeAlertIdx
                            ? 'w-5 bg-amber-300'
                            : 'w-1.5 bg-white/30 hover:bg-white/55'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label="Previous alert"
                      onClick={() =>
                        setAlertIndex(
                          (prev) => (prev - 1 + displayAlerts.length) % displayAlerts.length,
                        )
                      }
                      className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next alert"
                      onClick={() =>
                        setAlertIndex((prev) => (prev + 1) % displayAlerts.length)
                      }
                      className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      )}

      {/* Top Glass Verdict Panel (mirrors Trips & Commute tabbed glass card) */}
      {parsed.verdict && (
        <section className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="inline-flex items-center gap-2">
              <span className="w-8 h-8 rounded-xl bg-slate-900/6 border border-slate-200/80 flex items-center justify-center text-teal-800 shrink-0">
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              </span>
              <div>
                <div className="text-sm font-bold text-slate-900">
                  Channel Verdict &amp; Weightage
                </div>
                <div className="text-[11px] font-semibold text-teal-800">
                  Recommended: {parsed.verdict.bestChannel}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
              {parsed.verdict.onlineRating && (
                <span className="inline-flex items-center gap-1 text-teal-950">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400 shrink-0" aria-hidden="true" />
                  <span>Online {parsed.verdict.onlineRating}</span>
                </span>
              )}
              {parsed.verdict.offlineRating && (
                <span className="inline-flex items-center gap-1 text-amber-950">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400 shrink-0" aria-hidden="true" />
                  <span>Store {parsed.verdict.offlineRating}</span>
                </span>
              )}
            </div>
          </div>

          {/* Translucent Online vs Offline Split Bar */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 text-xs font-bold tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-teal-900">
                <ShoppingBag className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                <span>Online · {parsed.verdict.onlineWeight}%</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-amber-900">
                <span>Offline Store · {parsed.verdict.offlineWeight}%</span>
                <Store className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
              </span>
            </div>

            <div className="h-3 w-full rounded-full bg-white/65 border border-white/85 overflow-hidden flex shadow-inner">
              <div
                style={{ width: `${parsed.verdict.onlineWeight}%` }}
                className="h-full bg-gradient-to-r from-teal-600 to-sky-500 transition-all duration-500"
                title={`Online: ${parsed.verdict.onlineWeight}%`}
              />
              <div
                style={{ width: `${parsed.verdict.offlineWeight}%` }}
                className="h-full bg-gradient-to-r from-amber-500 to-orange-500 transition-all duration-500"
                title={`Offline Store: ${parsed.verdict.offlineWeight}%`}
              />
            </div>
          </div>

          {parsed.verdict.why && (
            <p className="text-xs sm:text-[13px] font-medium text-slate-800 leading-relaxed px-0.5">
              {parsed.verdict.why}
            </p>
          )}

          {/* Budget Reality Check + Stretch / Save tiles (matches Trips Outbound/Return pair) */}
          {(parsed.verdict.budgetVerdict || parsed.verdict.stretchTip || parsed.verdict.saveTip) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {parsed.verdict.budgetVerdict && (
                <div
                  className={`rounded-2xl border p-4 flex flex-col gap-1.5 ${
                    isStretchVerdict
                      ? 'bg-gradient-to-br from-amber-50/92 via-orange-50/72 to-white/88 border-amber-200/85 text-amber-950'
                      : 'bg-gradient-to-br from-emerald-50/88 via-teal-50/65 to-white/88 border-emerald-200/80 text-emerald-950'
                  }`}
                >
                  <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider">
                    <Tag className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Budget Reality Check</span>
                  </div>
                  <p className="text-xs font-semibold leading-relaxed">
                    {parsed.verdict.budgetVerdict}
                  </p>
                </div>
              )}

              {(parsed.verdict.stretchTip || parsed.verdict.saveTip) && (
                <div className="rounded-2xl bg-white/65 border border-white/90 shadow-[0_0_0_1px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,0.95)] p-4 flex flex-col gap-2">
                  {parsed.verdict.stretchTip && (
                    <div className="flex items-start gap-1.5 text-xs text-slate-800 leading-relaxed">
                      <TrendingUp className="w-3.5 h-3.5 text-indigo-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <strong className="text-slate-950">Worth stretching?</strong>{' '}
                        {parsed.verdict.stretchTip}
                      </span>
                    </div>
                  )}
                  {parsed.verdict.saveTip && (
                    <div className="flex items-start gap-1.5 text-xs text-slate-700 leading-relaxed">
                      <BadgePercent className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <strong className="text-slate-900">Save option:</strong>{' '}
                        {parsed.verdict.saveTip}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Channel Picks — Tabbed Online / Offline with Moving Strip (synced with Trips & Commute) */}
      {(parsed.online.length > 0 || parsed.offline.length > 0) && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div
              role="tablist"
              aria-label="Online and Offline Store choices"
              className="inline-flex items-center gap-1 p-1 rounded-2xl glass-subpanel"
            >
              <button
                role="tab"
                type="button"
                aria-selected={activeTab === 'online'}
                onClick={() => setActiveTab('online')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all whitespace-nowrap ${
                  activeTab === 'online'
                    ? 'bg-slate-900 text-white shadow-[0_8px_18px_-8px_rgba(15,23,42,0.55)]'
                    : 'text-slate-700 hover:text-slate-950 hover:bg-white/75'
                }`}
              >
                <ShoppingBag className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Online ({parsed.online.length})</span>
              </button>
              <button
                role="tab"
                type="button"
                aria-selected={activeTab === 'offline'}
                onClick={() => setActiveTab('offline')}
                className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all whitespace-nowrap ${
                  activeTab === 'offline'
                    ? 'bg-slate-900 text-white shadow-[0_8px_18px_-8px_rgba(15,23,42,0.55)]'
                    : 'text-slate-700 hover:text-slate-950 hover:bg-white/75'
                }`}
              >
                <Store className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Offline Stores ({parsed.offline.length})</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {viewMode === 'strip' && (
                <button
                  type="button"
                  onClick={() => setStripPlaying((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-subpanel hover:bg-white/90 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                >
                  {stripPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Browse</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Auto-scroll</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewMode((prev) => (prev === 'strip' ? 'grid' : 'strip'))}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-subpanel hover:bg-white/90 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{viewMode === 'strip' ? 'Grid view' : 'Strip view'}</span>
              </button>
            </div>
          </div>

          {activeTab === 'online' ? (
            parsed.online.length > 0 ? (
              viewMode === 'strip' ? (
                <MovingCardStrip
                  playing={stripPlaying}
                  direction="left"
                  itemCount={parsed.online.length}
                  ariaLabel="Online picks"
                  renderItems={(duplicate) =>
                    parsed.online.map((pick, idx) => renderOnlineCard(pick, idx, duplicate))
                  }
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {parsed.online.map((pick, idx) => renderOnlineCard(pick, idx, false))}
                </div>
              )
            ) : (
              <div className="glass-panel rounded-2xl p-6 text-center text-xs text-slate-600">
                No online picks were returned in this response. Switch to Offline Stores to view local shops.
              </div>
            )
          ) : parsed.offline.length > 0 ? (
            viewMode === 'strip' ? (
              <MovingCardStrip
                playing={stripPlaying}
                direction="right"
                itemCount={parsed.offline.length}
                ariaLabel="Offline store picks"
                renderItems={(duplicate) =>
                  parsed.offline.map((shop, idx) => renderOfflineCard(shop, idx, duplicate))
                }
              />
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {parsed.offline.map((shop, idx) => renderOfflineCard(shop, idx, false))}
              </div>
            )
          ) : (
            <div className="glass-panel rounded-2xl p-6 text-center text-xs text-slate-600">
              No offline stores were returned in this response. Switch to Online to view delivery options.
            </div>
          )}
        </section>
      )}

      {/* Useful Links, Resources & Contacts (aligned cleanly with Trips & Commute) */}
      {(parsed.links.length > 0 || parsed.phones.length > 0 || parsed.blockedLinkCount > 0) && (
        <section className="glass-panel rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-teal-800" aria-hidden="true" />
              <h3 className="text-base font-bold text-slate-900">
                Resources, Links &amp; Contacts
              </h3>
            </div>
            {parsed.blockedLinkCount > 0 && (
              <span className="text-[11px] font-medium text-slate-500">
                {parsed.blockedLinkCount} untrusted link{parsed.blockedLinkCount === 1 ? '' : 's'} blocked
              </span>
            )}
          </div>

          {parsed.phones.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {parsed.phones.map((ph, idx) => (
                <div
                  key={`${ph.telHref}-${idx}`}
                  className="rounded-xl bg-white/85 border border-slate-200/80 px-3.5 py-2.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-500 truncate">
                      {ph.label}
                    </div>
                    <a
                      href={ph.telHref}
                      className="text-xs font-bold font-mono text-slate-900 hover:text-teal-800 tabular-nums"
                    >
                      {ph.raw}
                    </a>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={ph.telHref}
                      aria-label={`Call ${ph.label}`}
                      className="w-8 h-8 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-200 flex items-center justify-center text-teal-800"
                    >
                      <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                    {ph.waHref && (
                      <a
                        href={ph.waHref}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        aria-label={`WhatsApp ${ph.label}`}
                        className="w-8 h-8 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 flex items-center justify-center text-emerald-800"
                      >
                        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {parsed.links.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {parsed.links.map((lk, idx) => (
                <a
                  key={`${lk.href}-${idx}`}
                  href={lk.href}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  title={lk.official ? 'Verified official HTTPS domain' : 'Safe HTTPS link'}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/90 hover:bg-white border border-slate-200/90 text-xs font-semibold text-teal-900 hover:underline max-w-full"
                >
                  {lk.official ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate max-w-[230px]">{lk.label}</span>
                  <span className="text-[10px] text-slate-400 font-normal hidden sm:inline">
                    · {lk.hostname}
                  </span>
                </a>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
