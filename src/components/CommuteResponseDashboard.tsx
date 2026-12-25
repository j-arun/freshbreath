import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bike,
  Bus,
  CalendarClock,
  Car,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  CloudFog,
  CloudRain,
  Compass,
  ExternalLink,
  Footprints,
  GitCommitHorizontal,
  Layers,
  MessageCircle,
  Moon,
  Navigation,
  Pause,
  Phone,
  Play,
  ShieldAlert,
  ShieldCheck,
  Snowflake,
  Star,
  Sun,
  Sunrise,
  Sunset,
  TrainFront,
  TrendingDown,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { EscalationRecord } from '../types/planner';
import {
  evaluateUrlTrust,
  sanitizePhoneHref,
  sanitizeWhatsAppHref,
} from '../utils/urlTrust';

export interface CommuteAlertItem {
  category: string;
  window: string;
  title: string;
  detail: string;
  link?: { label: string; href: string; official: boolean };
}

export type CommuteOptionModeKey = 'cab' | 'bus' | 'metro' | 'train' | 'auto' | 'mixed';

export type CrowdLevel = 'low' | 'moderate' | 'high' | 'unknown';

export interface CommuteBusRoute {
  busNumber: string;
  stops: string[];
  boardStop: string;
  dropStop: string;
  timings: string;
  crowdLevel: CrowdLevel;
  crowdNote: string;
}

export interface CommuteModeOption {
  modeKey: CommuteOptionModeKey;
  modeLabel: string;
  title: string;
  rating: string;
  topPick: boolean;
  topPickReason?: string;
  cost: string;
  duration: string;
  prebook: string;
  howTo: string;
  surge: string;
  busRoutes?: CommuteBusRoute[];
  contact?: {
    raw: string;
    telHref: string;
    waHref: string | null;
  };
  link?: { label: string; href: string; official: boolean };
}

export interface CommuteTimelineLeg {
  timeWindow: string;
  mode: string;
  modeKey: CommuteOptionModeKey | 'walk';
  route: string;
  cost: string;
  condition: string;
  action: string;
  watchOut: string;
  link?: { label: string; href: string; official: boolean };
}

export interface CommutePlan {
  id: string;
  name: string;
  legs: CommuteTimelineLeg[];
}

export interface CommuteContactLink {
  label: string;
  href: string;
  hostname: string;
  official: boolean;
}

export interface CommutePhoneContact {
  label: string;
  raw: string;
  telHref: string;
  waHref: string | null;
}

export interface ParsedCommuteBlueprint {
  isStructured: boolean;
  alerts: CommuteAlertItem[];
  modes: CommuteModeOption[];
  plans: CommutePlan[];
  links: CommuteContactLink[];
  phones: CommutePhoneContact[];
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

function splitPipeFields(raw: string): string[] {
  return raw.split('|').map((s) => s.trim());
}

function normalizeCommuteMode(
  raw: string,
  allowWalk = false,
): { key: CommuteOptionModeKey | 'walk'; label: string } | null {
  const lower = raw.toLowerCase().trim();
  // Explicitly exclude Flight from personal commute options
  if (lower.includes('flight') || lower.includes('air') || lower.includes('plane')) {
    return null;
  }
  if (allowWalk && (lower.includes('walk') || lower.includes('foot'))) {
    return { key: 'walk', label: 'Walk' };
  }
  if (lower.includes('metro') || lower.includes('subway') || lower.includes('underground')) {
    return { key: 'metro', label: 'Metro' };
  }
  if (lower.includes('train') || lower.includes('rail') || lower.includes('local')) {
    return { key: 'train', label: 'Train' };
  }
  if (lower.includes('bus') || lower.includes('shuttle') || lower.includes('bmtc') || lower.includes('coach')) {
    return { key: 'bus', label: 'Bus' };
  }
  if (lower.includes('auto') || lower.includes('rickshaw') || lower.includes('bike') || lower.includes('rapido') || lower.includes('scooter')) {
    return { key: 'auto', label: 'Auto / Bike' };
  }
  if (lower.includes('mix') || lower.includes('combo') || lower.includes('multi') || lower.includes('feeder')) {
    return { key: 'mixed', label: 'Mixed' };
  }
  if (lower.includes('cab') || lower.includes('taxi') || lower.includes('car') || lower.includes('ola') || lower.includes('uber') || lower.includes('ride')) {
    return { key: 'cab', label: 'Cab' };
  }
  return { key: 'cab', label: raw.trim() || 'Cab' };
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
  outLinks: CommuteContactLink[],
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

function detectCrowdLevel(raw: string): CrowdLevel {
  const lower = raw.toLowerCase();
  if (!lower.trim()) return 'unknown';
  if (
    lower.includes('high') ||
    lower.includes('heavy') ||
    lower.includes('very crowded') ||
    lower.includes('packed') ||
    lower.includes('crush') ||
    lower.includes('full') ||
    lower.includes('crowded')
  ) {
    if (lower.includes('less crowded') || lower.includes('not crowded') || lower.includes('lightly crowded')) {
      return 'low';
    }
    return 'high';
  }
  if (
    lower.includes('moderate') ||
    lower.includes('medium') ||
    lower.includes('busy') ||
    lower.includes('partial') ||
    lower.includes('standing')
  ) {
    return 'moderate';
  }
  if (
    lower.includes('low') ||
    lower.includes('light') ||
    lower.includes('less') ||
    lower.includes('quiet') ||
    lower.includes('empty') ||
    lower.includes('seat')
  ) {
    return 'low';
  }
  return 'unknown';
}

function getCrowdBadgeMeta(level: CrowdLevel): {
  label: string;
  pillClass: string;
  pinClass: string;
  noteClass: string;
} {
  if (level === 'high') {
    return {
      label: 'High Crowd · Est.',
      pillClass: 'bg-rose-100 text-rose-900 border-rose-300',
      pinClass: 'bg-rose-600 text-white border-rose-700 shadow-sm',
      noteClass: 'bg-rose-50/90 border-rose-200/90 text-rose-950',
    };
  }
  if (level === 'moderate') {
    return {
      label: 'Moderate Crowd · Est.',
      pillClass: 'bg-amber-100 text-amber-900 border-amber-300',
      pinClass: 'bg-amber-500 text-white border-amber-600 shadow-sm',
      noteClass: 'bg-amber-50/90 border-amber-200/90 text-amber-950',
    };
  }
  if (level === 'low') {
    return {
      label: 'Less Crowded · Est.',
      pillClass: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      pinClass: 'bg-emerald-600 text-white border-emerald-700 shadow-sm',
      noteClass: 'bg-emerald-50/90 border-emerald-200/90 text-emerald-950',
    };
  }
  return {
    label: 'Crowd Est.',
    pillClass: 'bg-slate-100 text-slate-800 border-slate-300',
    pinClass: 'bg-slate-800 text-white border-slate-900 shadow-sm',
    noteClass: 'bg-slate-50/90 border-slate-200/90 text-slate-800',
  };
}

function parseBusRouteLine(raw: string): CommuteBusRoute | null {
  const parts = splitPipeFields(raw);
  if (parts.length < 2) return null;
  const [busRaw, corridorRaw, boardStop = '', dropStop = '', timings = '', crowdRaw = ''] = parts;
  const busNumber = busRaw
    .replace(/^(?:bus|route|no\.?)\s*[:#-]?\s*/i, '')
    .trim();
  if (!busNumber && !corridorRaw) return null;

  const stops = corridorRaw
    .split(/\s*(?:→|->|–>|⇒|>)\s*/)
    .map((s) => s.trim())
    .filter(Boolean);

  const crowdNote = crowdRaw
    .replace(/^(?:estimated\s*crowd|crowd\s*estimate|est\.?\s*crowd|crowd)\s*[:—–-]\s*/i, '')
    .trim();

  return {
    busNumber: busNumber || 'Bus',
    stops: stops.length > 0 ? stops : [corridorRaw].filter(Boolean),
    boardStop: boardStop.replace(/^(?:board(?:\s*at)?|boarding)\s*[:—–-]\s*/i, '').trim(),
    dropStop: dropStop.replace(/^(?:drop(?:\s*at)?|alight(?:\s*at)?)\s*[:—–-]\s*/i, '').trim(),
    timings: timings.replace(/^(?:timings?|rough\s*timings?|frequency)\s*[:—–-]\s*/i, '').trim(),
    crowdLevel: detectCrowdLevel(crowdRaw),
    crowdNote: crowdNote || crowdRaw.trim(),
  };
}

function matchesStopName(stop: string, target: string): boolean {
  if (!target) return false;
  const s = stop.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const t = target.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (!s || !t) return false;
  return s === t || s.includes(t) || t.includes(s);
}

function detectLegBusBadge(leg: CommuteTimelineLeg): {
  busNumber?: string;
  crowdLevel: CrowdLevel;
} | null {
  if (leg.modeKey !== 'bus') return null;
  const combined = `${leg.route} ${leg.action} ${leg.condition} ${leg.watchOut}`;
  const busMatch = combined.match(
    /\b(?:bus|route|bmtc|ksrtc|mtc|dtcb|tsrtc|tgsrtc|pmpml)\s*(?:no\.?|#|:|-)?\s*([A-Z]{0,4}\d{1,4}(?:-[A-Z0-9]{1,3}|[A-Z]{0,2})?)\b/i,
  );
  const crowdLevel = detectCrowdLevel(`${leg.condition} ${leg.watchOut} ${leg.action}`);
  if (!busMatch && crowdLevel === 'unknown') return null;
  return {
    busNumber: busMatch?.[1]?.toUpperCase(),
    crowdLevel,
  };
}

function parseModeBlock(block: string): {
  option: CommuteModeOption | null;
  blocked: number;
  rawLink?: { label: string; href: string; hostname: string; official: boolean };
  rawPhone?: { label: string; raw: string; telHref: string; waHref: string | null };
} {
  const fields: Record<string, string> = {};
  const busRouteLines: string[] = [];
  const lines = block.split('\n');
  let lastKey = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^\(/.test(line)) continue;
    const cleaned = line.replace(/^[-*•]\s*/, '').replace(/\*\*/g, '');
    const m = cleaned.match(/^([A-Z_ ]{3,22}):\s*(.*)$/);
    if (m) {
      const key = m[1].trim().toUpperCase().replace(/\s+/g, '_');
      if (key === 'BUS_ROUTE' || key === 'BUS_ROUTES') {
        const val = m[2].trim();
        if (val) busRouteLines.push(val);
        lastKey = key;
      } else {
        fields[key] = m[2].trim();
        lastKey = key;
      }
    } else if (lastKey === 'BUS_ROUTE' || lastKey === 'BUS_ROUTES') {
      if (busRouteLines.length > 0 && line.includes('|')) {
        busRouteLines.push(line);
      } else if (busRouteLines.length > 0) {
        busRouteLines[busRouteLines.length - 1] = `${busRouteLines[busRouteLines.length - 1]} ${line}`;
      }
    } else if (lastKey && fields[lastKey]) {
      fields[lastKey] = `${fields[lastKey]} ${line}`;
    } else if (lastKey) {
      fields[lastKey] = line;
    }
  }

  const modeRaw = fields.MODE || fields.TYPE || fields.OPTION || '';
  const normalized = normalizeCommuteMode(modeRaw, false);
  if (!normalized) {
    // Flight or unsupported mode excluded
    return { option: null, blocked: 0 };
  }

  const title = fields.TITLE || fields.NAME || `${normalized.label} Option`;
  const rating = fields.RATING || fields.SCORE || '';
  const topRaw = fields.TOP_PICK || fields.RECOMMENDED || '';
  const topPick = /^yes\b/i.test(topRaw);
  const topPickReason = topPick
    ? topRaw.replace(/^yes\s*[—–\-:]\s*/i, '').trim()
    : undefined;

  const cost = fields.COST || fields.FARE || fields.OUTBOUND_COST || '';
  const duration = fields.DURATION || fields.TIME || fields.OUTBOUND_TIME || '';
  const prebook = fields.PREBOOK || fields.PRE_BOOK || fields.BOOKING || '';
  const howTo = fields.HOW_TO || fields.HOW || fields.DETAIL || fields.OUTBOUND_ROUTE || '';
  const surge = fields.SURGE || fields.SURGE_PRICING || fields.AVOID_SURGE || '';

  let blocked = 0;
  let link: { label: string; href: string; official: boolean } | undefined;
  let rawLink: { label: string; href: string; hostname: string; official: boolean } | undefined;

  if (fields.LINK || fields.URL) {
    const candidate = fields.LINK || fields.URL;
    const urlMatch = candidate.match(/https?:\/\/[^\s<>"')\]]+/);
    if (urlMatch) {
      const safe = validateSafeUrl(urlMatch[0]);
      if (safe) {
        link = { label: safe.hostname, href: safe.href, official: safe.official };
        rawLink = { label: `${normalized.label} — ${safe.hostname}`, ...safe };
      } else {
        blocked += 1;
      }
    }
  }

  let contact: CommuteModeOption['contact'];
  let rawPhone: CommutePhoneContact | undefined;
  if (fields.CONTACT || fields.PHONE || fields.HELPLINE) {
    const rawNum = (fields.CONTACT || fields.PHONE || fields.HELPLINE).trim();
    if (rawNum && !/^(none|n\/a|omit|blank|-)$/i.test(rawNum)) {
      const telHref = sanitizePhoneHref(rawNum);
      if (telHref) {
        const waHref = sanitizeWhatsAppHref(rawNum);
        contact = { raw: rawNum, telHref, waHref };
        rawPhone = { label: `${normalized.label} Helpline`, raw: rawNum, telHref, waHref };
      }
    }
  }

  // Only return if we have at least one substantive piece of info
  if (!title && !cost && !howTo) {
    return { option: null, blocked };
  }

  const busRoutes = busRouteLines
    .map(parseBusRouteLine)
    .filter((r): r is CommuteBusRoute => r !== null);

  return {
    option: {
      modeKey: normalized.key as CommuteOptionModeKey,
      modeLabel: normalized.label,
      title,
      rating,
      topPick,
      topPickReason: topPickReason || undefined,
      cost,
      duration,
      prebook,
      howTo,
      surge,
      busRoutes: busRoutes.length > 0 ? busRoutes : undefined,
      contact,
      link,
    },
    blocked,
    rawLink,
    rawPhone,
  };
}

export function parseCommuteBlueprint(
  rawText: string,
  groundingLinks?: Array<{ title: string; uri: string }>,
): ParsedCommuteBlueprint {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  const result: ParsedCommuteBlueprint = {
    isStructured: false,
    alerts: [],
    modes: [],
    plans: [],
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
      label: label.trim() || 'Helpline',
      raw: trimmed,
      telHref,
      waHref: sanitizeWhatsAppHref(trimmed),
    });
  };

  // Split sections marked by === ... ===
  const sectionRegex = /^===\s*([^=]+?)\s*===\s*$/gm;
  const matches = Array.from(text.matchAll(sectionRegex));

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const heading = matches[i][1].trim();
      const start = (matches[i].index ?? 0) + matches[i][0].length;
      const end = i + 1 < matches.length ? (matches[i + 1].index ?? text.length) : text.length;
      const body = text.slice(start, end).trim();
      const upper = heading.toUpperCase();

      if (upper.startsWith('ALERT')) {
        const lines = body.split('\n');
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || /^\(/.test(line)) continue;
          const cleaned = line.replace(/^ALERT:\s*/i, '').replace(/^[-*•]\s*/, '');
          const parts = splitPipeFields(cleaned);
          if (parts.length < 3) continue;
          const [category, windowStr, title, detail = '', maybeUrl = ''] = parts;
          const urlMatch = maybeUrl.match(/https?:\/\/[^\s<>"')\]]+/);
          const safe = urlMatch ? pushSafeLink(title || category, urlMatch[0]) : undefined;
          if (!urlMatch && /https?:\/\//i.test(maybeUrl)) {
            result.blockedLinkCount += 1;
          }
          result.alerts.push({
            category: category || 'Traffic Jam',
            window: windowStr || 'Peak Window',
            title: title || category,
            detail: detail || windowStr,
            link: safe
              ? { label: safe.hostname, href: safe.href, official: safe.official }
              : undefined,
          });
        }
        continue;
      }

      if (upper.startsWith('MODE') || upper.startsWith('TRANSIT')) {
        const chunks = body.split(/(?=^(?:[-*•]\s*)?(?:\*\*)?MODE\s*:)/im).filter((c) => c.trim());
        for (const chunk of chunks) {
          const parsedMode = parseModeBlock(chunk);
          result.blockedLinkCount += parsedMode.blocked;
          if (parsedMode.option) {
            result.modes.push(parsedMode.option);
            if (parsedMode.rawLink && !seenUrls.has(parsedMode.rawLink.href)) {
              seenUrls.add(parsedMode.rawLink.href);
              result.links.push(parsedMode.rawLink);
            }
            if (parsedMode.rawPhone && !seenPhones.has(parsedMode.rawPhone.telHref)) {
              seenPhones.add(parsedMode.rawPhone.telHref);
              result.phones.push(parsedMode.rawPhone);
            }
          }
        }
        continue;
      }

      if (upper.startsWith('PLAN')) {
        const planName = heading.replace(/^PLAN\s*[:·-]\s*/i, '').trim() || `Plan ${result.plans.length + 1}`;
        const legs: CommuteTimelineLeg[] = [];
        for (const rawLine of body.split('\n')) {
          const line = rawLine.trim();
          if (!line || /^\(/.test(line)) continue;
          if (!/^(?:LEG|STOP)\s*:/i.test(line) && !line.includes('|')) continue;
          const cleaned = line.replace(/^(?:LEG|STOP)\s*:\s*/i, '').replace(/^[-*•]\s*/, '');
          const parts = splitPipeFields(cleaned);
          if (parts.length < 3) continue;

          // Support both 8-field LEG format and 9/10-field STOP fallback
          const isStop = /^STOP\s*:/i.test(line);
          if (isStop) {
            const [dayLbl, timeStr, loc, dur, weather, todo, _food, watchOut = '', _img = '', maybeUrl = ''] = parts;
            const normMode = normalizeCommuteMode(todo || loc, true) || { key: 'cab' as const, label: 'Transit' };
            const urlMatch = maybeUrl.match(/https?:\/\/[^\s<>"')\]]+/);
            const safe = urlMatch ? pushSafeLink(loc, urlMatch[0]) : undefined;
            legs.push({
              timeWindow: [dayLbl, timeStr].filter(Boolean).join(' · '),
              mode: normMode.label,
              modeKey: normMode.key,
              route: loc,
              cost: dur || '',
              condition: weather || '',
              action: todo || '',
              watchOut,
              link: safe
                ? { label: safe.hostname, href: safe.href, official: safe.official }
                : undefined,
            });
          } else {
            const [timeWindow, modeRaw, route, cost = '', condition = '', action = '', watchOut = '', maybeUrl = ''] = parts;
            const normMode = normalizeCommuteMode(modeRaw, true) || { key: 'cab' as const, label: modeRaw || 'Transit' };
            const urlMatch = maybeUrl.match(/https?:\/\/[^\s<>"')\]]+/);
            const safe = urlMatch ? pushSafeLink(route || modeRaw, urlMatch[0]) : undefined;
            if (!urlMatch && /https?:\/\//i.test(maybeUrl)) {
              result.blockedLinkCount += 1;
            }
            legs.push({
              timeWindow: timeWindow || `Leg ${legs.length + 1}`,
              mode: normMode.label,
              modeKey: normMode.key,
              route: route || 'Commute leg',
              cost,
              condition,
              action,
              watchOut,
              link: safe
                ? { label: safe.hostname, href: safe.href, official: safe.official }
                : undefined,
            });
          }
        }
        if (legs.length > 0) {
          result.plans.push({
            id: `commute-plan-${result.plans.length}`,
            name: planName,
            legs,
          });
        }
        continue;
      }

      if (upper.startsWith('CONTACT') || upper.startsWith('LINK') || upper.startsWith('USEFUL')) {
        for (const rawLine of body.split('\n')) {
          const line = rawLine.trim();
          if (!line || /^\(/.test(line)) continue;
          const cleaned = line.replace(/^[-*•]\s*/, '');
          if (/^PHONE\s*:/i.test(cleaned)) {
            const parts = splitPipeFields(cleaned.replace(/^PHONE\s*:\s*/i, ''));
            if (parts.length >= 2) {
              pushSafePhone(parts[0], parts[1]);
            }
          } else if (/^LINK\s*:/i.test(cleaned)) {
            const parts = splitPipeFields(cleaned.replace(/^LINK\s*:\s*/i, ''));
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

  // Merge grounding links safely
  if (groundingLinks && groundingLinks.length > 0) {
    for (const gl of groundingLinks) {
      pushSafeLink(gl.title || gl.uri, gl.uri);
    }
  }

  result.isStructured =
    result.alerts.length > 0 ||
    result.modes.length > 0 ||
    result.plans.length > 0;

  return result;
}

type TimePeriod = 'morning' | 'afternoon' | 'evening' | 'night';

function detectTimePeriod(timeStr: string, conditionStr: string): TimePeriod {
  const combined = `${timeStr} ${conditionStr}`.toLowerCase();
  if (
    combined.includes('overnight') ||
    combined.includes('midnight') ||
    combined.includes('night')
  ) {
    return 'night';
  }
  const timeMatch = timeStr.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
  if (timeMatch) {
    let hour = Number(timeMatch[1]);
    const meridiem = (timeMatch[3] || '').toLowerCase();
    if (meridiem === 'pm' && hour < 12) hour += 12;
    if (meridiem === 'am' && hour === 12) hour = 0;
    if (hour >= 20 || hour < 5) return 'night';
    if (hour >= 17) return 'evening';
    if (hour >= 12) return 'afternoon';
    return 'morning';
  }
  if (combined.includes('sunset') || combined.includes('dusk') || combined.includes('evening')) {
    return 'evening';
  }
  if (combined.includes('afternoon') || combined.includes('noon')) {
    return 'afternoon';
  }
  return 'morning';
}

interface AtmosphereTheme {
  isDark: boolean;
  periodLabel: string;
  cardBg: string;
  border: string;
  glow: string;
  pattern: React.CSSProperties;
  icon: React.ReactNode;
  timeBadge: string;
  chip: string;
}

function getCommuteLegTheme(timeStr: string, conditionStr: string): AtmosphereTheme {
  const period = detectTimePeriod(timeStr, conditionStr);
  const c = conditionStr.toLowerCase();
  const isRain =
    c.includes('rain') || c.includes('drizzl') || c.includes('shower') || c.includes('storm') || c.includes('waterlog');
  const isHeavyTraffic =
    c.includes('heavy traffic') || c.includes('jam') || c.includes('gridlock') || c.includes('congest') || c.includes('bottleneck') || c.includes('slow');
  const isMist = c.includes('mist') || c.includes('fog') || c.includes('haze');
  const isCold = c.includes('cold') || c.includes('chill') || c.includes('snow');
  const isCloud = c.includes('cloud') || c.includes('overcast');

  const rainPattern: React.CSSProperties = {
    backgroundImage:
      'repeating-linear-gradient(112deg, transparent 0px, transparent 16px, rgba(255,255,255,0.22) 16px, rgba(255,255,255,0.22) 17.5px)',
    opacity: 0.42,
  };
  const starPattern: React.CSSProperties = {
    backgroundImage:
      'radial-gradient(circle at 18% 22%, rgba(255,255,255,0.85) 1px, transparent 1.8px), radial-gradient(circle at 76% 16%, rgba(255,255,255,0.75) 1.2px, transparent 2px), radial-gradient(circle at 60% 34%, rgba(224,242,254,0.65) 1px, transparent 1.8px)',
  };

  if (period === 'night') {
    return {
      isDark: true,
      periodLabel: 'Night',
      cardBg: isRain
        ? 'linear-gradient(148deg, rgba(30,58,138,0.88) 0%, rgba(15,23,42,0.92) 100%)'
        : 'linear-gradient(148deg, rgba(49,46,129,0.80) 0%, rgba(30,58,138,0.84) 48%, rgba(15,23,42,0.90) 100%)',
      border: 'border-indigo-200/35',
      glow: 'radial-gradient(circle at 86% 16%, rgba(199,210,254,0.34), transparent 52%)',
      pattern: isRain ? rainPattern : starPattern,
      icon: isRain ? (
        <CloudRain className="w-4 h-4 text-sky-200 shrink-0" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4 text-indigo-100 shrink-0" aria-hidden="true" />
      ),
      timeBadge: 'bg-white/18 text-white border-white/30',
      chip: 'bg-indigo-300/20 text-indigo-100 border-indigo-200/30',
    };
  }

  if (period === 'evening') {
    return {
      isDark: true,
      periodLabel: 'Evening',
      cardBg: isHeavyTraffic
        ? 'linear-gradient(145deg, rgba(190,18,60,0.78) 0%, rgba(124,45,18,0.78) 48%, rgba(30,41,59,0.90) 100%)'
        : isRain
          ? 'linear-gradient(145deg, rgba(100,116,139,0.84) 0%, rgba(91,33,182,0.72) 54%, rgba(30,41,59,0.86) 100%)'
          : 'linear-gradient(145deg, rgba(251,146,60,0.78) 0%, rgba(217,70,114,0.68) 48%, rgba(67,56,202,0.82) 100%)',
      border: 'border-orange-200/45',
      glow: 'radial-gradient(circle at 82% 20%, rgba(254,215,170,0.48), transparent 56%)',
      pattern: isRain ? rainPattern : {},
      icon: isRain ? (
        <CloudRain className="w-4 h-4 text-amber-100 shrink-0" aria-hidden="true" />
      ) : (
        <Sunset className="w-4 h-4 text-amber-100 shrink-0" aria-hidden="true" />
      ),
      timeBadge: 'bg-slate-950/35 text-white border-white/35',
      chip: 'bg-amber-200/22 text-amber-50 border-amber-100/35',
    };
  }

  if (isRain) {
    return {
      isDark: false,
      periodLabel: period === 'afternoon' ? 'Afternoon' : 'Morning',
      cardBg:
        'linear-gradient(148deg, rgba(219,234,254,0.88) 0%, rgba(165,243,252,0.68) 50%, rgba(147,197,253,0.78) 100%)',
      border: 'border-sky-300/75',
      glow: 'radial-gradient(circle at 86% 16%, rgba(255,255,255,0.75), transparent 54%)',
      pattern: rainPattern,
      icon: <CloudRain className="w-4 h-4 text-sky-800 shrink-0" aria-hidden="true" />,
      timeBadge: 'bg-sky-900/90 text-white border-sky-700/40',
      chip: 'bg-white/70 text-sky-950 border-sky-300/70',
    };
  }

  if (isHeavyTraffic) {
    return {
      isDark: false,
      periodLabel: period === 'afternoon' ? 'Afternoon' : 'Morning',
      cardBg:
        'linear-gradient(148deg, rgba(255,237,213,0.92) 0%, rgba(254,202,202,0.72) 52%, rgba(254,243,199,0.86) 100%)',
      border: 'border-rose-300/75',
      glow: 'radial-gradient(circle at 85% 16%, rgba(254,215,170,0.78), transparent 54%)',
      pattern: {},
      icon: <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" aria-hidden="true" />,
      timeBadge: 'bg-rose-900/90 text-white border-rose-700/40',
      chip: 'bg-white/75 text-rose-950 border-rose-300/70',
    };
  }

  if (isCold || isMist || isCloud) {
    return {
      isDark: false,
      periodLabel: period === 'afternoon' ? 'Afternoon' : 'Morning',
      cardBg:
        'linear-gradient(148deg, rgba(241,245,249,0.88) 0%, rgba(203,213,225,0.74) 56%, rgba(224,242,254,0.84) 100%)',
      border: 'border-slate-300/75',
      glow: 'radial-gradient(circle at 84% 18%, rgba(255,255,255,0.82), transparent 54%)',
      pattern: {},
      icon: isCold ? (
        <Snowflake className="w-4 h-4 text-cyan-800 shrink-0" aria-hidden="true" />
      ) : isMist ? (
        <CloudFog className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
      ) : (
        <Cloud className="w-4 h-4 text-slate-700 shrink-0" aria-hidden="true" />
      ),
      timeBadge: 'bg-slate-900/88 text-white border-slate-700/40',
      chip: 'bg-white/70 text-slate-900 border-slate-300/70',
    };
  }

  if (period === 'afternoon') {
    return {
      isDark: false,
      periodLabel: 'Afternoon',
      cardBg:
        'linear-gradient(145deg, rgba(254,243,199,0.90) 0%, rgba(253,224,71,0.38) 44%, rgba(186,230,253,0.76) 100%)',
      border: 'border-amber-200/85',
      glow: 'radial-gradient(circle at 86% 16%, rgba(254,240,138,0.85), transparent 50%)',
      pattern: {},
      icon: <Sun className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />,
      timeBadge: 'bg-amber-950/88 text-amber-50 border-amber-800/40',
      chip: 'bg-white/72 text-amber-950 border-amber-300/70',
    };
  }

  return {
    isDark: false,
    periodLabel: 'Morning',
    cardBg:
      'linear-gradient(148deg, rgba(254,249,195,0.88) 0%, rgba(254,215,170,0.62) 44%, rgba(186,230,253,0.80) 100%)',
    border: 'border-amber-200/80',
    glow: 'radial-gradient(circle at 86% 18%, rgba(254,240,138,0.80), transparent 52%)',
    pattern: {},
    icon: <Sunrise className="w-4 h-4 text-orange-700 shrink-0" aria-hidden="true" />,
    timeBadge: 'bg-slate-900/88 text-white border-slate-700/40',
    chip: 'bg-white/72 text-slate-900 border-amber-300/65',
  };
}

function getModeIcon(mode: CommuteOptionModeKey | 'walk', className = 'w-4 h-4 shrink-0') {
  switch (mode) {
    case 'metro':
    case 'train':
      return <TrainFront className={className} aria-hidden="true" />;
    case 'bus':
      return <Bus className={className} aria-hidden="true" />;
    case 'auto':
      return <Bike className={className} aria-hidden="true" />;
    case 'mixed':
      return <Layers className={className} aria-hidden="true" />;
    case 'walk':
      return <Footprints className={className} aria-hidden="true" />;
    case 'cab':
    default:
      return <Car className={className} aria-hidden="true" />;
  }
}

function getAlertTone(category: string): { dot: string; badge: string } {
  const lower = category.toLowerCase();
  if (
    lower.includes('traffic') ||
    lower.includes('jam') ||
    lower.includes('closure') ||
    lower.includes('block') ||
    lower.includes('procession') ||
    lower.includes('rally') ||
    lower.includes('diversion') ||
    lower.includes('protest')
  ) {
    return { dot: 'bg-rose-400', badge: 'text-rose-200' };
  }
  if (lower.includes('surge') || lower.includes('event') || lower.includes('function') || lower.includes('peak')) {
    return { dot: 'bg-amber-400', badge: 'text-amber-200' };
  }
  if (lower.includes('rain') || lower.includes('weather') || lower.includes('water') || lower.includes('flood')) {
    return { dot: 'bg-sky-400', badge: 'text-sky-200' };
  }
  return { dot: 'bg-amber-400', badge: 'text-amber-200' };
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

interface CommuteResponseDashboardProps {
  record: EscalationRecord;
}

export const CommuteResponseDashboard: React.FC<CommuteResponseDashboardProps> = ({
  record,
}) => {
  const parsed = useMemo(
    () => parseCommuteBlueprint(record.responseText, record.groundingLinks),
    [record.responseText, record.groundingLinks],
  );

  // Top-level 2-tab layout matching Trip Plan: Commute & Alerts | Timeline & Links
  const [activePane, setActivePane] = useState<'commute' | 'timeline'>('commute');

  // Mode tab selector (no Flight)
  const [activeModeIndex, setActiveModeIndex] = useState(0);

  // Plan timeline switcher, moving strip control & Trip-style Timeline View modal
  const [activePlanIndex, setActivePlanIndex] = useState(0);
  const [planMotionPlaying, setPlanMotionPlaying] = useState(true);
  const [showTimelineModal, setShowTimelineModal] = useState(false);
  const [timelineCompareMode, setTimelineCompareMode] = useState<'all' | number>('all');

  useEffect(() => {
    if (!showTimelineModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowTimelineModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showTimelineModal]);

  const activePlan =
    parsed.plans.length > 0
      ? parsed.plans[Math.min(activePlanIndex, parsed.plans.length - 1)]
      : undefined;

  const renderLegCard = (
    leg: CommuteTimelineLeg,
    key: string,
    stepNum: number,
    duplicate: boolean,
  ) => {
    const theme = getCommuteLegTheme(leg.timeWindow, leg.condition);
    const primaryInk = theme.isDark ? 'text-white' : 'text-slate-900';
    const secondaryInk = theme.isDark ? 'text-white/85' : 'text-slate-700';
    const mutedInk = theme.isDark ? 'text-white/75' : 'text-slate-600';
    const dividerClass = theme.isDark ? 'border-white/18' : 'border-slate-900/10';

    return (
      <article
        key={key}
        aria-hidden={duplicate || undefined}
        style={{ background: theme.cardBg }}
        className={`w-[295px] sm:w-[325px] shrink-0 snap-start rounded-3xl backdrop-blur-2xl border ${theme.border} ${primaryInk} overflow-hidden relative flex flex-col shadow-[0_24px_48px_-22px_rgba(15,23,42,0.34),inset_0_1px_0_rgba(255,255,255,0.58)]`}
      >
        <div
          aria-hidden="true"
          style={{ background: theme.glow }}
          className="pointer-events-none absolute inset-0"
        />
        <div
          aria-hidden="true"
          style={theme.pattern}
          className="pointer-events-none absolute inset-0"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-white/38 to-transparent"
        />

        <div className="p-4 sm:p-5 flex flex-col gap-3 flex-1 relative z-10">
          {/* Time Window + Mode Pill */}
          <div className="flex items-start justify-between gap-2">
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-2xl border ${theme.timeBadge}`}
            >
              <span className="text-[11px] font-extrabold uppercase opacity-75">
                {stepNum}
              </span>
              <span className="opacity-45">·</span>
              <span className="text-xs sm:text-[13px] font-bold font-mono tabular-nums whitespace-nowrap">
                {leg.timeWindow}
              </span>
            </div>
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl border text-[11px] font-bold shrink-0 ${theme.chip}`}
              title={`${theme.periodLabel} · ${leg.condition || leg.mode}`}
            >
              {getModeIcon(leg.modeKey, 'w-3.5 h-3.5 shrink-0')}
              <span>{leg.mode}</span>
            </div>
          </div>

          {/* Route headline + Cost & Weather/Traffic */}
          <div>
            {(() => {
              const busBadge = detectLegBusBadge(leg);
              if (!busBadge) return null;
              const crowdMeta = getCrowdBadgeMeta(busBadge.crowdLevel);
              return (
                <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                  {busBadge.busNumber && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 text-amber-300 text-[10.5px] font-extrabold font-mono tracking-tight shadow-xs">
                      <Bus className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>BUS {busBadge.busNumber}</span>
                    </span>
                  )}
                  {busBadge.crowdLevel !== 'unknown' && (
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${crowdMeta.pillClass}`}
                    >
                      <Users className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      <span>{crowdMeta.label}</span>
                    </span>
                  )}
                </div>
              );
            })()}
            <h4 className={`text-[15px] font-extrabold leading-snug ${primaryInk}`}>
              {leg.route}
            </h4>
            <div
              className={`flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] font-semibold mt-1.5 ${secondaryInk}`}
            >
              {leg.cost && (
                <span className="inline-flex items-center gap-1 font-bold">
                  <Wallet className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{leg.cost}</span>
                </span>
              )}
              {leg.condition && (
                <span className="inline-flex items-center gap-1">
                  {theme.icon}
                  <span>{leg.condition}</span>
                </span>
              )}
            </div>
          </div>

          {/* What to do / boarding / app instruction */}
          {leg.action && (
            <p className={`text-xs leading-relaxed line-clamp-3 font-medium ${secondaryInk}`}>
              {leg.action}
            </p>
          )}

          {/* Avoid / Watch-out footer */}
          {leg.watchOut && (
            <div className={`mt-auto pt-2.5 border-t ${dividerClass} flex items-start gap-1.5 text-[11.5px] ${mutedInk}`}>
              <AlertTriangle
                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                  theme.isDark ? 'text-rose-300' : 'text-rose-700'
                }`}
                aria-hidden="true"
              />
              <span className="line-clamp-2">{leg.watchOut}</span>
            </div>
          )}

          {leg.link && !duplicate && (
            <a
              href={leg.link.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className={`inline-flex items-center gap-1 text-[11px] font-bold pt-0.5 ${
                theme.isDark
                  ? 'text-teal-200 hover:text-white'
                  : 'text-teal-900 hover:text-teal-700'
              }`}
            >
              {leg.link.official ? (
                <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
              ) : (
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{leg.link.label}</span>
            </a>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-5 w-full">
      {/* Top 2-tab bar matching Trip Plan: Commute & Alerts | Timeline & Links */}
      <nav
        role="tablist"
        aria-label="Commute plan sections"
        className="w-full rounded-2xl bg-white/58 backdrop-blur-xl border border-white/80 p-1.5 flex items-center gap-1.5 shadow-[0_12px_28px_-20px_rgba(15,23,42,0.25),inset_0_1px_0_rgba(255,255,255,0.9)]"
      >
        {(
          [
            {
              key: 'commute',
              label: 'Commute & Alerts',
              badge: parsed.alerts.length > 0 ? `${parsed.alerts.length}` : undefined,
            },
            {
              key: 'timeline',
              label: 'Timeline & Links',
              badge: parsed.plans.length > 0 ? `${parsed.plans.length}` : undefined,
            },
          ] as const
        ).map((tab) => {
          const isActive = activePane === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActivePane(tab.key)}
              className={`flex-1 inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2.5 rounded-xl text-xs sm:text-[13px] font-bold transition-all cursor-pointer whitespace-nowrap ${
                isActive
                  ? 'bg-slate-900 text-white shadow-[0_8px_20px_-8px_rgba(15,23,42,0.55)]'
                  : 'text-slate-700 hover:text-slate-950 hover:bg-white/75'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono tabular-nums ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-900/8 text-slate-700'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: Commute Mode Options (top) + Full-Width Alerts & Precautions (bottom) */}
      <div className={activePane === 'commute' ? 'flex flex-col gap-6 w-full' : 'hidden'}>
        {/* Single glassy tabbed mode pane (Cab / Bus / Metro / Train / Auto / Mixed — NO Flight) */}
        {parsed.modes.length > 0 && (() => {
          const safeIdx = Math.min(activeModeIndex, parsed.modes.length - 1);
          const activeMode = parsed.modes[safeIdx] || parsed.modes[0];

        return (
          <section className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col gap-4">
            {/* Mode tabs row + official booking/tracking link */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div
                role="tablist"
                aria-label="Commute mode options"
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl glass-subpanel"
              >
                {parsed.modes.map((m, idx) => {
                  const isActive = idx === safeIdx;
                  return (
                    <button
                      key={`${m.modeKey}-${idx}`}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      onClick={() => setActiveModeIndex(idx)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all whitespace-nowrap ${
                        isActive
                          ? 'bg-slate-900 text-white shadow-[0_8px_18px_-8px_rgba(15,23,42,0.55)]'
                          : 'text-slate-700 hover:text-slate-950 hover:bg-white/75'
                      }`}
                    >
                      <span className={isActive ? 'text-white' : 'text-teal-800'}>
                        {getModeIcon(m.modeKey, 'w-4 h-4 shrink-0')}
                      </span>
                      <span>{m.modeLabel}</span>
                      {m.topPick && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold ${
                            isActive
                              ? 'bg-teal-400/25 text-teal-100'
                              : 'bg-teal-600/12 text-teal-800'
                          }`}
                        >
                          Top
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {activeMode.link && (
                <a
                  href={activeMode.link.href}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-subpanel hover:bg-white/90 text-xs font-semibold text-teal-800 hover:text-teal-950 transition-colors"
                >
                  {activeMode.link.official ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">Open {activeMode.link.label}</span>
                </a>
              )}
            </div>

            {/* Mode headline + Rating badge + Top Pick reason */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-9 h-9 rounded-xl bg-slate-900/6 border border-slate-200/80 flex items-center justify-center text-teal-800 shrink-0">
                  {getModeIcon(activeMode.modeKey, 'w-4.5 h-4.5 shrink-0')}
                </span>
                <div className="min-w-0">
                  <div className="text-sm sm:text-[15px] font-bold text-slate-900 truncate">
                    {activeMode.title}
                  </div>
                  {activeMode.topPick && activeMode.topPickReason && (
                    <div className="text-[11px] font-semibold text-teal-800">
                      Top Pick · {activeMode.topPickReason}
                    </div>
                  )}
                </div>
              </div>

              {activeMode.rating && (
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-50/90 border border-amber-200/90 text-xs font-bold text-amber-950 shrink-0">
                  <Star className="w-3.5 h-3.5 text-amber-600 fill-amber-400 shrink-0" aria-hidden="true" />
                  <span>{activeMode.rating}</span>
                </div>
              )}
            </div>

            {/* Cost / Duration / Pre-Booking summary cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-2xl bg-white/70 border border-white/90 shadow-[0_0_0_1px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,0.95)] p-3.5 flex flex-col gap-1">
                <div className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-teal-800">
                  <Wallet className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Approx Cost</span>
                </div>
                <div className="text-xs sm:text-[13px] font-bold text-slate-900 leading-snug">
                  {activeMode.cost || 'Check live fare'}
                </div>
              </div>

              <div className="rounded-2xl bg-white/70 border border-white/90 shadow-[0_0_0_1px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,0.95)] p-3.5 flex flex-col gap-1">
                <div className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-indigo-800">
                  <Clock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Door-to-Door Time</span>
                </div>
                <div className="text-xs sm:text-[13px] font-bold text-slate-900 leading-snug">
                  {activeMode.duration || 'Check live ETA'}
                </div>
              </div>

              <div className="rounded-2xl bg-white/70 border border-white/90 shadow-[0_0_0_1px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,0.95)] p-3.5 flex flex-col gap-1">
                <div className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-700">
                  <CalendarClock className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>Pre-Booking</span>
                </div>
                <div className="text-xs font-semibold text-slate-900 leading-snug">
                  {activeMode.prebook || 'No pre-booking needed'}
                </div>
              </div>
            </div>

            {/* Highlighted Bus Routes & Estimated Boarding Crowd (only when Bus mode provides routes) */}
            {activeMode.busRoutes && activeMode.busRoutes.length > 0 && (
              <div className="rounded-2xl bg-gradient-to-br from-amber-50/90 via-white/95 to-teal-50/70 border border-amber-200/85 p-4 flex flex-col gap-3 shadow-[0_10px_24px_-16px_rgba(180,83,9,0.28),inset_0_1px_0_rgba(255,255,255,0.95)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-slate-900">
                    <span className="w-5 h-5 rounded-md bg-slate-900 text-amber-300 flex items-center justify-center">
                      <Bus className="w-3 h-3" aria-hidden="true" />
                    </span>
                    <span>Bus Routes &amp; Boarding Crowd</span>
                  </div>
                  <span className="text-[10.5px] font-medium text-slate-500">
                    Estimated from typical peak patterns · not live sensor data
                  </span>
                </div>

                <div className="flex flex-col gap-3">
                  {activeMode.busRoutes.map((route, rIdx) => {
                    const crowdMeta = getCrowdBadgeMeta(route.crowdLevel);
                    return (
                      <div
                        key={`${route.busNumber}-${rIdx}`}
                        className="rounded-2xl bg-white/92 border border-slate-200/85 p-3.5 flex flex-col gap-2.5 shadow-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-900 text-amber-300 text-xs font-extrabold font-mono tracking-tight">
                              <Bus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                              <span>BUS {route.busNumber}</span>
                            </span>
                            {route.timings && (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 border border-slate-200/80 text-[11px] font-semibold text-slate-800 font-mono">
                                <Clock className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />
                                <span>{route.timings}</span>
                              </span>
                            )}
                          </div>
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-bold ${crowdMeta.pillClass}`}
                          >
                            <Users className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>{crowdMeta.label}</span>
                          </span>
                        </div>

                        {/* Visual Route Strip: Start → Intermediate Stops → Board Highlight → Drop → End */}
                        {route.stops.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {route.stops.map((stop, sIdx) => {
                              const isFirst = sIdx === 0;
                              const isLast = sIdx === route.stops.length - 1;
                              const isBoard = matchesStopName(stop, route.boardStop);
                              const isDrop = !isBoard && matchesStopName(stop, route.dropStop);

                              return (
                                <React.Fragment key={`${stop}-${sIdx}`}>
                                  <span
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[11px] font-semibold ${
                                      isBoard
                                        ? crowdMeta.pinClass
                                        : isDrop
                                          ? 'bg-teal-700 text-white border-teal-800 shadow-xs'
                                          : isFirst || isLast
                                            ? 'bg-slate-100 text-slate-900 border-slate-300 font-bold'
                                            : 'bg-white text-slate-700 border-slate-200'
                                    }`}
                                  >
                                    {isBoard && (
                                      <span className="text-[9.5px] uppercase tracking-wider font-extrabold opacity-90">
                                        Board:
                                      </span>
                                    )}
                                    {isDrop && (
                                      <span className="text-[9.5px] uppercase tracking-wider font-extrabold opacity-90">
                                        Drop:
                                      </span>
                                    )}
                                    {!isBoard && !isDrop && isFirst && (
                                      <span className="text-[9.5px] uppercase tracking-wider text-slate-500 font-bold">
                                        Start:
                                      </span>
                                    )}
                                    {!isBoard && !isDrop && isLast && (
                                      <span className="text-[9.5px] uppercase tracking-wider text-slate-500 font-bold">
                                        End:
                                      </span>
                                    )}
                                    <span>{stop}</span>
                                  </span>
                                  {sIdx < route.stops.length - 1 && (
                                    <span className="text-slate-400 text-xs font-bold" aria-hidden="true">
                                      →
                                    </span>
                                  )}
                                </React.Fragment>
                              );
                            })}
                          </div>
                        )}

                        {route.crowdNote && (
                          <div
                            className={`rounded-xl border px-3 py-2 flex items-start gap-2 text-[11.5px] font-medium leading-snug ${crowdMeta.noteClass}`}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>{route.crowdNote}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* How-To & Surge Avoidance Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {activeMode.howTo && (
                <div className="rounded-2xl bg-white/65 border border-white/90 shadow-[0_0_0_1px_rgba(15,23,42,0.05),inset_0_1px_0_rgba(255,255,255,0.95)] p-4 flex flex-col gap-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-teal-900">
                    <Navigation className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>What To Do &amp; How To Go</span>
                  </div>
                  <p className="text-xs text-slate-800 leading-relaxed font-medium">
                    {activeMode.howTo}
                  </p>
                </div>
              )}

              {activeMode.surge && (
                <div className="rounded-2xl bg-gradient-to-br from-amber-50/95 via-orange-50/75 to-white/90 border border-amber-200/90 shadow-[0_6px_18px_-10px_rgba(180,83,9,0.22),inset_0_1px_0_rgba(255,255,255,0.95)] p-4 flex flex-col gap-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-amber-900">
                    <TrendingDown className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                    <span>Surge Pricing &amp; How To Avoid It</span>
                  </div>
                  <p className="text-xs text-amber-950 leading-relaxed font-medium">
                    {activeMode.surge}
                  </p>
                </div>
              )}
            </div>

            {/* Direct Mode Helpline / Contact Pill */}
            {activeMode.contact && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  href={activeMode.contact.telHref}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/85 hover:bg-white border border-slate-200/90 text-xs font-semibold text-slate-900"
                >
                  <Phone className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span className="font-mono tabular-nums">{activeMode.contact.raw}</span>
                </a>
                {activeMode.contact.waHref && (
                  <a
                    href={activeMode.contact.waHref}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-xs font-semibold text-emerald-900"
                  >
                    <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>WhatsApp</span>
                  </a>
                )}
              </div>
            )}
        </section>
        );
      })()}

        {/* Full-Width Alerts & Precautions placed BELOW Commute Mode Options inside Tab 1 */}
        <section
          aria-label="Commute Alerts and Precautions"
          className="w-full rounded-3xl bg-slate-900/92 backdrop-blur-2xl border border-white/18 text-white p-5 sm:p-6 shadow-[0_24px_54px_-22px_rgba(15,23,42,0.52),inset_0_1px_0_rgba(255,255,255,0.14)] flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-4.5 h-4.5 text-amber-400 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="text-base font-bold text-white leading-snug">
                  Alerts &amp; Precautions
                </h3>
                <p className="text-xs text-white/65 mt-0.5">
                  {parsed.alerts.length > 0
                    ? `${parsed.alerts.length} flagged · traffic jams, avoids & rain`
                    : 'Traffic jams, processions & rain checks'}
                </p>
              </div>
            </div>
          </div>

          {parsed.alerts.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {parsed.alerts.map((al, idx) => (
                <div
                  key={`${al.title}-${idx}`}
                  className="rounded-2xl bg-slate-950/55 border border-white/14 p-4 flex flex-col gap-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${getAlertTone(al.category).dot}`}
                        aria-hidden="true"
                      />
                      <span className={`text-[11px] font-bold ${getAlertTone(al.category).badge}`}>
                        {al.category}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono font-semibold tabular-nums text-amber-300">
                      {al.window}
                    </span>
                  </div>

                  <h4 className="text-xs sm:text-[13px] font-bold text-white leading-snug">
                    {al.title}
                  </h4>
                  <p className="text-[11.5px] text-white/82 leading-relaxed">{al.detail}</p>

                  {al.link && (
                    <a
                      href={al.link.href}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-300 hover:text-teal-100 underline underline-offset-2 pt-0.5 mt-auto"
                    >
                      {al.link.official ? (
                        <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
                      ) : (
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">{al.link.label}</span>
                    </a>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl bg-slate-950/45 border border-white/12 p-4 text-xs text-white/75 leading-relaxed">
              No active roadblocks flagged in this brief. Double-check live traffic jams, local processions, and rain radar before stepping out.
            </div>
          )}
        </section>
      </div>

      {/* TAB 2: Commute Timeline (with Trip-style Timeline View modal) + Useful Links & Contacts */}
      <div className={activePane === 'timeline' ? 'flex flex-col gap-6 w-full' : 'hidden'}>
        {/* Moving Commute Timeline Plans (Plan A / Plan B / Plan C) */}
        {parsed.plans.length > 0 && activePlan && (
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Commute Timeline</h3>
                <p className="text-xs text-slate-600">
                  Step-by-step moving legs · card tone reflects time, traffic &amp; rain · hover to pause
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {parsed.plans.length > 1 && (
                  <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-white/65 border border-white/80">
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
                  onClick={() => {
                    setTimelineCompareMode('all');
                    setShowTimelineModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                >
                  <GitCommitHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Timeline View</span>
                </button>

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

            <MovingCardStrip
              playing={planMotionPlaying}
              direction="left"
              itemCount={activePlan.legs.length}
              ariaLabel="Commute Timeline"
            renderItems={(duplicate) =>
              activePlan.legs.map((leg, idx) =>
                renderLegCard(
                  leg,
                  `${activePlan.id}-${duplicate ? 'dup' : 'orig'}-${idx}`,
                  idx + 1,
                  duplicate,
                ),
              )
            }
          />
        </section>
      )}

      {/* Useful Links & Contacts (strictly safe HTTPS links + sanitized phones) */}
      {(parsed.links.length > 0 || parsed.phones.length > 0 || parsed.blockedLinkCount > 0) && (
        <section className="glass-panel rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-teal-800" aria-hidden="true" />
              <h3 className="text-base font-bold text-slate-900">Useful Links &amp; Contacts</h3>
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

      {/* Trip-style Side-by-Side Comparison Timeline Modal for Daily Commute */}
      {showTimelineModal && parsed.plans.length > 0 && (() => {
        const plansToDisplay =
          timelineCompareMode === 'all'
            ? parsed.plans.map((plan, idx) => ({ plan, idx }))
            : [
                {
                  plan: parsed.plans[Math.min(timelineCompareMode, parsed.plans.length - 1)],
                  idx: Math.min(timelineCompareMode, parsed.plans.length - 1),
                },
              ];

        const getShortName = (pl: CommutePlan, idx: number) => {
          const m = pl.name.match(/\bPlan\s+([A-Z])\b/i);
          return m ? `Plan ${m[1].toUpperCase()}` : `Plan ${String.fromCharCode(65 + idx)}`;
        };

        return (
          <div
            className="fb-timeline-backdrop fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowTimelineModal(false);
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="commute-timeline-modal-title"
              className="fb-timeline-glass-shell w-full max-w-[1440px] max-h-[94vh] rounded-3xl overflow-hidden flex flex-col"
            >
              <div className="fb-timeline-glass-header px-5 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
                  <h3
                    id="commute-timeline-modal-title"
                    className="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 whitespace-nowrap"
                  >
                    {record.provider === 'claude' ||
                    record.provider === 'fable' ||
                    record.provider === 'public-llama'
                      ? 'Timeline View of Claude'
                      : 'Timeline View of Gemini'}
                  </h3>
                  <span className="text-xs text-slate-600 font-medium truncate">
                    {parsed.plans.length > 1 && timelineCompareMode === 'all'
                      ? `Comparing all ${parsed.plans.length} commute plans on one screen`
                      : plansToDisplay[0]?.plan.name || ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {parsed.plans.length > 1 && (
                    <div className="inline-flex items-center gap-0.5 p-1 rounded-xl bg-white/55 border border-white/80 backdrop-blur-md">
                      <button
                        type="button"
                        onClick={() => setTimelineCompareMode('all')}
                        className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                          timelineCompareMode === 'all'
                            ? 'fb-theme-btn shadow-xs'
                            : 'text-slate-700 hover:bg-white/60'
                        }`}
                      >
                        Compare All
                      </button>
                      {parsed.plans.map((pl, idx) => (
                        <button
                          key={pl.id}
                          type="button"
                          onClick={() => {
                            setTimelineCompareMode(idx);
                            setActivePlanIndex(idx);
                          }}
                          className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                            timelineCompareMode === idx
                              ? 'fb-theme-btn shadow-xs'
                              : 'text-slate-700 hover:bg-white/60'
                          }`}
                        >
                          {getShortName(pl, idx)}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label="Close Timeline View"
                    onClick={() => setShowTimelineModal(false)}
                    className="w-8 h-8 rounded-full bg-white/65 hover:bg-white/95 border border-white/85 text-slate-700 flex items-center justify-center cursor-pointer transition-colors shadow-xs"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="fb-timeline-glass-canvas flex-1 overflow-x-auto overflow-y-auto px-4 sm:px-6 py-4">
                <div className="flex flex-col gap-5 w-max min-w-full">
                  {plansToDisplay.map(({ plan, idx }) => {
                    const accentBar =
                      idx % 3 === 0
                        ? 'bg-teal-600'
                        : idx % 3 === 1
                          ? 'bg-indigo-600'
                          : 'bg-sky-700';
                    const accentRing =
                      idx % 3 === 0
                        ? 'border-white/90 text-teal-800 bg-white/85'
                        : idx % 3 === 1
                          ? 'border-white/90 text-indigo-800 bg-white/85'
                          : 'border-white/90 text-sky-800 bg-white/85';
                    return (
                      <div
                        key={plan.id}
                        className="fb-timeline-glass-track rounded-3xl p-4 sm:p-5 flex flex-col gap-3.5"
                      >
                        <div className="flex items-center gap-2 pb-2 border-b border-white/65">
                          <span className={`w-2.5 h-2.5 rounded-full ${accentBar}`} aria-hidden="true" />
                          <h4 className="text-sm font-extrabold text-slate-900">{plan.name}</h4>
                          <span className="text-[11px] text-slate-600 font-medium tabular-nums">
                            · {plan.legs.length} leg{plan.legs.length === 1 ? '' : 's'}
                          </span>
                        </div>

                        <div className="flex items-stretch">
                          {plan.legs.map((leg, legIdx) => {
                            const isWalkLeg = /walk|foot/i.test(`${leg.modeKey} ${leg.mode}`);
                            const isBoatLeg = /boat|ferry|ship/i.test(`${leg.modeKey} ${leg.mode}`);
                            const isRailLeg = /train|metro|rail|bus/i.test(`${leg.modeKey} ${leg.mode}`);
                            const moverAnimClass = isWalkLeg
                              ? 'fb-transit-mover-walk'
                              : isBoatLeg
                                ? 'fb-transit-mover-boat'
                                : isRailLeg
                                  ? 'fb-transit-mover-rail'
                                  : 'fb-transit-mover-cab';
                            return (
                              <React.Fragment key={`${plan.id}-track-${legIdx}`}>
                                <div className="w-[240px] shrink-0 flex flex-col gap-2.5">
                                  <div className="flex items-center gap-2.5">
                                    <span
                                      className={`fb-timeline-node-orb w-9 h-9 rounded-full border flex items-center justify-center shrink-0 ${accentRing}`}
                                      title={leg.mode}
                                    >
                                      {getModeIcon(leg.modeKey, 'w-4 h-4 shrink-0')}
                                    </span>
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-bold font-mono text-slate-900 tabular-nums truncate">
                                        {leg.timeWindow}
                                      </div>
                                      <div className="text-[10.5px] font-semibold text-slate-600 truncate">
                                        {leg.mode}
                                        {leg.cost ? ` · ${leg.cost}` : ''}
                                      </div>
                                    </div>
                                  </div>
                                  <div className="fb-timeline-glass-stop flex-1 rounded-2xl p-3.5 flex flex-col gap-1.5">
                                    {(() => {
                                      const busBadge = detectLegBusBadge(leg);
                                      if (!busBadge) return null;
                                      const crowdMeta = getCrowdBadgeMeta(busBadge.crowdLevel);
                                      return (
                                        <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                          {busBadge.busNumber && (
                                            <span className="font-extrabold font-mono text-slate-900">
                                              Bus {busBadge.busNumber}
                                            </span>
                                          )}
                                          {busBadge.busNumber && busBadge.crowdLevel !== 'unknown' && (
                                            <span className="text-slate-400" aria-hidden="true">·</span>
                                          )}
                                          {busBadge.crowdLevel !== 'unknown' && (
                                            <span className={`font-bold ${crowdMeta.pillClass} px-1.5 py-0.5 rounded-md border text-[9.5px]`}>
                                              {crowdMeta.label}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })()}
                                    <div className="text-xs font-extrabold text-slate-900 leading-snug">
                                      {leg.route}
                                    </div>
                                    {leg.condition && (
                                      <div className="text-[10.5px] font-medium text-slate-600">
                                        {leg.condition}
                                      </div>
                                    )}
                                    {leg.action && (
                                      <p className="text-[11px] text-slate-700 leading-relaxed">
                                        {leg.action}
                                      </p>
                                    )}
                                    {leg.watchOut && (
                                      <div className="mt-auto pt-2 border-t border-white/70 text-[10.5px] text-rose-800 font-medium flex items-start gap-1">
                                        <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" aria-hidden="true" />
                                        <span>{leg.watchOut}</span>
                                      </div>
                                    )}
                                    {leg.link && (
                                      <a
                                        href={leg.link.href}
                                        target="_blank"
                                        rel="noopener noreferrer nofollow"
                                        className="inline-flex items-center gap-1 text-[10.5px] font-bold text-teal-800 hover:underline pt-0.5"
                                      >
                                        {leg.link.official ? (
                                          <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                                        ) : (
                                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                        )}
                                        <span className="truncate">{leg.link.label}</span>
                                      </a>
                                    )}
                                  </div>
                                </div>
                                {legIdx < plan.legs.length - 1 && (
                                  <div className="w-24 shrink-0 flex items-start pt-1.5 px-1.5" aria-hidden="true">
                                    <div
                                      className={`fb-transit-lane ${
                                        isWalkLeg ? 'fb-transit-lane-walk' : ''
                                      }`}
                                      style={{ ['--fb-lane-end' as string]: '86px' }}
                                    >
                                      <span className="fb-transit-dash-track" />
                                      <span
                                        className={`fb-transit-mover ${moverAnimClass}`}
                                        style={{ animationDelay: `${(legIdx * 0.45) % 2.4}s` }}
                                      >
                                        {getModeIcon(leg.modeKey, 'w-3 h-3 shrink-0 text-sky-700')}
                                      </span>
                                    </div>
                                  </div>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
