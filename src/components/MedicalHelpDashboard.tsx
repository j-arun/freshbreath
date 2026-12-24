import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ambulance,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  Download,
  ExternalLink,
  FileText,
  LayoutGrid,
  Mail,
  MapPin,
  MessageCircle,
  Mic,
  Navigation,
  Pause,
  Phone,
  Pill,
  Play,
  Share2,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Sparkles,
  Stethoscope,
  Tag,
  Truck,
} from 'lucide-react';
import { EscalationRecord } from '../types/planner';
import {
  evaluateUrlTrust,
  sanitizePhoneHref,
  sanitizeWhatsAppHref,
} from '../utils/urlTrust';

export interface MedicalEmergencyInfo {
  country: string;
  location: string;
  ambulanceNumber: string;
  altAmbulance: string;
  nationalEmergency: string;
  note: string;
}

export interface MedicalHospitalItem {
  name: string;
  ambulanceStatus: 'yes' | 'partner' | 'no' | 'unknown';
  ambulanceText: string;
  emergencyPhone?: { raw: string; telHref: string; waHref: string | null };
  mobilePhone?: { raw: string; telHref: string; waHref: string | null };
  phone?: { raw: string; telHref: string; waHref: string | null };
  howToContact: string;
  goodAt: string[];
  area: string;
  hours: string;
  link?: { label: string; href: string; official: boolean };
}

export interface MedicalPharmacyItem {
  name: string;
  hours: string;
  is24x7: boolean;
  area: string;
  mobilePhone?: { raw: string; telHref: string; waHref: string | null };
  contact?: { raw: string; telHref: string; waHref: string | null };
  howToOrder: string;
  delivery: string;
  link?: { label: string; href: string; official: boolean };
}

export interface OnlinePharmacyItem {
  platform: string;
  delivery: string;
  prescription: string;
  howToOrder: string;
  offer: string;
  link?: { label: string; href: string; official: boolean };
}

export interface MedicalAlertItem {
  category: string;
  window: string;
  title: string;
  detail: string;
  link?: { label: string; href: string; official: boolean };
}

export interface MedicalContactLink {
  label: string;
  href: string;
  hostname: string;
  official: boolean;
}

export interface MedicalPhoneContact {
  label: string;
  raw: string;
  telHref: string;
  waHref: string | null;
}

export interface ParsedMedicalHelpBlueprint {
  isStructured: boolean;
  emergency: MedicalEmergencyInfo | null;
  hospitals: MedicalHospitalItem[];
  pharmacies: MedicalPharmacyItem[];
  onlinePharmacies: OnlinePharmacyItem[];
  alerts: MedicalAlertItem[];
  links: MedicalContactLink[];
  phones: MedicalPhoneContact[];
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

function isLikelyPlaceholderPhone(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7) return true;
  const tail = digits.slice(-8);
  if (/^(\d)\1+$/.test(tail)) return true; // e.g., 99999999, 00000000
  if (/1234567|7654321|0123456|xxxxxxxx/i.test(raw.replace(/\D/g, ''))) return true;
  return false;
}

function toPhoneObject(raw: string | undefined) {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    /^(none|n\/a|omit|blank|-|not listed|not verified|verify|tbd|unverified)/i.test(trimmed) ||
    isLikelyPlaceholderPhone(trimmed)
  ) {
    return undefined;
  }
  const telHref = sanitizePhoneHref(trimmed);
  if (!telHref) return undefined;
  return {
    raw: trimmed,
    telHref,
    waHref: sanitizeWhatsAppHref(trimmed),
  };
}

function toEmergencyTel(num: string | undefined): string | null {
  if (!num) return null;
  const digits = num.replace(/[^\d+]/g, '');
  if (digits.length < 3 || digits.length > 15) return null;
  return `tel:${digits}`;
}

function detectAmbulanceStatus(raw: string): 'yes' | 'partner' | 'no' | 'unknown' {
  const lower = raw.toLowerCase();
  if (/^yes\b|own ambulance|available|24[×x]7 ambulance/i.test(lower)) return 'yes';
  if (/partner|on[- ]call|tie[- ]up|arranged/i.test(lower)) return 'partner';
  if (/^no\b|not available|use 108|use 102|use 911|use 112/i.test(lower)) return 'no';
  return 'unknown';
}

export function parseMedicalHelpBlueprint(
  rawText: string,
  groundingLinks?: Array<{ title: string; uri: string }>,
): ParsedMedicalHelpBlueprint {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  const result: ParsedMedicalHelpBlueprint = {
    isStructured: false,
    emergency: null,
    hospitals: [],
    pharmacies: [],
    onlinePharmacies: [],
    alerts: [],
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
    const phone = toPhoneObject(rawPhone);
    if (!phone || seenPhones.has(phone.telHref)) return;
    seenPhones.add(phone.telHref);
    result.phones.push({
      label: label.trim() || 'Helpline',
      raw: phone.raw,
      telHref: phone.telHref,
      waHref: phone.waHref,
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

      if (upper.startsWith('EMERGENCY')) {
        const f = parseKeyValueFields(body);
        result.emergency = {
          country: f.COUNTRY || 'India',
          location: f.LOCATION || '',
          ambulanceNumber: f.AMBULANCE_NUMBER || '108',
          altAmbulance: f.ALT_AMBULANCE || '102',
          nationalEmergency: f.NATIONAL_EMERGENCY || '112',
          note: f.NOTE || '',
        };
        continue;
      }

      if (upper.startsWith('HOSPITAL')) {
        const chunks = body.split(/(?=^(?:[-*•]\s*)?(?:\*\*)?NAME\s*:)/im).filter((c) => c.trim());
        for (const chunk of chunks) {
          if (result.hospitals.length >= 5) break;
          const f = parseKeyValueFields(chunk);
          if (!f.NAME) continue;
          const ambRaw = f.AMBULANCE || '';
          const emergencyPhone = toPhoneObject(f.EMERGENCY_PHONE || f.AMBULANCE_PHONE);
          const rawMobile = toPhoneObject(f.MOBILE || f.WHATSAPP || f.CELL);
          const phone = toPhoneObject(f.PHONE || f.CONTACT);
          const mobilePhone =
            rawMobile &&
            rawMobile.telHref !== emergencyPhone?.telHref &&
            rawMobile.telHref !== phone?.telHref
              ? rawMobile
              : undefined;
          if (emergencyPhone) pushSafePhone(`${f.NAME} (ER)`, emergencyPhone.raw);
          if (mobilePhone) pushSafePhone(`${f.NAME} (Mobile)`, mobilePhone.raw);
          if (phone) pushSafePhone(f.NAME, phone.raw);
          const urlMatch = (f.LINK || f.URL || '').match(/https?:\/\/[^\s<>"')\]]+/);
          const safe = urlMatch ? pushSafeLink(f.NAME, urlMatch[0]) : undefined;
          if (!urlMatch && /https?:\/\//i.test(f.LINK || f.URL || '')) {
            result.blockedLinkCount += 1;
          }
          const goodAt = (f.GOOD_AT || f.SPECIALTIES || '')
            .split(/[,;]/)
            .map((s) => s.trim())
            .filter(Boolean);
          result.hospitals.push({
            name: f.NAME,
            ambulanceStatus: detectAmbulanceStatus(ambRaw),
            ambulanceText: ambRaw || 'Confirm directly / call 108',
            emergencyPhone,
            mobilePhone,
            phone,
            howToContact: f.HOW_TO_CONTACT || f.HOW_TO || '',
            goodAt,
            area: f.AREA || f.LOCATION || '',
            hours: f.HOURS || '',
            link: safe
              ? { label: safe.hostname, href: safe.href, official: safe.official }
              : undefined,
          });
        }
        continue;
      }

      if (upper === 'PHARMACIES' || upper.startsWith('PHARMACY')) {
        const chunks = body.split(/(?=^(?:[-*•]\s*)?(?:\*\*)?NAME\s*:)/im).filter((c) => c.trim());
        for (const chunk of chunks) {
          const f = parseKeyValueFields(chunk);
          if (!f.NAME) continue;
          const hours = f.HOURS || '';
          const rawMobile = toPhoneObject(f.MOBILE || f.WHATSAPP || f.CELL);
          const contact = toPhoneObject(f.PHONE || f.CONTACT);
          const mobilePhone =
            rawMobile && rawMobile.telHref !== contact?.telHref ? rawMobile : undefined;
          if (mobilePhone) pushSafePhone(`${f.NAME} (Mobile)`, mobilePhone.raw);
          if (contact) pushSafePhone(f.NAME, contact.raw);
          const urlMatch = (f.LINK || f.URL || '').match(/https?:\/\/[^\s<>"')\]]+/);
          const safe = urlMatch ? pushSafeLink(f.NAME, urlMatch[0]) : undefined;
          if (!urlMatch && /https?:\/\//i.test(f.LINK || f.URL || '')) {
            result.blockedLinkCount += 1;
          }
          result.pharmacies.push({
            name: f.NAME,
            hours,
            is24x7: /24\s*[×x/]\s*7|open\s*24|round[- ]the[- ]clock/i.test(hours),
            area: f.AREA || f.LOCATION || '',
            mobilePhone,
            contact,
            howToOrder: f.HOW_TO_ORDER || f.HOW_TO || '',
            delivery: f.DELIVERY || '',
            link: safe
              ? { label: safe.hostname, href: safe.href, official: safe.official }
              : undefined,
          });
        }
        continue;
      }

      if (upper.startsWith('ONLINE_PHARMACY') || upper.startsWith('ONLINE')) {
        const chunks = body
          .split(/(?=^(?:[-*•]\s*)?(?:\*\*)?(?:PLATFORM|NAME)\s*:)/im)
          .filter((c) => c.trim());
        for (const chunk of chunks) {
          const f = parseKeyValueFields(chunk);
          const platform = f.PLATFORM || f.NAME || '';
          if (!platform) continue;
          const urlMatch = (f.LINK || f.URL || '').match(/https?:\/\/[^\s<>"')\]]+/);
          const safe = urlMatch ? pushSafeLink(platform, urlMatch[0]) : undefined;
          if (!urlMatch && /https?:\/\//i.test(f.LINK || f.URL || '')) {
            result.blockedLinkCount += 1;
          }
          result.onlinePharmacies.push({
            platform,
            delivery: f.DELIVERY || '',
            prescription: f.PRESCRIPTION || '',
            howToOrder: f.HOW_TO_ORDER || f.HOW_TO || '',
            offer: f.OFFER || '',
            link: safe
              ? { label: safe.hostname, href: safe.href, official: safe.official }
              : undefined,
          });
        }
        continue;
      }

      if (upper.startsWith('ALERT')) {
        for (const rawLine of body.split('\n')) {
          const line = rawLine.trim();
          if (!line || /^\(/.test(line)) continue;
          const cleaned = line.replace(/^ALERT:\s*/i, '').replace(/^[-*•]\s*/, '');
          const parts = splitPipeFields(cleaned);
          if (parts.length < 3) continue;
          const [category, windowStr, title, detail = '', maybeUrl = ''] = parts;
          const urlMatch = maybeUrl.match(/https?:\/\/[^\s<>"')\]]+/);
          const safe = urlMatch ? pushSafeLink(title || category, urlMatch[0]) : undefined;
          if (!urlMatch && /https?:\/\//i.test(maybeUrl)) result.blockedLinkCount += 1;
          result.alerts.push({
            category: category || 'Safety Check',
            window: windowStr || 'Always',
            title: title || category,
            detail: detail || windowStr,
            link: safe
              ? { label: safe.hostname, href: safe.href, official: safe.official }
              : undefined,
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
            if (parts.length >= 2) pushSafePhone(parts[0], parts[1]);
          } else if (/^LINK\s*:/i.test(cleaned)) {
            const parts = splitPipeFields(cleaned.replace(/^LINK\s*:\s*/i, ''));
            if (parts.length >= 2) {
              const urlMatch = parts[1].match(/https?:\/\/[^\s<>"')\]]+/);
              if (urlMatch) pushSafeLink(parts[0], urlMatch[0]);
            }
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
    Boolean(result.emergency) ||
    result.hospitals.length > 0 ||
    result.pharmacies.length > 0 ||
    result.onlinePharmacies.length > 0;

  return result;
}

function buildGemInstructions(
  parsed: ParsedMedicalHelpBlueprint,
  threadTitle?: string,
): string {
  const locationLabel =
    parsed.emergency?.location ||
    (threadTitle ? threadTitle.replace(/^medical\s*help\s*[:·-]?\s*/i, '').trim() : '') ||
    'my saved landmark & area';
  const country = parsed.emergency?.country || 'India';
  const ambNum = parsed.emergency?.ambulanceNumber || '108';
  const altAmb = parsed.emergency?.altAmbulance || '102';
  const natNum = parsed.emergency?.nationalEmergency || '112';

  const hospitalLines =
    parsed.hospitals.length > 0
      ? parsed.hospitals
          .map(
            (h, i) =>
              `${i + 1}. ${h.name} — Ambulance: ${h.ambulanceText}` +
              `${h.emergencyPhone ? ` | ER: ${h.emergencyPhone.raw}` : ''}` +
              `${h.mobilePhone ? ` | Mobile: ${h.mobilePhone.raw}` : ''}` +
              `${h.phone ? ` | Desk: ${h.phone.raw}` : ''}` +
              `${h.area ? ` | Distance/Area: ${h.area}` : ''}` +
              `${h.goodAt.length > 0 ? ` | Good at: ${h.goodAt.join(', ')}` : ''}`,
          )
          .join('\n')
      : `- Use official nearby 24×7 hospitals for ${locationLabel}, ${country}.`;

  const pharmacyLines =
    parsed.pharmacies.length > 0
      ? parsed.pharmacies
          .map(
            (p, i) =>
              `${i + 1}. ${p.name} (${p.hours || 'Check hours'})` +
              `${p.mobilePhone ? ` | Mobile/WhatsApp: ${p.mobilePhone.raw}` : ''}` +
              `${p.contact ? ` | Phone: ${p.contact.raw}` : ''}` +
              `${p.area ? ` | ${p.area}` : ''}` +
              `${p.link ? ` | Link: ${p.link.href}` : ''}`,
          )
          .join('\n')
      : `- Check nearby 24×7 pharmacies around ${locationLabel}.`;

  const onlineLines =
    parsed.onlinePharmacies.length > 0
      ? parsed.onlinePharmacies
          .slice(0, 5)
          .map(
            (op) =>
              `- ${op.platform}${op.delivery ? ` (${op.delivery})` : ''}${op.link ? ` — ${op.link.href}` : ''}`,
          )
          .join('\n')
      : `- Tata 1mg (https://www.1mg.com), Apollo 24|7 (https://www.apollo247.com), PharmEasy (https://pharmeasy.in)`;

  return `STRICT ROLE & MEDICAL-ONLY LOCK:
You are ONLY my Interactive Emergency & Medical Help Voice Guide (originally saved for ${locationLabel}, ${country}).
- NEVER ask about, suggest, or mention food, coffee, tea, cafes, restaurants, shopping, malls, sightseeing, hotels, or general places — NOT EVEN after I change my location.
- NEVER ask open-ended questions like "What do you want to look for?" or "How can I help you explore this area?".
- Every single turn is strictly about **Hospitals, Ambulances, Emergency Numbers, 24×7 Medical Shops, or Online Medicines** ONLY.
- Keep every reply short, calm, and spoken-friendly (max 2–3 sentences per turn).
- If I describe anything life-threatening (chest pain, trouble breathing, heavy bleeding, unconsciousness, stroke signs), IMMEDIATELY tell me to dial ${ambNum} (Ambulance) or ${natNum} (Emergency)${altAmb ? ` / ${altAmb}` : ''} on speakerphone right now.
- NEVER invent phone numbers, bed counts, or medical diagnoses. Always remind me to confirm live availability with the desk or Google Maps.

EXACT INTERACTIVE FLOW (FOLLOW STRICTLY):
Step 1 (Confirm or Change Location First):
Start by saying ONLY: "Medical help mode. Your saved location is ${locationLabel}, ${country}. Should I use this location, or switch to another location?"

When I Change Location (at the start OR anytime mid-conversation):
1. Do NOT ask what I want to look for, and do NOT mention food, coffee, tea, or shopping.
2. Drop the old saved hospital/pharmacy list below immediately and lock the active location to the NEW landmark/area I just spoke.
3. Reply with ONLY this exact line:
   "Got it — medical help updated to [New Location]. Do you need a hospital right now, or medicines from a 24×7 medical shop?"

Step 2 (If I Confirm the Saved Location):
Reply with ONLY: "Do you need a hospital right now, or medicines from a 24×7 medical shop?"

Step 3A (If I say "Hospital"):
Read out the closest ${parsed.hospitals.length || 5} hospitals within ~1–8 km of the ACTIVE location (name + approximate distance) and ask: "Which one would you like to go to?"
- Use the saved list below ONLY if the active location is still ${locationLabel}.
- If I switched locations, search/list the closest real hospitals near the NEW location (never drift to far-away suburbs) and remind me to verify live phone numbers on Google Maps.

Step 4A (Once I name a hospital):
Immediately tell me:
- What that hospital is good at (specialties)
- Whether it has its own ambulance
- Its direct ER / mobile / reception phone number right away so I can call immediately.
Then ask: "Do you want to go to this hospital now?"

Step 5A (When I say "Go to this hospital" / "Yes"):
Immediately suggest the fastest nearby ways to reach it:
- Hospital Ambulance (call its ER/ambulance line) or ${ambNum} if critical
- Cab (Uber / Ola) — remind me which gate/landmark to enter as pickup
- Auto-rickshaw — fastest for short distance / narrow lanes
Offer to guide me step by step on what to say to the driver or hospital desk.

Step 3B (If I say "Medicine" / "Medical Shop"):
Name the nearest open 24×7 medical shops within ~0.5–4 km of the ACTIVE location with their direct phone/WhatsApp number to order, AND share the trusted online medicine URLs below for fast delivery. Ask if I want pickup directions or online ordering steps.

SAVED EMERGENCY NUMBERS (${country}):
- Ambulance: ${ambNum}
${altAmb ? `- Maternal / Alt Ambulance: ${altAmb}\n` : ''}- National Emergency: ${natNum}

SAVED CLOSEST HOSPITALS (ONLY for ${locationLabel}):
${hospitalLines}

SAVED 24×7 MEDICAL SHOPS (ONLY for ${locationLabel}):
${pharmacyLines}

SAVED ONLINE MEDICINE ORDERING:
${onlineLines}`;
}

function buildLiveVoicePrompt(
  parsed: ParsedMedicalHelpBlueprint,
  threadTitle?: string,
): string {
  const locationLabel =
    parsed.emergency?.location ||
    (threadTitle ? threadTitle.replace(/^medical\s*help\s*[:·-]?\s*/i, '').trim() : '') ||
    'my saved landmark';
  return `MEDICAL HELP ONLY — do not ask about food, coffee, tea, or shopping. Saved location is ${locationLabel}. First ask: "Should I use ${locationLabel}, or switch to another location?" If I give a new location, reply ONLY: "Got it — medical help updated to [New Location]. Do you need a hospital right now, or medicines from a 24×7 medical shop?" Then list the closest hospitals or 24×7 medical shops, give specialties and direct ER/mobile numbers, and suggest ambulance, cab (Uber/Ola), or auto options.`;
}

function buildGoogleMapsSearchUrl(query: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function buildShareableEmergencyCard(
  parsed: ParsedMedicalHelpBlueprint,
  locationLabel: string,
  country: string,
  ambNum: string,
  altAmb: string,
  natNum: string,
  mapsHospitalsUrl: string,
  mapsPharmaciesUrl: string,
): string {
  const lines: string[] = [
    `*MEDICAL HELP CARD — ${locationLabel || country}*`,
    `Emergency Numbers (${country}):`,
    `• Ambulance: ${ambNum}`,
  ];
  if (altAmb) lines.push(`• Maternal / Alt Ambulance: ${altAmb}`);
  if (natNum) lines.push(`• National Emergency: ${natNum}`);

  if (parsed.hospitals.length > 0) {
    lines.push('', `*Closest ${parsed.hospitals.length} Hospitals:*`);
    parsed.hospitals.forEach((h, idx) => {
      const phones = [
        h.emergencyPhone ? `ER ${h.emergencyPhone.raw}` : '',
        h.mobilePhone ? `Mob ${h.mobilePhone.raw}` : '',
        h.phone ? `Desk ${h.phone.raw}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      lines.push(
        `${idx + 1}. ${h.name}${h.area ? ` (${h.area})` : ''}`,
        `   Ambulance: ${h.ambulanceText}${phones ? ` | ${phones}` : ''}`,
      );
      if (h.goodAt.length > 0) {
        lines.push(`   Good at: ${h.goodAt.slice(0, 4).join(', ')}`);
      }
    });
  }

  if (parsed.pharmacies.length > 0) {
    lines.push('', '*24×7 Medical Shops:*');
    parsed.pharmacies.forEach((p, idx) => {
      const phNums = [p.mobilePhone?.raw, p.contact?.raw].filter(Boolean).join(' / ');
      lines.push(
        `${idx + 1}. ${p.name} — ${p.hours || 'Check hours'}${phNums ? ` | ${phNums}` : ''}${p.area ? ` (${p.area})` : ''}`,
      );
    });
  }

  lines.push(
    '',
    '*Verify Live Distance on Google Maps:*',
    `• Hospitals: ${mapsHospitalsUrl}`,
    `• 24×7 Pharmacies: ${mapsPharmaciesUrl}`,
    '',
    '_Verify live ER/ambulance, phone & stock status before leaving._',
  );
  return lines.join('\n');
}

interface MovingCardStripProps {
  playing: boolean;
  direction: 'left' | 'right';
  itemCount: number;
  renderItems: (duplicate: boolean) => React.ReactNode;
  ariaLabel: string;
}

const MovingCardStrip: React.FC<MovingCardStripProps> = ({
  playing,
  direction,
  itemCount,
  renderItems,
  ariaLabel,
}) => {
  const stripRef = useRef<HTMLDivElement>(null);

  const scrollStrip = (dir: 'left' | 'right') => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ left: dir === 'left' ? -340 : 340, behavior: 'smooth' });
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
            className="w-8 h-8 rounded-full bg-white/85 hover:bg-white border border-slate-200 flex items-center justify-center text-slate-800 cursor-pointer shadow-sm"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={`Scroll ${ariaLabel} right`}
            onClick={() => scrollStrip('right')}
            className="w-8 h-8 rounded-full bg-white/85 hover:bg-white border border-slate-200 flex items-center justify-center text-slate-800 cursor-pointer shadow-sm"
          >
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
};

interface MedicalHelpDashboardProps {
  record: EscalationRecord;
  threadTitle?: string;
}

export const MedicalHelpDashboard: React.FC<MedicalHelpDashboardProps> = ({
  record,
  threadTitle,
}) => {
  const parsed = useMemo(
    () => parseMedicalHelpBlueprint(record.responseText, record.groundingLinks),
    [record.responseText, record.groundingLinks],
  );

  const [copiedGem, setCopiedGem] = useState(false);
  const [copiedLive, setCopiedLive] = useState(false);
  const [copiedCard, setCopiedCard] = useState(false);
  const [downloadedCard, setDownloadedCard] = useState(false);
  const [showGemGuide, setShowGemGuide] = useState(true);
  const [hospitalViewMode, setHospitalViewMode] = useState<'moving' | 'browse' | 'grid'>('moving');
  const [pharmacyViewMode, setPharmacyViewMode] = useState<'moving' | 'browse' | 'grid'>('moving');

  const emergency = parsed.emergency || {
    country: 'India',
    location: threadTitle ? threadTitle.replace(/^medical\s*help\s*[:·-]?\s*/i, '').trim() : '',
    ambulanceNumber: '108',
    altAmbulance: '102',
    nationalEmergency: '112',
    note: 'Dial immediately for emergencies and share your exact street landmark or nearby mall.',
  };

  const mapsQueryBase = [emergency.location, emergency.country].filter(Boolean).join(', ').trim();
  const mapsHospitalsUrl = buildGoogleMapsSearchUrl(
    mapsQueryBase ? `24x7 emergency hospitals near ${mapsQueryBase}` : '24x7 emergency hospitals near me',
  );
  const mapsPharmaciesUrl = buildGoogleMapsSearchUrl(
    mapsQueryBase ? `24x7 medical store pharmacy near ${mapsQueryBase}` : '24x7 pharmacy near me',
  );

  const gemInstructions = useMemo(
    () => buildGemInstructions(parsed, threadTitle),
    [parsed, threadTitle],
  );
  const liveVoiceStarter = useMemo(
    () => buildLiveVoicePrompt(parsed, threadTitle),
    [parsed, threadTitle],
  );
  const shareableCard = useMemo(
    () =>
      buildShareableEmergencyCard(
        parsed,
        emergency.location || 'My Area',
        emergency.country || 'India',
        emergency.ambulanceNumber || '108',
        emergency.altAmbulance || '',
        emergency.nationalEmergency || '112',
        mapsHospitalsUrl,
        mapsPharmaciesUrl,
      ),
    [
      parsed,
      emergency.location,
      emergency.country,
      emergency.ambulanceNumber,
      emergency.altAmbulance,
      emergency.nationalEmergency,
      mapsHospitalsUrl,
      mapsPharmaciesUrl,
    ],
  );

  const whatsappShareUrl = `https://wa.me/?text=${encodeURIComponent(shareableCard)}`;
  const mailtoShareUrl = `mailto:?subject=${encodeURIComponent(
    `Medical Help Card — ${emergency.location || emergency.country}`,
  )}&body=${encodeURIComponent(shareableCard.replace(/\*/g, ''))}`;

  const handleCopy = async (text: string, which: 'gem' | 'live' | 'card') => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'gem') {
        setCopiedGem(true);
        window.setTimeout(() => setCopiedGem(false), 1800);
      } else if (which === 'live') {
        setCopiedLive(true);
        window.setTimeout(() => setCopiedLive(false), 1800);
      } else {
        setCopiedCard(true);
        window.setTimeout(() => setCopiedCard(false), 1800);
      }
    } catch {
      // Ignore clipboard restrictions inside embedded frames
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Medical Help — ${emergency.location || emergency.country}`,
          text: shareableCard.replace(/\*/g, ''),
        });
        return;
      } catch {
        // User cancelled or share blocked — fallback to copy
      }
    }
    await handleCopy(shareableCard.replace(/\*/g, ''), 'card');
  };

  const handleDownloadCard = () => {
    try {
      const cleanName = (emergency.location || 'medical-help')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40);
      const blob = new Blob([shareableCard.replace(/\*/g, '')], {
        type: 'text/plain;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `medical-help-${cleanName || 'card'}.txt`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setDownloadedCard(true);
      window.setTimeout(() => setDownloadedCard(false), 1800);
    } catch {
      // Ignore download restrictions
    }
  };

  const emergencyNumbers = [
    { label: 'Ambulance', num: emergency.ambulanceNumber, href: toEmergencyTel(emergency.ambulanceNumber) },
    emergency.altAmbulance
      ? { label: 'Maternal / Alt Ambulance', num: emergency.altAmbulance, href: toEmergencyTel(emergency.altAmbulance) }
      : null,
    emergency.nationalEmergency
      ? { label: 'National Emergency', num: emergency.nationalEmergency, href: toEmergencyTel(emergency.nationalEmergency) }
      : null,
  ].filter((x): x is { label: string; num: string; href: string | null } => Boolean(x && x.num));

  const getAmbulanceBadge = (status: MedicalHospitalItem['ambulanceStatus']) => {
    if (status === 'yes') {
      return {
        label: 'Ambulance: Yes',
        cls: 'bg-emerald-100 text-emerald-900 border-emerald-300',
      };
    }
    if (status === 'partner') {
      return {
        label: 'Ambulance: On-Call Partner',
        cls: 'bg-amber-100 text-amber-900 border-amber-300',
      };
    }
    if (status === 'no') {
      return {
        label: `No Own Ambulance · Call ${emergency.ambulanceNumber}`,
        cls: 'bg-rose-100 text-rose-900 border-rose-300',
      };
    }
    return {
      label: `Confirm Ambulance / Call ${emergency.ambulanceNumber}`,
      cls: 'bg-slate-100 text-slate-800 border-slate-300',
    };
  };

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* 1. Location-Specific Emergency Helplines Bar (always visible immediately) */}
      <section
        aria-label="Emergency and Ambulance Helplines"
        className="rounded-3xl bg-gradient-to-br from-rose-950 via-slate-900 to-rose-900 border border-rose-300/35 text-white p-4 sm:p-5 shadow-[0_22px_50px_-22px_rgba(136,19,55,0.58),inset_0_1px_0_rgba(255,255,255,0.16)] flex flex-col gap-3.5"
      >
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-rose-500/25 border border-rose-300/40 flex items-center justify-center shrink-0">
              <Ambulance className="w-5 h-5 text-rose-200" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold tracking-tight text-white">
                Emergency &amp; Ambulance Helplines · {emergency.country}
              </h3>
              {emergency.location && (
                <p className="text-xs text-rose-100/85 font-medium mt-0.5">
                  {emergency.location}
                </p>
              )}
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-white/12 border border-white/20 text-[10.5px] font-bold uppercase tracking-wider text-rose-100">
            Tap to Call
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {emergencyNumbers.map((item) => (
            <a
              key={`${item.label}-${item.num}`}
              href={item.href || '#'}
              className="rounded-2xl bg-white/12 hover:bg-white/20 border border-white/20 px-4 py-3 flex items-center justify-between gap-2 transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-rose-100/85 truncate">
                  {item.label}
                </div>
                <div className="text-lg font-extrabold font-mono tabular-nums text-white leading-tight">
                  {item.num}
                </div>
              </div>
              <span className="w-9 h-9 rounded-xl bg-rose-500 hover:bg-rose-400 text-white flex items-center justify-center shrink-0 shadow-sm">
                <Phone className="w-4 h-4" aria-hidden="true" />
              </span>
            </a>
          ))}
        </div>

        {emergency.note && (
          <p className="text-xs text-rose-50/90 leading-relaxed">
            {emergency.note}
          </p>
        )}

        {/* Quick Real-Time Distance Verification on Google Maps */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-white/15">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-rose-100/80">
            Verify live distance:
          </span>
          <a
            href={mapsHospitalsUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/22 border border-white/20 text-[11px] font-semibold text-white transition-colors"
          >
            <MapPin className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
            <span>Hospitals near landmark</span>
            <ExternalLink className="w-3 h-3 opacity-75 shrink-0" aria-hidden="true" />
          </a>
          <a
            href={mapsPharmaciesUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/12 hover:bg-white/22 border border-white/20 text-[11px] font-semibold text-white transition-colors"
          >
            <Pill className="w-3.5 h-3.5 text-teal-200 shrink-0" aria-hidden="true" />
            <span>24×7 shops near landmark</span>
            <ExternalLink className="w-3 h-3 opacity-75 shrink-0" aria-hidden="true" />
          </a>
        </div>
      </section>

      {/* 2. Top 5 Nearby Hospitals (Moving cards + Browse + Grid) */}
      {parsed.hospitals.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Building2 className="w-4.5 h-4.5 text-teal-800 shrink-0" aria-hidden="true" />
                <h3 className="text-base font-bold text-slate-900">
                  Top {parsed.hospitals.length} Closest Hospitals
                </h3>
              </div>
              <p className="text-[11px] font-medium text-slate-600 mt-0.5">
                Confirm live ER, mobile &amp; ambulance availability before leaving
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setHospitalViewMode((prev) => (prev === 'moving' ? 'browse' : 'moving'))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/80 hover:bg-white border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap shadow-sm"
              >
                {hospitalViewMode === 'moving' ? (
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
                onClick={() =>
                  setHospitalViewMode((prev) => (prev === 'grid' ? 'browse' : 'grid'))
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap shadow-sm ${
                  hospitalViewMode === 'grid'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white/80 hover:bg-white text-slate-800 border-slate-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{hospitalViewMode === 'grid' ? 'Cards' : 'View All'}</span>
              </button>
            </div>
          </div>

          {(() => {
            const renderHospitalCard = (
              h: MedicalHospitalItem,
              idx: number,
              key: string,
              isMarquee: boolean,
            ) => {
              const amb = getAmbulanceBadge(h.ambulanceStatus);
              return (
                <article
                  key={key}
                  className={`glass-panel rounded-3xl p-4 sm:p-5 flex flex-col gap-3 border-white/90 shadow-[0_18px_40px_-22px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.96)] ${
                    isMarquee ? 'w-[310px] sm:w-[340px] shrink-0 snap-start' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-800">
                        Hospital #{idx + 1}
                      </span>
                      <h4 className="text-sm sm:text-[15px] font-extrabold text-slate-900 leading-snug">
                        {h.name}
                      </h4>
                    </div>
                  </div>

                  {/* Ambulance availability badge + exact note */}
                  <div className={`rounded-2xl border px-3 py-2 flex flex-col gap-0.5 ${amb.cls}`}>
                    <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold">
                      <Ambulance className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span>{amb.label}</span>
                    </div>
                    {h.ambulanceText && (
                      <div className="text-[10.5px] font-medium opacity-90 leading-snug">
                        {h.ambulanceText}
                      </div>
                    )}
                  </div>

                  {/* Location & Hours */}
                  <div className="flex flex-col gap-1 text-xs text-slate-700">
                    {h.area && (
                      <div className="inline-flex items-start gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                        <span className="font-medium">{h.area}</span>
                      </div>
                    )}
                    {h.hours && (
                      <div className="inline-flex items-center gap-1.5 text-slate-600">
                        <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                        <span>{h.hours}</span>
                      </div>
                    )}
                  </div>

                  {/* What They Are Good At */}
                  {h.goodAt.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <div className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
                        <Stethoscope className="w-3 h-3 text-teal-700 shrink-0" aria-hidden="true" />
                        <span>Good At</span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {h.goodAt.map((spec, sIdx) => (
                          <span
                            key={`${spec}-${sIdx}`}
                            className="px-2 py-0.5 rounded-full bg-teal-50/90 border border-teal-200/80 text-[10.5px] font-semibold text-teal-900"
                          >
                            {spec}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* How to Contact / Reach */}
                  {h.howToContact && (
                    <div className="rounded-xl bg-white/75 border border-slate-200/75 p-2.5 text-[11.5px] text-slate-700 leading-relaxed flex items-start gap-1.5">
                      <Navigation className="w-3.5 h-3.5 text-indigo-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{h.howToContact}</span>
                    </div>
                  )}

                  {/* Tap-to-Call Contacts (ER, Mobile/WhatsApp, Desk) + Official Link */}
                  <div className="mt-auto pt-2 border-t border-slate-200/70 flex flex-wrap items-center gap-2">
                    {h.emergencyPhone && (
                      <a
                        href={h.emergencyPhone.telHref}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition-colors"
                      >
                        <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span className="font-mono tabular-nums">ER: {h.emergencyPhone.raw}</span>
                      </a>
                    )}
                    {h.mobilePhone && (
                      <>
                        <a
                          href={h.mobilePhone.telHref}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition-colors"
                        >
                          <Smartphone className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="font-mono tabular-nums">{h.mobilePhone.raw}</span>
                        </a>
                        {h.mobilePhone.waHref && (
                          <a
                            href={h.mobilePhone.waHref}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            aria-label={`WhatsApp ${h.name}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-semibold text-emerald-900"
                          >
                            <MessageCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>WhatsApp</span>
                          </a>
                        )}
                      </>
                    )}
                    {h.phone && (
                      <a
                        href={h.phone.telHref}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-900"
                      >
                        <Phone className="w-3 h-3 text-teal-700 shrink-0" aria-hidden="true" />
                        <span className="font-mono tabular-nums">{h.phone.raw}</span>
                      </a>
                    )}
                    {!h.emergencyPhone && !h.mobilePhone && !h.phone && (
                      <a
                        href={buildGoogleMapsSearchUrl(`${h.name} ${emergency.location || emergency.country} phone number`)}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[11px] font-semibold text-amber-900"
                      >
                        <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                        <span>Verify number on Maps</span>
                      </a>
                    )}
                    {h.link && (
                      <a
                        href={h.link.href}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-50 hover:bg-teal-100 border border-teal-200 text-[11px] font-semibold text-teal-900 max-w-full"
                      >
                        {h.link.official ? (
                          <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                        ) : (
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        )}
                        <span className="truncate">{h.link.label}</span>
                      </a>
                    )}
                  </div>
                </article>
              );
            };

            if (hospitalViewMode === 'grid') {
              return (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {parsed.hospitals.map((h, idx) =>
                    renderHospitalCard(h, idx, `${h.name}-grid-${idx}`, false),
                  )}
                </div>
              );
            }

            return (
              <MovingCardStrip
                playing={hospitalViewMode === 'moving'}
                direction="left"
                itemCount={parsed.hospitals.length}
                ariaLabel="Closest Hospitals"
                renderItems={(duplicate) =>
                  parsed.hospitals.map((h, idx) =>
                    renderHospitalCard(
                      h,
                      idx,
                      `${h.name}-${duplicate ? 'dup' : 'orig'}-${idx}`,
                      true,
                    ),
                  )
                }
              />
            );
          })()}
        </section>
      )}

      {/* 3. Ready-to-Use Gemini Live / Interactive Emergency Voice Guide */}
      <section
        aria-label="Gemini Live Emergency Gem Setup"
        className="rounded-3xl bg-gradient-to-br from-indigo-950 via-slate-900 to-teal-950 border border-indigo-300/30 text-white p-5 sm:p-6 shadow-[0_24px_54px_-22px_rgba(15,23,42,0.58),inset_0_1px_0_rgba(255,255,255,0.14)] flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="w-9 h-9 rounded-2xl bg-indigo-500/25 border border-indigo-300/40 flex items-center justify-center shrink-0">
              <Sparkles className="w-4.5 h-4.5 text-indigo-200" aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white">
                Keep Ready in Google Gemini · Interactive Live Emergency Guide
              </h3>
              <p className="text-xs text-indigo-100/80 mt-0.5 leading-relaxed">
                First confirms your <strong>saved location</strong> (so you can change it live while talking), then asks <strong>Hospital or Medicine?</strong>, gives specialties + direct ER/mobile numbers, and suggests <strong>Ambulance / Cab (Uber, Ola) / Auto</strong> or 24×7 pharmacy links step by step.
              </p>
              <p className="text-[11px] text-amber-200/90 mt-1">
                Open your saved Gem in the Gemini app and tap the <strong>Live</strong> mic icon once to start voice mode (websites cannot auto-open Gemini&apos;s mic).
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowGemGuide((prev) => !prev)}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold text-white cursor-pointer"
          >
            <span>{showGemGuide ? 'Hide steps' : 'How to save as Gem'}</span>
            {showGemGuide ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleCopy(gemInstructions, 'gem')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold cursor-pointer transition-colors shadow-sm"
          >
            {copiedGem ? (
              <>
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Gem Instructions Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copy Gem Instructions</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => void handleCopy(liveVoiceStarter, 'live')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs font-bold cursor-pointer transition-colors"
          >
            {copiedLive ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-300" aria-hidden="true" />
                <span>Live Voice Prompt Copied</span>
              </>
            ) : (
              <>
                <Mic className="w-3.5 h-3.5 text-teal-300" aria-hidden="true" />
                <span>Copy Quick Live Voice Prompt</span>
              </>
            )}
          </button>
        </div>

        {/* Share Anywhere Strip: WhatsApp, Email, Native Share (Telegram/SMS/Notes), Offline Download */}
        <div className="rounded-2xl bg-slate-950/45 border border-white/12 p-3.5 flex flex-col gap-2.5">
          <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
            Send or Save This Emergency Card
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={whatsappShareUrl}
              target="_blank"
              rel="noopener noreferrer nofollow"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors shadow-sm"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>Send to WhatsApp</span>
            </a>

            <a
              href={mailtoShareUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold transition-colors"
            >
              <Mail className="w-3.5 h-3.5 text-sky-200 shrink-0" aria-hidden="true" />
              <span>Email</span>
            </a>

            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              <Share2 className="w-3.5 h-3.5 text-indigo-200 shrink-0" aria-hidden="true" />
              <span>Share (SMS / Telegram / Notes)</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopy(shareableCard.replace(/\*/g, ''), 'card')}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              {copiedCard ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
                  <span>Card Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-white/80 shrink-0" aria-hidden="true" />
                  <span>Copy Summary</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleDownloadCard}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/12 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold cursor-pointer transition-colors"
            >
              {downloadedCard ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300 shrink-0" aria-hidden="true" />
                  <span>Saved Offline</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5 text-amber-200 shrink-0" aria-hidden="true" />
                  <span>Save Offline (.txt)</span>
                </>
              )}
            </button>
          </div>
          <p className="text-[11px] text-white/65">
            Tip: Send to your own WhatsApp chat or family group so everyone can tap emergency numbers &amp; Google Maps links instantly even in a rush.
          </p>
        </div>

        {showGemGuide && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-1">
            <div className="rounded-2xl bg-slate-950/55 border border-white/12 p-4 flex flex-col gap-2">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-teal-300">
                How to put this into a Gemini Gem
              </div>
              <ol className="text-xs text-white/85 leading-relaxed list-decimal list-inside space-y-1.5">
                <li>Click <strong>Copy Gem Instructions</strong> above.</li>
                <li>Open <strong>gemini.google.com</strong> (or the Gemini app) → <strong>Gem Manager / Explore Gems → New Gem</strong>.</li>
                <li>Name it e.g. <strong>“Medical Help · {emergency.location || 'My Area'}”</strong> and paste the copied instructions into <strong>Instructions</strong>, then click <strong>Save</strong>.</li>
                <li>In an emergency, open that Gem and tap the <strong>Gemini Live</strong> icon to talk hands-free for fast directions and who to call first.</li>
              </ol>
            </div>

            <div className="rounded-2xl bg-slate-950/55 border border-white/12 p-4 flex flex-col gap-1.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-indigo-300">
                Preview of Gem Instructions (auto-filled with this report)
              </div>
              <pre className="text-[11px] text-white/75 font-mono whitespace-pre-wrap leading-relaxed max-h-40 overflow-y-auto pr-1">
                {gemInstructions}
              </pre>
            </div>
          </div>
        )}
      </section>

      {/* 4. 24/7 Medical Shops Nearby (Moving cards + Browse + Grid) */}
      {parsed.pharmacies.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Pill className="w-4.5 h-4.5 text-emerald-700 shrink-0" aria-hidden="true" />
              <h3 className="text-base font-bold text-slate-900">
                24/7 Medical Shops Nearby ({parsed.pharmacies.length})
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setPharmacyViewMode((prev) => (prev === 'moving' ? 'browse' : 'moving'))
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/80 hover:bg-white border border-slate-200 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap shadow-sm"
              >
                {pharmacyViewMode === 'moving' ? (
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
                onClick={() =>
                  setPharmacyViewMode((prev) => (prev === 'grid' ? 'browse' : 'grid'))
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap shadow-sm ${
                  pharmacyViewMode === 'grid'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white/80 hover:bg-white text-slate-800 border-slate-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{pharmacyViewMode === 'grid' ? 'Cards' : 'View All'}</span>
              </button>
            </div>
          </div>

          {(() => {
            const renderPharmacyCard = (
              ph: MedicalPharmacyItem,
              key: string,
              isMarquee: boolean,
            ) => (
              <article
                key={key}
                className={`glass-panel rounded-3xl p-4 flex flex-col gap-2.5 border-white/90 ${
                  isMarquee ? 'w-[300px] sm:w-[330px] shrink-0 snap-start' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-sm font-extrabold text-slate-900 leading-snug">
                    {ph.name}
                  </h4>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                      ph.is24x7
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                        : 'bg-amber-100 text-amber-900 border-amber-300'
                    }`}
                  >
                    {ph.hours || 'Check hours'}
                  </span>
                </div>

                {ph.area && (
                  <div className="inline-flex items-start gap-1.5 text-xs text-slate-700">
                    <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{ph.area}</span>
                  </div>
                )}

                {ph.delivery && (
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-800">
                    <Truck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{ph.delivery}</span>
                  </div>
                )}

                {ph.howToOrder && (
                  <p className="text-[11.5px] text-slate-700 leading-relaxed bg-white/70 border border-slate-200/75 rounded-xl p-2.5">
                    {ph.howToOrder}
                  </p>
                )}

                <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
                  {ph.mobilePhone && (
                    <a
                      href={ph.mobilePhone.telHref}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold"
                    >
                      <Smartphone className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span className="font-mono tabular-nums">{ph.mobilePhone.raw}</span>
                    </a>
                  )}
                  {ph.contact && (
                    <a
                      href={ph.contact.telHref}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-[11px] font-semibold text-slate-900"
                    >
                      <Phone className="w-3 h-3 text-teal-700 shrink-0" aria-hidden="true" />
                      <span className="font-mono tabular-nums">{ph.contact.raw}</span>
                    </a>
                  )}
                  {(ph.mobilePhone?.waHref || ph.contact?.waHref) && (
                    <a
                      href={ph.mobilePhone?.waHref || ph.contact?.waHref || '#'}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-[11px] font-semibold text-emerald-900"
                    >
                      <MessageCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>WhatsApp</span>
                    </a>
                  )}
                  {!ph.mobilePhone && !ph.contact && (
                    <a
                      href={buildGoogleMapsSearchUrl(`${ph.name} ${emergency.location || emergency.country} phone number`)}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-[11px] font-semibold text-amber-900"
                    >
                      <Phone className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>Verify number on Maps</span>
                    </a>
                  )}
                  {ph.link && (
                    <a
                      href={ph.link.href}
                      target="_blank"
                      rel="noopener noreferrer nofollow"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold max-w-full"
                    >
                      {ph.link.official ? (
                        <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
                      ) : (
                        <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                      )}
                      <span className="truncate">{ph.link.label}</span>
                    </a>
                  )}
                </div>
              </article>
            );

            if (pharmacyViewMode === 'grid') {
              return (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {parsed.pharmacies.map((ph, idx) =>
                    renderPharmacyCard(ph, `${ph.name}-grid-${idx}`, false),
                  )}
                </div>
              );
            }

            return (
              <MovingCardStrip
                playing={pharmacyViewMode === 'moving'}
                direction="right"
                itemCount={parsed.pharmacies.length}
                ariaLabel="24/7 Medical Shops"
                renderItems={(duplicate) =>
                  parsed.pharmacies.map((ph, idx) =>
                    renderPharmacyCard(
                      ph,
                      `${ph.name}-${duplicate ? 'dup' : 'orig'}-${idx}`,
                      true,
                    ),
                  )
                }
              />
            );
          })()}
        </section>
      )}

      {/* 5. Online Medicine Ordering Platforms */}
      {parsed.onlinePharmacies.length > 0 && (
        <section className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <ShoppingBag className="w-4.5 h-4.5 text-indigo-700 shrink-0" aria-hidden="true" />
            <h3 className="text-base font-bold text-slate-900">
              Order Medicines Online ({parsed.onlinePharmacies.length})
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {parsed.onlinePharmacies.map((op, idx) => (
              <article
                key={`${op.platform}-${idx}`}
                className="glass-panel rounded-3xl p-4 flex flex-col gap-2.5 border-white/90"
              >
                <div className="flex items-start justify-between gap-2">
                  <h4 className="text-sm font-extrabold text-slate-900">{op.platform}</h4>
                  {op.delivery && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-50 border border-indigo-200 text-[10.5px] font-bold text-indigo-900 shrink-0">
                      <Truck className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>{op.delivery}</span>
                    </span>
                  )}
                </div>

                {op.prescription && (
                  <div className="inline-flex items-start gap-1.5 text-[11px] font-semibold text-slate-700">
                    <FileText className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{op.prescription}</span>
                  </div>
                )}

                {op.howToOrder && (
                  <p className="text-[11.5px] text-slate-700 leading-relaxed">
                    {op.howToOrder}
                  </p>
                )}

                {op.offer && (
                  <div className="inline-flex items-start gap-1.5 text-[11px] font-semibold text-emerald-900 bg-emerald-50/85 border border-emerald-200/80 rounded-xl px-2.5 py-1.5">
                    <Tag className="w-3 h-3 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{op.offer}</span>
                  </div>
                )}

                {op.link && (
                  <a
                    href={op.link.href}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="mt-auto inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition-colors"
                  >
                    {op.link.official ? (
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-200 shrink-0" aria-hidden="true" />
                    ) : (
                      <ExternalLink className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">Open {op.link.label}</span>
                  </a>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {/* 6. Safety Alerts & Verification Reminders */}
      {parsed.alerts.length > 0 && (
        <section className="rounded-3xl bg-slate-900/92 backdrop-blur-2xl border border-white/15 text-white p-5 flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4.5 h-4.5 text-amber-400 shrink-0" aria-hidden="true" />
            <h3 className="text-sm sm:text-base font-bold text-white">
              Important Checks &amp; Safety Reminders
            </h3>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {parsed.alerts.map((al, idx) => (
              <div
                key={`${al.title}-${idx}`}
                className="rounded-2xl bg-slate-950/55 border border-white/12 p-3.5 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[10.5px]">
                  <span className="font-bold text-amber-300">{al.category}</span>
                  <span className="font-mono text-white/60">{al.window}</span>
                </div>
                <div className="text-xs font-bold text-white flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{al.title}</span>
                </div>
                <p className="text-[11.5px] text-white/80 leading-relaxed">{al.detail}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 7. Useful Links & Contacts Footer */}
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
  );
};
