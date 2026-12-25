import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Bus,
  Car,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Cloud,
  CloudFog,
  CloudRain,
  CloudSun,
  Compass,
  ExternalLink,
  Footprints,
  GitCommitHorizontal,
  Home,
  Hourglass,
  IndianRupee,
  Landmark,
  MapPin,
  MessageCircle,
  Moon,
  Mountain,
  Navigation,
  Pause,
  Phone,
  History,
  Plane,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Ship,
  ShoppingBag,
  Snowflake,
  Sparkles,
  Square,
  Star,
  Sun,
  Sunrise,
  Sunset,
  Ticket,
  ThumbsDown,
  ThumbsUp,
  TrainFront,
  Trees,
  Utensils,
  Volume2,
  Waves,
  X,
} from 'lucide-react';
import { EscalationRecord } from '../types/planner';
import {
  buildStayId,
  getOrderedItinerarySnapshots,
  spliceStayAnchoredPlans,
} from '../utils/tripsPlanPatch';
import { formatElapsedDuration } from '../utils/useElapsedTimer';
import {
  evaluateUrlTrust,
  sanitizePhoneHref,
  sanitizeWhatsAppHref,
} from '../utils/urlTrust';
import {
  fetchPlaceThumbnail,
  getCachedPlaceThumbnail,
} from '../utils/placeThumbnails';
import {
  exportTripPlanZip,
  mapQuickAnswerRecords,
} from '../utils/exportTripZip';
import { TourGuardianModal } from './TourGuardianModal';

export interface TripAlertItem {
  category: string;
  window: string;
  title: string;
  detail: string;
  link?: { label: string; href: string; official: boolean };
}

export type TransitModeKey = 'car' | 'bus' | 'train' | 'flight';

export interface TripTransitServiceOption {
  name: string;
  route: string;
  timing: string;
  fare?: string;
  note?: string;
}

export interface TripTransitOption {
  modeKey: TransitModeKey;
  modeLabel: string;
  title: string;
  topPick: boolean;
  topPickReason?: string;
  outboundRoute: string;
  outboundTime: string;
  outboundCost: string;
  outboundOptions: TripTransitServiceOption[];
  returnRoute: string;
  returnTime: string;
  returnCost: string;
  returnOptions: TripTransitServiceOption[];
  bufferTip?: string;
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
  bookLinks: Array<{ label: string; href: string; official: boolean }>;
  /** Short plan badges matching this stay (e.g. ["Plan A"], ["Plan B"], or ["Plan A", "Plan B"]) */
  matchedPlans: string[];
  /** Optional short commute note from the stay to the matched plan start/stops */
  commuteNote?: string;
  /** Matched vibe/amenity perks requested by the user */
  matchedPerks: string[];
}

export interface SelectedStayAnchorPayload {
  stayId: string;
  tierKey: StayTierKey;
  tierLabel: string;
  name: string;
  area: string;
  price: string;
  perks: string[];
  commuteNote?: string;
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
  commuteToNext?: string;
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
  contact?: string;
  phoneHref?: string | null;
  waHref?: string | null;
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
  transit: TripTransitOption[];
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
  const match = priceText.match(
    /(?:~)?(?:₹|Rs\.?|INR|\$|€|£)\s*[\d,]+(?:\s*[–-]\s*(?:₹|Rs\.?|INR|\$|€|£)?\s*[\d,]+)?/i,
  );
  if (match) {
    return match[0]
      .replace(/^~\s*/, '')
      .replace(/\b(?:Rs\.?|INR)\s*/gi, '₹')
      .replace(/\s*[–-]\s*/g, '–')
      .replace(/\s+/g, ' ')
      .trim();
  }
  const numMatch = priceText.match(/\d[\d,]*/);
  if (numMatch) return `₹${numMatch[0]}`;
  return priceText.trim().slice(0, 14) || 'Check Live';
}

/**
 * Generates deterministic, guaranteed-safe HTTPS search & booking links for any stay property
 * so every card stays clickable even when the model omits a direct hotel URL.
 */
function buildStayBookingSearchLinks(
  stayName: string,
  stayArea: string,
): Array<{ label: string; href: string; official: boolean }> {
  const query = [stayName, stayArea].map((s) => s.trim()).filter(Boolean).join(' ');
  const encoded = encodeURIComponent(query || 'resort stay');
  return [
    {
      label: 'Google',
      href: `https://www.google.com/search?q=${encoded}`,
      official: false,
    },
    {
      label: 'Booking.com',
      href: `https://www.booking.com/searchresults.html?ss=${encoded}`,
      official: false,
    },
    {
      label: 'MakeMyTrip',
      href: `https://www.makemytrip.com/hotels/hotel-listing/?searchText=${encoded}`,
      official: false,
    },
    {
      label: 'Agoda',
      href: `https://www.agoda.com/search?text=${encoded}`,
      official: false,
    },
  ];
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

function normalizeTransitMode(raw: string): { key: TransitModeKey; label: string } {
  const lower = raw.toLowerCase();
  if (lower.includes('flight') || lower.includes('air') || lower.includes('plane')) {
    return { key: 'flight', label: 'Flight' };
  }
  if (lower.includes('train') || lower.includes('rail')) {
    return { key: 'train', label: 'Train' };
  }
  if (lower.includes('bus') || lower.includes('coach')) {
    return { key: 'bus', label: 'Bus' };
  }
  return { key: 'car', label: 'Cab' };
}

export function parseTripsBlueprint(
  rawText: string,
  groundingLinks?: Array<{ title: string; uri: string }>,
): ParsedTripsBlueprint {
  const text = rawText
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D]/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .replace(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/m, '$1')
    .replace(
      /^[ \t]*(?:#{1,4}\s*|\*{1,2})?(===\s*[^=\n]+?)(?:\s*=+)?(?:\*{1,2})?[ \t]*$/gm,
      '$1 ===',
    );
  const result: ParsedTripsBlueprint = {
    isStructured: false,
    alerts: [],
    transit: [],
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

  const hasTripsMarkers =
    /^===\s*(?:ALERTS|TRANSIT|STAY:|PLAN:|EXPLORE|CONTACTS\s*&\s*LINKS)/im.test(text);

  if (hasTripsMarkers) {
    result.isStructured = true;
    const blocks = text.split(
      /(?=^===\s*(?:ALERTS|TRANSIT|STAY:|PLAN:|EXPLORE|CONTACTS\s*&\s*LINKS))/im,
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
      } else if (/^===\s*TRANSIT/i.test(header)) {
        let current: Record<string, string> | null = null;
        const flushTransit = () => {
          if (!current || !current.MODE || result.transit.length >= 3) return;
          const modeInfo = normalizeTransitMode(current.MODE);
          const rawLinkMatch = current.LINK?.match(/https?:\/\/[^\s<>"')\]]+/);
          const safeLink = rawLinkMatch ? validateSafeUrl(rawLinkMatch[0]) : null;
          if (rawLinkMatch && !safeLink) result.blockedLinkCount += 1;
          if (safeLink) pushSafeLink(`${modeInfo.label}: ${current.TITLE || 'Book'}`, safeLink.href);

          const tpRaw = current.TOP_PICK || '';
          const isTop = /^yes\b/i.test(tpRaw.trim());
          const tpReason = tpRaw
            .replace(/^yes\s*[—–-]*\s*/i, '')
            .replace(/^no\b.*$/i, '')
            .trim();

          const parseServiceOpt = (rawLine: string): TripTransitServiceOption | null => {
            const parts = rawLine.split('|').map((s) => s.trim());
            if (parts.length === 0 || !parts[0]) return null;
            if (parts.length === 1) {
              return { name: parts[0], route: '', timing: '' };
            }
            return {
              name: parts[0],
              route: parts[1] || '',
              timing: parts[2] || '',
              fare: parts[3] && !/^(blank|none|n\/a|omit|-)$/i.test(parts[3]) ? parts[3] : undefined,
              note: parts[4] && !/^(blank|none|n\/a|omit|-)$/i.test(parts[4]) ? parts[4] : undefined,
            };
          };

          const rawOutOpts = (current.__OUTBOUND_OPTS || '').split('\n').filter(Boolean);
          const rawRetOpts = (current.__RETURN_OPTS || '').split('\n').filter(Boolean);
          const outboundOptions = rawOutOpts
            .map(parseServiceOpt)
            .filter((o): o is TripTransitServiceOption => o !== null);
          const returnOptions = rawRetOpts
            .map(parseServiceOpt)
            .filter((o): o is TripTransitServiceOption => o !== null);

          result.transit.push({
            modeKey: modeInfo.key,
            modeLabel: modeInfo.label,
            title: current.TITLE || `${modeInfo.label} Option`,
            topPick: isTop,
            topPickReason: tpReason || undefined,
            outboundRoute: current.OUTBOUND_ROUTE || 'Check direct or transfer route',
            outboundTime: current.OUTBOUND_TIME || '',
            outboundCost: current.OUTBOUND_COST || '',
            outboundOptions,
            returnRoute: current.RETURN_ROUTE || current.OUTBOUND_ROUTE || 'Same route in reverse',
            returnTime: current.RETURN_TIME || current.OUTBOUND_TIME || '',
            returnCost: current.RETURN_COST || current.OUTBOUND_COST || '',
            returnOptions,
            bufferTip: current.BUFFER_TIP || undefined,
            detail: current.DETAIL || '',
            link: safeLink
              ? { label: safeLink.hostname, href: safeLink.href, official: safeLink.official }
              : undefined,
          });
        };

        for (const raw of body) {
          const line = raw.trim().replace(/^[-*•]\s+/, '');
          const m = line.match(/^\*{0,2}([A-Za-z_ ]+)\*{0,2}:\s*(.+)$/);
          if (!m) continue;
          const key = m[1].trim().toUpperCase().replace(/\s+/g, '_');
          const val = m[2].replace(/\*\*/g, '').trim();
          if (key === 'MODE') {
            flushTransit();
            current = { MODE: val };
          } else if (current) {
            if (key === 'OUTBOUND_OPT' || key === 'OUTBOUND_OPTION' || key === 'BUS_OUT' || key === 'TRAIN_OUT' || key === 'FLIGHT_OUT') {
              current.__OUTBOUND_OPTS = current.__OUTBOUND_OPTS
                ? `${current.__OUTBOUND_OPTS}\n${val}`
                : val;
            } else if (key === 'RETURN_OPT' || key === 'RETURN_OPTION' || key === 'BUS_RET' || key === 'TRAIN_RET' || key === 'FLIGHT_RET') {
              current.__RETURN_OPTS = current.__RETURN_OPTS
                ? `${current.__RETURN_OPTS}\n${val}`
                : val;
            } else {
              current[key] = val;
            }
          }
        }
        flushTransit();
      } else if (/^===\s*STAY:\s*(.+?)\s*===?$/i.test(header)) {
        const tierRaw = header.match(/^===\s*STAY:\s*(.+?)\s*===?$/i)?.[1]?.trim() || '';
        const lowerTier = tierRaw.toLowerCase();
        const tierKey: StayTierKey = lowerTier.includes('below')
          ? 'below'
          : lowerTier.includes('above') || lowerTier.includes('little') || lowerTier.includes('stretch')
            ? 'above'
            : 'within';
        const tierLabel =
          tierKey === 'below'
            ? 'Below Budget'
            : tierKey === 'above'
              ? 'Little More'
              : 'On Par';

        // Support BOTH v1 single-stay sections AND v2 repeated NAME: blocks (up to 3 per tab)
        const stayBlocks: Record<string, string>[] = [];
        let currentKv: Record<string, string> | null = null;
        for (const raw of body) {
          const line = raw.trim().replace(/^(?:[-*•]\s*|\d+[.)]\s*)/, '');
          if (!line || /^\(/.test(line)) continue;
          const m = line.match(/^(?:\*{0,2}|###?\s*)([A-Za-z_ ]+)\*{0,2}:\s*(.+)$/);
          if (!m) continue;
          const key = m[1].trim().toUpperCase().replace(/\s+/g, '_');
          const val = m[2].replace(/\*\*/g, '').trim();
          if (key === 'NAME') {
            if (currentKv && Object.keys(currentKv).length > 0) {
              stayBlocks.push(currentKv);
            }
            currentKv = { NAME: val };
          } else {
            if (!currentKv) currentKv = {};
            currentKv[key] = val;
          }
        }
        if (currentKv && Object.keys(currentKv).length > 0) {
          stayBlocks.push(currentKv);
        }

        let tierCount = 0;
        for (const kv of stayBlocks) {
          if (tierCount >= 3) break;
          if (!kv.NAME && !kv.PRICE && !kv.AREA) continue;
          tierCount += 1;

          const safeImg = validateSafeUrl(kv.IMAGE);
          const rawLinkMatch = kv.LINK?.match(/https?:\/\/[^\s<>"')\]]+/);
          const safeLink = rawLinkMatch ? validateSafeUrl(rawLinkMatch[0]) : null;
          if (rawLinkMatch && !safeLink) result.blockedLinkCount += 1;
          if (safeLink) pushSafeLink(kv.NAME || tierLabel, safeLink.href);
          if (kv.CONTACT) pushSafePhone(kv.NAME || `${tierLabel} Stay`, kv.CONTACT);

          const parsedBookLinks: Array<{ label: string; href: string; official: boolean }> = [];
          const rawBook = kv.BOOK_LINKS || '';
          if (rawBook && !/^(omit|none|n\/a|blank)$/i.test(rawBook)) {
            const entries = rawBook
              .split(';')
              .map((s) => s.trim())
              .filter(Boolean);
            for (const entry of entries) {
              if (parsedBookLinks.length >= 2) break;
              const [lbl, urlPart] = entry.includes('|')
                ? entry.split('|').map((s) => s.trim())
                : ['Check rate', entry];
              const urlMatch = (urlPart || '').match(/https?:\/\/[^\s<>"')\]]+/);
              const safe = urlMatch ? validateSafeUrl(urlMatch[0]) : null;
              if (urlMatch && !safe) result.blockedLinkCount += 1;
              if (safe) {
                parsedBookLinks.push({
                  label: lbl || safe.hostname,
                  href: safe.href,
                  official: safe.official,
                });
                pushSafeLink(`${kv.NAME || tierLabel} · ${lbl || safe.hostname}`, safe.href);
              }
            }
          }

          // Always append deterministic booking/search fallbacks so every stay card is clickable
          const fallbackLinks = buildStayBookingSearchLinks(kv.NAME || '', kv.AREA || '');
          const seenBookLabels = new Set(parsedBookLinks.map((b) => b.label.toLowerCase()));
          const bookLinks = [...parsedBookLinks];
          for (const fb of fallbackLinks) {
            if (bookLinks.length >= 4) break;
            if (!seenBookLabels.has(fb.label.toLowerCase())) {
              seenBookLabels.add(fb.label.toLowerCase());
              bookLinks.push(fb);
            }
          }

          const matchedPerks = (kv.MATCHED_PERKS || kv.PERKS || kv.AMENITIES || '')
            .split(/[,;]/)
            .map((p) => p.trim())
            .filter((p) => p && !/^(none|omit|n\/a|blank|-)$/i.test(p))
            .slice(0, 6);

          const price = kv.PRICE || 'Check live rate';
          result.stays.push({
            tierKey,
            tierLabel,
            name: kv.NAME || `${tierLabel} Option ${tierCount}`,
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
            contact:
              kv.CONTACT && !/^(omit|none|n\/a)$/i.test(kv.CONTACT) ? kv.CONTACT : undefined,
            link: safeLink
              ? { label: safeLink.hostname, href: safeLink.href, official: safeLink.official }
              : undefined,
            bookLinks,
            matchedPerks,
            matchedPlans: (() => {
              const rawPlans = (kv.PLANS || kv.PLAN || kv.MATCHES || '').trim();
              if (!rawPlans || /^(omit|none|n\/a|blank|-)$/i.test(rawPlans)) return [];
              const found: string[] = [];
              if (/\bboth\b|\ball\s+plans?\b/i.test(rawPlans)) {
                found.push('Plan A', 'Plan B');
              } else {
                if (/\bplan\s*a\b|\ba\s*(?:&|,|and)\s*b\b|\b^a$\b/i.test(rawPlans)) {
                  found.push('Plan A');
                }
                if (/\bplan\s*b\b|\ba\s*(?:&|,|and)\s*b\b|\b^b$\b/i.test(rawPlans)) {
                  found.push('Plan B');
                }
                if (found.length === 0 && /\bplan\s*c\b/i.test(rawPlans)) {
                  found.push('Plan C');
                }
              }
              return Array.from(new Set(found));
            })(),
            commuteNote:
              kv.COMMUTE && !/^(omit|none|n\/a|blank|-)$/i.test(kv.COMMUTE)
                ? kv.COMMUTE
                : undefined,
          });
        }
      } else if (/^===\s*PLAN:\s*(.+?)\s*===?$/i.test(header)) {
        const name =
          header.match(/^===\s*PLAN:\s*(.+?)\s*===?$/i)?.[1]?.trim() || 'Tour Plan';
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

          const rawCommuteNext = (p[10] || '').trim();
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
            commuteToNext:
              rawCommuteNext && !/^(blank|none|n\/a|omit|-)$/i.test(rawCommuteNext)
                ? rawCommuteNext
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
          if (result.explore.length >= 12) break;
          const line = raw.trim().replace(/^[-*•]\s+/, '');
          const m = line.match(/^ITEM:\s*(.+)$/i);
          if (!m) continue;
          const p = splitPipeFields(m[1]);
          const safeImg = validateSafeUrl(p[5]);
          const rawLinkMatch = p[6]?.match(/https?:\/\/[^\s<>"')\]]+/);
          const safeLink = rawLinkMatch ? validateSafeUrl(rawLinkMatch[0]) : null;
          if (rawLinkMatch && !safeLink) result.blockedLinkCount += 1;
          if (safeLink) pushSafeLink(p[0] || 'Explore', safeLink.href);
          const rawContact = (p[7] || '').trim();
          const cleanContact =
            rawContact && !/^(blank|none|n\/a|omit|-)$/i.test(rawContact) ? rawContact : '';
          const phoneHref = cleanContact ? sanitizePhoneHref(cleanContact) : null;
          const waHref = cleanContact ? sanitizeWhatsAppHref(cleanContact) : null;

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
            contact: cleanContact || undefined,
            phoneHref,
            waHref,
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

  if (groundingLinks && groundingLinks.length > 0) {
    for (const gl of groundingLinks) {
      pushSafeLink(gl.title || 'Verified Source', gl.uri);
    }
  }

  if (!result.isStructured) {
    result.blockedLinkCount += extractUrlsAndCountBlocked(text, seenUrls, result.links);
    const phoneRegex = /(?:\+?\d[\d\s\-()]{7,16}\d)/g;
    for (const m of text.matchAll(phoneRegex)) {
      pushSafePhone('Public Number', m[0]);
    }
  }

  const order: Record<StayTierKey, number> = { below: 0, within: 1, above: 2 };
  result.stays.sort((a, b) => order[a.tierKey] - order[b.tierKey]);

  // Link stays to Plan A / Plan B (explicit PLANS: wins; otherwise infer proximity from stop overlap)
  if (result.plans.length > 0) {
    const planLabels = result.plans.map((p, i) => {
      const m = p.name.match(/\bPlan\s+([A-Z])\b/i);
      return m ? `Plan ${m[1].toUpperCase()}` : `Plan ${String.fromCharCode(65 + i)}`;
    });
    const stopTokensByPlan = result.plans.map((p) => {
      const joined = p.stops.map((s) => `${s.location} ${s.todo}`).join(' ').toLowerCase();
      return new Set(
        joined
          .split(/[^a-z0-9]+/)
          .filter(
            (w) =>
              w.length >= 4 &&
              !['from', 'with', 'near', 'into', 'this', 'that', 'your', 'will', 'stay', 'plan', 'stop', 'time', 'road', 'view', 'area', 'town', 'city', 'cafe', 'food', 'walk', 'back', 'home', 'rest', 'spot', 'take', 'park', 'lake', 'hill', 'main', 'mins', 'hour', 'drive', 'ride', 'visit', 'explore', 'check', 'morning', 'evening', 'night', 'afternoon'].includes(w),
          ),
      );
    });

    for (const stay of result.stays) {
      if (stay.matchedPlans.length > 0) {
        // Keep only labels that correspond to parsed plans
        const valid = stay.matchedPlans.filter((lbl) =>
          planLabels.some((pl) => pl.toLowerCase() === lbl.toLowerCase()),
        );
        if (valid.length > 0) {
          stay.matchedPlans = valid;
          continue;
        }
      }
      const stayText = `${stay.area} ${stay.name} ${stay.summary}`.toLowerCase();
      const stayWords = Array.from(
        new Set(
          stayText
            .split(/[^a-z0-9]+/)
            .filter(
              (w) =>
                w.length >= 4 &&
                !['from', 'with', 'near', 'into', 'stay', 'area', 'road', 'view', 'town', 'city', 'budget', 'night', 'resort', 'hotel', 'homestay', 'lodge', 'above', 'below', 'within', 'best', 'good', 'easy', 'quiet', 'clean', 'basic', 'option'].includes(w),
            ),
        ),
      );
      const scores = stopTokensByPlan.map((tokens) =>
        stayWords.reduce((acc, w) => (tokens.has(w) ? acc + 1 : acc), 0),
      );
      const maxScore = Math.max(0, ...scores);
      if (maxScore > 0) {
        const matched: string[] = [];
        scores.forEach((sc, idx) => {
          if (sc === maxScore || (sc >= 1 && sc >= maxScore - 1)) {
            matched.push(planLabels[idx]);
          }
        });
        stay.matchedPlans = Array.from(new Set(matched));
      } else {
        stay.matchedPlans = planLabels.length >= 2 ? [planLabels[0], planLabels[1]] : [planLabels[0]];
      }
    }
  }

  return result;
}

type TimePeriod = 'morning' | 'afternoon' | 'evening' | 'night';

function detectTimePeriod(timeStr: string, weatherStr: string): TimePeriod {
  const combined = `${timeStr} ${weatherStr}`.toLowerCase();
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

const MONTH_INDEX_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function formatDayMonthYearSlash(date: Date): string {
  return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`;
}

function parseTripStartDate(literalPrompt: string | undefined, fallbackYear: number): Date | null {
  if (!literalPrompt) return null;
  const startingSlice = literalPrompt.match(/starting\s+([^.\n]{4,55})/i)?.[1] || '';

  const tryParseDateFrom = (text: string): Date | null => {
    if (!text) return null;
    // 1. DD/MM/YYYY or D/M/YYYY (explicitly requested format)
    const dmyMatch = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
    if (dmyMatch) {
      const d = Number(dmyMatch[1]);
      const m = Number(dmyMatch[2]);
      const y = Number(dmyMatch[3]);
      if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
        const dt = new Date(y, m - 1, d);
        if (!Number.isNaN(dt.getTime())) return dt;
      }
    }
    // 2. YYYY-MM-DD
    const isoMatch = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
    if (isoMatch) {
      const dt = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
      if (!Number.isNaN(dt.getTime())) return dt;
    }
    // 3. "Mon, Jun 22, 2026" or "Jun 22"
    const mdy = text.match(
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:,?\s*(\d{4}))?/i,
    );
    if (mdy) {
      const monthIdx = MONTH_INDEX_MAP[mdy[1].toLowerCase()];
      const dayNum = Number(mdy[2]);
      const yearNum = mdy[3] ? Number(mdy[3]) : fallbackYear;
      if (monthIdx !== undefined && dayNum >= 1 && dayNum <= 31) {
        const dt = new Date(yearNum, monthIdx, dayNum);
        if (!Number.isNaN(dt.getTime())) return dt;
      }
    }
    // 4. "22 Jun 2026" or "22 June"
    const dMonth = text.match(
      /\b(\d{1,2})\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s+(\d{4}))?/i,
    );
    if (dMonth) {
      const dayNum = Number(dMonth[1]);
      const monthIdx = MONTH_INDEX_MAP[dMonth[2].toLowerCase()];
      const yearNum = dMonth[3] ? Number(dMonth[3]) : fallbackYear;
      if (monthIdx !== undefined && dayNum >= 1 && dayNum <= 31) {
        const dt = new Date(yearNum, monthIdx, dayNum);
        if (!Number.isNaN(dt.getTime())) return dt;
      }
    }
    return null;
  };

  if (startingSlice) {
    const fromStart = tryParseDateFrom(startingSlice);
    if (fromStart) return fromStart;
  }

  return tryParseDateFrom(literalPrompt);
}

function extractTripDestinationHint(literalPrompt: string | undefined): string {
  if (!literalPrompt) return '';
  const m = literalPrompt.match(/trip\s+from\s+[^,.\n]+?\s+to\s+([^,.\n]+?)(?:\s+starting|\s+for|\s*\(|$)/i);
  return m?.[1]?.trim() || '';
}

interface ResolvedStopDate {
  dateLabel: string;
  dayShort: string | null;
  dayKey: string;
}

function resolveStopDateInfo(
  rawDay: string,
  tripStart: Date | null,
  fallbackDayIndex = 0,
): ResolvedStopDate {
  const cleaned = (rawDay || '').trim();
  const dayNumMatch = cleaned.match(/\bday\s*(\d+)\b/i);
  const dayNum = dayNumMatch ? Number(dayNumMatch[1]) : null;
  const dayShort = dayNum ? `Day ${dayNum}` : null;

  // Explicit D/M/YYYY inside stop.day
  const explicitDmy = cleaned.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (explicitDmy) {
    const dt = new Date(Number(explicitDmy[3]), Number(explicitDmy[2]) - 1, Number(explicitDmy[1]));
    if (!Number.isNaN(dt.getTime())) {
      const formatted = formatDayMonthYearSlash(dt);
      return { dateLabel: formatted, dayShort, dayKey: formatted };
    }
  }

  // Explicit YYYY-MM-DD inside stop.day
  const explicitIso = cleaned.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (explicitIso) {
    const dt = new Date(Number(explicitIso[1]), Number(explicitIso[2]) - 1, Number(explicitIso[3]));
    if (!Number.isNaN(dt.getTime())) {
      const formatted = formatDayMonthYearSlash(dt);
      return { dateLabel: formatted, dayShort, dayKey: formatted };
    }
  }

  // Explicit "Jun 22" / "22 Jun" inside stop.day (uses tripStart year if known)
  const monthDay = cleaned.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:,?\s*(\d{4}))?/i,
  );
  if (monthDay && tripStart) {
    const mIdx = MONTH_INDEX_MAP[monthDay[1].toLowerCase()];
    const y = monthDay[3] ? Number(monthDay[3]) : tripStart.getFullYear();
    const dt = new Date(y, mIdx, Number(monthDay[2]));
    if (!Number.isNaN(dt.getTime())) {
      const formatted = formatDayMonthYearSlash(dt);
      return { dateLabel: formatted, dayShort, dayKey: formatted };
    }
  }

  // Compute exact date from tripStart + Day N offset
  if (tripStart) {
    const offset = dayNum !== null ? Math.max(0, dayNum - 1) : fallbackDayIndex;
    const dt = new Date(tripStart.getFullYear(), tripStart.getMonth(), tripStart.getDate() + offset);
    const formatted = formatDayMonthYearSlash(dt);
    return {
      dateLabel: formatted,
      dayShort: dayShort || `Day ${offset + 1}`,
      dayKey: formatted,
    };
  }

  const fallback = cleaned || `Day ${fallbackDayIndex + 1}`;
  return {
    dateLabel: fallback,
    dayShort: null,
    dayKey: dayShort || fallback.toLowerCase(),
  };
}

function formatClock12(totalMinutes: number): string {
  const norm = ((totalMinutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(norm / 60);
  const mins = norm % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(mins).padStart(2, '0')} ${suffix}`;
}

function parseSingleClockMinutes(raw: string): number | null {
  const m = raw.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (m) {
    let h = Number(m[1]);
    const mins = Number(m[2] || '0');
    const mer = m[3].toLowerCase();
    if (h < 1 || h > 12 || mins < 0 || mins > 59) return null;
    if (mer === 'pm' && h < 12) h += 12;
    if (mer === 'am' && h === 12) h = 0;
    return h * 60 + mins;
  }
  const m24 = raw.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (m24) {
    return Number(m24[1]) * 60 + Number(m24[2]);
  }
  return null;
}

function parseDurationMinutes(raw: string): number | null {
  if (!raw) return null;
  let total = 0;
  const hrMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|h)\b/i);
  if (hrMatch) total += Math.round(Number(hrMatch[1]) * 60);
  const minMatch = raw.match(/(\d+)\s*(?:mins?|minutes?|m)\b/i);
  if (minMatch) total += Number(minMatch[1]);
  return total > 0 && total <= 720 ? total : null;
}

function formatTimeSlotDisplay(timeStr: string, durationStr: string): string {
  const cleaned = (timeStr || '').trim();
  if (!cleaned) return '';

  // Already a start–end range (e.g. "8:00 AM - 10:00 AM" or "8 AM to 10 AM")
  const rangeParts = cleaned.split(/\s*(?:–|—|-|\bto\b)\s*/i);
  if (rangeParts.length === 2 && rangeParts[0] && rangeParts[1]) {
    const startMin = parseSingleClockMinutes(rangeParts[0]);
    const endMin = parseSingleClockMinutes(rangeParts[1]);
    if (startMin !== null && endMin !== null) {
      return `${formatClock12(startMin)} – ${formatClock12(endMin)}`;
    }
    return `${rangeParts[0].trim()} – ${rangeParts[1].trim()}`;
  }

  // Single start time + duration -> derive exact range (e.g. "8:00 AM" + "2 hrs" => "8:00 AM – 10:00 AM")
  const startMin = parseSingleClockMinutes(cleaned);
  const durMin = parseDurationMinutes(durationStr);
  if (startMin !== null && durMin !== null) {
    return `${formatClock12(startMin)} – ${formatClock12(startMin + durMin)}`;
  }
  if (startMin !== null) {
    return formatClock12(startMin);
  }
  return cleaned;
}

interface TimelineLegCommute {
  kind: 'walk' | 'cab' | 'bus' | 'train' | 'boat' | 'next-day';
  label: string;
  detail?: string;
  durationLabel?: string;
  distanceLabel?: string;
  durationMinutes?: number;
  distanceKm?: number;
  href: string | null;
}

interface ParsedCommuteMetrics {
  durationLabel?: string;
  distanceLabel?: string;
  durationMinutes?: number;
  distanceKm?: number;
  combined?: string;
}

function parseCommuteMetrics(text: string): ParsedCommuteMetrics {
  if (!text) return {};
  let totalMinutes = 0;
  let durationLabel: string | undefined;

  // Match "1 hr 20 min", "1.5 hrs", "2h 15m"
  const hrMinMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:hrs?|hours?|h)\b(?:\s*(\d+)\s*(?:mins?|minutes?|m)\b)?/i);
  // Match range like "15-25 min" or single "20 mins"
  const minRangeMatch = !hrMinMatch
    ? text.match(/(\d+(?:\s*[–-]\s*\d+)?)\s*(?:mins?|minutes?|m)\b/i)
    : null;

  if (hrMinMatch) {
    const hrs = Number(hrMinMatch[1]);
    const extraMins = hrMinMatch[2] ? Number(hrMinMatch[2]) : 0;
    totalMinutes = Math.round(hrs * 60) + extraMins;
    const wholeH = Math.floor(totalMinutes / 60);
    const remM = totalMinutes % 60;
    durationLabel = remM > 0 ? `${wholeH} hr ${remM} min` : `${wholeH} hr`;
  } else if (minRangeMatch) {
    const compact = minRangeMatch[1].replace(/\s+/g, '');
    durationLabel = `${compact} min`;
    const parts = compact.split(/[–-]/).map(Number).filter((n) => !Number.isNaN(n));
    if (parts.length === 2) {
      totalMinutes = Math.round((parts[0] + parts[1]) / 2);
    } else if (parts.length === 1) {
      totalMinutes = parts[0];
    }
  }

  const kmMatch = text.match(/(\d+(?:\.\d+)?)\s*(km|m)\b/i);
  let distanceLabel: string | undefined;
  let distanceKm: number | undefined;
  if (kmMatch) {
    const rawVal = Number(kmMatch[1]);
    const unit = kmMatch[2].toLowerCase();
    distanceLabel = `${kmMatch[1]} ${unit}`;
    if (!Number.isNaN(rawVal) && rawVal > 0) {
      distanceKm = unit === 'km' ? rawVal : rawVal / 1000;
    }
  }

  const parts: string[] = [];
  if (durationLabel) parts.push(durationLabel);
  if (distanceLabel) parts.push(distanceLabel);

  return {
    durationLabel,
    distanceLabel,
    durationMinutes: totalMinutes > 0 ? totalMinutes : undefined,
    distanceKm,
    combined: parts.length > 0 ? parts.join(' · ') : undefined,
  };
}

function formatTotalTravelMinutes(mins: number): string {
  if (mins <= 0) return '';
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h} hr ${m} min` : `${h} hr`;
}

function formatTotalDistanceKm(km: number): string {
  if (km <= 0) return '';
  return km >= 10 ? `${Math.round(km)} km` : `${Number(km.toFixed(1))} km`;
}

function buildDirectionsUrl(
  origin: string,
  destination: string,
  travelmode: 'walking' | 'driving' | 'transit',
  destHint: string,
): string {
  const appendHint = (place: string) => {
    const clean = place.trim();
    if (!destHint || clean.toLowerCase().includes(destHint.toLowerCase())) return clean;
    return `${clean}, ${destHint}`;
  };
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
    appendHint(origin),
  )}&destination=${encodeURIComponent(appendHint(destination))}&travelmode=${travelmode}`;
}

function buildLegCommute(
  stop: TripTimelineStop,
  nextStop: TripTimelineStop,
  stopDate: ResolvedStopDate,
  nextDate: ResolvedStopDate,
  destHint: string,
): TimelineLegCommute | null {
  if (stopDate.dayKey !== nextDate.dayKey) {
    return {
      kind: 'next-day',
      label: nextDate.dateLabel,
      detail: 'Next day',
      href: null,
    };
  }

  const explicit = (stop.commuteToNext || '').trim();
  if (explicit && /\b(end\s+of\s+day|overnight|same\s+place|no\s+commute)\b/i.test(explicit)) {
    const m = parseCommuteMetrics(explicit);
    return {
      kind: 'next-day',
      label: nextDate.dateLabel,
      detail: m.combined ? `Return ${m.combined}` : 'Break',
      durationLabel: m.durationLabel,
      distanceLabel: m.distanceLabel,
      durationMinutes: m.durationMinutes,
      distanceKm: m.distanceKm,
      href: null,
    };
  }

  if (explicit) {
    const lower = explicit.toLowerCase();
    const metrics = parseCommuteMetrics(explicit);
    if (/\b(walk|walking|stroll|on\s*foot)\b/.test(lower)) {
      return {
        kind: 'walk',
        label: 'Walk',
        detail: metrics.combined,
        durationLabel: metrics.durationLabel,
        distanceLabel: metrics.distanceLabel,
        durationMinutes: metrics.durationMinutes,
        distanceKm: metrics.distanceKm,
        href: buildDirectionsUrl(stop.location, nextStop.location, 'walking', destHint),
      };
    }
    if (/\b(ferry|boat|cruise|jetty)\b/.test(lower)) {
      return {
        kind: 'boat',
        label: 'Ferry',
        detail: metrics.combined,
        durationLabel: metrics.durationLabel,
        distanceLabel: metrics.distanceLabel,
        durationMinutes: metrics.durationMinutes,
        distanceKm: metrics.distanceKm,
        href: buildDirectionsUrl(stop.location, nextStop.location, 'transit', destHint),
      };
    }
    if (/\b(train|metro|rail)\b/.test(lower)) {
      return {
        kind: 'train',
        label: 'Train',
        detail: metrics.combined,
        durationLabel: metrics.durationLabel,
        distanceLabel: metrics.distanceLabel,
        durationMinutes: metrics.durationMinutes,
        distanceKm: metrics.distanceKm,
        href: buildDirectionsUrl(stop.location, nextStop.location, 'transit', destHint),
      };
    }
    if (/\b(bus|shuttle|coach)\b/.test(lower)) {
      return {
        kind: 'bus',
        label: 'Bus',
        detail: metrics.combined,
        durationLabel: metrics.durationLabel,
        distanceLabel: metrics.distanceLabel,
        durationMinutes: metrics.durationMinutes,
        distanceKm: metrics.distanceKm,
        href: buildDirectionsUrl(stop.location, nextStop.location, 'transit', destHint),
      };
    }
    const modeLabel = /\bauto\b/.test(lower)
      ? 'Auto'
      : /\b(scooter|bike|scooty)\b/.test(lower)
        ? 'Ride'
        : 'Cab';
    return {
      kind: 'cab',
      label: modeLabel,
      detail: metrics.combined,
      durationLabel: metrics.durationLabel,
      distanceLabel: metrics.distanceLabel,
      durationMinutes: metrics.durationMinutes,
      distanceKm: metrics.distanceKm,
      href: buildDirectionsUrl(stop.location, nextStop.location, 'driving', destHint),
    };
  }

  // Fallback smart inference for older saved trips without explicit commuteToNext field
  const cueText = `${stop.todo} ${stop.watchOut} ${nextStop.todo}`.toLowerCase();
  const stopWords = stop.location
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !['beach', 'fort', 'road', 'near', 'view', 'point', 'market', 'temple', 'church', 'lake', 'park'].includes(w));
  const nextLower = nextStop.location.toLowerCase();
  const sharesLandmark = stopWords.some((w) => nextLower.includes(w));

  const walkCue = /\b(walk(?:ing)?(?:\s*distance|\s*to|\s*along|\s*back)?|stroll|on\s*foot|adjacent|next\s*door)\b/.test(
    cueText,
  );
  const kmMatch = cueText.match(/(\d+(?:\.\d+)?)\s*km\b/);
  const kmVal = kmMatch ? Number(kmMatch[1]) : null;
  const hasDriveCue = /\b(cab|taxi|auto|uber|ola|drive|scooter|bike|scooty|transfer|ferry|boat)\b/.test(
    cueText,
  );

  if (/\b(ferry|boat\s*ride|jetty)\b/.test(cueText)) {
    const metrics = parseCommuteMetrics(cueText);
    return {
      kind: 'boat',
      label: 'Ferry',
      detail: metrics.combined,
      durationLabel: metrics.durationLabel,
      distanceLabel: metrics.distanceLabel,
      durationMinutes: metrics.durationMinutes,
      distanceKm: metrics.distanceKm,
      href: buildDirectionsUrl(stop.location, nextStop.location, 'transit', destHint),
    };
  }

  if (sharesLandmark || (walkCue && !hasDriveCue) || (kmVal !== null && kmVal <= 1.5)) {
    const metrics = walkCue ? parseCommuteMetrics(cueText) : {};
    return {
      kind: 'walk',
      label: 'Walk',
      detail: metrics.combined,
      durationLabel: metrics.durationLabel,
      distanceLabel: metrics.distanceLabel,
      durationMinutes: metrics.durationMinutes,
      distanceKm: metrics.distanceKm,
      href: buildDirectionsUrl(stop.location, nextStop.location, 'walking', destHint),
    };
  }

  const metrics = hasDriveCue || kmVal !== null ? parseCommuteMetrics(cueText) : {};
  return {
    kind: 'cab',
    label: 'Cab',
    detail: metrics.combined,
    durationLabel: metrics.durationLabel,
    distanceLabel: metrics.distanceLabel,
    durationMinutes: metrics.durationMinutes,
    distanceKm: metrics.distanceKm,
    href: buildDirectionsUrl(stop.location, nextStop.location, 'driving', destHint),
  };
}

interface AtmosphereTheme {
  isDark: boolean;
  periodLabel: string;
  cardBg: string;
  border: string;
  glow: string;
  pattern: React.CSSProperties;
  icon: React.ReactNode;
  dayBadge: string;
  chip: string;
}

/**
 * Generates authentic 3D translucent glass backgrounds matching BOTH
 * time of day (morning / afternoon / evening / night) AND weather
 * (sunny / drizzling / rain / mist / cold / cloudy).
 */
function getAtmosphereTheme(timeStr: string, weatherStr: string): AtmosphereTheme {
  const period = detectTimePeriod(timeStr, weatherStr);
  const w = weatherStr.toLowerCase();
  const isRain =
    w.includes('rain') || w.includes('drizzl') || w.includes('shower') || w.includes('storm');
  const isMist = w.includes('mist') || w.includes('fog') || w.includes('haze');
  const isCold = w.includes('cold') || w.includes('chill') || w.includes('snow') || w.includes('freez');
  const isCloud = w.includes('cloud') || w.includes('overcast');

  // Subtle decorative sky/weather texture (rain streaks, sun halo, or starfield)
  const rainPattern: React.CSSProperties = {
    backgroundImage:
      'repeating-linear-gradient(112deg, transparent 0px, transparent 16px, rgba(255,255,255,0.22) 16px, rgba(255,255,255,0.22) 17.5px)',
    opacity: 0.42,
  };
  const starPattern: React.CSSProperties = {
    backgroundImage:
      'radial-gradient(circle at 18% 22%, rgba(255,255,255,0.85) 1px, transparent 1.8px), radial-gradient(circle at 76% 16%, rgba(255,255,255,0.75) 1.2px, transparent 2px), radial-gradient(circle at 60% 34%, rgba(224,242,254,0.65) 1px, transparent 1.8px), radial-gradient(circle at 86% 42%, rgba(255,255,255,0.7) 1px, transparent 1.6px)',
  };

  if (period === 'night') {
    return {
      isDark: true,
      periodLabel: 'Night',
      cardBg:
        'linear-gradient(148deg, rgba(49,46,129,0.78) 0%, rgba(30,58,138,0.82) 48%, rgba(15,23,42,0.88) 100%)',
      border: 'border-indigo-200/35',
      glow: isRain
        ? 'radial-gradient(circle at 85% 18%, rgba(125,211,252,0.34), transparent 55%)'
        : 'radial-gradient(circle at 86% 16%, rgba(199,210,254,0.36), transparent 52%)',
      pattern: isRain ? rainPattern : starPattern,
      icon: isRain ? (
        <CloudRain className="w-5 h-5 text-sky-200 shrink-0" aria-hidden="true" />
      ) : (
        <Moon className="w-5 h-5 text-indigo-100 shrink-0" aria-hidden="true" />
      ),
      dayBadge: 'bg-white/18 text-white border-white/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.35)]',
      chip: 'bg-indigo-300/20 text-indigo-100 border-indigo-200/30',
    };
  }

  if (period === 'evening') {
    return {
      isDark: true,
      periodLabel: 'Evening',
      cardBg: isRain
        ? 'linear-gradient(145deg, rgba(100,116,139,0.82) 0%, rgba(91,33,182,0.68) 54%, rgba(30,41,59,0.84) 100%)'
        : 'linear-gradient(145deg, rgba(251,146,60,0.76) 0%, rgba(217,70,114,0.68) 48%, rgba(67,56,202,0.82) 100%)',
      border: 'border-orange-200/45',
      glow: 'radial-gradient(circle at 82% 20%, rgba(254,215,170,0.52), transparent 56%)',
      pattern: isRain ? rainPattern : {},
      icon: isRain ? (
        <CloudRain className="w-5 h-5 text-amber-100 shrink-0" aria-hidden="true" />
      ) : (
        <Sunset className="w-5 h-5 text-amber-100 shrink-0" aria-hidden="true" />
      ),
      dayBadge: 'bg-slate-950/32 text-white border-white/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]',
      chip: 'bg-amber-200/22 text-amber-50 border-amber-100/35',
    };
  }

  if (period === 'afternoon') {
    if (isRain) {
      return {
        isDark: false,
        periodLabel: 'Afternoon',
        cardBg:
          'linear-gradient(145deg, rgba(224,242,254,0.82) 0%, rgba(147,197,253,0.70) 52%, rgba(186,230,253,0.80) 100%)',
        border: 'border-sky-300/65',
        glow: 'radial-gradient(circle at 85% 18%, rgba(255,255,255,0.68), transparent 55%)',
        pattern: rainPattern,
        icon: <CloudRain className="w-5 h-5 text-sky-800 shrink-0" aria-hidden="true" />,
        dayBadge: 'bg-sky-900/88 text-white border-sky-700/40',
        chip: 'bg-white/62 text-sky-950 border-sky-300/60',
      };
    }
    if (isCloud || isMist) {
      return {
        isDark: false,
        periodLabel: 'Afternoon',
        cardBg:
          'linear-gradient(145deg, rgba(241,245,249,0.84) 0%, rgba(203,213,225,0.72) 56%, rgba(226,232,240,0.84) 100%)',
        border: 'border-white/85',
        glow: 'radial-gradient(circle at 85% 16%, rgba(255,255,255,0.75), transparent 55%)',
        pattern: {},
        icon: isMist ? (
          <CloudFog className="w-5 h-5 text-slate-700 shrink-0" aria-hidden="true" />
        ) : (
          <Cloud className="w-5 h-5 text-slate-700 shrink-0" aria-hidden="true" />
        ),
        dayBadge: 'bg-slate-900/88 text-white border-slate-700/40',
        chip: 'bg-white/65 text-slate-900 border-slate-300/70',
      };
    }
    return {
      isDark: false,
      periodLabel: 'Afternoon',
      cardBg:
        'linear-gradient(145deg, rgba(254,243,199,0.86) 0%, rgba(253,224,71,0.40) 42%, rgba(125,211,252,0.70) 100%)',
      border: 'border-amber-200/85',
      glow: 'radial-gradient(circle at 86% 16%, rgba(254,240,138,0.88), transparent 50%)',
      pattern: {},
      icon: <Sun className="w-5 h-5 text-amber-700 shrink-0" aria-hidden="true" />,
      dayBadge: 'bg-amber-950/88 text-amber-50 border-amber-800/40',
      chip: 'bg-white/68 text-amber-950 border-amber-300/70',
    };
  }

  // Morning atmosphere (sunrise golden sky, morning drizzle, misty/cold, or soft cloud)
  if (isRain) {
    return {
      isDark: false,
      periodLabel: 'Morning',
      cardBg:
        'linear-gradient(148deg, rgba(219,234,254,0.84) 0%, rgba(165,243,252,0.62) 50%, rgba(147,197,253,0.74) 100%)',
      border: 'border-sky-200/85',
      glow: 'radial-gradient(circle at 86% 16%, rgba(255,255,255,0.75), transparent 54%)',
      pattern: rainPattern,
      icon: <CloudRain className="w-5 h-5 text-sky-800 shrink-0" aria-hidden="true" />,
      dayBadge: 'bg-sky-900/88 text-white border-sky-700/40',
      chip: 'bg-white/66 text-sky-950 border-sky-300/65',
    };
  }
  if (isCold || isMist) {
    return {
      isDark: false,
      periodLabel: 'Morning',
      cardBg:
        'linear-gradient(148deg, rgba(236,254,255,0.86) 0%, rgba(186,230,253,0.68) 54%, rgba(226,232,240,0.80) 100%)',
      border: 'border-cyan-200/85',
      glow: 'radial-gradient(circle at 84% 18%, rgba(255,255,255,0.82), transparent 54%)',
      pattern: {},
      icon: isCold ? (
        <Snowflake className="w-5 h-5 text-cyan-800 shrink-0" aria-hidden="true" />
      ) : (
        <CloudFog className="w-5 h-5 text-cyan-900 shrink-0" aria-hidden="true" />
      ),
      dayBadge: 'bg-cyan-950/88 text-white border-cyan-800/40',
      chip: 'bg-white/68 text-cyan-950 border-cyan-300/65',
    };
  }
  return {
    isDark: false,
    periodLabel: 'Morning',
    cardBg:
      'linear-gradient(148deg, rgba(254,249,195,0.84) 0%, rgba(254,215,170,0.64) 44%, rgba(186,230,253,0.78) 100%)',
    border: 'border-amber-200/80',
    glow: 'radial-gradient(circle at 86% 18%, rgba(254,240,138,0.82), transparent 52%)',
    pattern: {},
    icon: <Sunrise className="w-5 h-5 text-orange-700 shrink-0" aria-hidden="true" />,
    dayBadge: 'bg-slate-900/88 text-white border-slate-700/40',
    chip: 'bg-white/68 text-slate-900 border-amber-300/60',
  };
}

function getTransitVisual(mode: TransitModeKey): {
  icon: React.ReactNode;
  accent: string;
  chip: string;
} {
  switch (mode) {
    case 'flight':
      return {
        icon: <Plane className="w-5 h-5 text-sky-200 shrink-0" aria-hidden="true" />,
        accent: 'from-sky-900/88 via-slate-900/90 to-indigo-950/92 border-sky-300/30',
        chip: 'bg-sky-500/20 text-sky-200 border-sky-300/35',
      };
    case 'train':
      return {
        icon: <TrainFront className="w-5 h-5 text-teal-200 shrink-0" aria-hidden="true" />,
        accent: 'from-teal-900/85 via-slate-900/90 to-emerald-950/92 border-teal-300/30',
        chip: 'bg-teal-500/20 text-teal-200 border-teal-300/35',
      };
    case 'bus':
      return {
        icon: <Bus className="w-5 h-5 text-amber-200 shrink-0" aria-hidden="true" />,
        accent: 'from-amber-900/75 via-slate-900/90 to-orange-950/90 border-amber-300/30',
        chip: 'bg-amber-500/20 text-amber-200 border-amber-300/35',
      };
    case 'car':
    default:
      return {
        icon: <Car className="w-5 h-5 text-indigo-200 shrink-0" aria-hidden="true" />,
        accent: 'from-indigo-900/82 via-slate-900/90 to-slate-950/94 border-indigo-300/30',
        chip: 'bg-indigo-500/20 text-indigo-200 border-indigo-300/35',
      };
  }
}

function getAlertTone(category: string): {
  dot: string;
  badge: string;
  card: string;
  date: string;
} {
  const lower = category.toLowerCase();
  if (lower.includes('pass') || lower.includes('permit') || lower.includes('prereq')) {
    return {
      dot: 'bg-amber-500',
      badge: 'text-amber-800',
      card: 'bg-amber-50/55 border-amber-200/80',
      date: 'text-amber-800',
    };
  }
  if (
    lower.includes('safety') ||
    lower.includes('unrest') ||
    lower.includes('protest') ||
    lower.includes('closure') ||
    lower.includes('danger')
  ) {
    return {
      dot: 'bg-rose-500',
      badge: 'text-rose-700',
      card: 'bg-rose-50/55 border-rose-200/80',
      date: 'text-rose-700',
    };
  }
  return {
    dot: 'bg-sky-500',
    badge: 'text-sky-700',
    card: 'bg-sky-50/55 border-sky-200/80',
    date: 'text-sky-700',
  };
}

function getStayTierStyle(tier: StayTierKey): {
  bg: string;
  border: string;
  glow: string;
  pill: string;
  starActive: string;
} {
  if (tier === 'below') {
    return {
      bg: 'linear-gradient(148deg, rgba(254,243,199,0.78) 0%, rgba(255,255,255,0.68) 55%, rgba(241,245,249,0.78) 100%)',
      border: 'border-amber-200/85',
      glow: 'radial-gradient(circle, rgba(245,158,11,0.28) 0%, rgba(245,158,11,0.06) 52%, transparent 74%)',
      pill: 'bg-amber-900/85 text-amber-50 border-amber-700/40',
      starActive: 'bg-amber-500/25 border-amber-500/50 text-amber-800',
    };
  }
  if (tier === 'above') {
    return {
      bg: 'linear-gradient(148deg, rgba(252,231,243,0.78) 0%, rgba(237,233,254,0.68) 52%, rgba(224,242,254,0.78) 100%)',
      border: 'border-fuchsia-200/80',
      glow: 'radial-gradient(circle, rgba(217,70,239,0.26) 0%, rgba(129,140,248,0.08) 52%, transparent 74%)',
      pill: 'bg-fuchsia-950/88 text-fuchsia-50 border-fuchsia-800/40',
      starActive: 'bg-rose-500/25 border-rose-500/50 text-rose-800',
    };
  }
  return {
    bg: 'linear-gradient(148deg, rgba(204,251,241,0.78) 0%, rgba(240,253,250,0.72) 55%, rgba(224,242,254,0.78) 100%)',
    border: 'border-teal-200/85',
    glow: 'radial-gradient(circle, rgba(20,184,166,0.30) 0%, rgba(14,165,233,0.08) 52%, transparent 74%)',
    pill: 'bg-teal-900/88 text-teal-50 border-teal-700/40',
    starActive: 'bg-teal-500/25 border-teal-500/50 text-teal-800',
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

const PlaceStampThumbnail: React.FC<{
  primarySrc?: string;
  title: string;
  location?: string;
  gradientClass: string;
}> = ({ primarySrc, title, location, gradientClass }) => {
  const [primaryFailed, setPrimaryFailed] = useState(false);
  const [wikiSrc, setWikiSrc] = useState<string | null | undefined>(() =>
    getCachedPlaceThumbnail(title, location),
  );
  const [wikiFailed, setWikiFailed] = useState(false);

  useEffect(() => {
    setPrimaryFailed(false);
    setWikiFailed(false);
  }, [primarySrc, title, location]);

  const needWiki = !primarySrc || primaryFailed;

  useEffect(() => {
    if (!needWiki) return;
    const cached = getCachedPlaceThumbnail(title, location);
    if (cached !== undefined) {
      setWikiSrc(cached);
      return;
    }
    let active = true;
    void fetchPlaceThumbnail(title, location).then((url) => {
      if (active) setWikiSrc(url);
    });
    return () => {
      active = false;
    };
  }, [needWiki, title, location]);

  const activeUrl =
    primarySrc && !primaryFailed
      ? primarySrc
      : wikiSrc && !wikiFailed
        ? wikiSrc
        : null;

  return (
    <div
      className={`w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-white/85 shadow-[0_6px_14px_-8px_rgba(15,23,42,0.45)] relative bg-gradient-to-br ${gradientClass} flex items-center justify-center`}
    >
      {activeUrl ? (
        <img
          src={activeUrl}
          alt={title}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => {
            if (activeUrl === primarySrc) setPrimaryFailed(true);
            else setWikiFailed(true);
          }}
          className="w-full h-full object-cover"
        />
      ) : (
        <Mountain className="w-5 h-5 text-white/90" aria-hidden="true" />
      )}
    </div>
  );
};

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

interface TripsResponseDashboardProps {
  record: EscalationRecord;
  onSelectPreferredStay?: (stay: SelectedStayAnchorPayload) => void;
  onResetPreferredStay?: () => void;
  onRebuildPreferredStay?: (stay: SelectedStayAnchorPayload) => void;
  onSelectSnapshot?: (snapshotId: string | undefined) => void;
  onRefreshExplore?: (items: TripExploreItem[], destination: string) => void;
  refreshingExplore?: boolean;
  refreshExploreError?: string | null;
  reanchoringStayId?: string | null;
  reanchoringSeconds?: number;
  reanchorError?: string | null;
  claritySlot?: React.ReactNode;
  quickAnswers?: EscalationRecord[];
  exportTitle?: string;
  costEstimateLine?: string;
  onRegisterExporter?: (fn: (() => Promise<string>) | null) => void;
  onRegisterLivePrompt?: (fn: (() => void) | null) => void;
}

export const TripsResponseDashboard: React.FC<TripsResponseDashboardProps> = ({
  record,
  onSelectPreferredStay,
  onResetPreferredStay,
  onRebuildPreferredStay,
  onSelectSnapshot,
  onRefreshExplore,
  refreshingExplore = false,
  refreshExploreError = null,
  reanchoringStayId = null,
  reanchoringSeconds = 0,
  reanchorError = null,
  claritySlot,
  quickAnswers,
  exportTitle,
  costEstimateLine,
  onRegisterExporter,
  onRegisterLivePrompt,
}) => {
  const orderedSnapshots = useMemo(
    () => getOrderedItinerarySnapshots(record),
    [record.itinerarySnapshots, record.stayAnchoredPlans],
  );

  const activeAnchoredCache = useMemo(() => {
    if (record.activeSnapshotId) {
      return orderedSnapshots.find((s) => s.snapshotId === record.activeSnapshotId);
    }
    if (record.preferredStayId) {
      const matches = orderedSnapshots.filter((s) => s.stayId === record.preferredStayId);
      if (matches.length > 0) return matches[matches.length - 1];
      return record.stayAnchoredPlans?.[record.preferredStayId];
    }
    return undefined;
  }, [orderedSnapshots, record.activeSnapshotId, record.preferredStayId, record.stayAnchoredPlans]);

  const activeSnapshotNumber = activeAnchoredCache?.snapshotNumber ?? 1;
  const activeSnapshotLabel = activeAnchoredCache?.stayName || 'Default';
  const activeStayIdForHighlight = activeAnchoredCache?.stayId;

  const effectiveResponseText = useMemo(() => {
    if (!activeAnchoredCache?.planSectionsText) return record.responseText;
    return spliceStayAnchoredPlans(record.responseText, activeAnchoredCache.planSectionsText);
  }, [record.responseText, activeAnchoredCache?.planSectionsText]);

  const parsed = useMemo(
    () => parseTripsBlueprint(effectiveResponseText, record.groundingLinks),
    [effectiveResponseText, record.groundingLinks],
  );

  const tripStartDate = useMemo(() => {
    const createdYear = record.createdAt ? new Date(record.createdAt).getFullYear() : new Date().getFullYear();
    return parseTripStartDate(record.literalPrompt, Number.isNaN(createdYear) ? new Date().getFullYear() : createdYear);
  }, [record.literalPrompt, record.createdAt]);

  const tripDestHint = useMemo(
    () => extractTripDestinationHint(record.literalPrompt),
    [record.literalPrompt],
  );

  // Top-level 3-tab Trip Plan layout: Commute & Alerts | Stay & Itinerary | Explore & Links
  const [activePane, setActivePane] = useState<'commute' | 'stay' | 'explore'>('commute');

  // Register static point-in-time offline ZIP exporter against the active snapshot
  useEffect(() => {
    if (!onRegisterExporter) return;
    const activeStaySummary = activeAnchoredCache
      ? [activeAnchoredCache.stayArea, activeAnchoredCache.insight?.timeVerdict]
          .filter(Boolean)
          .join(' · ')
      : undefined;
    onRegisterExporter(() =>
      exportTripPlanZip({
        title: exportTitle || 'Real-Time Intelligence Trip Plan',
        provider: record.provider === 'claude' ? 'claude' : 'gemini',
        generatedAt: activeAnchoredCache?.updatedAt || record.createdAt || new Date().toISOString(),
        snapshotNumber: activeSnapshotNumber,
        snapshotLabel: activeSnapshotLabel,
        costEstimateLine,
        activeStayName: activeAnchoredCache?.stayName,
        activeStaySummary: activeStaySummary || undefined,
        parsed,
        quickAnswers: mapQuickAnswerRecords(quickAnswers),
        rawText: effectiveResponseText,
      }),
    );
    return () => {
      onRegisterExporter(null);
    };
  }, [
    onRegisterExporter,
    exportTitle,
    record.provider,
    record.createdAt,
    costEstimateLine,
    activeAnchoredCache,
    activeSnapshotNumber,
    activeSnapshotLabel,
    parsed,
    quickAnswers,
    effectiveResponseText,
  ]);

  // Active tab index inside the single unnamed transit pane (Cab / Bus / Train / Flight)
  const [activeTransitIndex, setActiveTransitIndex] = useState(0);

  // Independent moving-card toggles for Stays, Itinerary, and Explore
  const [activeStayTab, setActiveStayTab] = useState<StayTierKey>('within');
  const [flippedStayIds, setFlippedStayIds] = useState<Record<string, boolean>>({});
  const [planMotionPlaying, setPlanMotionPlaying] = useState(true);
  const [explorePlaying, setExplorePlaying] = useState(true);
  const [showTimelineModal, setShowTimelineModal] = useState(false);
  const [tourGuardianPlanIndex, setTourGuardianPlanIndex] = useState<number | null>(null);
  const [timelineCompareMode, setTimelineCompareMode] = useState<'all' | number>('all');
  const [showTimelineSummary, setShowTimelineSummary] = useState(false);
  const [isSpeakingSummary, setIsSpeakingSummary] = useState(false);

  const stopTimelineSpeech = () => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeakingSummary(false);
  };

  useEffect(() => {
    if (!showTimelineModal) {
      stopTimelineSpeech();
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopTimelineSpeech();
        setShowTimelineModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showTimelineModal]);

  useEffect(() => {
    stopTimelineSpeech();
  }, [timelineCompareMode]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const [activePlanIndex, setActivePlanIndex] = useState(0);

  // Register Live Prompt (Tour Guardian) icon trigger for the unified top toolbar
  useEffect(() => {
    if (!onRegisterLivePrompt) return;
    if (parsed.plans.length === 0) {
      onRegisterLivePrompt(null);
      return;
    }
    onRegisterLivePrompt(() => {
      setTourGuardianPlanIndex((prev) => (prev !== null ? prev : activePlanIndex));
    });
    return () => {
      onRegisterLivePrompt(null);
    };
  }, [onRegisterLivePrompt, parsed.plans.length, activePlanIndex]);
  const alertsSectionRef = useRef<HTMLElement | null>(null);
  const tourSectionRef = useRef<HTMLElement | null>(null);
  const commuteSectionRef = useRef<HTMLElement | null>(null);
  const staySectionRef = useRef<HTMLElement | null>(null);
  const exploreSectionRef = useRef<HTMLElement | null>(null);
  const resourcesSectionRef = useRef<HTMLElement | null>(null);

  type TripsSectionKey = 'alerts' | 'commute' | 'stay' | 'itinerary' | 'explore' | 'resources';
  const [openSections, setOpenSections] = useState<Record<TripsSectionKey, boolean>>({
    alerts: true,
    commute: true,
    stay: true,
    itinerary: true,
    explore: true,
    resources: true,
  });

  const toggleSection = (key: TripsSectionKey) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const getPlanShortLabel = (plan: TripTourPlan, idx: number): string => {
    const m = plan.name.match(/\bPlan\s+([A-Z])\b/i);
    return m ? `Plan ${m[1].toUpperCase()}` : `Plan ${String.fromCharCode(65 + idx)}`;
  };

  const getPlanStickerClasses = (label: string): string => {
    const upper = label.toUpperCase();
    if (upper.endsWith('A')) {
      return 'bg-teal-600 text-white border-teal-700/80 shadow-[0_6px_14px_-6px_rgba(15,118,110,0.65)] hover:bg-teal-700';
    }
    if (upper.endsWith('B')) {
      return 'bg-indigo-600 text-white border-indigo-700/80 shadow-[0_6px_14px_-6px_rgba(79,70,229,0.65)] hover:bg-indigo-700';
    }
    return 'bg-slate-800 text-white border-slate-900/80 hover:bg-slate-900';
  };

  const jumpToPlanLabel = (label: string) => {
    const idx = parsed.plans.findIndex(
      (pl, i) => getPlanShortLabel(pl, i).toLowerCase() === label.toLowerCase(),
    );
    if (idx >= 0) {
      setActivePane('stay');
      setOpenSections((prev) => ({ ...prev, itinerary: true }));
      setActivePlanIndex(idx);
      window.setTimeout(() => {
        tourSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const activePlan = parsed.plans[activePlanIndex] || parsed.plans[0];
  const activePlanShortLabel = activePlan ? getPlanShortLabel(activePlan, activePlanIndex) : 'Plan A';
  const staysMatchingActivePlan = useMemo(
    () =>
      parsed.stays.filter((s) =>
        s.matchedPlans.some((lbl) => lbl.toLowerCase() === activePlanShortLabel.toLowerCase()),
      ),
    [parsed.stays, activePlanShortLabel],
  );
  const exploreGradients = [
    'from-sky-600 via-teal-600 to-emerald-700',
    'from-indigo-600 via-sky-600 to-cyan-700',
    'from-amber-500 via-orange-600 to-rose-600',
    'from-fuchsia-600 via-violet-600 to-indigo-700',
    'from-cyan-600 via-teal-600 to-sky-700',
  ];

  const renderStayCard = (stay: TripStayOption, idx: number, _duplicate = false) => {
    const style = getStayTierStyle(stay.tierKey);
    const stayId = buildStayId(stay.tierKey, stay.name);
    const stayKey = `${stayId}-${idx}`;
    const isStarred = activeStayIdForHighlight === stayId;
    const isCached = Boolean(
      orderedSnapshots.some((s) => s.stayId === stayId) || record.stayAnchoredPlans?.[stayId],
    );
    const isReanchoringThis = reanchoringStayId === stayId;
    const phoneHref = stay.contact ? sanitizePhoneHref(stay.contact) : null;
    const quickLinks = [
      ...(stay.link
        ? [{ label: 'Official', href: stay.link.href, official: stay.link.official }]
        : []),
      ...stay.bookLinks,
    ].slice(0, 4);

    const isFlipped = Boolean(flippedStayIds[stayKey]);
    const toggleFlip = () =>
      setFlippedStayIds((prev) => ({ ...prev, [stayKey]: !prev[stayKey] }));
    const isInrPrice = stay.priceHero.startsWith('₹');
    const numericPriceLabel = isInrPrice
      ? stay.priceHero.replace(/₹\s*/g, '').replace(/\s*–\s*/g, '–')
      : stay.priceHero;

    const stayPayload: SelectedStayAnchorPayload = {
      stayId,
      tierKey: stay.tierKey,
      tierLabel: stay.tierLabel,
      name: stay.name,
      area: stay.area,
      price: stay.price,
      perks: stay.matchedPerks,
      commuteNote: stay.commuteNote,
    };

    const perksContent = (() => {
      const splitItems = (raw?: string): string[] =>
        (raw || '')
          .split(/\s*[;,•|]\s*|\s+\/\s+/)
          .map((s) => s.replace(/\.$/, '').trim())
          .filter(Boolean);

      const isHighlightPerk = (label: string): boolean =>
        /\b(pool|infinity|view|scenic|valley|mountain|ocean|sea\s*view|beachfront|beach\s*access|walkable\s*(?:coast|beach|promenade)|coast|lake\s*view|river\s*view|jacuzzi|rooftop|live\s*music|private\s*(?:lawn|balcony|pool|campfire|bonfire)|estate|sunset|party\s*zone|heritage|boutique|upgrade)\b/i.test(
          label,
        );

      const isBlankExtra = (raw: string): boolean =>
        /^(?:none|n\/a|nil|-|basic\s*stay(?:\s*option)?|none\s*[—–-].*)$/i.test(raw.trim());

      const includedSet = new Map<string, string>();
      const highlightSet = new Map<string, string>();

      for (const item of splitItems(stay.included)) {
        const key = item.toLowerCase();
        if (!includedSet.has(key)) includedSet.set(key, item);
      }

      if (stay.extra && !isBlankExtra(stay.extra)) {
        for (const item of splitItems(stay.extra)) {
          const key = item.toLowerCase();
          if (!highlightSet.has(key)) highlightSet.set(key, item);
        }
      }

      for (const rawPerk of stay.matchedPerks) {
        const perk = rawPerk.trim();
        if (!perk) continue;
        const key = perk.toLowerCase();
        if (isHighlightPerk(perk)) {
          if (!highlightSet.has(key)) highlightSet.set(key, perk);
        } else if (!includedSet.has(key) && !highlightSet.has(key)) {
          includedSet.set(key, perk);
        }
      }

      for (const key of highlightSet.keys()) {
        includedSet.delete(key);
      }

      const includedText = Array.from(includedSet.values()).join(', ');
      const excludedText = stay.excluded?.trim() || '';
      const highlightText = Array.from(highlightSet.values()).join(', ');

      if (!includedText && !excludedText && !highlightText) return null;

      return (
        <div className="flex flex-col gap-1 text-[10px] leading-snug relative z-10">
          {includedText && (
            <div title="Included" className="flex items-start gap-1 text-emerald-800">
              <ThumbsUp
                aria-label="Included"
                className="w-3 h-3 text-emerald-700 fb-thumb-up shrink-0 mt-0.5"
              />
              <span className="min-w-0 font-medium">{includedText}</span>
            </div>
          )}

          {excludedText && (
            <div title="Not included" className="flex items-start gap-1 text-rose-800">
              <ThumbsDown
                aria-label="Not included"
                className="w-3 h-3 text-rose-700 fb-thumb-down shrink-0 mt-0.5"
              />
              <span className="min-w-0 font-medium">{excludedText}</span>
            </div>
          )}

          {highlightText && (
            <div title="Extra highlights" className="flex items-start gap-1 text-amber-700">
              <Sparkles
                aria-label="Extra highlights"
                className="w-3 h-3 text-amber-600 fb-sparkle-glitter shrink-0 mt-0.5"
              />
              <span className="min-w-0 font-medium">{highlightText}</span>
            </div>
          )}
        </div>
      );
    })();

    const cardFrameClass = `w-full rounded-2xl backdrop-blur-2xl border text-slate-900 p-3 flex flex-col gap-1.5 relative overflow-hidden shadow-[0_14px_28px_-18px_rgba(15,23,42,0.26),inset_0_1px_0_rgba(255,255,255,0.92)] transition-shadow ${
      isStarred ? 'border-amber-500 ring-2 ring-amber-400/70' : style.border
    }`;

    return (
      <div key={stayKey} className="fb-flip-scene w-full">
        <div className={`fb-flip-inner ${isFlipped ? 'is-flipped' : ''}`}>
          {/* FRONT FACE — Compact half-size overview: title, Star + >, ✓ Plan A/B, crisp ₹ rate, icon-only perks */}
          <div
            style={{ background: style.bg }}
            aria-hidden={isFlipped || undefined}
            className={`fb-flip-face ${cardFrameClass} ${isFlipped ? 'pointer-events-none' : ''}`}
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-8 bg-gradient-to-b from-white/55 to-transparent"
            />

            <div className="flex items-start justify-between gap-1.5 relative z-10">
              <div className="min-w-0">
                <h4 className="text-[12px] font-bold leading-tight text-slate-950 line-clamp-2">
                  {stay.name}
                </h4>
                {(stay.area || stay.rating) && (
                  <div className="inline-flex items-center gap-0.5 text-[9.5px] font-medium text-slate-600 mt-0.5 max-w-full">
                    <MapPin className="w-2.5 h-2.5 text-teal-700 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {[stay.area, stay.rating].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                )}
              </div>

              {/* Icon-only Star + > flip controls */}
              <div className="flex items-center gap-1 shrink-0">
                {onSelectPreferredStay && (
                  <button
                    type="button"
                    tabIndex={isFlipped ? -1 : 0}
                    aria-pressed={isStarred}
                    aria-label={
                      isStarred
                        ? 'Preferred stay selected — click to reset'
                        : isCached
                          ? 'Switch to this saved stay'
                          : 'Star as preferred stay'
                    }
                    disabled={Boolean(reanchoringStayId) && !isReanchoringThis}
                    onClick={() => {
                      if (isStarred) {
                        onResetPreferredStay?.();
                      } else {
                        onSelectPreferredStay(stayPayload);
                      }
                    }}
                    title={
                      isReanchoringThis
                        ? `Optimizing (${formatElapsedDuration(reanchoringSeconds)})...`
                        : isStarred
                          ? 'Preferred stay selected — click to reset to standard itinerary'
                          : isCached
                            ? 'Switch itinerary to this stay (saved)'
                            : 'Star as preferred stay to optimize itinerary & safety'
                    }
                    className={`w-6 h-6 inline-flex items-center justify-center rounded-lg border transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      isStarred
                        ? 'bg-amber-500 text-white border-amber-600 shadow-sm hover:bg-amber-600'
                        : 'bg-white/85 text-amber-500 border-slate-300/80 hover:border-amber-400 hover:bg-amber-50/90'
                    }`}
                  >
                    {isReanchoringThis ? (
                      <Hourglass className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Star
                        className={`w-3 h-3 ${isStarred ? 'fill-white text-white' : ''}`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  tabIndex={isFlipped ? -1 : 0}
                  onClick={toggleFlip}
                  aria-label="Show stay details and booking options"
                  title="Details & how to book"
                  className="w-6 h-6 inline-flex items-center justify-center rounded-lg border border-slate-300/80 bg-white/85 hover:bg-white text-slate-700 hover:text-slate-950 cursor-pointer transition-colors"
                >
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Compact ₹ rate + Plan A / Plan B tick chips on one clean row */}
            <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5 relative z-10">
              <div className="inline-flex items-center gap-0.5 text-slate-950 tabular-nums">
                {isInrPrice && (
                  <IndianRupee className="w-3 h-3 text-slate-800 shrink-0" aria-hidden="true" />
                )}
                <span className="text-[12px] font-extrabold tracking-tight leading-none">
                  {numericPriceLabel}
                </span>
                <span className="text-[9px] font-semibold text-slate-500 ml-0.5">/night</span>
              </div>

              {stay.matchedPlans.length > 0 && (
                <div className="flex flex-wrap items-center gap-1">
                  {stay.matchedPlans.map((planLbl) => {
                    const isA = planLbl.toUpperCase().endsWith('A');
                    return (
                      <button
                        key={planLbl}
                        type="button"
                        tabIndex={isFlipped ? -1 : 0}
                        onClick={() => jumpToPlanLabel(planLbl)}
                        title={`Matches ${planLbl} — click to jump`}
                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[9.5px] font-bold border cursor-pointer transition-colors whitespace-nowrap ${
                          isA
                            ? 'bg-teal-600/12 text-teal-900 border-teal-500/35 hover:bg-teal-600/20'
                            : 'bg-indigo-600/12 text-indigo-900 border-indigo-500/35 hover:bg-indigo-600/20'
                        }`}
                      >
                        <Check className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                        <span>{planLbl}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {perksContent}
          </div>

          {/* BACK FACE — Full description narrative & how to book links, flipped back with < */}
          <div
            style={{ background: style.bg }}
            aria-hidden={!isFlipped || undefined}
            className={`fb-flip-face fb-flip-back ${cardFrameClass} ${!isFlipped ? 'pointer-events-none' : ''}`}
          >
            <div className="flex items-start justify-between gap-2 relative z-10 border-b border-slate-900/10 pb-1.5">
              <div className="min-w-0">
                <h4 className="text-[11.5px] font-bold leading-tight text-slate-950 truncate">
                  {stay.name}
                </h4>
                <span className="text-[9px] font-semibold text-slate-600">
                  {stay.tierLabel} · Details &amp; Booking
                </span>
              </div>
              <button
                type="button"
                tabIndex={isFlipped ? 0 : -1}
                onClick={toggleFlip}
                aria-label="Flip back to stay summary"
                title="Back"
                className="w-6 h-6 inline-flex items-center justify-center rounded-lg border border-slate-300/80 bg-white/90 hover:bg-white text-slate-700 hover:text-slate-950 cursor-pointer transition-colors shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            {stay.summary && (
              <p className="text-[10px] text-slate-800 leading-snug relative z-10">
                {stay.summary}
              </p>
            )}

            {stay.commuteNote && (
              <div className="inline-flex items-start gap-1 text-[9.5px] font-medium text-slate-600 leading-snug relative z-10">
                <Navigation className="w-2.5 h-2.5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{stay.commuteNote}</span>
              </div>
            )}

            {(quickLinks.length > 0 || phoneHref) && (
              <div className="mt-auto pt-1.5 border-t border-slate-900/10 flex flex-col gap-1 relative z-10">
                <div className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                  How to book
                </div>
                <div className="flex flex-wrap gap-1">
                  {phoneHref && stay.contact && (
                    <a
                      href={phoneHref}
                      tabIndex={isFlipped ? 0 : -1}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/90 hover:bg-white border border-slate-200/85 text-[9.5px] font-semibold text-emerald-800 transition-colors"
                    >
                      <Phone className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      <span>{stay.contact}</span>
                    </a>
                  )}
                  {quickLinks.map((ql, qIdx) => (
                    <a
                      key={`${ql.href}-${qIdx}`}
                      href={ql.href}
                      tabIndex={isFlipped ? 0 : -1}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/90 hover:bg-white border border-slate-200/85 text-[9.5px] font-semibold text-teal-900 transition-colors"
                    >
                      {ql.official ? (
                        <ShieldCheck className="w-2.5 h-2.5 text-emerald-700 shrink-0" aria-hidden="true" />
                      ) : ql.label === 'Google' ? (
                        <Search className="w-2.5 h-2.5 text-slate-600 shrink-0" aria-hidden="true" />
                      ) : (
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>{ql.label}</span>
                    </a>
                  ))}
                </div>
                <span className="text-[9px] text-slate-500">
                  Confirm live rates &amp; availability before booking.
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderStopCard = (stop: TripTimelineStop, key: string, duplicate = false) => {
    const dateInfo = resolveStopDateInfo(stop.day, tripStartDate);
    const timeSlot = formatTimeSlotDisplay(stop.time, stop.duration);
    const theme = getAtmosphereTheme(stop.time, stop.weather);
    const primaryInk = theme.isDark ? 'text-white' : 'text-slate-900';
    const secondaryInk = theme.isDark ? 'text-white/85' : 'text-slate-700';
    const mutedInk = theme.isDark ? 'text-white/75' : 'text-slate-600';
    const dividerClass = theme.isDark ? 'border-white/18' : 'border-slate-900/12';

    return (
      <div
        key={key}
        aria-hidden={duplicate || undefined}
        style={{ background: theme.cardBg }}
        className={`w-[236px] sm:w-[252px] shrink-0 snap-start rounded-2xl backdrop-blur-2xl border ${theme.border} ${primaryInk} overflow-hidden relative flex flex-col shadow-[0_14px_28px_-16px_rgba(15,23,42,0.3),inset_0_1px_0_rgba(255,255,255,0.58)]`}
      >
        {/* Atmospheric glow & weather texture (sun halo / rain streaks / night stars) */}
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
        {/* 3D specular top highlight */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-white/38 to-transparent"
        />

        {stop.imageUrl && (
          <div className="relative h-16 w-full overflow-hidden">
            <SafeMediaImage
              src={stop.imageUrl}
              alt={stop.location}
              className="w-full h-full object-cover opacity-90"
              fallback={null}
            />
            <div
              aria-hidden="true"
              className={`absolute inset-0 bg-gradient-to-t ${
                theme.isDark
                  ? 'from-slate-950/75 via-slate-950/20 to-transparent'
                  : 'from-white/65 via-white/15 to-transparent'
              }`}
            />
          </div>
        )}

        <div className="p-2.5 flex flex-col gap-1.5 flex-1 relative z-10">
          {/* Top line: Date · Time on one single line + small weather icon */}
          <div className={`flex items-center justify-between gap-1.5 pb-1 border-b ${dividerClass}`}>
            <div className={`min-w-0 flex items-center gap-1 whitespace-nowrap text-[9.5px] font-bold tracking-tight tabular-nums ${primaryInk}`}>
              <span className="shrink-0">{dateInfo.dateLabel}</span>
              {timeSlot && (
                <>
                  <span className="opacity-50 shrink-0">·</span>
                  <span className="font-mono font-semibold">{timeSlot}</span>
                </>
              )}
            </div>
            <span
              className="inline-flex items-center justify-center shrink-0 [&>svg]:w-3.5 [&>svg]:h-3.5"
              title={`${theme.periodLabel} · ${stop.weather}`}
            >
              {theme.icon}
            </span>
          </div>

          {/* Location title + duration & weather */}
          <div>
            <h4 className={`text-[11.5px] font-extrabold leading-tight ${primaryInk}`}>
              {stop.location}
            </h4>
            {(stop.duration || stop.weather) && (
              <div className={`flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[9.5px] font-medium mt-0.5 leading-snug ${secondaryInk}`}>
                {stop.duration && (
                  <span className="inline-flex items-center gap-0.5">
                    <Clock className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                    <span>{stop.duration}</span>
                  </span>
                )}
                {stop.weather && (
                  <span>
                    {stop.duration ? '· ' : ''}
                    {stop.weather}
                  </span>
                )}
              </div>
            )}
          </div>

          {stop.todo && (
            <p className={`text-[9.5px] leading-snug font-medium ${secondaryInk}`}>
              {stop.todo}
            </p>
          )}

          <div className={`mt-auto pt-1.5 border-t ${dividerClass} flex flex-col gap-1 text-[9.5px] leading-snug ${mutedInk}`}>
            {stop.food && (
              <div className="flex items-start gap-1">
                <Utensils
                  className={`w-2.5 h-2.5 shrink-0 mt-0.5 ${
                    theme.isDark ? 'text-amber-300' : 'text-orange-700'
                  }`}
                  aria-hidden="true"
                />
                <span className="font-medium">{stop.food}</span>
              </div>
            )}
            {stop.watchOut && (
              <div className="flex items-start gap-1">
                <AlertTriangle
                  className={`w-2.5 h-2.5 shrink-0 mt-0.5 ${
                    theme.isDark ? 'text-rose-300' : 'text-rose-700'
                  }`}
                  aria-hidden="true"
                />
                <span>{stop.watchOut}</span>
              </div>
            )}
            {stop.commuteToNext && (
              <div className="flex items-start gap-1 pt-1 border-t border-dashed border-current/15 font-semibold tabular-nums">
                <Navigation
                  className={`w-2.5 h-2.5 shrink-0 mt-0.5 ${
                    theme.isDark ? 'text-teal-300' : 'text-teal-800'
                  }`}
                  aria-hidden="true"
                />
                <span>Next leg: {stop.commuteToNext}</span>
              </div>
            )}
          </div>

          {stop.link && !duplicate && (
            <a
              href={stop.link.href}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className={`inline-flex items-center gap-1 text-[9.5px] font-bold pt-0.5 ${
                theme.isDark
                  ? 'text-teal-200 hover:text-white'
                  : 'text-teal-900 hover:text-teal-700'
              }`}
            >
              {stop.link.official ? (
                <ShieldCheck className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              ) : (
                <ExternalLink className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">{stop.link.label}</span>
            </a>
          )}
        </div>
      </div>
    );
  };

  const renderExploreCard = (item: TripExploreItem, idx: number, duplicate: boolean) => (
    <article
      key={`${item.title}-${idx}-${duplicate ? 'dup' : 'orig'}`}
      aria-hidden={duplicate || undefined}
      className="w-[232px] sm:w-[248px] shrink-0 snap-start rounded-2xl bg-white/76 backdrop-blur-2xl border border-white/85 text-slate-900 p-2.5 flex flex-col gap-1.5 shadow-[0_12px_26px_-16px_rgba(15,23,42,0.26),inset_0_1px_0_rgba(255,255,255,0.92)]"
    >
      <div className="flex items-start gap-2 min-w-0">
        <PlaceStampThumbnail
          primarySrc={item.imageUrl}
          title={item.title}
          location={item.location}
          gradientClass={exploreGradients[idx % exploreGradients.length]}
        />
        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <h4 className="text-[11.5px] font-bold text-slate-900 leading-tight">
            {item.title}
          </h4>
          {(item.location || item.category) && (
            <div className="text-[9.5px] font-semibold text-teal-800/85 leading-snug">
              {[item.location, item.category].filter(Boolean).join(' · ')}
            </div>
          )}
          {item.why && (
            <p className="text-[9.5px] text-slate-700 leading-snug mt-0.5">
              {item.why}
            </p>
          )}
        </div>
      </div>

      {item.contact && (
        <div className="text-[9.5px] font-mono text-slate-600 leading-snug truncate">
          {item.contact}
        </div>
      )}

      <div className="mt-auto pt-1.5 border-t border-slate-900/10 flex flex-wrap items-center justify-between gap-1.5 text-[9.5px] leading-snug">
        <span className="text-slate-600 font-medium inline-flex items-start gap-1">
          <Ticket className="w-2.5 h-2.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{item.cost || 'Check local fee'}</span>
        </span>
        {!duplicate && (item.phoneHref || item.waHref || item.link) && (
          <div className="inline-flex items-center gap-2 shrink-0">
            {item.phoneHref && (
              <a
                href={item.phoneHref}
                className="inline-flex items-center gap-0.5 font-bold text-slate-800 hover:text-teal-800 hover:underline"
              >
                <Phone className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span>Call</span>
              </a>
            )}
            {item.waHref && (
              <a
                href={item.waHref}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex items-center gap-0.5 font-bold text-emerald-700 hover:underline"
              >
                <MessageCircle className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                <span>WA</span>
              </a>
            )}
            {item.link && (
              <a
                href={item.link.href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex items-center gap-1 font-bold text-teal-800 hover:underline"
              >
                {item.link.official ? (
                  <ShieldCheck className="w-2.5 h-2.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <ExternalLink className="w-2.5 h-2.5" aria-hidden="true" />
                )}
                <span>Open</span>
              </a>
            )}
          </div>
        )}
      </div>
    </article>
  );

  const paneTabs: Array<{
    key: 'commute' | 'stay' | 'explore';
    label: string;
    meta: string;
  }> = [
    {
      key: 'commute',
      label: 'Commute & Alerts',
      meta: [
        parsed.transit.length > 0
          ? `${parsed.transit.length} mode${parsed.transit.length === 1 ? '' : 's'}`
          : null,
        parsed.alerts.length > 0
          ? `${parsed.alerts.length} alert${parsed.alerts.length === 1 ? '' : 's'}`
          : null,
      ]
        .filter(Boolean)
        .join(' · '),
    },
    {
      key: 'stay',
      label: 'Stay & Itinerary',
      meta: [
        parsed.stays.length > 0
          ? `${parsed.stays.length} stay${parsed.stays.length === 1 ? '' : 's'}`
          : null,
        parsed.plans.length > 0
          ? `${parsed.plans.length} plan${parsed.plans.length === 1 ? '' : 's'}`
          : null,
      ]
        .filter(Boolean)
        .join(' · '),
    },
    {
      key: 'explore',
      label: 'Explore & Links',
      meta: [
        parsed.explore.length > 0 ? `${parsed.explore.length} places` : null,
        parsed.links.length + parsed.phones.length > 0
          ? `${parsed.links.length + parsed.phones.length} resources`
          : null,
      ]
        .filter(Boolean)
        .join(' · '),
    },
  ];

  return (
    <div className="flex flex-col w-full">
      {/* Unified flush 3-tab bar inside the single Trip Plan pane */}
      <div
        role="tablist"
        aria-label="Trip plan sections"
        className="flex items-center gap-1 px-4 sm:px-5 border-b border-slate-200/70 bg-white/30 overflow-x-auto"
      >
        {paneTabs.map((tab) => {
          const isActive = activePane === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActivePane(tab.key)}
              className={`relative inline-flex items-center gap-2 px-3.5 sm:px-4 py-3 text-xs sm:text-sm font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0 border-b-2 -mb-px ${
                isActive
                  ? 'border-teal-700 text-teal-900 bg-white/40'
                  : 'border-transparent text-slate-600 hover:text-slate-950 hover:bg-white/25'
              }`}
            >
              <span>{tab.label}</span>
              {tab.meta && (
                <span
                  className={`text-[11px] font-medium tabular-nums ${
                    isActive ? 'text-teal-700/90' : 'text-slate-500'
                  }`}
                >
                  {tab.meta}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* PANE 1: Commute (first) → Alerts & Prerequisites (full width below) → Ask Question & Refresh Plan */}
      <div
        role="tabpanel"
        aria-label="Commute and Alerts"
        className={activePane === 'commute' ? 'p-4 sm:p-5 flex flex-col gap-5 w-full' : 'hidden'}
      >
          {/* Commute section (Cab / Bus / Train / Flight) — collapsible */}
      {parsed.transit.length > 0 && (() => {
        const safeIdx = Math.min(activeTransitIndex, parsed.transit.length - 1);
        const activeTr = parsed.transit[safeIdx] || parsed.transit[0];
        const visual = getTransitVisual(activeTr.modeKey);
        const topPickMode = parsed.transit.find((t) => t.topPick)?.modeLabel;
        const isCommuteOpen = openSections.commute;

        return (
          <section
            ref={commuteSectionRef}
            className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col gap-4 scroll-mt-20"
          >
            <button
              type="button"
              aria-expanded={isCommuteOpen}
              onClick={() => toggleSection('commute')}
              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">Commute</h3>
                <p className="text-xs text-slate-600 truncate">
                  {parsed.transit.length} travel mode{parsed.transit.length === 1 ? '' : 's'}
                  {topPickMode ? ` · ${topPickMode} top pick` : ''} · Outbound &amp; Return legs
                </p>
              </div>
              <span className="w-8 h-8 rounded-full bg-white/75 hover:bg-white border border-slate-200/80 flex items-center justify-center text-slate-700 shrink-0">
                {isCommuteOpen ? (
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                )}
              </span>
            </button>

            {isCommuteOpen && (
              <>
                {/* Mode tabs row + booking link on the right */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div
                    role="tablist"
                    aria-label="Travel mode options"
                    className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl glass-subpanel"
                  >
                {parsed.transit.map((tr, idx) => {
                  const isActive = idx === safeIdx;
                  const tabVisual = getTransitVisual(tr.modeKey);
                  return (
                    <button
                      key={`${tr.modeKey}-${idx}`}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      onClick={() => setActiveTransitIndex(idx)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-all whitespace-nowrap ${
                        isActive
                          ? 'bg-slate-900 text-white shadow-[0_8px_18px_-8px_rgba(15,23,42,0.55)]'
                          : 'text-slate-700 hover:text-slate-950 hover:bg-white/75'
                      }`}
                    >
                      <span className={isActive ? 'text-white' : 'text-teal-800'}>
                        {tabVisual.icon}
                      </span>
                      <span>{tr.modeLabel}</span>
                      {tr.topPick && (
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

              {activeTr.link && (
                <a
                  href={activeTr.link.href}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-subpanel hover:bg-white/90 text-xs font-semibold text-teal-800 hover:text-teal-950 transition-colors"
                >
                  {activeTr.link.official ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span className="truncate">Check / Book on {activeTr.link.label}</span>
                </a>
              )}
            </div>

            {/* Headline & optional Top Pick reason */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="w-8 h-8 rounded-xl bg-slate-900/6 border border-slate-200/80 flex items-center justify-center text-teal-800 shrink-0">
                  {visual.icon}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 truncate">
                    {activeTr.title}
                  </div>
                  {activeTr.topPick && activeTr.topPickReason && (
                    <div className="text-[11px] font-semibold text-teal-800">
                      Top Pick · {activeTr.topPickReason}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Full Outbound (From → To) AND Return (To → From) shown together compactly — space-wise 2-column card */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(
                [
                  {
                    directionLabel: 'Outbound · From → To',
                    accentClass: 'text-teal-800',
                    dotClass: 'bg-teal-600',
                    route: activeTr.outboundRoute,
                    time: activeTr.outboundTime,
                    cost: activeTr.outboundCost,
                    options: activeTr.outboundOptions,
                  },
                  {
                    directionLabel: 'Return · To → From',
                    accentClass: 'text-indigo-800',
                    dotClass: 'bg-indigo-600',
                    route: activeTr.returnRoute,
                    time: activeTr.returnTime,
                    cost: activeTr.returnCost,
                    options: activeTr.returnOptions,
                  },
                ] as const
              ).map((leg) => (
                <div
                  key={leg.directionLabel}
                  className="rounded-2xl bg-white/75 border border-white/95 shadow-[0_0_0_1px_rgba(15,23,42,0.055),inset_0_1px_0_rgba(255,255,255,0.95)] p-3.5 flex flex-col gap-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider ${leg.accentClass}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${leg.dotClass}`} aria-hidden="true" />
                      {leg.directionLabel}
                    </span>
                    {leg.cost && leg.options.length === 0 && (
                      <span className="text-[11px] font-bold text-slate-900 tabular-nums">
                        {leg.cost}
                      </span>
                    )}
                  </div>

                  {leg.options.length > 0 ? (
                    <div className="flex flex-col gap-1.5">
                      {leg.options.map((opt, oIdx) => (
                        <div
                          key={`${opt.name}-${oIdx}`}
                          className="rounded-xl bg-slate-50/90 border border-slate-200/80 px-2.5 py-2 flex flex-col gap-1"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-extrabold text-slate-900 leading-tight">
                              {opt.name}
                            </span>
                            {opt.fare && (
                              <span className="text-[10.5px] font-bold text-teal-900 bg-white border border-slate-200/85 px-1.5 py-0.5 rounded-md tabular-nums whitespace-nowrap shrink-0">
                                {opt.fare}
                              </span>
                            )}
                          </div>
                          {opt.route && (
                            <div className="text-[11px] font-medium text-slate-700 leading-snug flex items-start gap-1">
                              <MapPin className="w-3 h-3 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
                              <span>{opt.route}</span>
                            </div>
                          )}
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] tabular-nums">
                            {opt.timing && (
                              <span className="inline-flex items-center gap-1 font-mono font-bold text-slate-800">
                                <Clock className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                                <span>{opt.timing}</span>
                              </span>
                            )}
                            {opt.note && (
                              <span className="text-[10px] font-semibold text-amber-900">
                                {opt.note}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <>
                      <p className="text-xs sm:text-[13px] text-slate-900 leading-relaxed font-medium">
                        {leg.route}
                      </p>
                      <div className="mt-auto pt-2 border-t border-slate-900/8 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1 text-slate-600 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                          <span>{leg.time || 'Check live schedule'}</span>
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {leg.cost || 'Check fare'}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>

                {activeTr.bufferTip && (
                  <div className="rounded-xl bg-amber-50/90 border border-amber-300/80 px-3 py-2 flex items-start gap-2 text-[11.5px] text-amber-950 leading-snug">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <span className="font-bold text-amber-900">
                        {activeTr.modeKey === 'flight' ? 'Airport Buffer (4–5 hrs): ' : 'Boarding Buffer: '}
                      </span>
                      <span>{activeTr.bufferTip}</span>
                    </div>
                  </div>
                )}

                {activeTr.detail && (
                  <p className="text-xs text-slate-700 leading-relaxed px-1">
                    {activeTr.detail}
                  </p>
                )}
              </>
            )}
          </section>
        );
      })()}

      {/* Alerts & Prerequisites — full-width directly below Commute inside Pane 1 */}
      {parsed.alerts.length > 0 && (
        <section
          ref={alertsSectionRef}
          aria-label="Alerts, Precautions and Prerequisites"
          className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col gap-4 scroll-mt-20"
        >
          <button
            type="button"
            aria-expanded={openSections.alerts}
            onClick={() => toggleSection('alerts')}
            className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 leading-snug">
                  Alerts &amp; Prerequisites
                </h3>
                <p className="text-xs text-slate-600">
                  {parsed.alerts.length} item{parsed.alerts.length === 1 ? '' : 's'} flagged
                </p>
              </div>
            </div>
            <span className="w-8 h-8 rounded-full bg-white/75 hover:bg-white border border-slate-200/80 flex items-center justify-center text-slate-700 shrink-0">
              {openSections.alerts ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </span>
          </button>

          {openSections.alerts && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {parsed.alerts.map((alert, idx) => {
                const tone = getAlertTone(alert.category);
                return (
                  <article
                    key={`${alert.title}-${idx}`}
                    className={`w-full rounded-2xl border px-3.5 py-3 flex flex-col gap-1.5 ${tone.card}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${tone.dot}`}
                          aria-hidden="true"
                        />
                        <span className={`text-[11.5px] font-bold truncate ${tone.badge}`}>
                          {alert.category}
                        </span>
                      </div>
                      {alert.window && (
                        <span
                          className={`text-[10.5px] font-mono font-semibold tabular-nums shrink-0 ${tone.date}`}
                        >
                          {alert.window}
                        </span>
                      )}
                    </div>

                    {alert.title && (
                      <h4 className="text-xs font-bold text-slate-900 leading-snug">
                        {alert.title}
                      </h4>
                    )}
                    <p className="text-[11.5px] text-slate-700 leading-relaxed">
                      {alert.detail}
                    </p>

                    {alert.link && (
                      <a
                        href={alert.link.href}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-800 hover:text-teal-950 underline underline-offset-2 pt-0.5 w-fit"
                      >
                        {alert.link.official ? (
                          <ShieldCheck
                            className="w-3 h-3 text-emerald-700 shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate">{alert.link.label}</span>
                      </a>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Ask Question / Refresh Plan & Quick Answers live directly inside Pane 1 */}
      {claritySlot}

      {parsed.transit.length === 0 && parsed.alerts.length === 0 && !claritySlot && (
        <div className="glass-panel rounded-3xl p-8 text-center text-sm text-slate-600">
          No commute options or alerts were included in this trip plan.
        </div>
      )}
      </div>

      {/* PANE 2: Permanent Snapshot Switcher + Full-width Stay (top half) & Itinerary (bottom half) */}
      <div
        role="tabpanel"
        aria-label="Stay and Itinerary"
        className={activePane === 'stay' ? 'p-4 sm:p-5 flex flex-col gap-5 w-full' : 'hidden'}
      >
      {/* Permanent Append-Only Stay & Itinerary Snapshot Strip (no delete — revisit any generated iteration anytime) */}
      <div className="glass-panel rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <History className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
          <span className="text-xs font-bold text-slate-900 whitespace-nowrap">
            Snapshots ({orderedSnapshots.length + 1})
          </span>
          <span className="hidden sm:inline text-[11px] text-slate-500">
            · Tabs 1 &amp; 3 stay fixed · Switch anytime without re-running
          </span>
        </div>

        <div
          role="tablist"
          aria-label="Saved Stay and Itinerary snapshots"
          className="flex items-center gap-1.5 overflow-x-auto max-w-full pb-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={!activeAnchoredCache}
            onClick={() => {
              if (onSelectSnapshot) {
                onSelectSnapshot(undefined);
              } else {
                onResetPreferredStay?.();
              }
            }}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
              !activeAnchoredCache
                ? 'bg-teal-700 text-white border-teal-800'
                : 'bg-white/80 hover:bg-white text-slate-800 border-slate-200/90'
            }`}
          >
            Snapshot 1 · Default
          </button>

          {orderedSnapshots.map((snap) => {
            const isSelected = activeAnchoredCache?.snapshotId === snap.snapshotId;
            return (
              <button
                key={snap.snapshotId}
                type="button"
                role="tab"
                aria-selected={isSelected}
                title={`Saved ${new Date(snap.updatedAt).toLocaleString()}`}
                onClick={() => onSelectSnapshot?.(snap.snapshotId)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums max-w-[260px] ${
                  isSelected
                    ? 'bg-teal-700 text-white border-teal-800'
                    : 'bg-white/80 hover:bg-white text-slate-800 border-slate-200/90'
                }`}
              >
                <span className="truncate">
                  Snapshot {snap.snapshotNumber} · {snap.stayName}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3-Tab Multi-Stay Comparison: Below Budget | On Par | Little More (+10–30% max) */}
      {parsed.stays.length > 0 && (() => {
        const tabs: Array<{ key: StayTierKey; label: string; hint: string; count: number }> = [
          {
            key: 'below',
            label: 'Below Budget',
            hint: '~20–40% under',
            count: parsed.stays.filter((s) => s.tierKey === 'below').length,
          },
          {
            key: 'within',
            label: 'On Par',
            hint: 'Target budget',
            count: parsed.stays.filter((s) => s.tierKey === 'within').length,
          },
          {
            key: 'above',
            label: 'Little More',
            hint: '+10–30% max',
            count: parsed.stays.filter((s) => s.tierKey === 'above').length,
          },
        ];
        const effectiveTab: StayTierKey =
          tabs.find((t) => t.key === activeStayTab && t.count > 0)?.key ||
          tabs.find((t) => t.key === 'within' && t.count > 0)?.key ||
          tabs.find((t) => t.count > 0)?.key ||
          'within';
        const visibleStays = parsed.stays.filter((s) => s.tierKey === effectiveTab);
        const isStayOpen = openSections.stay;

        return (
          <section
            ref={staySectionRef}
            className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col gap-3.5 scroll-mt-20"
          >
            <button
              type="button"
              aria-expanded={isStayOpen}
              onClick={() => toggleSection('stay')}
              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
            >
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">Stay</h3>
                <p className="text-xs text-slate-600 truncate">
                  {parsed.stays.length} option{parsed.stays.length === 1 ? '' : 's'} · Star to optimize itinerary · Tap &gt; to flip for details &amp; booking
                </p>
              </div>
              <span className="w-8 h-8 rounded-full bg-white/75 hover:bg-white border border-slate-200/80 flex items-center justify-center text-slate-700 shrink-0">
                {isStayOpen ? (
                  <ChevronUp className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4" aria-hidden="true" />
                )}
              </span>
            </button>

            {isStayOpen && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div
                    role="tablist"
                    aria-label="Stay budget tiers"
                    className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl glass-subpanel"
                  >
                    {tabs.map((tab) => {
                      const isActive = effectiveTab === tab.key;
                      const disabled = tab.count === 0;
                      return (
                        <button
                          key={tab.key}
                          role="tab"
                          type="button"
                          disabled={disabled}
                          aria-selected={isActive}
                          onClick={() => setActiveStayTab(tab.key)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                            isActive
                              ? 'bg-slate-900 text-white shadow-[0_8px_18px_-8px_rgba(15,23,42,0.55)] cursor-pointer'
                              : disabled
                                ? 'text-slate-400 opacity-55 cursor-not-allowed'
                                : 'text-slate-700 hover:text-slate-950 hover:bg-white/75 cursor-pointer'
                          }`}
                        >
                          <span>{tab.label}</span>
                          <span
                            className={`text-[10px] font-semibold ${
                              isActive ? 'text-white/75' : 'text-slate-500'
                            }`}
                          >
                            ({tab.count})
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <span className="text-[11px] font-medium text-slate-600">
                    {tabs.find((t) => t.key === effectiveTab)?.hint} · approx rates, check live before booking
                  </span>
                </div>

                <div
                  className={`grid grid-cols-1 gap-3 ${
                    visibleStays.length >= 3
                      ? 'sm:grid-cols-2 lg:grid-cols-3'
                      : visibleStays.length === 2
                        ? 'sm:grid-cols-2 lg:grid-cols-3'
                        : 'sm:max-w-[300px]'
                  }`}
                >
                  {visibleStays.map((stay, idx) => renderStayCard(stay, idx, false))}
                </div>
              </>
            )}
          </section>
        );
      })()}

      {/* Itinerary (MOVING weather + time-of-day 3D translucent cards) — collapsible */}
      {parsed.plans.length > 0 && activePlan && (
        <section
          ref={tourSectionRef}
          className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col gap-3 scroll-mt-20"
        >
          <button
            type="button"
            aria-expanded={openSections.itinerary}
            onClick={() => toggleSection('itinerary')}
            className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">Itinerary</h3>
              <p className="text-xs text-slate-600 truncate">
                {parsed.plans.length} plan{parsed.plans.length === 1 ? '' : 's'} · {activePlan.stops.length} stop
                {activePlan.stops.length === 1 ? '' : 's'} in {activePlanShortLabel}
                {activeAnchoredCache
                  ? ` · Tailored to ${activeAnchoredCache.stayName}`
                  : ' · Standard plan (star a stay above to optimize around it)'}
              </p>
            </div>
            <span className="w-8 h-8 rounded-full bg-white/75 hover:bg-white border border-slate-200/80 flex items-center justify-center text-slate-700 shrink-0">
              {openSections.itinerary ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </span>
          </button>

          {openSections.itinerary && (
            <>
              {/* Background Stay-Anchor Optimization Status */}
              {reanchoringStayId && (
                <div
                  role="status"
                  aria-live="polite"
                  className="rounded-2xl bg-amber-50/90 border border-amber-300/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-amber-950"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Hourglass className="w-4 h-4 animate-spin text-amber-700 shrink-0" aria-hidden="true" />
                    <span className="font-semibold">
                      Re-optimizing itinerary, safety &amp; nightlife around your starred hotel in background...
                    </span>
                    <span className="font-mono tabular-nums font-bold text-amber-900">
                      {formatElapsedDuration(reanchoringSeconds)}
                    </span>
                  </div>
                  <span className="text-[11px] text-amber-900/85">
                    Zero personal data sent · logged in Escalations
                  </span>
                </div>
              )}

              {reanchorError && !reanchoringStayId && (
                <div className="rounded-2xl bg-red-50/85 border border-red-200/85 px-4 py-2.5 text-xs text-red-900 flex flex-wrap items-center justify-between gap-2">
                  <span>{reanchorError}</span>
                  {onResetPreferredStay && (
                    <button
                      type="button"
                      onClick={onResetPreferredStay}
                      className="font-semibold underline whitespace-nowrap cursor-pointer"
                    >
                      Keep Standard Plan
                    </button>
                  )}
                </div>
              )}

              {/* Active Preferred Stay Intelligence Card (Time Management, Night Safety & Nightlife) */}
              {activeAnchoredCache && (
                <div className="rounded-2xl bg-gradient-to-br from-amber-50/90 via-white/90 to-teal-50/75 border border-amber-300/80 p-4 flex flex-col gap-3 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-amber-200/70">
                    <div className="flex items-center gap-2 min-w-0">
                      <Star className="w-4 h-4 fill-amber-500 text-amber-600 shrink-0" aria-hidden="true" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          Preferred Stay Active: {activeAnchoredCache.stayName}
                        </div>
                        <div className="text-[11px] text-slate-600 truncate">
                          {[activeAnchoredCache.stayArea, activeAnchoredCache.stayTierLabel]
                            .filter(Boolean)
                            .join(' · ') || 'Itinerary re-sequenced around this hotel'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {onRebuildPreferredStay && (() => {
                        const matchedStay = parsed.stays.find(
                          (st) => buildStayId(st.tierKey, st.name) === activeAnchoredCache.stayId,
                        );
                        if (!matchedStay) return null;
                        return (
                          <button
                            type="button"
                            disabled={Boolean(reanchoringStayId)}
                            onClick={() =>
                              onRebuildPreferredStay({
                                stayId: activeAnchoredCache.stayId,
                                tierKey: matchedStay.tierKey,
                                tierLabel: matchedStay.tierLabel,
                                name: matchedStay.name,
                                area: matchedStay.area,
                                price: matchedStay.price,
                                perks: matchedStay.matchedPerks,
                                commuteNote: matchedStay.commuteNote,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/90 hover:bg-white border border-slate-300/80 text-[11px] font-semibold text-slate-800 cursor-pointer whitespace-nowrap disabled:opacity-45"
                          >
                            <Sparkles className="w-3 h-3 text-teal-700" aria-hidden="true" />
                            <span>Re-run</span>
                          </button>
                        );
                      })()}
                      {onResetPreferredStay && (
                        <button
                          type="button"
                          onClick={onResetPreferredStay}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/90 hover:bg-white border border-amber-300/85 text-[11px] font-semibold text-amber-950 cursor-pointer whitespace-nowrap"
                        >
                          <RotateCcw className="w-3 h-3" aria-hidden="true" />
                          <span>Standard Plan</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {activeAnchoredCache.insight && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
                      {activeAnchoredCache.insight.timeVerdict && (
                        <div className="rounded-xl bg-white/85 border border-slate-200/80 p-3 flex flex-col gap-1">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-teal-900">
                            <Clock className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                            <span>Time Management</span>
                          </div>
                          <p className="text-[11.5px] text-slate-700 leading-relaxed">
                            {activeAnchoredCache.insight.timeVerdict}
                          </p>
                        </div>
                      )}
                      {(activeAnchoredCache.insight.nightSafety || activeAnchoredCache.insight.returnCutoff) && (
                        <div className="rounded-xl bg-white/85 border border-slate-200/80 p-3 flex flex-col gap-1">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-900">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" aria-hidden="true" />
                            <span>Night Travel Safety</span>
                          </div>
                          {activeAnchoredCache.insight.returnCutoff && (
                            <div className="text-[11px] font-semibold text-amber-900">
                              Safe return: {activeAnchoredCache.insight.returnCutoff}
                            </div>
                          )}
                          {activeAnchoredCache.insight.nightSafety && (
                            <p className="text-[11.5px] text-slate-700 leading-relaxed">
                              {activeAnchoredCache.insight.nightSafety}
                            </p>
                          )}
                        </div>
                      )}
                      {activeAnchoredCache.insight.nightlife && (
                        <div className="rounded-xl bg-white/85 border border-slate-200/80 p-3 flex flex-col gap-1">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-900">
                            <Moon className="w-3.5 h-3.5 text-indigo-700 shrink-0" aria-hidden="true" />
                            <span>Nearby Nightlife &amp; Evenings</span>
                          </div>
                          <p className="text-[11.5px] text-slate-700 leading-relaxed">
                            {activeAnchoredCache.insight.nightlife}
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {activeAnchoredCache.insight && activeAnchoredCache.insight.tips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-700 pt-1">
                      {activeAnchoredCache.insight.tips.map((tip, tIdx) => (
                        <span key={tIdx} className="inline-flex items-start gap-1.5">
                          <span aria-hidden="true" className="text-amber-600 font-bold">·</span>
                          <span>{tip}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1">
                  {staysMatchingActivePlan.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-slate-700">
                        Stays near {activePlanShortLabel}:
                      </span>
                      {staysMatchingActivePlan.map((st, sIdx) => (
                        <button
                          key={`${st.name}-${sIdx}`}
                          type="button"
                          onClick={() => {
                            setActiveStayTab(st.tierKey);
                            setOpenSections((prev) => ({ ...prev, stay: true }));
                            window.setTimeout(() => {
                              staySectionRef.current?.scrollIntoView({
                                behavior: 'smooth',
                                block: 'start',
                              });
                            }, 50);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/75 hover:bg-white border border-white/90 text-[10.5px] font-semibold text-slate-800 cursor-pointer transition-colors"
                        >
                          <MapPin className="w-2.5 h-2.5 text-teal-700 shrink-0" aria-hidden="true" />
                          <span className="max-w-[160px] truncate">{st.name}</span>
                        </button>
                      ))}
                    </div>
                  )}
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

                  <button
                    type="button"
                    onClick={() => setTourGuardianPlanIndex(activePlanIndex)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors"
                  >
                    <Radio className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Live Prompt</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowTimelineModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors shadow-[0_8px_18px_-10px_rgba(15,23,42,0.55)]"
                  >
                    <GitCommitHorizontal className="w-3.5 h-3.5 text-teal-300 shrink-0" aria-hidden="true" />
                    <span>Timeline View</span>
                  </button>
                </div>
              </div>

              <MovingCardStrip
                playing={planMotionPlaying}
                direction="left"
                itemCount={activePlan.stops.length}
                ariaLabel="Itinerary"
                renderItems={(duplicate) =>
                  activePlan.stops.map((stop, idx) =>
                    renderStopCard(stop, `${activePlan.id}-${duplicate ? 'dup' : 'orig'}-${idx}`, duplicate),
                  )
                }
              />
            </>
          )}
        </section>
      )}

      {parsed.stays.length === 0 && parsed.plans.length === 0 && (
        <div className="glass-panel rounded-3xl p-8 text-center text-sm text-slate-600">
          No stay or itinerary options were included in this trip plan.
        </div>
      )}
      </div>

      {/* PANE 3: What to Explore & Useful Links / Contacts */}
      <div
        role="tabpanel"
        aria-label="Explore and Links"
        className={activePane === 'explore' ? 'p-4 sm:p-5 flex flex-col gap-5 w-full' : 'hidden'}
      >
      {/* What to Explore (MOVING compact stamp-thumbnail cards) — collapsible */}
      {parsed.explore.length > 0 && (
        <section
          ref={exploreSectionRef}
          className="glass-panel rounded-3xl p-4 sm:p-5 flex flex-col gap-3 scroll-mt-20"
        >
          <button
            type="button"
            aria-expanded={openSections.explore}
            onClick={() => toggleSection('explore')}
            className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900">What to Explore</h3>
              <p className="text-xs text-slate-600 truncate">
                {parsed.explore.length} must-do pick{parsed.explore.length === 1 ? '' : 's'} · hover to pause
              </p>
            </div>
            <span className="w-8 h-8 rounded-full bg-white/75 hover:bg-white border border-slate-200/80 flex items-center justify-center text-slate-700 shrink-0">
              {openSections.explore ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </span>
          </button>

          {openSections.explore && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {refreshExploreError ? (
                  <p className="text-[11px] font-medium text-rose-700 bg-rose-50/90 border border-rose-200 rounded-lg px-2.5 py-1">
                    {refreshExploreError}
                  </p>
                ) : (
                  <span className="text-[11px] text-slate-500">
                    Links &amp; public contacts appear on cards when verified
                  </span>
                )}

                <div className="flex items-center gap-2 ml-auto">
                  {onRefreshExplore && (
                    <button
                      type="button"
                      disabled={refreshingExplore}
                      onClick={() => onRefreshExplore(parsed.explore, tripDestHint)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${refreshingExplore ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>{refreshingExplore ? 'Refreshing…' : 'Refresh Explore'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setExplorePlaying((prev) => !prev)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-subpanel hover:bg-white/90 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    {explorePlaying ? (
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
                playing={explorePlaying}
                direction="right"
                itemCount={parsed.explore.length}
                ariaLabel="What to Explore"
                renderItems={(duplicate) =>
                  parsed.explore.map((item, idx) => renderExploreCard(item, idx, duplicate))
                }
              />
            </>
          )}
        </section>
      )}

      {/* Useful Links & Contacts (strictly safe HTTPS links + sanitized phones) — collapsible */}
      {(parsed.links.length > 0 || parsed.phones.length > 0 || parsed.blockedLinkCount > 0) && (
        <section
          ref={resourcesSectionRef}
          className="glass-panel rounded-2xl p-5 flex flex-col gap-4 scroll-mt-20"
        >
          <button
            type="button"
            aria-expanded={openSections.resources}
            onClick={() => toggleSection('resources')}
            className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Compass className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900">Useful Links &amp; Contacts</h3>
                <p className="text-xs text-slate-600 truncate">
                  {parsed.links.length} link{parsed.links.length === 1 ? '' : 's'}
                  {parsed.phones.length > 0 ? ` · ${parsed.phones.length} phone${parsed.phones.length === 1 ? '' : 's'}` : ''}
                  {parsed.blockedLinkCount > 0
                    ? ` · ${parsed.blockedLinkCount} untrusted blocked`
                    : ''}
                </p>
              </div>
            </div>
            <span className="w-8 h-8 rounded-full bg-white/75 hover:bg-white border border-slate-200/80 flex items-center justify-center text-slate-700 shrink-0">
              {openSections.resources ? (
                <ChevronUp className="w-4 h-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4" aria-hidden="true" />
              )}
            </span>
          </button>

          {openSections.resources && (
            <>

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
            </>
          )}
        </section>
      )}

      {parsed.explore.length === 0 &&
        parsed.links.length === 0 &&
        parsed.phones.length === 0 &&
        parsed.blockedLinkCount === 0 && (
          <div className="glass-panel rounded-3xl p-8 text-center text-sm text-slate-600">
            No explore highlights or useful links were included in this trip plan.
          </div>
        )}
      </div>

      {/* Sleek Side-by-Side Comparison Timeline Modal (shows Plan A & Plan B on the same screen!) */}
      {showTimelineModal && parsed.plans.length > 0 && (() => {
        const planAccentClasses = [
          {
            badge: 'bg-teal-700 text-white',
            border: 'border-teal-200/85',
            barStart: '#0f766e',
          },
          {
            badge: 'bg-indigo-700 text-white',
            border: 'border-indigo-200/85',
            barStart: '#4338ca',
          },
          {
            badge: 'bg-slate-800 text-white',
            border: 'border-slate-200/85',
            barStart: '#1e293b',
          },
        ];

        const isBreakOrFillerStop = (stop: TripTimelineStop): boolean => {
          const loc = stop.location.trim();
          const combined = `${loc} ${stop.todo}`.toLowerCase();
          if (
            /^(?:quick\s+|short\s+|hotel\s+|resort\s+|overnight\s+|morning\s+|evening\s+|afternoon\s+)?(?:break|rest|lunch|breakfast|dinner|tea|coffee|snack|snacks|freshen[- ]?up|refresh|relax|free\s*time|leisure|sleep|nap|check[- ]?in|check[- ]?out|halt|stopover|pit\s*stop)(?:\s*(?:&|and|\/|-|at|in)\s*(?:rest|break|freshen[- ]?up|refresh|relax|sleep|lunch|dinner|breakfast|tea|coffee|hotel|resort|room|stay))*$/i.test(
              loc,
            )
          ) {
            return true;
          }
          if (
            /\b(lunch\s*break|breakfast\s*break|dinner\s*break|tea\s*break|coffee\s*break|bio\s*break|short\s*break|rest\s*break|snack\s*break|refresh(?:ment)?\s*break|comfort\s*break|quick\s*break|freshen\s*up|hotel\s*check[- ]?in|resort\s*check[- ]?in|check[- ]?out\s*(?:&|and)?\s*pack|overnight\s*(?:rest|sleep|stay|halt)|free\s*time|leisure\s*break|buffer\s*time|baggage\s*drop|pit\s*stop|rest\s*at\s*(?:hotel|resort|stay|homestay))\b/i.test(
              combined,
            )
          ) {
            return true;
          }
          return false;
        };

        const matchTimelineCategoryText = (text: string) => {
          if (/\b(toy\s*train|railway|ropeway|cable\s*car|gondola|tram|funicular|heritage\s*train)\b/.test(text)) {
            return { key: 'ride', label: 'Special Ride', color: '#4338ca', Icon: TrainFront };
          }
          if (/\b(hotel|resort|homestay|hostel|villa|cottage|lodge|guest\s*house|check[- ]?in|check[- ]?out|stay)\b/.test(text)) {
            return { key: 'stay', label: 'Stay', color: '#b45309', Icon: Home };
          }
          if (/\b(temple|shrine|church|mosque|ashram|monastery|pilgrim|fort|palace|museum|memorial|heritage|stupa|cathedral)\b/.test(text)) {
            return { key: 'temple', label: 'Temple & Heritage', color: '#9a3412', Icon: Landmark };
          }
          if (/\b(falls|waterfall|waterfalls|lake|river|beach|sea|shore|bay|island|cruise|boat|ferry|jetty|backwater|houseboat|kayak)\b/.test(text)) {
            return { key: 'water', label: 'Water & Falls', color: '#0369a1', Icon: Waves };
          }
          if (/\b(valley|mountain|hill|peak|ridge|cliff|trek|trekking|trail|viewpoint|point|ghat|summit|pass)\b/.test(text)) {
            return { key: 'valley', label: 'Valley & Trek', color: '#047857', Icon: Mountain };
          }
          if (/\b(park|garden|botanical|forest|woods|sanctuary|tea\s*estate|coffee\s*estate|plantation|reserve|meadow|orchard|pine)\b/.test(text)) {
            return { key: 'nature', label: 'Garden & Forest', color: '#15803d', Icon: Trees };
          }
          if (/\b(market|bazaar|bazar|shopping|mall|souvenir|street\s*shop|flea|handloom|factory\s*outlet)\b/.test(text)) {
            return { key: 'market', label: 'Market', color: '#6d28d9', Icon: ShoppingBag };
          }
          if (/\b(restaurant|cafe|bakery|bistro|eatery|dining|dine|food|biryani|dosa|thali|tiffin|street\s*food|dinner|lunch|breakfast|pub|bar|lounge|brewery)\b/.test(text)) {
            return { key: 'food', label: 'Dining', color: '#be123c', Icon: Utensils };
          }
          if (/\b(sunset|dusk)\b/.test(text)) {
            return { key: 'sunset', label: 'Sunset', color: '#c2410c', Icon: Sunset };
          }
          if (/\b(sunrise|dawn)\b/.test(text)) {
            return { key: 'sunrise', label: 'Sunrise', color: '#c2410c', Icon: Sunrise };
          }
          if (/\b(show|safari|zoo|aquarium|theme\s*park|amusement|entry|ticket|theater|cinema|club|casino)\b/.test(text)) {
            return { key: 'ticket', label: 'Attraction', color: '#5b21b6', Icon: Ticket };
          }
          return null;
        };

        const pickTimelineCategory = (stop: TripTimelineStop) => {
          // Match the place name FIRST so a hotel/valley whose note mentions "coffee nearby" keeps its true pin!
          return (
            matchTimelineCategoryText(stop.location.toLowerCase()) ||
            matchTimelineCategoryText(stop.todo.toLowerCase()) || {
              key: 'place',
              label: 'Place',
              color: '#0f3d75',
              Icon: MapPin,
            }
          );
        };

        const plansToDisplay =
          timelineCompareMode === 'all' || parsed.plans.length === 1
            ? parsed.plans.map((pl, idx) => ({ plan: pl, idx }))
            : parsed.plans
                .map((pl, idx) => ({ plan: pl, idx }))
                .filter(({ idx }) => idx === timelineCompareMode);

        const activeHotelName = activeAnchoredCache?.stayName;

        const renderPlanTrack = (plan: TripTourPlan, planIdx: number) => {
          const accent = planAccentClasses[planIdx % planAccentClasses.length];
          const filteredStops = plan.stops.filter((s) => !isBreakOrFillerStop(s));
          const timelineStops = filteredStops.length > 0 ? filteredStops : plan.stops;
          const hiddenBreakCount = plan.stops.length - timelineStops.length;

          const dayTransitTotals: Array<{ dayLabel: string; minutes: number; km: number }> = [];
          const dayTotalsMap = new Map<string, { dayLabel: string; minutes: number; km: number }>();
          timelineStops.forEach((stop, idx) => {
            if (idx >= timelineStops.length - 1) return;
            const nextStop = timelineStops[idx + 1];
            const d1 = resolveStopDateInfo(stop.day, tripStartDate, idx);
            const d2 = resolveStopDateInfo(nextStop.day, tripStartDate, idx + 1);
            const leg = buildLegCommute(stop, nextStop, d1, d2, tripDestHint);
            if (leg && leg.kind !== 'next-day' && (leg.durationMinutes || leg.distanceKm)) {
              const label = d1.dayShort || d1.dateLabel;
              const prev = dayTotalsMap.get(d1.dayKey) || { dayLabel: label, minutes: 0, km: 0 };
              prev.minutes += leg.durationMinutes || 0;
              prev.km += leg.distanceKm || 0;
              dayTotalsMap.set(d1.dayKey, prev);
            }
          });
          dayTotalsMap.forEach((val) => {
            if (val.minutes > 0 || val.km > 0) dayTransitTotals.push(val);
          });

          return (
            <section
              key={plan.id}
              aria-label={plan.name}
              className="fb-timeline-glass-track rounded-3xl px-4 sm:px-5 py-3.5 w-fit min-w-full"
            >
              {/* Sticky Track Header stays visible while scrolling horizontally */}
              <div className="sticky left-0 z-10 w-fit max-w-[calc(100vw-4.5rem)] flex flex-wrap items-center gap-x-3 gap-y-1.5 pb-2.5 border-b border-white/65">
                <span className={`px-2.5 py-0.5 rounded-lg text-[10.5px] font-extrabold tracking-wide whitespace-nowrap shadow-xs ${accent.badge}`}>
                  {getPlanShortLabel(plan, planIdx)}
                </span>
                <span className="text-sm font-extrabold text-slate-900 truncate max-w-[280px] sm:max-w-md">
                  {plan.name.replace(/^Plan\s+[A-Z]\s*[—–:-]\s*/i, '')}
                </span>
                <span className="text-[11px] font-medium text-slate-600 whitespace-nowrap tabular-nums">
                  {timelineStops.length} stop{timelineStops.length === 1 ? '' : 's'}
                  {hiddenBreakCount > 0 ? ` · ${hiddenBreakCount} break${hiddenBreakCount === 1 ? '' : 's'} hidden` : ''}
                </span>
                {dayTransitTotals.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[10.5px] font-semibold text-slate-700 tabular-nums">
                    <span className="inline-flex items-center gap-1 text-slate-500 font-medium">
                      <Clock className="w-3 h-3" aria-hidden="true" />
                      <span>Transit:</span>
                    </span>
                    {dayTransitTotals.map((dt) => {
                      const parts = [
                        dt.minutes > 0 ? formatTotalTravelMinutes(dt.minutes) : '',
                        dt.km > 0 ? formatTotalDistanceKm(dt.km) : '',
                      ].filter(Boolean);
                      return (
                        <span key={dt.dayLabel} className="whitespace-nowrap">
                          {dt.dayLabel}: <strong className="text-slate-900">{parts.join(' · ')}</strong>
                        </span>
                      );
                    })}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setTourGuardianPlanIndex(planIdx)}
                  className="fb-theme-btn inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-[10.5px] font-bold cursor-pointer transition-all hover:opacity-95 whitespace-nowrap shadow-xs"
                >
                  <Radio className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{getPlanShortLabel(plan, planIdx)} Live Prompt</span>
                </button>
              </div>

              {/* Compact Single-Row Glassy Route Track (one meaningful category pin per stop) */}
              <div className="flex items-start w-max pt-3 pb-1">
                {/* Start Anchor */}
                {activeHotelName ? (
                  <div className="w-[108px] shrink-0 flex flex-col items-center">
                    <div className="h-10 w-full flex items-center relative">
                      <div className="fb-timeline-rail-bar w-1/2 ml-auto h-1.5 bg-amber-500/70 rounded-l-full" />
                      <div
                        title={`Start Stay: ${activeHotelName}`}
                        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 fb-timeline-node-orb w-8 h-8 rounded-full bg-amber-600 text-white flex items-center justify-center"
                      >
                        <Home className="w-3.5 h-3.5" aria-hidden="true" />
                      </div>
                    </div>
                    <div className="fb-timeline-glass-stop rounded-xl px-2 py-1.5 mt-1.5 w-[100px] text-center">
                      <div className="text-[9px] font-bold text-amber-800 leading-none">Start Stay</div>
                      <div className="text-[10px] font-bold text-slate-900 line-clamp-2 leading-tight mt-0.5">
                        {activeHotelName}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="h-10 flex items-center shrink-0">
                    <div aria-hidden="true" className="w-3 h-1.5 rounded-l-full bg-white/70" />
                  </div>
                )}

                {timelineStops.map((stop, idx) => {
                  const category = pickTimelineCategory(stop);
                  const Icon = category.Icon;
                  const dateInfo = resolveStopDateInfo(stop.day, tripStartDate, idx);
                  const timeSlot = formatTimeSlotDisplay(stop.time, stop.duration);
                  const nextStop = idx < timelineStops.length - 1 ? timelineStops[idx + 1] : null;
                  const nextDateInfo = nextStop
                    ? resolveStopDateInfo(nextStop.day, tripStartDate, idx + 1)
                    : null;
                  const nextColor = nextStop ? pickTimelineCategory(nextStop).color : category.color;
                  const leg =
                    nextStop && nextDateInfo
                      ? buildLegCommute(stop, nextStop, dateInfo, nextDateInfo, tripDestHint)
                      : null;
                  const href =
                    stop.link?.href ||
                    `https://www.google.com/search?q=${encodeURIComponent(stop.location)}`;

                  const LegIcon =
                    leg?.kind === 'walk'
                      ? Footprints
                      : leg?.kind === 'boat'
                        ? Ship
                        : leg?.kind === 'bus'
                          ? Bus
                          : leg?.kind === 'train'
                            ? TrainFront
                            : Car;

                  const moverAnimClass =
                    leg?.kind === 'walk'
                      ? 'fb-transit-mover-walk'
                      : leg?.kind === 'boat'
                        ? 'fb-transit-mover-boat'
                        : leg?.kind === 'bus' || leg?.kind === 'train'
                          ? 'fb-transit-mover-rail'
                          : 'fb-transit-mover-cab';

                  return (
                    <React.Fragment key={`${plan.id}-${stop.location}-${idx}`}>
                      <div className="w-[156px] sm:w-[168px] shrink-0 flex flex-col items-center">
                        {/* Single Category-Coded Pin sitting directly on the sleek glass route line */}
                        <div className="h-10 w-full flex items-center relative">
                          <div
                            aria-hidden="true"
                            style={{
                              background: `linear-gradient(90deg, ${idx === 0 && !activeHotelName ? 'transparent' : `${category.color}66`} 0%, ${category.color}88 50%, ${nextStop ? `${nextColor}66` : 'transparent'} 100%)`,
                            }}
                            className="w-full h-1.5"
                          />
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            title={`${category.label}: ${stop.location}${timeSlot ? ` · ${timeSlot}` : ''}`}
                            aria-label={`${category.label}: ${dateInfo.dateLabel}${timeSlot ? `, ${timeSlot}` : ''}: ${stop.location}`}
                            style={{ backgroundColor: category.color }}
                            className="fb-timeline-node-orb absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9 rounded-full flex items-center justify-center text-white z-10"
                          >
                            <Icon className="w-4 h-4 stroke-[2]" aria-hidden="true" />
                          </a>
                        </div>

                        {/* Compact Frosted Stop Card */}
                        <div className="fb-timeline-glass-stop rounded-2xl px-2.5 py-2 mt-1.5 w-[148px] sm:w-[160px] flex flex-col items-center text-center">
                          <div className="flex items-center justify-center gap-1 leading-none text-[10px] tabular-nums">
                            {dateInfo.dayShort && dateInfo.dayShort !== dateInfo.dateLabel && (
                              <span className="font-semibold text-slate-500">
                                {dateInfo.dayShort}
                              </span>
                            )}
                            {dateInfo.dayShort && dateInfo.dayShort !== dateInfo.dateLabel && (
                              <span className="text-slate-300" aria-hidden="true">·</span>
                            )}
                            <span style={{ color: category.color }} className="font-extrabold">
                              {dateInfo.dateLabel}
                            </span>
                          </div>
                          {timeSlot && (
                            <div className="mt-0.5 text-[9.5px] font-bold font-mono text-slate-800 tabular-nums whitespace-nowrap leading-none">
                              {timeSlot}
                            </div>
                          )}
                          <a
                            href={href}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="text-[11px] font-extrabold text-slate-900 hover:underline leading-snug mt-1 line-clamp-2 max-w-full"
                            title={stop.location}
                          >
                            {stop.location}
                          </a>
                          <span
                            style={{ color: category.color }}
                            className="text-[9px] font-semibold leading-none mt-0.5"
                          >
                            {category.label}
                          </span>
                          {stop.todo && (
                            <p className="text-[9px] text-slate-600 leading-snug mt-1 line-clamp-2" title={stop.todo}>
                              {stop.todo}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Compact Animated Glass Transit Connector */}
                      {leg && (
                        <div className="w-[116px] sm:w-[126px] shrink-0 flex flex-col items-center px-0.5">
                          <div className="h-10 w-full flex items-center justify-center">
                            {leg.kind === 'next-day' ? (
                              <div className="fb-transit-lane fb-transit-lane-nextday flex items-center justify-center px-1.5">
                                <span
                                  className="text-[9px] font-bold text-slate-600 leading-none whitespace-nowrap tabular-nums"
                                  title={`Next day: ${leg.label}`}
                                >
                                  {leg.detail || 'Next day'}
                                </span>
                              </div>
                            ) : (
                              <a
                                href={leg.href || '#'}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                aria-label={`Open directions: ${leg.label}${leg.detail ? ` · ${leg.detail}` : ''}`}
                                className={`fb-transit-lane block cursor-pointer ${
                                  leg.durationMinutes !== undefined && leg.durationMinutes >= 45
                                    ? 'fb-transit-lane-long'
                                    : leg.kind === 'walk'
                                      ? 'fb-transit-lane-walk'
                                      : ''
                                }`}
                                style={{
                                  ['--fb-lane-end' as string]: '116px',
                                  boxShadow: `inset 0 0 0 1px rgba(255,255,255,0.5), 0 4px 12px -6px ${nextColor}55`,
                                }}
                              >
                                <span className="fb-transit-dash-track" aria-hidden="true" />
                                <span
                                  className={`fb-transit-mover ${moverAnimClass}`}
                                  style={{ animationDelay: `${(idx * 0.45) % 2.4}s` }}
                                  aria-hidden="true"
                                >
                                  <LegIcon
                                    className={`w-3 h-3 shrink-0 ${
                                      leg.durationMinutes !== undefined && leg.durationMinutes >= 45
                                        ? 'text-amber-700'
                                        : leg.kind === 'walk'
                                          ? 'text-emerald-700'
                                          : 'text-sky-700'
                                    }`}
                                  />
                                </span>
                              </a>
                            )}
                          </div>

                          <div className="mt-1.5 flex flex-col items-center gap-0.5 text-center">
                            {leg.kind !== 'next-day' && (
                              <a
                                href={leg.href || '#'}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                title={`${leg.label}${leg.detail ? ` (${leg.detail})` : ''} from ${stop.location} to ${nextStop?.location || ''} — open Google Maps directions`}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg border text-[9px] font-bold whitespace-nowrap tabular-nums transition-colors cursor-pointer ${
                                  leg.durationMinutes !== undefined && leg.durationMinutes >= 45
                                    ? 'bg-amber-50/85 hover:bg-amber-100/90 border-amber-300/90 text-amber-950'
                                    : leg.kind === 'walk'
                                      ? 'bg-emerald-50/85 hover:bg-white/95 border-emerald-300/90 text-emerald-900'
                                      : 'bg-white/75 hover:bg-white/95 border-white/90 text-slate-800'
                                }`}
                              >
                                <span>
                                  {leg.label}
                                  {leg.detail ? ` · ${leg.detail}` : ''}
                                </span>
                              </a>
                            )}
                            {leg.durationMinutes !== undefined && leg.durationMinutes >= 45 && leg.kind !== 'next-day' && (
                              <span className="text-[8.5px] font-semibold text-amber-800 whitespace-nowrap leading-none">
                                Long leg
                              </span>
                            )}
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}

                {/* End Anchor */}
                {activeHotelName ? (
                  <div className="w-[108px] shrink-0 flex flex-col items-center">
                    <div className="h-10 w-full flex items-center relative">
                      <div className="fb-timeline-rail-bar w-1/2 h-1.5 bg-amber-500/70 rounded-r-full" />
                      <div
                        title={`Return Stay: ${activeHotelName}`}
                        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 fb-timeline-node-orb w-8 h-8 rounded-full bg-amber-600 text-white flex items-center justify-center"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      </div>
                    </div>
                    <div className="fb-timeline-glass-stop rounded-xl px-2 py-1.5 mt-1.5 w-[100px] text-center">
                      <div className="text-[9px] font-bold text-amber-800 leading-none">Return Stay</div>
                      <div className="text-[10px] font-bold text-slate-900 line-clamp-1 leading-tight mt-0.5">
                        {activeHotelName}
                      </div>
                      {activeAnchoredCache?.insight?.returnCutoff && (
                        <div className="text-[8.5px] font-semibold text-emerald-800 leading-tight mt-0.5 tabular-nums">
                          By {activeAnchoredCache.insight.returnCutoff}
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="h-10 flex items-center shrink-0">
                    <div aria-hidden="true" className="w-3 h-1.5 rounded-r-full bg-white/70" />
                  </div>
                )}
              </div>
            </section>
          );
        };

        const getOrdinalSuffix = (n: number): string => {
          const mod100 = n % 100;
          if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
          switch (n % 10) {
            case 1:
              return `${n}st`;
            case 2:
              return `${n}nd`;
            case 3:
              return `${n}rd`;
            default:
              return `${n}th`;
          }
        };

        const formatSpokenDayLabel = (rawDateLabel: string, fallbackDayShort?: string | null): string => {
          const cleaned = (rawDateLabel || '').trim();
          let dt: Date | null = null;
          const dmy = cleaned.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
          if (dmy) {
            const candidate = new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]));
            if (!Number.isNaN(candidate.getTime())) dt = candidate;
          } else {
            const iso = cleaned.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
            if (iso) {
              const candidate = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));
              if (!Number.isNaN(candidate.getTime())) dt = candidate;
            }
          }
          if (dt) {
            const weekday = dt.toLocaleDateString('en-US', { weekday: 'long' });
            return `${getOrdinalSuffix(dt.getDate())} ${weekday}`;
          }
          if (fallbackDayShort) return fallbackDayShort;
          return cleaned;
        };

        const formatSpokenTimeSlot = (slot: string): string =>
          slot.replace(/\s*[–—-]\s*/g, ' to ').trim();

        const summarizePlanData = (plan: TripTourPlan, planIdx: number) => {
          const shortLabel = getPlanShortLabel(plan, planIdx);
          const cleanName = plan.name.replace(/^Plan\s+[A-Z]\s*[—–:-]\s*/i, '').trim() || shortLabel;
          const filtered = plan.stops.filter((s) => !isBreakOrFillerStop(s));
          const stops = filtered.length > 0 ? filtered : plan.stops;

          const dayGroups: Array<{
            dayKey: string;
            label: string;
            stops: Array<{ stop: TripTimelineStop; catLabel: string; catKey: string; timeSlot: string }>;
          }> = [];
          const dayMap = new Map<string, (typeof dayGroups)[number]>();
          let totalMinutes = 0;
          let totalKm = 0;
          let longLegCount = 0;
          let walkLegs = 0;
          let cabLegs = 0;
          const categoryCounts = new Map<string, { label: string; count: number }>();

          stops.forEach((stop, idx) => {
            const cat = pickTimelineCategory(stop);
            if (cat.key !== 'place' && cat.key !== 'stay') {
              const prev = categoryCounts.get(cat.key) || { label: cat.label, count: 0 };
              prev.count += 1;
              categoryCounts.set(cat.key, prev);
            }
            const dInfo = resolveStopDateInfo(stop.day, tripStartDate, idx);
            const timeSlot = formatTimeSlotDisplay(stop.time, stop.duration);
            const label = formatSpokenDayLabel(dInfo.dateLabel, dInfo.dayShort);
            let group = dayMap.get(dInfo.dayKey);
            if (!group) {
              group = { dayKey: dInfo.dayKey, label, stops: [] };
              dayMap.set(dInfo.dayKey, group);
              dayGroups.push(group);
            }
            group.stops.push({ stop, catLabel: cat.label, catKey: cat.key, timeSlot });

            if (idx < stops.length - 1) {
              const nextStop = stops[idx + 1];
              const nextDate = resolveStopDateInfo(nextStop.day, tripStartDate, idx + 1);
              const leg = buildLegCommute(stop, nextStop, dInfo, nextDate, tripDestHint);
              if (leg && leg.kind !== 'next-day') {
                totalMinutes += leg.durationMinutes || 0;
                totalKm += leg.distanceKm || 0;
                if (leg.durationMinutes && leg.durationMinutes >= 45) longLegCount += 1;
                if (leg.kind === 'walk') walkLegs += 1;
                else cabLegs += 1;
              }
            }
          });

          const firstStartTime = dayGroups[0]?.stops[0]?.timeSlot || '';
          const firstStartClock = firstStartTime.split(/[–-]/)[0]?.trim() || firstStartTime;
          const topCats = Array.from(categoryCounts.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 3)
            .map((c) => c.label.toLowerCase());
          const paidAttractions = stops.filter((s) => {
            const k = pickTimelineCategory(s).key;
            return k === 'ride' || k === 'ticket' || k === 'temple' || k === 'food' || k === 'market';
          }).length;

          return {
            shortLabel,
            cleanName,
            stops,
            dayGroups,
            totalMinutes,
            totalKm,
            longLegCount,
            walkLegs,
            cabLegs,
            firstStartClock,
            topCats,
            costScore: totalKm * 1.4 + stops.length * 4 + cabLegs * 3 + paidAttractions * 2,
          };
        };

        const buildPlanAdvisorSummary = (plan: TripTourPlan, planIdx: number) => {
          const info = summarizePlanData(plan, planIdx);
          const paragraphs: string[] = [];

          paragraphs.push(
            `Here is your quick advisor walkthrough for ${info.shortLabel}, ${info.cleanName}.` +
              (activeHotelName
                ? ` Since your base stay is ${activeHotelName}, you can start calm and return smoothly to the same spot.`
                : '') +
              (info.topCats.length > 0
                ? ` This route focuses nicely on ${info.topCats.join(', ')}.`
                : ''),
          );

          info.dayGroups.forEach((group, dIdx) => {
            const first = group.stops[0];
            if (!first) return;
            const startClock = first.timeSlot.split(/[–-]/)[0]?.trim() || '';
            const dayHeader = group.label ? `On ${group.label}` : `On Day ${dIdx + 1}`;
            const opening = startClock
              ? `${dayHeader}, ease into your morning and plan to start around ${startClock} at ${first.stop.location}.`
              : `${dayHeader}, begin at ${first.stop.location}.`;

            const restSteps: string[] = [];
            for (let i = 1; i < group.stops.length; i += 1) {
              const prevItem = group.stops[i - 1];
              const currItem = group.stops[i];
              const leg = buildLegCommute(
                prevItem.stop,
                currItem.stop,
                resolveStopDateInfo(prevItem.stop.day, tripStartDate, i - 1),
                resolveStopDateInfo(currItem.stop.day, tripStartDate, i),
                tripDestHint,
              );
              let movePhrase = 'head next to';
              if (leg && leg.kind !== 'next-day') {
                const dur = leg.durationLabel ? `${leg.durationLabel} ` : '';
                if (leg.kind === 'walk') movePhrase = `take an easy ${dur}walk to`;
                else if (leg.kind === 'boat') movePhrase = `take a ${dur}boat ride to`;
                else if (leg.kind === 'train') movePhrase = `hop on a ${dur}train ride to`;
                else if (leg.kind === 'bus') movePhrase = `take a ${dur}bus ride to`;
                else movePhrase = `take a ${dur}cab ride to`;
              }
              const atTime = currItem.timeSlot ? ` from ${formatSpokenTimeSlot(currItem.timeSlot)}` : '';
              const bufferNote =
                leg?.durationMinutes && leg.durationMinutes >= 45
                  ? ' — give yourself a little extra buffer on that stretch'
                  : '';
              restSteps.push(`${movePhrase} ${currItem.stop.location}${atTime}${bufferNote}`);
            }

            if (restSteps.length === 0) {
              paragraphs.push(opening);
            } else {
              paragraphs.push(`${opening} From there, ${restSteps.join('; then ')}.`);
            }
          });

          const totalTravel = [
            info.totalMinutes > 0 ? formatTotalTravelMinutes(info.totalMinutes) : '',
            info.totalKm > 0 ? formatTotalDistanceKm(info.totalKm) : '',
          ]
            .filter(Boolean)
            .join(' and ');

          paragraphs.push(
            `Altogether, ${info.shortLabel} covers ${info.stops.length} stop${info.stops.length === 1 ? '' : 's'} across ${info.dayGroups.length} day${info.dayGroups.length === 1 ? '' : 's'}` +
              (totalTravel ? ` with about ${totalTravel} of on-ground travel.` : '.') +
              (info.longLegCount > 0
                ? ' Keep water and a light buffer for the longer cab stretch.'
                : ' Everything stays fairly relaxed and well-paced.'),
          );

          const wordCount = paragraphs.join(' ').split(/\s+/).length;
          const mins = Math.max(1, Math.round(wordCount / 145));

          return {
            title: `${info.shortLabel} Advisor Summary`,
            subtitle: `${info.cleanName} · ~${mins} min listen`,
            paragraphs,
            speechText: paragraphs.join(' '),
          };
        };

        const buildComparisonAdvisorSummary = () => {
          const summaries = parsed.plans.map((pl, idx) => summarizePlanData(pl, idx));
          const paragraphs: string[] = [];

          paragraphs.push(
            `Here is a quick side-by-side comparison of ${summaries.map((s) => s.shortLabel).join(' and ')}.` +
              (activeHotelName
                ? ` Both are anchored around your stay at ${activeHotelName}, making starts and returns easy to compare.`
                : ''),
          );

          summaries.forEach((s) => {
            const samplePlaces = s.stops
              .slice(0, 4)
              .map((st) => st.location)
              .join(', ');
            const travelStr = [
              s.totalMinutes > 0 ? formatTotalTravelMinutes(s.totalMinutes) : '',
              s.totalKm > 0 ? formatTotalDistanceKm(s.totalKm) : '',
            ]
              .filter(Boolean)
              .join(' · ');
            paragraphs.push(
              `${s.shortLabel} (${s.cleanName})` +
                (s.firstStartClock ? ` starts around ${s.firstStartClock}` : '') +
                ` and covers ${s.stops.length} stops` +
                (samplePlaces ? `, including ${samplePlaces}` : '') +
                '.' +
                (s.topCats.length > 0
                  ? ` It is a great fit if you want more ${s.topCats.join(', ')}.`
                  : '') +
                (travelStr ? ` Expect roughly ${travelStr} of travel across the itinerary.` : ''),
            );
          });

          if (summaries.length >= 2) {
            const sortedByCost = [...summaries].sort((a, b) => b.costScore - a.costScore);
            const higher = sortedByCost[0];
            const lower = sortedByCost[sortedByCost.length - 1];
            const gapRatio = lower.costScore > 0 ? (higher.costScore - lower.costScore) / lower.costScore : 0;

            let costHint = `As a rough cost hint only, both plans look fairly similar overall — your exact spend will depend on the cab, tickets, and choices you make on the day.`;
            if (gapRatio >= 0.14) {
              const reasonBits: string[] = [];
              if (higher.stops.length > lower.stops.length) reasonBits.push('more stops');
              if (higher.totalKm > lower.totalKm + 4) reasonBits.push('longer road distance');
              const reasonText =
                reasonBits.length > 0 ? ` because of ${reasonBits.join(' and ')}` : '';
              costHint = `As a gentle cost hint only, ${higher.shortLabel} will likely run a bit higher than ${lower.shortLabel}${reasonText} — no exact numbers here so you stay free to decide comfortably.`;
            }

            const sortedByStops = [...summaries].sort((a, b) => b.stops.length - a.stops.length);
            const fuller = sortedByStops[0];
            const lighter = sortedByStops[sortedByStops.length - 1];
            const pickLine =
              fuller.shortLabel !== lighter.shortLabel
                ? `Pick ${fuller.shortLabel} if you want to explore more places, or ${lighter.shortLabel} if you prefer a lighter, calmer pace.`
                : `Pick whichever mix of highlights excites you most — both move at a similar pace.`;

            paragraphs.push(`${pickLine} ${costHint}`);
          }

          const wordCount = paragraphs.join(' ').split(/\s+/).length;
          const mins = Math.max(1, Math.round(wordCount / 145));

          return {
            title: 'Comparison Advisor Summary',
            subtitle: `Comparing ${summaries.map((s) => s.shortLabel).join(' & ')} · ~${mins} min listen`,
            paragraphs,
            speechText: paragraphs.join(' '),
          };
        };

        const activeSummary =
          timelineCompareMode === 'all' || parsed.plans.length === 1
            ? parsed.plans.length > 1
              ? buildComparisonAdvisorSummary()
              : buildPlanAdvisorSummary(parsed.plans[0], 0)
            : buildPlanAdvisorSummary(
                parsed.plans[timelineCompareMode] || parsed.plans[0],
                typeof timelineCompareMode === 'number' ? timelineCompareMode : 0,
              );

        const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;
        const handleToggleSpeakSummary = () => {
          if (!canSpeak) {
            setShowTimelineSummary(true);
            return;
          }
          if (isSpeakingSummary) {
            stopTimelineSpeech();
            return;
          }
          setShowTimelineSummary(true);
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(activeSummary.speechText);
          utterance.rate = 0.98;
          utterance.pitch = 1.0;
          utterance.onend = () => setIsSpeakingSummary(false);
          utterance.onerror = () => setIsSpeakingSummary(false);
          setIsSpeakingSummary(true);
          window.speechSynthesis.speak(utterance);
        };

        return (
          <div
            className="fb-timeline-backdrop fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                stopTimelineSpeech();
                setShowTimelineModal(false);
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="trip-timeline-modal-title"
              className="fb-timeline-glass-shell w-full max-w-[1440px] max-h-[94vh] rounded-3xl overflow-hidden flex flex-col"
            >
              {/* Frosted Glassy Header */}
              <div className="fb-timeline-glass-header px-5 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 min-w-0">
                  <h3
                    id="trip-timeline-modal-title"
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
                      ? `Comparing all ${parsed.plans.length} plans on one screen`
                      : plansToDisplay[0]?.plan.name || ''}
                    {activeHotelName ? ` · Base: ${activeHotelName}` : ''}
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
                          {getPlanShortLabel(pl, idx)}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Summary Toggle */}
                  <button
                    type="button"
                    onClick={() => setShowTimelineSummary((prev) => !prev)}
                    aria-expanded={showTimelineSummary}
                    title="Show advisor summary for the active view"
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                      showTimelineSummary
                        ? 'fb-theme-btn shadow-xs'
                        : 'bg-white/60 hover:bg-white/90 border-white/85 text-slate-800'
                    }`}
                  >
                    <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Summary</span>
                  </button>

                  {/* Window Speaker (Reads active Compare All / Plan A / Plan B summary aloud) */}
                  <button
                    type="button"
                    onClick={handleToggleSpeakSummary}
                    aria-pressed={isSpeakingSummary}
                    title={
                      isSpeakingSummary
                        ? 'Stop spoken summary'
                        : `Listen to ${activeSummary.title}`
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap ${
                      isSpeakingSummary
                        ? 'bg-rose-600 hover:bg-rose-700 border-rose-700 text-white shadow-xs'
                        : 'fb-theme-btn shadow-xs hover:opacity-95'
                    }`}
                  >
                    {isSpeakingSummary ? (
                      <>
                        <Square className="w-3 h-3 fill-current shrink-0" aria-hidden="true" />
                        <span>Stop</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        <span>Speak</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    aria-label="Close Timeline View"
                    onClick={() => {
                      stopTimelineSpeech();
                      setShowTimelineModal(false);
                    }}
                    className="w-8 h-8 rounded-full bg-white/65 hover:bg-white/95 border border-white/85 text-slate-700 flex items-center justify-center cursor-pointer transition-colors shadow-xs"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Frosted Advisor Summary Drawer (matches active Compare All / Plan A / Plan B view) */}
              {showTimelineSummary && (
                <div className="px-5 sm:px-6 py-3 border-b border-white/65 bg-white/48 backdrop-blur-xl shrink-0 max-h-[210px] overflow-y-auto">
                  <div className="flex flex-wrap items-start justify-between gap-2 mb-1.5">
                    <div>
                      <h4 className="text-sm font-extrabold text-slate-900">
                        {activeSummary.title}
                      </h4>
                      <div className="text-[11px] text-slate-600 font-medium">
                        {activeSummary.subtitle}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowTimelineSummary(false)}
                      className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer px-2 py-0.5 rounded-lg hover:bg-white/60"
                    >
                      Hide
                    </button>
                  </div>
                  <div className="space-y-1.5 text-xs text-slate-800 leading-relaxed max-w-5xl">
                    {activeSummary.paragraphs.map((para, pIdx) => (
                      <p key={pIdx}>{para}</p>
                    ))}
                  </div>
                </div>
              )}

              {/* Single shared horizontal scroll container so Plan A & Plan B align and scroll together */}
              <div className="fb-timeline-glass-canvas flex-1 overflow-x-auto overflow-y-auto px-4 sm:px-6 py-4">
                <div className="flex flex-col gap-4 w-max min-w-full">
                  {plansToDisplay.map(({ plan, idx }) => renderPlanTrack(plan, idx))}
                </div>
              </div>

              {/* Compact Frosted Footer Legend & Hint */}
              <div className="px-5 sm:px-6 py-2 border-t border-white/65 bg-white/35 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-slate-600 shrink-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-semibold text-slate-700">Pin colors = stop type:</span>
                  <span className="inline-flex items-center gap-1"><Mountain className="w-3 h-3 text-emerald-700" aria-hidden="true" />Valley/Trek</span>
                  <span className="inline-flex items-center gap-1"><Waves className="w-3 h-3 text-sky-700" aria-hidden="true" />Water/Falls</span>
                  <span className="inline-flex items-center gap-1"><Landmark className="w-3 h-3 text-orange-800" aria-hidden="true" />Temple/Heritage</span>
                  <span className="inline-flex items-center gap-1"><Trees className="w-3 h-3 text-green-700" aria-hidden="true" />Garden/Forest</span>
                  <span className="inline-flex items-center gap-1"><TrainFront className="w-3 h-3 text-indigo-700" aria-hidden="true" />Ride</span>
                  <span className="inline-flex items-center gap-1"><Home className="w-3 h-3 text-amber-700" aria-hidden="true" />Stay</span>
                  <span className="inline-flex items-center gap-1"><Utensils className="w-3 h-3 text-rose-700" aria-hidden="true" />Dining</span>
                  <span className="inline-flex items-center gap-1"><ShoppingBag className="w-3 h-3 text-violet-700" aria-hidden="true" />Market</span>
                </div>
                <span className="font-semibold text-slate-700 whitespace-nowrap">
                  Tap any pin or route for links →
                </span>
              </div>
            </div>
          </div>
        );
      })()}
      <TourGuardianModal
        open={tourGuardianPlanIndex !== null}
        initialPlanIndex={tourGuardianPlanIndex ?? activePlanIndex}
        parsed={parsed}
        title={exportTitle || 'Trip Plan'}
        destination={tripDestHint || undefined}
        providerLabel={record.provider === 'claude' ? "Anthropic's Claude" : "Google's Gemini"}
        snapshotNumber={activeSnapshotNumber}
        snapshotLabel={activeSnapshotLabel}
        activeHotelName={activeAnchoredCache?.stayName}
        activeHotelArea={activeAnchoredCache?.stayArea}
        activeHotelPrice={activeAnchoredCache?.stayPrice}
        activeHotelVerdict={activeAnchoredCache?.insight?.timeVerdict}
        costEstimateLine={costEstimateLine}
        onClose={() => setTourGuardianPlanIndex(null)}
      />
    </div>
  );
};
