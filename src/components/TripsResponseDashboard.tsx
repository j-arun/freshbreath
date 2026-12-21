import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudFog,
  CloudRain,
  CloudSun,
  Compass,
  ExternalLink,
  MapPin,
  MessageCircle,
  Moon,
  Mountain,
  Pause,
  Phone,
  Play,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Star,
  Sun,
  Ticket,
  Utensils,
  X,
  AlertTriangle,
} from 'lucide-react';
import { EscalationRecord } from '../types/planner';
import {
  evaluateUrlTrust,
  sanitizePhoneHref,
  sanitizeWhatsAppHref,
} from '../utils/urlTrust';

export interface TripAlertItem {
  category: string;
  window: string;
  title: string;
  detail: string;
  link?: { label: string; href: string; official: boolean };
}

export type StayTierKey = 'below' | 'within' | 'above';

export interface TripStayOption {
  tierKey: StayTierKey;
  tierLabel: string;
  name: string;
  price: string;
  priceHero: string;
  area: string;
  rating: string;
  included: string;
  excluded: string;
  extra: string;
  summary: string;
  imageUrl?: string;
  contact?: string;
  link?: { label: string; href: string; official: boolean };
}

export interface TripTimelineStop {
  day: string;
  time: string;
  location: string;
  duration: string;
  weather: string;
  todo: string;
  food: string;
  watchOut: string;
  imageUrl?: string;
  link?: { label: string; href: string; official: boolean };
}

export interface TripTourPlan {
  id: string;
  name: string;
  stops: TripTimelineStop[];
}

export interface TripExploreItem {
  title: string;
  location: string;
  category: string;
  why: string;
  cost: string;
  imageUrl?: string;
  link?: { label: string; href: string; official: boolean };
}

export interface TripContactLink {
  label: string;
  href: string;
  hostname: string;
  official: boolean;
}

export interface TripPhoneContact {
  label: string;
  raw: string;
  telHref: string;
  waHref: string | null;
}

export interface ParsedTripsBlueprint {
  isStructured: boolean;
  alerts: TripAlertItem[];
  stays: TripStayOption[];
  plans: TripTourPlan[];
  explore: TripExploreItem[];
  links: TripContactLink[];
  phones: TripPhoneContact[];
  blockedLinkCount: number;
}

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

function extractFirstPriceHero(priceText: string): string {
  const match = priceText.match(/(?:₹|Rs\.?|INR|\$|€|£)\s*[\d,]+(?:\s*[–-]\s*(?:₹|Rs\.?|INR|\$|€|£)?\s*[\d,]+)?/i);
  if (match) return match[0].replace(/\s+/g, ' ').trim();
  const numMatch = priceText.match(/\d[\d,]*/);
  if (numMatch) return numMatch[0];
  return priceText.trim().slice(0, 14) || 'Market Rate';
}

function extractUrlsAndCountBlocked(
  rawText: string,
  seen: Set<string>,
  outLinks: TripContactLink[],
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

function splitPipeFields(raw: string): string[] {
  return raw.split('|').map((s) => s.trim());
}

export function parseTripsBlueprint(
  rawText: string,
  groundingLinks?: Array<{ title: string; uri: string }>,
): ParsedTripsBlueprint {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  const result: ParsedTripsBlueprint = {
    isStructured: false,
    alerts: [],
    stays: [],
    plans: [],
    explore: [],
    links: [],
    phones: [],
    blockedLinkCount: 0,
  };

  const seenUrls = new Set<string>();
  const seenPhones = new Set<string>();

  const pushSafeLink = (label: string, rawUrl: string | undefined) => {
    if (!rawUrl || /^(blank|none|n\/a|omit|-)$/i.test(rawUrl.trim())) return;
    const match = rawUrl.match(/https?:\/\/[^\s<>"')\]]+/);
    const candidate = match ? match[0] : rawUrl.trim();
    if (!candidate.startsWith('http')) return;
    const check = evaluateUrlTrust(candidate);
    if (!check.trusted || !check.href) {
      result.blockedLinkCount += 1;
      return;
    }
    if (!seenUrls.has(check.href)) {
      seenUrls.add(check.href);
      result.links.push({
        label: label.trim() || check.hostname || 'Official Link',
        href: check.href,
        hostname: check.hostname || 'link',
        official: check.level === 'official',
      });
    }
  };

  const pushSafePhone = (label: string, rawPhone: string | undefined) => {
    if (!rawPhone || /^(blank|none|n\/a|omit|-)$/i.test(rawPhone.trim())) return;
    const telHref = sanitizePhoneHref(rawPhone);
    if (!telHref || seenPhones.has(telHref)) return;
    seenPhones.add(telHref);
    result.phones.push({
      label: label.trim() || 'Public Contact',
      raw: rawPhone.trim(),
      telHref,
      waHref: sanitizeWhatsAppHref(rawPhone),
    });
  };

  const hasTripsMarkers = /^===\s*(?:ALERTS|STAY:|PLAN:|EXPLORE|CONTACTS\s*&\s*LINKS)/im.test(
    text,
  );

  if (hasTripsMarkers) {
    result.isStructured = true;
    const blocks = text.split(
      /(?=^===\s*(?:ALERTS|STAY:|PLAN:|EXPLORE|CONTACTS\s*&\s*LINKS))/im,
    );

    for (const block of blocks) {
      const lines = block.trim().split('\n');
      const header = lines[0]?.trim() || '';
      const body = lines.slice(1);

      if (/^===\s*ALERTS/i.test(header)) {
        for (const raw of body) {
          const line = raw.trim().replace(/^[-*•]\s+/, '');
          const m = line.match(/^ALERT:\s*(.+)$/i);
          if (!m) continue;
          const parts = splitPipeFields(m[1]);
          const category = parts[0] || 'Watch Out';
          const window = parts[1] || 'Trip Dates';
          const title = parts[2] || 'Advisory to verify locally';
          const detail = parts[3] || '';
          const actionPart = parts[4] || '';
          const urlMatch = actionPart.match(/https?:\/\/[^\s<>"')\]]+/);
          const safe = urlMatch ? validateSafeUrl(urlMatch[0]) : null;
          if (urlMatch && !safe) result.blockedLinkCount += 1;
          if (safe) pushSafeLink(title, safe.href);

          result.alerts.push({
            category,
            window,
            title,
            detail:
              detail ||
              actionPart.replace(/https?:\/\/[^\s<>"')\]]+/g, '').trim() ||
              'Verify locally before departing.',
            link: safe
              ? { label: safe.hostname, href: safe.href, official: safe.official }
              : undefined,
          });
        }
      } else if (/^===\s*STAY:\s*(.+?)\s*===?$/i.test(header)) {
        const tierRaw = header.match(/^===\s*STAY:\s*(.+?)\s*===?$/i)?.[1]?.trim() || '';
        const lowerTier = tierRaw.toLowerCase();
        const tierKey: StayTierKey = lowerTier.includes('below')
          ? 'below'
          : lowerTier.includes('above')
            ? 'above'
            : 'within';
        const tierLabel =
          tierKey === 'below'
            ? 'Below Budget'
            : tierKey === 'above'
              ? 'Slightly Above'
              : 'Within Budget';

        const kv: Record<string, string> = {};
        for (const raw of body) {
          const line = raw.trim().replace(/^[-*•]\s+/, '');
          const m = line.match(/^\*{0,2}([A-Za-z ]+)\*{0,2}:\s*(.+)$/);
          if (m) kv[m[1].trim().toUpperCase()] = m[2].replace(/\*\*/g, '').trim();
        }
        const safeImg = validateSafeUrl(kv.IMAGE);
        const rawLinkMatch = kv.LINK?.match(/https?:\/\/[^\s<>"')\]]+/);
        const safeLink = rawLinkMatch ? validateSafeUrl(rawLinkMatch[0]) : null;
        if (rawLinkMatch && !safeLink) result.blockedLinkCount += 1;
        if (safeLink) pushSafeLink(kv.NAME || tierLabel, safeLink.href);
        if (kv.CONTACT) pushSafePhone(kv.NAME || `${tierLabel} Stay`, kv.CONTACT);

        const price = kv.PRICE || 'Check live rate';
        result.stays.push({
          tierKey,
          tierLabel,
          name: kv.NAME || `${tierLabel} Option`,
          price,
          priceHero: extractFirstPriceHero(price),
          area: kv.AREA || '',
          rating: kv.RATING || '',
          included: kv.INCLUDED || '',
          excluded: kv.EXCLUDED || '',
          extra: kv.EXTRA || '',
          summary:
            kv.SUMMARY ||
            (tierKey === 'above'
              ? kv.EXTRA
              : kv.INCLUDED || kv.EXCLUDED || 'Balanced stay option.'),
          imageUrl: safeImg?.href,
          contact: kv.CONTACT && !/^(omit|none|n\/a)$/i.test(kv.CONTACT) ? kv.CONTACT : undefined,
          link: safeLink
            ? { label: safeLink.hostname, href: safeLink.href, official: safeLink.official }
            : undefined,
        });
      } else if (/^===\s*PLAN:\s*(.+?)\s*===?$/i.test(header)) {
        const name = header.match(/^===\s*PLAN:\s*(.+?)\s*===?$/i)?.[1]?.trim() || 'Tour Plan';
        const stops: TripTimelineStop[] = [];
        for (const raw of body) {
          const line = raw.trim().replace(/^[-*•]\s+/, '');
          const m = line.match(/^STOP:\s*(.+)$/i);
          if (!m) continue;
          const p = splitPipeFields(m[1]);
          const safeImg = validateSafeUrl(p[8]);
          const rawLinkMatch = p[9]?.match(/https?:\/\/[^\s<>"')\]]+/);
          const safeLink = rawLinkMatch ? validateSafeUrl(rawLinkMatch[0]) : null;
          if (rawLinkMatch && !safeLink) result.blockedLinkCount += 1;
          if (safeLink) pushSafeLink(p[2] || name, safeLink.href);

          stops.push({
            day: p[0] || 'Day 1',
            time: p[1] || '',
            location: p[2] || 'Stop',
            duration: p[3] || '',
            weather: p[4] || '',
            todo: p[5] || '',
            food: p[6] || '',
            watchOut: p[7] || '',
            imageUrl: safeImg?.href,
            link: safeLink
              ? { label: safeLink.hostname, href: safeLink.href, official: safeLink.official }
              : undefined,
          });
        }
        if (stops.length > 0) {
          result.plans.push({
            id: `plan-${result.plans.length}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
            name,
            stops,
          });
        }
      } else if (/^===\s*EXPLORE/i.test(header)) {
        for (const raw of body) {
          if (result.explore.length >= 5) break;
          const line = raw.trim().replace(/^[-*•]\s+/, '');
          const m = line.match(/^ITEM:\s*(.+)$/i);
          if (!m) continue;
          const p = splitPipeFields(m[1]);
          const safeImg = validateSafeUrl(p[5]);
          const rawLinkMatch = p[6]?.match(/https?:\/\/[^\s<>"')\]]+/);
          const safeLink = rawLinkMatch ? validateSafeUrl(rawLinkMatch[0]) : null;
          if (rawLinkMatch && !safeLink) result.blockedLinkCount += 1;
          if (safeLink) pushSafeLink(p[0] || 'Explore', safeLink.href);

          result.explore.push({
            title: p[0] || 'Must-See Highlight',
            location: p[1] || '',
            category: p[2] || 'Explore',
            why: p[3] || '',
            cost: p[4] || '',
            imageUrl: safeImg?.href,
            link: safeLink
              ? { label: safeLink.hostname, href: safeLink.href, official: safeLink.official }
              : undefined,
          });
        }
      } else if (/^===\s*CONTACTS\s*&\s*LINKS/i.test(header)) {
        for (const raw of body) {
          const line = raw.trim().replace(/^[-*•]\s+/, '');
          const linkMatch = line.match(/^LINK:\s*(.+)$/i);
          if (linkMatch) {
            const parts = splitPipeFields(linkMatch[1]);
            const label = parts[0] || 'Official Link';
            const urlPart = parts[1] || parts[0];
            pushSafeLink(label, urlPart);
            continue;
          }
          const phoneMatch = line.match(/^PHONE:\s*(.+)$/i);
          if (phoneMatch) {
            const parts = splitPipeFields(phoneMatch[1]);
            pushSafePhone(parts[0] || 'Helpline', parts[1] || parts[0]);
            continue;
          }
          result.blockedLinkCount += extractUrlsAndCountBlocked(line, seenUrls, result.links);
        }
      }
    }
  }

  // Always collect safe grounding links as well
  if (groundingLinks && groundingLinks.length > 0) {
    for (const gl of groundingLinks) {
      pushSafeLink(gl.title || 'Verified Source', gl.uri);
    }
  }

  // Fallback for unstructured responses: still sweep safe URLs and phone numbers
  if (!result.isStructured) {
    result.blockedLinkCount += extractUrlsAndCountBlocked(text, seenUrls, result.links);
    const phoneRegex = /(?:\+?\d[\d\s\-()]{7,16}\d)/g;
    for (const m of text.matchAll(phoneRegex)) {
      pushSafePhone('Public Number', m[0]);
    }
  }

  // Ensure stays appear in exact tier order: Below -> Within -> Slightly Above
  const order: Record<StayTierKey, number> = { below: 0, within: 1, above: 2 };
  result.stays.sort((a, b) => order[a.tierKey] - order[b.tierKey]);

  return result;
}

function getWeatherVisual(weather: string): {
  icon: React.ReactNode;
  tint: string;
  labelTone: string;
} {
  const lower = weather.toLowerCase();
  if (lower.includes('rain') || lower.includes('shower') || lower.includes('storm') || lower.includes('drizzle')) {
    return {
      icon: <CloudRain className="w-4 h-4 text-sky-200 shrink-0" aria-hidden="true" />,
      tint: 'from-sky-900/85 via-slate-900/88 to-indigo-950/92 border-sky-300/30',
      labelTone: 'text-sky-200',
    };
  }
  if (lower.includes('snow') || lower.includes('freez') || lower.includes('cold') || lower.includes('chill')) {
    return {
      icon: <Snowflake className="w-4 h-4 text-cyan-200 shrink-0" aria-hidden="true" />,
      tint: 'from-cyan-950/85 via-slate-900/88 to-blue-950/92 border-cyan-300/30',
      labelTone: 'text-cyan-200',
    };
  }
  if (lower.includes('mist') || lower.includes('fog') || lower.includes('haze')) {
    return {
      icon: <CloudFog className="w-4 h-4 text-slate-200 shrink-0" aria-hidden="true" />,
      tint: 'from-slate-800/88 via-slate-900/90 to-zinc-900/92 border-slate-300/25',
      labelTone: 'text-slate-200',
    };
  }
  if (lower.includes('night') || lower.includes('evening') || lower.includes('resort') || lower.includes('overnight')) {
    return {
      icon: <Moon className="w-4 h-4 text-indigo-200 shrink-0" aria-hidden="true" />,
      tint: 'from-indigo-950/90 via-slate-900/90 to-slate-950/94 border-indigo-300/28',
      labelTone: 'text-indigo-200',
    };
  }
  if (lower.includes('sun') || lower.includes('clear') || lower.includes('warm') || lower.includes('bright')) {
    return {
      icon: <Sun className="w-4 h-4 text-amber-200 shrink-0" aria-hidden="true" />,
      tint: 'from-amber-900/72 via-slate-900/88 to-orange-950/85 border-amber-300/30',
      labelTone: 'text-amber-200',
    };
  }
  if (lower.includes('cloud')) {
    return {
      icon: <Cloud className="w-4 h-4 text-slate-200 shrink-0" aria-hidden="true" />,
      tint: 'from-slate-800/85 via-slate-900/88 to-slate-950/92 border-white/20',
      labelTone: 'text-slate-200',
    };
  }
  return {
    icon: <CloudSun className="w-4 h-4 text-teal-200 shrink-0" aria-hidden="true" />,
    tint: 'from-teal-950/82 via-slate-900/88 to-slate-950/92 border-teal-300/28',
    labelTone: 'text-teal-200',
  };
}

function getAlertTone(category: string): { dot: string; badge: string } {
  const lower = category.toLowerCase();
  if (lower.includes('pass') || lower.includes('permit') || lower.includes('prereq')) {
    return { dot: 'bg-amber-400', badge: 'text-amber-200' };
  }
  if (lower.includes('safety') || lower.includes('unrest') || lower.includes('protest') || lower.includes('closure') || lower.includes('danger')) {
    return { dot: 'bg-rose-400', badge: 'text-rose-200' };
  }
  return { dot: 'bg-sky-400', badge: 'text-sky-200' };
}

function getStayTierStyle(tier: StayTierKey): {
  glow: string;
  pill: string;
  starActive: string;
  icon: string;
} {
  if (tier === 'below') {
    return {
      glow: 'radial-gradient(circle, rgba(245,158,11,0.34) 0%, rgba(245,158,11,0.08) 46%, transparent 72%)',
      pill: 'bg-amber-500/20 text-amber-200 border-amber-300/35',
      starActive: 'bg-amber-400/25 border-amber-300/50 text-amber-200',
      icon: '× Budget',
    };
  }
  if (tier === 'above') {
    return {
      glow: 'radial-gradient(circle, rgba(244,114,182,0.34) 0%, rgba(168,85,247,0.12) 48%, transparent 72%)',
      pill: 'bg-rose-500/20 text-rose-200 border-rose-300/35',
      starActive: 'bg-rose-400/25 border-rose-300/50 text-rose-200',
      icon: '▲ Upgraded',
    };
  }
  return {
    glow: 'radial-gradient(circle, rgba(45,212,191,0.34) 0%, rgba(20,184,166,0.1) 48%, transparent 72%)',
    pill: 'bg-teal-500/22 text-teal-200 border-teal-300/35',
    starActive: 'bg-teal-400/25 border-teal-300/50 text-teal-200',
    icon: '✓ Best Fit',
  };
}

const SafeMediaImage: React.FC<{
  src?: string;
  alt: string;
  className?: string;
  fallback: React.ReactNode;
}> = ({ src, alt, className = '', fallback }) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <>{fallback}</>;
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};

interface TripsResponseDashboardProps {
  record: EscalationRecord;
}

export const TripsResponseDashboard: React.FC<TripsResponseDashboardProps> = ({
  record,
}) => {
  const parsed = useMemo(
    () => parseTripsBlueprint(record.responseText, record.groundingLinks),
    [record.responseText, record.groundingLinks],
  );

  // Alerts default to OPEN/VISIBLE as requested ("Defaultly it should show. I can hide it").
  const [showAlerts, setShowAlerts] = useState(true);
  const [alertIndex, setAlertIndex] = useState(0);

  const [starredStays, setStarredStays] = useState<Record<string, boolean>>({});
  const [selectedStay, setSelectedStay] = useState<TripStayOption | null>(null);

  const [activePlanIndex, setActivePlanIndex] = useState(0);
  const [planMotionPlaying, setPlanMotionPlaying] = useState(true);
  const scrollStripRef = useRef<HTMLDivElement>(null);

  const activePlan = parsed.plans[activePlanIndex] || parsed.plans[0];
  const safeAlertIdx = parsed.alerts.length > 0 ? alertIndex % parsed.alerts.length : 0;
  const currentAlert = parsed.alerts[safeAlertIdx];

  const toggleStar = (key: string) => {
    setStarredStays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const scrollStops = (dir: 'left' | 'right') => {
    const el = scrollStripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir === 'left' ? -320 : 320, behavior: 'smooth' });
  };

  const exploreGradients = [
    'from-teal-700 via-emerald-800 to-slate-900',
    'from-indigo-700 via-sky-800 to-slate-900',
    'from-amber-600 via-orange-800 to-slate-900',
    'from-rose-700 via-purple-800 to-slate-900',
    'from-cyan-700 via-teal-800 to-slate-900',
  ];

  const renderStopCard = (stop: TripTimelineStop, key: string, duplicate = false) => {
    const weather = getWeatherVisual(stop.weather);
    return (
      <div
        key={key}
        aria-hidden={duplicate || undefined}
        className={`w-[285px] sm:w-[305px] shrink-0 rounded-2xl bg-gradient-to-br ${weather.tint} border text-white overflow-hidden shadow-[0_18px_36px_-18px_rgba(15,23,42,0.5)] flex flex-col`}
      >
        {/* Optional scenic header image or weather atmosphere */}
        {stop.imageUrl && (
          <div className="relative h-24 w-full overflow-hidden">
            <SafeMediaImage
              src={stop.imageUrl}
              alt={stop.location}
              className="w-full h-full object-cover"
              fallback={null}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent" />
          </div>
        )}

        <div className="p-4 flex flex-col gap-2.5 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[11px] font-mono tabular-nums text-white/75">
                {stop.day}
                {stop.time ? ` · ${stop.time}` : ''}
              </div>
              <h4 className="text-sm font-bold text-white leading-snug mt-0.5 truncate">
                {stop.location}
              </h4>
            </div>
            <div className="flex items-center gap-1.5 shrink-0 pt-0.5" title={stop.weather}>
              {weather.icon}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/80">
            {stop.duration && (
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3 h-3 text-white/65" aria-hidden="true" />
                <span>{stop.duration}</span>
              </span>
            )}
            {stop.weather && (
              <span className={`font-medium ${weather.labelTone}`}>{stop.weather}</span>
            )}
          </div>

          {stop.todo && (
            <p className="text-xs text-white/92 leading-relaxed line-clamp-2">{stop.todo}</p>
          )}

          <div className="mt-auto pt-2 border-t border-white/12 flex flex-col gap-1 text-[11px] text-white/78">
            {stop.food && (
              <div className="flex items-start gap-1.5">
                <Utensils className="w-3 h-3 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="line-clamp-1">{stop.food}</span>
              </div>
            )}
            {stop.watchOut && (
              <div className="flex items-start gap-1.5">
                <AlertTriangle className="w-3 h-3 text-rose-300 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="line-clamp-2">{stop.watchOut}</span>
              </div>
            )}
          </div>

          {stop.link && !duplicate && (
            <a
              href={stop.link.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-200 hover:text-white pt-1"
            >
              {stop.link.official ? (
                <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
              ) : (
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{stop.link.label}</span>
            </a>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      {/* Top Action Row: Show / Hide Alerts Toggle (non-movable, defaults to SHOWN) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-medium text-slate-600">
          {parsed.alerts.length > 0
            ? `${parsed.alerts.length} travel alert${parsed.alerts.length === 1 ? '' : 's'} & prerequisite check${parsed.alerts.length === 1 ? '' : 's'}`
            : 'Check alerts & permits before departing'}
        </div>
        <button
          type="button"
          aria-expanded={showAlerts}
          onClick={() => setShowAlerts((prev) => !prev)}
          className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
            showAlerts
              ? 'bg-slate-900 text-white border-slate-800 hover:bg-slate-800'
              : 'bg-amber-500/18 text-amber-950 border-amber-400/55 hover:bg-amber-500/28'
          }`}
        >
          <ShieldAlert className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-hidden="true" />
          <span>
            {showAlerts ? 'Hide Alerts' : `Show Alerts${parsed.alerts.length > 0 ? ` (${parsed.alerts.length})` : ''}`}
          </span>
        </button>
      </div>

      {/* Dedicated Alerts, Precautions & Prerequisites Overlay Panel (styled after Screenshot 1) */}
      {showAlerts && (
        <div className="rounded-3xl bg-slate-900/86 backdrop-blur-2xl border border-white/15 text-white p-5 sm:p-6 shadow-[0_26px_60px_-20px_rgba(15,23,42,0.55),inset_0_1px_0_rgba(255,255,255,0.16)] flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="text-base font-bold text-white tracking-tight">
                  Alerts, Precautions &amp; Prerequisites
                </h3>
                <p className="text-xs text-white/65 mt-0.5">
                  {parsed.alerts.length > 0
                    ? `${parsed.alerts.length} item${parsed.alerts.length === 1 ? '' : 's'} flagged · verify locally before departure`
                    : 'No structured alert items returned — verify weather, local conditions, and required passes before travel'}
                </p>
              </div>
            </div>
            <button
              type="button"
              aria-label="Hide alerts panel"
              onClick={() => setShowAlerts(false)}
              className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white/85 hover:text-white cursor-pointer shrink-0 transition-colors"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          {currentAlert && (
            <div className="flex flex-col gap-3">
              <div className="rounded-2xl bg-slate-950/52 border border-white/14 p-4 sm:p-5 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${getAlertTone(currentAlert.category).dot}`}
                      aria-hidden="true"
                    />
                    <span
                      className={`text-xs font-bold tracking-wide ${getAlertTone(currentAlert.category).badge}`}
                    >
                      {currentAlert.category}
                    </span>
                  </div>
                  <span className="text-xs font-mono font-semibold tabular-nums text-amber-300">
                    {currentAlert.window}
                  </span>
                </div>

                <h4 className="text-sm font-bold text-white">{currentAlert.title}</h4>
                <p className="text-xs text-white/82 leading-relaxed">{currentAlert.detail}</p>

                {currentAlert.link && (
                  <div className="pt-1">
                    <a
                      href={currentAlert.link.href}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-300 hover:text-teal-100 underline underline-offset-2"
                    >
                      {currentAlert.link.official ? (
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
                      ) : (
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{currentAlert.link.label}</span>
                    </a>
                  </div>
                )}
              </div>

              {parsed.alerts.length > 1 && (
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-1.5">
                    {parsed.alerts.map((al, idx) => (
                      <button
                        key={`${al.title}-${idx}`}
                        type="button"
                        aria-label={`View alert ${idx + 1}: ${al.title}`}
                        onClick={() => setAlertIndex(idx)}
                        className={`h-1.5 rounded-full transition-all cursor-pointer ${
                          idx === safeAlertIdx
                            ? 'w-6 bg-amber-300'
                            : 'w-1.5 bg-white/30 hover:bg-white/55'
                        }`}
                      />
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Previous alert"
                      onClick={() =>
                        setAlertIndex(
                          (prev) => (prev - 1 + parsed.alerts.length) % parsed.alerts.length,
                        )
                      }
                      className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next alert"
                      onClick={() =>
                        setAlertIndex((prev) => (prev + 1) % parsed.alerts.length)
                      }
                      className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 flex items-center justify-center text-white cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Part 1: Resort & Stay Planning (3 budget-tiered cards styled after Screenshot 2) */}
      {parsed.stays.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">1. Stay &amp; Resort Options</h3>
            <span className="text-xs text-slate-600">
              Below budget · Within budget · Slightly above budget
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {parsed.stays.map((stay, idx) => {
              const style = getStayTierStyle(stay.tierKey);
              const stayKey = `${stay.tierKey}-${stay.name}-${idx}`;
              const isStarred = Boolean(starredStays[stayKey]);
              return (
                <div
                  key={stayKey}
                  className="rounded-3xl bg-slate-900/84 backdrop-blur-xl border border-white/16 text-white p-5 flex flex-col gap-4 shadow-[0_22px_50px_-24px_rgba(15,23,42,0.55),inset_0_1px_0_rgba(255,255,255,0.14)] relative overflow-hidden"
                >
                  {/* Top row: Title + Star + Detail chevron */}
                  <div className="flex items-start justify-between gap-3 relative z-10">
                    <h4 className="text-[15px] font-bold leading-snug text-white line-clamp-2">
                      {stay.name}
                    </h4>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-label={isStarred ? 'Remove saved stay' : 'Save stay option'}
                        aria-pressed={isStarred}
                        onClick={() => toggleStar(stayKey)}
                        className={`w-8 h-8 rounded-full border flex items-center justify-center cursor-pointer transition-colors ${
                          isStarred
                            ? style.starActive
                            : 'bg-white/8 border-white/18 text-white/75 hover:bg-white/16'
                        }`}
                      >
                        <Star
                          className="w-3.5 h-3.5"
                          fill={isStarred ? 'currentColor' : 'none'}
                          aria-hidden="true"
                        />
                      </button>
                      <button
                        type="button"
                        aria-label={`View full details for ${stay.name}`}
                        onClick={() => setSelectedStay(stay)}
                        className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/22 border border-white/18 flex items-center justify-center text-white cursor-pointer transition-colors"
                      >
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Center hero area: ambient glow or safe resort photo + bold nightly price */}
                  <div className="relative rounded-2xl h-28 flex items-center justify-center overflow-hidden">
                    <SafeMediaImage
                      src={stay.imageUrl}
                      alt={stay.name}
                      className="w-full h-full object-cover opacity-55"
                      fallback={
                        <div
                          aria-hidden="true"
                          style={{ background: style.glow }}
                          className="absolute inset-0"
                        />
                      }
                    />
                    {stay.imageUrl && (
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-950/35 to-slate-950/50"
                      />
                    )}
                    <div className="relative z-10 text-center px-3">
                      <div className="text-3xl font-bold tracking-tight text-white tabular-nums">
                        {stay.priceHero}
                      </div>
                      <div className="text-[11px] font-medium text-white/75 mt-0.5">
                        per night · {stay.tierLabel}
                      </div>
                    </div>
                  </div>

                  {/* Summary text */}
                  <p className="text-xs text-white/82 leading-relaxed line-clamp-3 min-h-[3.2rem]">
                    {stay.summary}
                  </p>

                  {/* Footer row: metadata left + tier badge right */}
                  <div className="mt-auto pt-2.5 border-t border-white/12 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-white/65 truncate">
                      {[stay.area, stay.rating].filter(Boolean).join(' · ') || 'Tap > for details'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSelectedStay(stay)}
                      className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-semibold border cursor-pointer ${style.pill}`}
                    >
                      {stay.tierLabel}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Part 2: Tour Navigation (2 plans, moving left-to-right timeline cards) */}
      {parsed.plans.length > 0 && activePlan && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">2. Tour Navigation</h3>
              <p className="text-xs text-slate-600">
                Top picks from departure to return home · hover any stop to pause
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {parsed.plans.length > 1 && (
                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/65 border border-white/80">
                  {parsed.plans.map((pl, idx) => (
                    <button
                      key={pl.id}
                      type="button"
                      aria-pressed={activePlanIndex === idx}
                      onClick={() => setActivePlanIndex(idx)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                        activePlanIndex === idx
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-700 hover:text-slate-950'
                      }`}
                    >
                      {pl.name}
                    </button>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => setPlanMotionPlaying((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white/70 hover:bg-white border border-white/85 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
              >
                {planMotionPlaying ? (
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
            </div>
          </div>

          {planMotionPlaying && activePlan.stops.length >= 3 ? (
            <div className="fb-marquee-viewport py-1">
              <div className="fb-marquee-track-left">
                {activePlan.stops.map((stop, idx) =>
                  renderStopCard(stop, `${activePlan.id}-a-${idx}`),
                )}
                {activePlan.stops.map((stop, idx) =>
                  renderStopCard(stop, `${activePlan.id}-b-${idx}`, true),
                )}
              </div>
            </div>
          ) : (
            <div className="relative">
              <div
                ref={scrollStripRef}
                className="flex gap-3.5 overflow-x-auto pb-2 snap-x snap-mandatory"
              >
                {activePlan.stops.map((stop, idx) => (
                  <div key={`${activePlan.id}-static-${idx}`} className="snap-start">
                    {renderStopCard(stop, `${activePlan.id}-card-${idx}`)}
                  </div>
                ))}
              </div>
              {activePlan.stops.length > 2 && (
                <div className="flex items-center justify-end gap-2 mt-1">
                  <button
                    type="button"
                    aria-label="Scroll tour stops left"
                    onClick={() => scrollStops('left')}
                    className="w-8 h-8 rounded-full bg-white/80 hover:bg-white border border-slate-200 flex items-center justify-center text-slate-800 cursor-pointer"
                  >
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Scroll tour stops right"
                    onClick={() => scrollStops('right')}
                    className="w-8 h-8 rounded-full bg-white/80 hover:bg-white border border-slate-200 flex items-center justify-center text-slate-800 cursor-pointer"
                  >
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Part 3: What to Explore / How to Enjoy (3-5 picture-rich cards) */}
      {parsed.explore.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">3. What to Explore</h3>
            <span className="text-xs text-slate-600">
              {parsed.explore.length} must-do pick{parsed.explore.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {parsed.explore.map((item, idx) => (
              <article
                key={`${item.title}-${idx}`}
                className="rounded-2xl overflow-hidden bg-slate-900/84 border border-white/15 text-white flex flex-col shadow-[0_18px_36px_-18px_rgba(15,23,42,0.45)]"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden">
                  <SafeMediaImage
                    src={item.imageUrl}
                    alt={item.title}
                    className="w-full h-full object-cover"
                    fallback={
                      <div
                        className={`w-full h-full bg-gradient-to-br ${exploreGradients[idx % exploreGradients.length]} flex flex-col items-center justify-center gap-2 p-4 text-center`}
                      >
                        <Mountain className="w-9 h-9 text-white/75" aria-hidden="true" />
                        <span className="text-xs font-medium text-white/80">
                          {item.category || 'Experience'}
                        </span>
                      </div>
                    }
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-slate-950/88 via-slate-950/20 to-transparent"
                  />
                  <div className="absolute bottom-3 left-3.5 right-3.5">
                    <div className="text-[11px] font-medium text-white/78">
                      {[item.location, item.category].filter(Boolean).join(' · ')}
                    </div>
                    <h4 className="text-sm font-bold text-white leading-snug mt-0.5">
                      {item.title}
                    </h4>
                  </div>
                </div>

                <div className="p-4 flex flex-col gap-2.5 flex-1">
                  {item.why && (
                    <p className="text-xs text-white/85 leading-relaxed">{item.why}</p>
                  )}
                  <div className="mt-auto pt-2 border-t border-white/12 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-white/65 inline-flex items-center gap-1 truncate">
                      <Ticket className="w-3 h-3 text-amber-300 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.cost || 'Check local fee'}</span>
                    </span>
                    {item.link && (
                      <a
                        href={item.link.href}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="inline-flex items-center gap-1 font-semibold text-teal-200 hover:text-white shrink-0"
                      >
                        {item.link.official ? (
                          <ShieldCheck className="w-3 h-3 text-emerald-300" aria-hidden="true" />
                        ) : (
                          <ExternalLink className="w-3 h-3" aria-hidden="true" />
                        )}
                        <span>Open</span>
                      </a>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Part 4: Useful Links & Contacts (strictly safe HTTPS links + sanitized phones) */}
      {(parsed.links.length > 0 || parsed.phones.length > 0 || parsed.blockedLinkCount > 0) && (
        <section className="rounded-2xl bg-white/68 backdrop-blur-xl border border-white/85 p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-teal-800" aria-hidden="true" />
              <h3 className="text-base font-bold text-slate-900">4. Useful Links &amp; Contacts</h3>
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

      {/* Stay Detail Modal when user clicks ">" on any Resort/Stay card */}
      {selectedStay && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedStay.name} details`}
          className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
          onClick={() => setSelectedStay(null)}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-slate-900/94 backdrop-blur-2xl border border-white/20 text-white p-6 shadow-2xl flex flex-col gap-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-teal-300">
                  {selectedStay.tierLabel} · {selectedStay.price}
                </div>
                <h3 className="text-lg font-bold text-white mt-0.5">{selectedStay.name}</h3>
                {(selectedStay.area || selectedStay.rating) && (
                  <p className="text-xs text-white/65 mt-0.5 inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>{[selectedStay.area, selectedStay.rating].filter(Boolean).join(' · ')}</span>
                  </p>
                )}
              </div>
              <button
                type="button"
                aria-label="Close stay details"
                onClick={() => setSelectedStay(null)}
                className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {selectedStay.imageUrl && (
              <div className="rounded-2xl overflow-hidden h-44 w-full">
                <SafeMediaImage
                  src={selectedStay.imageUrl}
                  alt={selectedStay.name}
                  className="w-full h-full object-cover"
                  fallback={null}
                />
              </div>
            )}

            <p className="text-xs text-white/85 leading-relaxed">{selectedStay.summary}</p>

            <div className="grid grid-cols-1 gap-3 text-xs">
              {selectedStay.included && (
                <div className="rounded-xl bg-emerald-500/12 border border-emerald-300/25 p-3">
                  <div className="font-bold text-emerald-200 mb-1">Included</div>
                  <div className="text-white/85 leading-relaxed">{selectedStay.included}</div>
                </div>
              )}
              {selectedStay.excluded && (
                <div className="rounded-xl bg-amber-500/12 border border-amber-300/25 p-3">
                  <div className="font-bold text-amber-200 mb-1">Not Included</div>
                  <div className="text-white/85 leading-relaxed">{selectedStay.excluded}</div>
                </div>
              )}
              {selectedStay.extra && (
                <div className="rounded-xl bg-indigo-500/15 border border-indigo-300/28 p-3">
                  <div className="font-bold text-indigo-200 mb-1">Extra Highlights</div>
                  <div className="text-white/85 leading-relaxed">{selectedStay.extra}</div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/12">
              {selectedStay.contact && sanitizePhoneHref(selectedStay.contact) ? (
                <a
                  href={sanitizePhoneHref(selectedStay.contact)!}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/18 text-xs font-semibold text-white"
                >
                  <Phone className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                  <span>{selectedStay.contact}</span>
                </a>
              ) : (
                <span />
              )}
              {selectedStay.link && (
                <a
                  href={selectedStay.link.href}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white"
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open Verified Link</span>
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
