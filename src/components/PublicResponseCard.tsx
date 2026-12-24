import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Clock,
  CloudSun,
  Copy,
  Download,
  ExternalLink,
  Home,
  MapPin,
  Phone,
  Radio,
  Save,
  ShieldAlert,
  ShieldCheck,
  Tag,
  Utensils,
  Wallet,
  Zap,
} from 'lucide-react';
import { EscalationRecord, LifeProjectTemplateId } from '../types/planner';
import { formatProviderDisplayName } from '../utils/outboundProviders';
import { evaluateUrlTrust } from '../utils/urlTrust';
import {
  SelectedStayAnchorPayload,
  TripExploreItem,
  TripsResponseDashboard,
} from './TripsResponseDashboard';
import { CommuteResponseDashboard } from './CommuteResponseDashboard';
import { BuyerChoiceDashboard } from './BuyerChoiceDashboard';
import { MedicalHelpDashboard } from './MedicalHelpDashboard';
import {
  estimateRunCostInr,
  estimateTokensFromText,
  formatInrRange,
} from '../utils/costEstimate';

interface QuickMetric {
  label: string;
  value: string;
}

interface QuickTable {
  headers: string[];
  rows: string[][];
}

interface QuickCard {
  title: string;
  tag?: string;
  metrics: QuickMetric[];
  bullets: string[];
  paragraphs: string[];
  tables: QuickTable[];
  links: Array<{ label: string; uri: string; official?: boolean }>;
}

interface ParsedQuickRead {
  takeaway?: string;
  highlights: string[];
  cards: QuickCard[];
  backups: string[];
}

const KNOWN_METRIC_KEYS = new Set([
  'TIME',
  'DURATION',
  'COST',
  'FARE',
  'PRICE',
  'BUDGET',
  'BEST FOR',
  'HOURS',
  'TIMING',
  'LOCATION',
  'AREA',
  'ADDRESS',
  'CONTACT',
  'PHONE',
  'WHATSAPP',
  'OFFER',
  'DEAL',
  'RATING',
  'STOP',
  'BOARDING',
  'APPROACH',
  'CUT-OFF',
  'CUTOFF',
  'DEPART',
  'ARRIVE',
  'MODE',
  'TIER',
  'WHEN',
  'BEST TIME',
  'PASS',
  'PERMIT',
  'ALERT',
  'RESTRICTION',
  'RESTRICTIONS',
  'ENTRY FEE',
  'WEATHER',
  'FOOD',
  'MEALS',
  'MEAL COST',
  'STAY RANGE',
  'MARKET',
  'MARKET RANGE',
  'RENT',
  'APARTMENT',
  'APARTMENTS',
  'HOMESTAY',
  'HOTEL',
  'RESORT',
  'RESORTS',
  'BUDGET STAY',
  'HOSTEL',
  'CAB',
  'BUS',
  'TRAIN',
  'FLIGHT',
  'SELF-DRIVE',
  'READS',
]);

function extractLinksFromText(
  raw: string,
): Array<{ label: string; uri: string; official: boolean }> {
  const out: Array<{ label: string; uri: string; official: boolean }> = [];
  const seen = new Set<string>();
  const mdRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  for (const m of raw.matchAll(mdRegex)) {
    const check = evaluateUrlTrust(m[2]);
    if (!check.trusted || !check.href) continue;
    if (!seen.has(check.href)) {
      seen.add(check.href);
      out.push({
        label: m[1].trim() || check.hostname || 'Official Link',
        uri: check.href,
        official: check.level === 'official',
      });
    }
  }
  const urlRegex = /https?:\/\/[^\s<>"')\]]+/g;
  for (const m of raw.matchAll(urlRegex)) {
    const check = evaluateUrlTrust(m[0]);
    if (!check.trusted || !check.href) continue;
    if (!seen.has(check.href)) {
      seen.add(check.href);
      out.push({
        label: check.hostname || 'Open Link',
        uri: check.href,
        official: check.level === 'official',
      });
    }
  }
  return out;
}

function parseTableBlock(lines: string[]): QuickTable | null {
  if (lines.length < 2) return null;
  const splitRow = (line: string) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());

  const headers = splitRow(lines[0]);
  const sep = splitRow(lines[1]);
  const isSeparator = sep.every((c) => /^:?-{2,}:?$/.test(c));
  if (headers.length < 2 || !isSeparator) return null;

  const rows = lines
    .slice(2)
    .map(splitRow)
    .filter((r) => r.some((c) => c.length > 0));
  return rows.length > 0 ? { headers, rows } : null;
}

function populateCardFromLines(title: string, rawLines: string[]): QuickCard {
  const card: QuickCard = {
    title: title.replace(/\*\*/g, '').replace(/[:]+$/, '').trim() || 'Details',
    metrics: [],
    bullets: [],
    paragraphs: [],
    tables: [],
    links: [],
  };
  const seenUrls = new Set<string>();

  const pushLinks = (text: string) => {
    for (const l of extractLinksFromText(text)) {
      if (!seenUrls.has(l.uri)) {
        seenUrls.add(l.uri);
        card.links.push(l);
      }
    }
  };

  let i = 0;
  while (i < rawLines.length) {
    const trimmed = rawLines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    // Markdown table block
    if (trimmed.includes('|') && i + 1 < rawLines.length && rawLines[i + 1].includes('-')) {
      const tableLines: string[] = [];
      let j = i;
      while (j < rawLines.length && rawLines[j].trim().includes('|')) {
        tableLines.push(rawLines[j]);
        j += 1;
      }
      const table = parseTableBlock(tableLines);
      if (table) {
        card.tables.push(table);
        i = j;
        continue;
      }
    }

    // Strip leading bullet marker for KV check
    const cleanedLine = trimmed.replace(/^[-*•]\s+/, '').trim();
    const kvMatch = cleanedLine.match(/^\*{0,2}([A-Za-z][A-Za-z0-9 /&()-]{1,22})\*{0,2}:\s*(.+)$/);
    if (kvMatch) {
      const rawKey = kvMatch[1].trim().toUpperCase();
      const val = kvMatch[2].replace(/\*\*/g, '').trim();

      if (rawKey === 'TAG') {
        card.tag = val;
        i += 1;
        continue;
      }
      if (rawKey === 'LINK' || rawKey === 'URL' || rawKey === 'LINKS') {
        pushLinks(val);
        i += 1;
        continue;
      }
      if (KNOWN_METRIC_KEYS.has(rawKey)) {
        card.metrics.push({ label: kvMatch[1].trim(), value: val });
        pushLinks(val);
        i += 1;
        continue;
      }
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      const b = trimmed.replace(/^[-*•]\s+/, '').trim();
      card.bullets.push(b);
      pushLinks(b);
    } else if (/^\d+[.)]\s+/.test(trimmed)) {
      const b = trimmed.replace(/^\d+[.)]\s+/, '').trim();
      card.bullets.push(b);
      pushLinks(b);
    } else {
      card.paragraphs.push(trimmed);
      pushLinks(trimmed);
    }
    i += 1;
  }

  return card;
}

/**
 * Copy-safe quick-read parser supporting:
 * 1) Strict === SUMMARY === / === CARD: Title === / === BACKUP === markers
 * 2) Standard Markdown headings (#/##/###) and standalone **Bold Headings**
 * 3) Plain-text copy-pasted headings (Option 1:, Tier 1:, 1. Fastest Option, short Title:)
 */
function parseQuickReadResponse(rawText: string): ParsedQuickRead {
  const text = rawText.replace(/\r\n/g, '\n').trim();
  const result: ParsedQuickRead = {
    takeaway: undefined,
    highlights: [],
    cards: [],
    backups: [],
  };
  if (!text) return result;

  // Path 1: Structured === SUMMARY / CARD / BACKUP === markers
  if (/^===\s*(?:SUMMARY|CARD:|BACKUP)/im.test(text)) {
    const blocks = text.split(/(?=^===\s*(?:SUMMARY|CARD:|BACKUP))/im);
    for (const block of blocks) {
      const lines = block.trim().split('\n');
      const first = lines[0]?.trim() || '';
      const bodyLines = lines.slice(1);

      if (/^===\s*SUMMARY\s*===/i.test(first)) {
        for (const raw of bodyLines) {
          const t = raw.trim().replace(/^[-*•]\s+/, '');
          if (!t) continue;
          const tkMatch = t.match(/^TAKEAWAY:\s*(.+)$/i);
          const hlMatch = t.match(/^HIGHLIGHT:\s*(.+)$/i);
          if (tkMatch) {
            result.takeaway = tkMatch[1].trim();
          } else if (hlMatch) {
            result.highlights.push(hlMatch[1].trim());
          } else if (!result.takeaway) {
            result.takeaway = t;
          } else {
            result.highlights.push(t);
          }
        }
      } else if (/^===\s*BACKUP/i.test(first)) {
        for (const raw of bodyLines) {
          const t = raw.trim().replace(/^[-*•]\s+/, '');
          if (t) result.backups.push(t);
        }
      } else {
        const cardTitleMatch = first.match(/^===\s*CARD:\s*(.+?)\s*===?$/i);
        const title = cardTitleMatch ? cardTitleMatch[1].trim() : first.replace(/=+/g, '').trim();
        const card = populateCardFromLines(title, bodyLines);
        if (
          card.metrics.length > 0 ||
          card.bullets.length > 0 ||
          card.paragraphs.length > 0 ||
          card.tables.length > 0 ||
          card.links.length > 0
        ) {
          result.cards.push(card);
        }
      }
    }
    if (result.cards.length > 0 || result.takeaway || result.backups.length > 0) {
      return result;
    }
  }

  // Path 2: Smart Markdown + Plain-text copy-paste fallback
  const lines = text.split('\n');
  let currentTitle: string | null = null;
  let currentLines: string[] = [];

  const isPlainHeading = (line: string, prevEmpty: boolean, nextNonEmpty: string | undefined): boolean => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 84) return false;
    // Strict Markdown heading
    if (/^#{1,3}\s+/.test(trimmed)) return true;
    // Standalone **Bold Heading**
    if (/^\*\*[^*]{2,80}\*\*:?$/.test(trimmed)) return true;
    // Option / Tier / Phase / Plan / Pillar / Step label headings
    if (/^(?:Option|Tier|Choice|Route|Pick|Plan|Phase|Backup|Fallback|Summary|TL;DR|Takeaway)\s*(?:[A-Z0-9#]+)?\s*[:\-–—]/i.test(trimmed)) {
      return true;
    }
    // Numbered title without trailing sentence period (e.g. "1. Fastest Direct Cab")
    if (/^\d+[.)]\s+[A-Z].{2,60}$/.test(trimmed) && !/[.!?]$/.test(trimmed) && Boolean(nextNonEmpty)) {
      return true;
    }
    // Short standalone colon label line after blank line (e.g. "Key Highlights:")
    if (prevEmpty && /^[A-Z][A-Za-z0-9 &/'()-]{2,48}:$/.test(trimmed)) {
      return true;
    }
    return false;
  };

  const flush = () => {
    if (!currentLines.some((l) => l.trim().length > 0)) return;
    const label = (currentTitle || 'At a Glance').replace(/^#{1,3}\s+/, '').replace(/^\*\*/, '').replace(/\*\*:?$/, '').trim();
    const isSummarySection = /^(summary|tl;dr|takeaway|overview|at a glance)$/i.test(label);
    const isBackupSection = /^(backup|fallback|watch-?outs?|contingenc)/i.test(label);
    const parsedCard = populateCardFromLines(label, currentLines);

    if (isSummarySection && !result.takeaway && parsedCard.tables.length === 0) {
      const firstLine = parsedCard.paragraphs[0] || parsedCard.bullets[0];
      if (firstLine) {
        result.takeaway = firstLine;
        result.highlights.push(
          ...parsedCard.paragraphs.slice(1),
          ...(parsedCard.paragraphs.length > 0 ? parsedCard.bullets : parsedCard.bullets.slice(1)),
        );
        return;
      }
    }
    if (isBackupSection && parsedCard.tables.length === 0) {
      result.backups.push(...parsedCard.bullets, ...parsedCard.paragraphs);
      return;
    }
    result.cards.push(parsedCard);
  };

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const prevEmpty = i === 0 || lines[i - 1].trim() === '';
    let nextNonEmpty: string | undefined;
    for (let k = i + 1; k < lines.length; k++) {
      if (lines[k].trim()) {
        nextNonEmpty = lines[k].trim();
        break;
      }
    }

    if (isPlainHeading(raw, prevEmpty, nextNonEmpty)) {
      flush();
      // If line is "Option 1: Title — detail", keep title crisp
      const cleaned = raw.trim().replace(/^#{1,3}\s+/, '').replace(/\*\*/g, '');
      currentTitle = cleaned;
      currentLines = [];
    } else {
      currentLines.push(raw);
    }
  }
  flush();

  // Promote first short sentence to top takeaway if none found and multiple cards exist
  if (!result.takeaway && result.cards.length > 1 && result.cards[0].paragraphs.length === 1 && result.cards[0].metrics.length === 0 && result.cards[0].bullets.length === 0 && result.cards[0].tables.length === 0) {
    result.takeaway = result.cards[0].paragraphs[0];
    result.cards = result.cards.slice(1);
  }

  return result;
}

function renderInlineMarkdown(line: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const tokenRegex = /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|\*\*[^*]+\*\*|https?:\/\/[^\s<>"')\]]+)/g;
  let lastIndex = 0;
  let key = 0;

  for (const match of line.matchAll(tokenRegex)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      parts.push(line.slice(lastIndex, start));
    }
    const token = match[0];
    const mdLink = token.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
    if (mdLink) {
      const check = evaluateUrlTrust(mdLink[2]);
      if (check.trusted && check.href) {
        parts.push(
          <a
            key={key++}
            href={check.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-teal-800 font-semibold underline underline-offset-2 hover:text-teal-950"
          >
            {mdLink[1]}
          </a>,
        );
      } else {
        parts.push(
          <span
            key={key++}
            title={check.reason || 'Untrusted URL blocked'}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[11px] font-medium"
          >
            {mdLink[1]} (untrusted link blocked)
          </span>,
        );
      }
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('http')) {
      const check = evaluateUrlTrust(token);
      if (check.trusted && check.href) {
        parts.push(
          <a
            key={key++}
            href={check.href}
            target="_blank"
            rel="noopener noreferrer nofollow"
            className="text-teal-800 font-medium underline underline-offset-2 hover:text-teal-950 break-all"
          >
            {check.hostname || token}
          </a>,
        );
      } else {
        parts.push(
          <span
            key={key++}
            title={check.reason || 'Untrusted URL blocked'}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[11px] font-medium"
          >
            [untrusted link blocked]
          </span>,
        );
      }
    } else {
      parts.push(token);
    }
    lastIndex = start + token.length;
  }

  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

function getMetricIcon(label: string): React.ReactNode {
  const upper = label.toUpperCase();
  if (upper.includes('PASS') || upper.includes('PERMIT') || upper.includes('ALERT') || upper.includes('RESTRICT')) {
    return <ShieldAlert className="w-3 h-3 text-rose-700 shrink-0" aria-hidden="true" />;
  }
  if (upper.includes('WEATHER')) {
    return <CloudSun className="w-3 h-3 text-sky-700 shrink-0" aria-hidden="true" />;
  }
  if (upper.includes('FOOD') || upper.includes('MEAL')) {
    return <Utensils className="w-3 h-3 text-orange-700 shrink-0" aria-hidden="true" />;
  }
  if (
    upper.includes('STAY') ||
    upper.includes('RENT') ||
    upper.includes('APARTMENT') ||
    upper.includes('HOMESTAY') ||
    upper.includes('HOTEL') ||
    upper.includes('RESORT') ||
    upper.includes('HOSTEL') ||
    upper.includes('MARKET')
  ) {
    return <Home className="w-3 h-3 text-indigo-700 shrink-0" aria-hidden="true" />;
  }
  if (upper.includes('READ')) {
    return <BookOpen className="w-3 h-3 text-teal-700 shrink-0" aria-hidden="true" />;
  }
  if (upper.includes('TIME') || upper.includes('HOUR') || upper.includes('DURATION') || upper.includes('DEPART') || upper.includes('ARRIVE') || upper.includes('CUT')) {
    return <Clock className="w-3 h-3 text-teal-700 shrink-0" aria-hidden="true" />;
  }
  if (
    upper.includes('COST') ||
    upper.includes('FARE') ||
    upper.includes('PRICE') ||
    upper.includes('FEE') ||
    upper.includes('BUDGET') ||
    upper.includes('OFFER') ||
    upper.includes('DEAL') ||
    upper.includes('CAB') ||
    upper.includes('BUS') ||
    upper.includes('TRAIN') ||
    upper.includes('FLIGHT')
  ) {
    return <Wallet className="w-3 h-3 text-amber-700 shrink-0" aria-hidden="true" />;
  }
  if (upper.includes('LOCATION') || upper.includes('AREA') || upper.includes('ADDRESS') || upper.includes('STOP') || upper.includes('BOARDING')) {
    return <MapPin className="w-3 h-3 text-indigo-700 shrink-0" aria-hidden="true" />;
  }
  if (upper.includes('CONTACT') || upper.includes('PHONE') || upper.includes('WHATSAPP')) {
    return <Phone className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />;
  }
  return <Tag className="w-3 h-3 text-slate-500 shrink-0" aria-hidden="true" />;
}

function getTagAccent(tag?: string): {
  ribbon: string;
  badge: string;
  bullet: string;
  glow: string;
  edge: string;
} {
  const t = (tag || '').toLowerCase();
  if (t.includes('alert') || t.includes('pass') || t.includes('restrict') || t.includes('permit') || t.includes('watch')) {
    return {
      ribbon: 'from-rose-500 via-amber-500 to-rose-600',
      badge: 'bg-gradient-to-b from-rose-50 to-rose-100/90 text-rose-950 border-rose-300/80 shadow-[0_2px_6px_-2px_rgba(225,29,72,0.28),inset_0_1px_0_rgba(255,255,255,0.9)]',
      bullet: 'bg-rose-600 shadow-[0_0_0_3px_rgba(244,63,94,0.16)]',
      glow: 'rgba(244, 63, 94, 0.14)',
      edge: 'border-b-rose-700/20',
    };
  }
  if (t.includes('fastest') || t.includes('top') || t.includes('recommend') || t.includes('best') || t.includes('critical')) {
    return {
      ribbon: 'from-teal-500 via-emerald-500 to-teal-700',
      badge: 'bg-gradient-to-b from-teal-50 to-teal-100/90 text-teal-950 border-teal-300/80 shadow-[0_2px_6px_-2px_rgba(15,118,110,0.28),inset_0_1px_0_rgba(255,255,255,0.9)]',
      bullet: 'bg-teal-600 shadow-[0_0_0_3px_rgba(20,184,166,0.16)]',
      glow: 'rgba(20, 184, 166, 0.16)',
      edge: 'border-b-teal-700/20',
    };
  }
  if (t.includes('weather') || t.includes('food') || t.includes('read')) {
    return {
      ribbon: 'from-sky-500 via-cyan-500 to-teal-600',
      badge: 'bg-gradient-to-b from-sky-50 to-sky-100/90 text-sky-950 border-sky-300/80 shadow-[0_2px_6px_-2px_rgba(2,132,199,0.24),inset_0_1px_0_rgba(255,255,255,0.9)]',
      bullet: 'bg-sky-600 shadow-[0_0_0_3px_rgba(14,165,233,0.16)]',
      glow: 'rgba(14, 165, 233, 0.14)',
      edge: 'border-b-sky-700/20',
    };
  }
  if (t.includes('balance') || t.includes('mixed') || t.includes('mid') || t.includes('smart') || t.includes('stay') || t.includes('resort') || t.includes('apartment')) {
    return {
      ribbon: 'from-indigo-500 via-sky-500 to-indigo-700',
      badge: 'bg-gradient-to-b from-indigo-50 to-indigo-100/90 text-indigo-950 border-indigo-300/80 shadow-[0_2px_6px_-2px_rgba(79,70,229,0.26),inset_0_1px_0_rgba(255,255,255,0.9)]',
      bullet: 'bg-indigo-600 shadow-[0_0_0_3px_rgba(99,102,241,0.16)]',
      glow: 'rgba(99, 102, 241, 0.15)',
      edge: 'border-b-indigo-700/20',
    };
  }
  if (t.includes('budget') || t.includes('afford') || t.includes('value') || t.includes('save')) {
    return {
      ribbon: 'from-amber-400 via-orange-400 to-amber-600',
      badge: 'bg-gradient-to-b from-amber-50 to-amber-100/90 text-amber-950 border-amber-300/80 shadow-[0_2px_6px_-2px_rgba(217,119,6,0.26),inset_0_1px_0_rgba(255,255,255,0.9)]',
      bullet: 'bg-amber-600 shadow-[0_0_0_3px_rgba(245,158,11,0.18)]',
      glow: 'rgba(245, 158, 11, 0.15)',
      edge: 'border-b-amber-700/20',
    };
  }
  return {
    ribbon: 'from-slate-400 via-slate-500 to-slate-600',
    badge: 'bg-gradient-to-b from-white to-slate-100 text-slate-800 border-slate-300/80 shadow-[0_2px_6px_-2px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.95)]',
    bullet: 'bg-slate-500 shadow-[0_0_0_3px_rgba(100,116,139,0.14)]',
    glow: 'rgba(100, 116, 139, 0.13)',
    edge: 'border-b-slate-400/30',
  };
}

function getScenarioBriefTitle(
  providerName: string,
  templateId: LifeProjectTemplateId | undefined,
  isClaude: boolean,
): string {
  switch (templateId) {
    case 'commute':
      return `${providerName}'s Commute Plan`;
    case 'shopping':
      return `${providerName}'s Buyer's Choice Brief`;
    case 'trips':
      return `${providerName}'s Trip Plan`;
    case 'party':
      return `${providerName}'s Event Plan`;
    case 'outing':
      return `${providerName}'s Outing Plan`;
    case 'gifts':
      return `${providerName}'s Gift Picks`;
    case 'medicines':
      return `${providerName}'s Medical Help`;
    case 'grocery':
      return `${providerName}'s Grocery Plan`;
    case 'diet':
      return `${providerName}'s Meal Plan`;
    case 'custom':
    default:
      return isClaude ? `${providerName}'s Analysis` : `${providerName}'s Brief`;
  }
}

interface TiltCard3DProps {
  children: React.ReactNode;
  className?: string;
  glowColor?: string;
  maxTilt?: number;
}

/**
 * Lightweight pure-CSS 3D perspective card with subtle pointer tilt and satin glare.
 * Zero WebGL/Three.js overhead; respects prefers-reduced-motion automatically.
 */
const TiltCard3D: React.FC<TiltCard3DProps> = ({
  children,
  className = '',
  glowColor = 'rgba(20, 184, 166, 0.14)',
  maxTilt = 4,
}) => {
  const cardRef = useRef<HTMLDivElement>(null);
  const [tilt, setTilt] = useState<{ rx: number; ry: number; gx: number; gy: number; hovered: boolean }>({
    rx: 0,
    ry: 0,
    gx: 50,
    gy: 35,
    hovered: false,
  });

  const prefersReducedMotion = useMemo(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (prefersReducedMotion || e.pointerType === 'touch') return;
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const ry = (px - 0.5) * maxTilt * 2;
    const rx = (0.5 - py) * maxTilt * 2;
    setTilt({ rx, ry, gx: px * 100, gy: py * 100, hovered: true });
  };

  const handlePointerLeave = () => {
    setTilt({ rx: 0, ry: 0, gx: 50, gy: 35, hovered: false });
  };

  const transformStyle = prefersReducedMotion
    ? undefined
    : `perspective(1100px) rotateX(${tilt.rx.toFixed(2)}deg) rotateY(${tilt.ry.toFixed(2)}deg) ${
        tilt.hovered ? 'translateY(-3px) scale(1.012)' : 'translateY(0px) scale(1)'
      }`;

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      style={{
        transform: transformStyle,
        transformStyle: 'preserve-3d',
        transition: tilt.hovered
          ? 'transform 120ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 220ms ease'
          : 'transform 420ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 360ms ease',
      }}
      className={`relative overflow-hidden will-change-transform ${className}`}
    >
      {/* Subtle satin light sheen tracking pointer */}
      {!prefersReducedMotion && (
        <div
          aria-hidden="true"
          style={{
            opacity: tilt.hovered ? 1 : 0,
            background: `radial-gradient(280px circle at ${tilt.gx.toFixed(1)}% ${tilt.gy.toFixed(1)}%, rgba(255,255,255,0.62), ${glowColor} 38%, transparent 72%)`,
            transition: 'opacity 260ms ease',
          }}
          className="pointer-events-none absolute inset-0 z-0"
        />
      )}
      <div className="relative z-10 flex flex-col gap-3 h-full">{children}</div>
    </div>
  );
};

function normalizeMarkerText(responseText: string): string {
  const cleaned = responseText
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D]/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .replace(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/m, '$1');
  return cleaned.replace(
    /^[ \t]*(?:#{1,4}\s*|\*{1,2})?(===\s*[^=\n]+?)(?:\s*=+)?(?:\*{1,2})?[ \t]*$/gm,
    '$1 ===',
  );
}

export function looksLikeTripsDashboard(
  responseText: string,
  templateId?: LifeProjectTemplateId,
): boolean {
  const normalized = normalizeMarkerText(responseText);
  const hasTripsMarkers = /^===\s*(?:ALERTS|TRANSIT|STAY:|PLAN:|EXPLORE|CONTACTS\s*&\s*LINKS)/im.test(
    normalized,
  );
  const looksLikeTripsBlueprint =
    /^===\s*STAY:/im.test(normalized) ||
    /^===\s*EXPLORE\b/im.test(normalized) ||
    (/\b(?:OUTBOUND_OPT|RETURN_OPT|MATCHED_PERKS|BOOK_LINKS)\s*:/i.test(normalized) &&
      /^===\s*(?:ALERTS|TRANSIT|PLAN:)/im.test(normalized)) ||
    (/^===\s*ALERTS\b/im.test(normalized) &&
      /^===\s*TRANSIT\b/im.test(normalized) &&
      /^===\s*PLAN:/im.test(normalized)) ||
    (/^===\s*PLAN:\s*Plan\s*[A-Z]\b/im.test(normalized) &&
      /^\s*(?:[-*•]\s+)?STOP:\s+/im.test(normalized));
  return (
    (templateId === 'trips' && hasTripsMarkers) ||
    (templateId !== 'commute' &&
      templateId !== 'shopping' &&
      templateId !== 'medicines' &&
      looksLikeTripsBlueprint)
  );
}

interface PublicResponseCardProps {
  record: EscalationRecord;
  templateId?: LifeProjectTemplateId;
  threadTitle?: string;
  promptText?: string;
  onDigDeepPrompt?: (payload: {
    title: string;
    prompt: string;
    variantName: string;
    area: string;
  }) => void;
  existingDigDeepLabels?: Array<{ recordId: string; label: string }>;
  onSelectDigDeepRecord?: (recordId: string) => void;
  onSelectPreferredStay?: (recordId: string, stay: SelectedStayAnchorPayload) => void;
  onResetPreferredStay?: (recordId: string) => void;
  onRebuildPreferredStay?: (recordId: string, stay: SelectedStayAnchorPayload) => void;
  onSelectSnapshot?: (recordId: string, snapshotId: string | undefined) => void;
  onRefreshExplore?: (recordId: string, items: TripExploreItem[], destination: string) => void;
  refreshingExplore?: boolean;
  refreshExploreError?: string | null;
  reanchoringStayId?: string | null;
  reanchoringSeconds?: number;
  reanchorError?: string | null;
  claritySlot?: React.ReactNode;
  quickAnswers?: EscalationRecord[];
  toolbarSlot?: React.ReactNode;
  toolbarSubRow?: React.ReactNode;
}

export const PublicResponseCard: React.FC<PublicResponseCardProps> = ({
  record,
  templateId,
  threadTitle,
  promptText,
  onDigDeepPrompt,
  existingDigDeepLabels,
  onSelectDigDeepRecord,
  onSelectPreferredStay,
  onResetPreferredStay,
  onRebuildPreferredStay,
  onSelectSnapshot,
  onRefreshExplore,
  refreshingExplore,
  refreshExploreError,
  reanchoringStayId,
  reanchoringSeconds,
  reanchorError,
  claritySlot,
  quickAnswers,
  toolbarSlot,
  toolbarSubRow,
}) => {
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [savingZip, setSavingZip] = useState(false);
  const [savedZip, setSavedZip] = useState(false);
  const [saveZipError, setSaveZipError] = useState<string | null>(null);
  const [hasLivePrompt, setHasLivePrompt] = useState(false);
  const tripExporterRef = useRef<(() => Promise<string>) | null>(null);
  const livePromptRef = useRef<(() => void) | null>(null);
  const handleRegisterExporter = useCallback((fn: (() => Promise<string>) | null) => {
    tripExporterRef.current = fn;
  }, []);
  const handleRegisterLivePrompt = useCallback((fn: (() => void) | null) => {
    livePromptRef.current = fn;
    setHasLivePrompt(Boolean(fn));
  }, []);

  const normalizedMarkerText = useMemo(() => {
    const cleaned = record.responseText
      .replace(/^\uFEFF/, '')
      .replace(/[\u200B-\u200D]/g, '')
      .replace(/\r\n/g, '\n')
      .trim()
      .replace(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/m, '$1');
    return cleaned.replace(
      /^[ \t]*(?:#{1,4}\s*|\*{1,2})?(===\s*[^=\n]+?)(?:\s*=+)?(?:\*{1,2})?[ \t]*$/gm,
      '$1 ===',
    );
  }, [record.responseText]);

  const hasTripsMarkers = useMemo(
    () =>
      /^===\s*(?:ALERTS|TRANSIT|STAY:|PLAN:|EXPLORE|CONTACTS\s*&\s*LINKS)/im.test(
        normalizedMarkerText,
      ),
    [normalizedMarkerText],
  );
  const looksLikeTripsBlueprint = useMemo(
    () =>
      /^===\s*STAY:/im.test(normalizedMarkerText) ||
      /^===\s*EXPLORE\b/im.test(normalizedMarkerText) ||
      (/\b(?:OUTBOUND_OPT|RETURN_OPT|MATCHED_PERKS|BOOK_LINKS)\s*:/i.test(normalizedMarkerText) &&
        /^===\s*(?:ALERTS|TRANSIT|PLAN:)/im.test(normalizedMarkerText)) ||
      (/^===\s*ALERTS\b/im.test(normalizedMarkerText) &&
        /^===\s*TRANSIT\b/im.test(normalizedMarkerText) &&
        /^===\s*PLAN:/im.test(normalizedMarkerText)) ||
      (/^===\s*PLAN:\s*Plan\s*[A-Z]\b/im.test(normalizedMarkerText) &&
        /^\s*(?:[-*•]\s+)?STOP:\s+/im.test(normalizedMarkerText)),
    [normalizedMarkerText],
  );
  const hasCommuteMarkers = useMemo(
    () =>
      /^===\s*(?:ALERTS|MODES|TRANSIT|PLAN:|CONTACTS\s*&\s*LINKS)/im.test(
        normalizedMarkerText,
      ),
    [normalizedMarkerText],
  );
  const looksLikeCommuteBlueprint = useMemo(
    () =>
      /^===\s*MODES\b/im.test(normalizedMarkerText) && !looksLikeTripsBlueprint,
    [normalizedMarkerText, looksLikeTripsBlueprint],
  );
  const hasBuyerChoiceMarkers = useMemo(
    () =>
      /^===\s*(?:VARIANTS|CHANNEL_NOTE|VERDICT|ONLINE|OFFLINE|ALERTS|RESOURCES|CONTACTS\s*&\s*LINKS)\b/im.test(
        normalizedMarkerText,
      ),
    [normalizedMarkerText],
  );
  const looksLikeBuyerChoice = useMemo(
    () =>
      /^===\s*VARIANTS\s*===/im.test(normalizedMarkerText) ||
      (/^===\s*VERDICT\s*===/im.test(normalizedMarkerText) &&
        /\b(?:ONLINE_WEIGHT|OFFLINE_WEIGHT)\s*:/i.test(normalizedMarkerText)),
    [normalizedMarkerText],
  );
  const hasMedicalHelpMarkers = useMemo(
    () =>
      /^===\s*(?:EMERGENCY|HOSPITALS|PHARMACIES|ONLINE_PHARMACY)\b/im.test(
        normalizedMarkerText,
      ),
    [normalizedMarkerText],
  );
  const useTripsDashboard =
    (templateId === 'trips' && hasTripsMarkers) ||
    (templateId !== 'commute' &&
      templateId !== 'shopping' &&
      templateId !== 'medicines' &&
      looksLikeTripsBlueprint);
  const useCommuteDashboard =
    (templateId === 'commute' && hasCommuteMarkers) ||
    (!useTripsDashboard &&
      templateId !== 'shopping' &&
      templateId !== 'medicines' &&
      looksLikeCommuteBlueprint);
  const useBuyerChoiceDashboard =
    (templateId === 'shopping' && hasBuyerChoiceMarkers) ||
    (!useTripsDashboard && !useCommuteDashboard && !templateId && looksLikeBuyerChoice);
  const useMedicalHelpDashboard =
    (templateId === 'medicines' && hasMedicalHelpMarkers) ||
    (!useTripsDashboard &&
      !useCommuteDashboard &&
      !useBuyerChoiceDashboard &&
      /^===\s*(?:HOSPITALS|ONLINE_PHARMACY)\b/im.test(normalizedMarkerText));
  const useDashboard =
    useTripsDashboard ||
    useCommuteDashboard ||
    useBuyerChoiceDashboard ||
    useMedicalHelpDashboard;

  const parsed = useMemo(() => parseQuickReadResponse(record.responseText), [record.responseText]);
  const providerName = formatProviderDisplayName(record.provider);
  const isClaude = record.provider === 'claude';
  const briefTitle = getScenarioBriefTitle(providerName, templateId, isClaude);
  const formattedTripRoute = threadTitle
    ? threadTitle
        .replace(/^trip\s*[:·-]\s*/i, '')
        .replace(/\s*(?:→|->|—|–)\s*/g, ' to ')
        .trim()
    : '';
  const formattedCommuteRoute = threadTitle
    ? threadTitle
        .replace(/^commute(?:\s*\([^)]*\))?\s*[:·-]?\s*/i, '')
        .replace(/\s*(?:→|->|—|–)\s*/g, ' to ')
        .trim()
    : '';
  const formattedShoppingItem = threadTitle
    ? threadTitle.replace(/^buyer'?s?\s*choice\s*[:·-]?\s*/i, '').trim()
    : '';
  const formattedMedicalLocation = threadTitle
    ? threadTitle.replace(/^medical\s*help\s*[:·-]?\s*/i, '').trim()
    : '';
  const displayTitle = useTripsDashboard
    ? formattedTripRoute
      ? `Real-Time Intelligence Trip Plan: ${formattedTripRoute}`
      : 'Real-Time Intelligence Trip Plan'
    : useCommuteDashboard
      ? formattedCommuteRoute
        ? `Real-Time Intelligence Commute Plan: ${formattedCommuteRoute}`
        : 'Real-Time Intelligence Commute Plan'
      : useBuyerChoiceDashboard
        ? formattedShoppingItem
          ? `Real-Time Buyer's Choice: ${formattedShoppingItem}`
          : "Real-Time Buyer's Choice"
        : useMedicalHelpDashboard
          ? formattedMedicalLocation
            ? `Real-Time Medical Help: ${formattedMedicalLocation}`
            : 'Real-Time Medical Help'
          : threadTitle
            ? `${briefTitle}: ${threadTitle}`
            : briefTitle;

  const activePromptText = promptText?.trim() || record.responseText;

  const costEstimateLine = useMemo(() => {
    const promptForCost = record.literalPrompt || activePromptText;
    const liteEstimate = estimateRunCostInr({
      promptText: promptForCost,
      responseText: record.responseText,
      recordedInputTokens: record.inputTokens,
      recordedOutputTokens: record.outputTokens,
      tokensEstimated: record.tokensEstimated,
      modelId: 'gemini-3.5-flash-lite',
      provider: 'gemini',
      useSearchGrounding: false,
      templateId: useTripsDashboard
        ? 'trips'
        : useCommuteDashboard
          ? 'commute'
          : useMedicalHelpDashboard
            ? 'medicines'
            : templateId,
    });
    const receivedTextTokens = estimateTokensFromText(record.responseText);
    const tokenDetail = liteEstimate.outputTokensExact
      ? `sent ${liteEstimate.inputTokens.toLocaleString('en-IN')} + received & thinking ${liteEstimate.outputTokensLow.toLocaleString('en-IN')} tokens`
      : `sent ~${liteEstimate.inputTokens.toLocaleString('en-IN')} + received ~${receivedTextTokens.toLocaleString('en-IN')} + thinking ~${liteEstimate.thinkingTokensLow.toLocaleString('en-IN')}–${liteEstimate.thinkingTokensHigh.toLocaleString('en-IN')} tokens`;
    return `Est. ${formatInrRange(liteEstimate.tokenOnlyInrLow, liteEstimate.tokenOnlyInrHigh)} / request (${tokenDetail} · Light model)`;
  }, [
    activePromptText,
    record.inputTokens,
    record.literalPrompt,
    record.outputTokens,
    record.responseText,
    record.tokensEstimated,
    templateId,
    useCommuteDashboard,
    useMedicalHelpDashboard,
    useTripsDashboard,
  ]);

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(activePromptText);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const handleSaveItinerary = async () => {
    if (!tripExporterRef.current || savingZip) return;
    setSavingZip(true);
    setSaveZipError(null);
    try {
      await tripExporterRef.current();
      setSavedZip(true);
      window.setTimeout(() => setSavedZip(false), 2200);
    } catch {
      setSaveZipError('Could not bundle itinerary ZIP. Please try again.');
    } finally {
      setSavingZip(false);
    }
  };

  return (
    <div
      className={
        useTripsDashboard
          ? 'glass-panel rounded-3xl overflow-hidden flex flex-col border-white/90 shadow-[0_24px_55px_-28px_rgba(15,23,42,0.28),0_6px_18px_-8px_rgba(15,23,42,0.10),inset_0_1px_0_rgba(255,255,255,0.92)]'
          : useDashboard
            ? 'bg-transparent p-0 flex flex-col gap-6'
            : 'glass-panel rounded-3xl p-5 sm:p-6 flex flex-col gap-5 border-white/90 shadow-[0_24px_55px_-28px_rgba(15,23,42,0.28),0_6px_18px_-8px_rgba(15,23,42,0.10),inset_0_1px_0_rgba(255,255,255,0.92)]'
      }
    >
      {/* Header + Unified Icon-Only Toolbar */}
      <div
        className={`flex flex-col gap-2.5 ${
          useTripsDashboard
            ? 'px-4 sm:px-5 py-3.5 border-b border-slate-200/65 bg-white/40'
            : useDashboard
              ? 'rounded-2xl bg-white/48 backdrop-blur-xl border border-white/75 px-4 sm:px-5 py-3.5 shadow-[0_14px_34px_-22px_rgba(15,23,42,0.22)]'
              : 'pb-3.5 border-b border-slate-200/60'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
                {displayTitle}
              </h2>
              <span className="text-[11px] font-mono text-slate-500 whitespace-nowrap">
                {new Date(record.createdAt).toLocaleString()}
              </span>
            </div>
            <p className="text-[11px] font-medium text-slate-600 tabular-nums leading-snug mt-0.5">
              {costEstimateLine}
            </p>
          </div>

          <div
            role="toolbar"
            aria-label="Itinerary actions"
            className="inline-flex items-center gap-1.5 p-1 rounded-2xl bg-white/65 border border-slate-200/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.9)] shrink-0"
          >
            {toolbarSlot}

            {toolbarSlot && (
              <span aria-hidden="true" className="h-5 w-px bg-slate-300/75 mx-0.5" />
            )}

            {useTripsDashboard && (
              <button
                type="button"
                onClick={() => void handleSaveItinerary()}
                disabled={savingZip}
                aria-label={
                  savedZip
                    ? 'Saved itinerary ZIP'
                    : savingZip
                      ? 'Saving itinerary ZIP'
                      : `Save ${isClaude ? 'Claude' : 'Gemini'} Itinerary`
                }
                title={
                  savedZip
                    ? 'Saved ZIP'
                    : savingZip
                      ? 'Saving…'
                      : `Save ${isClaude ? 'Claude' : 'Gemini'} Itinerary (ZIP)`
                }
                className="w-9 h-9 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 border border-teal-800/80 text-white inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                {savedZip ? (
                  <Check className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Save className={`w-4 h-4 ${savingZip ? 'animate-pulse' : ''}`} aria-hidden="true" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleCopyPrompt()}
              aria-label={copiedPrompt ? 'Prompt copied' : 'Copy prompt'}
              title={copiedPrompt ? 'Copied!' : 'Copy prompt'}
              className="w-9 h-9 rounded-xl bg-white/90 hover:bg-white border border-slate-200/90 text-slate-800 inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
            >
              {copiedPrompt ? (
                <Check className="w-4 h-4 text-teal-700" aria-hidden="true" />
              ) : (
                <Copy className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            {useTripsDashboard && hasLivePrompt && (
              <button
                type="button"
                onClick={() => livePromptRef.current?.()}
                aria-label="Open Tour Guardian Live Prompt"
                title="Live Prompt (Tour Guardian)"
                className="relative w-9 h-9 rounded-xl bg-slate-900 hover:bg-teal-800 border border-slate-800 text-teal-300 inline-flex items-center justify-center cursor-pointer transition-colors shrink-0"
              >
                <Radio className="w-4 h-4" aria-hidden="true" />
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-slate-900 animate-pulse"
                />
              </button>
            )}
          </div>
        </div>

        {toolbarSubRow}
      </div>

      {saveZipError && (
        <p className={`text-xs text-rose-700 bg-rose-50/90 border border-rose-200 rounded-xl px-3 py-2 ${useTripsDashboard ? 'mx-4 sm:mx-5 mt-3' : ''}`}>
          {saveZipError}
        </p>
      )}

      {/* Quick-Read Card Dashboard OR Dedicated Trips / Commute / Buyer's Choice / Medical Help Blueprint */}
      {useTripsDashboard ? (
        <TripsResponseDashboard
          record={record}
          onSelectPreferredStay={
            onSelectPreferredStay ? (stay) => onSelectPreferredStay(record.id, stay) : undefined
          }
          onResetPreferredStay={
            onResetPreferredStay ? () => onResetPreferredStay(record.id) : undefined
          }
          onRebuildPreferredStay={
            onRebuildPreferredStay ? (stay) => onRebuildPreferredStay(record.id, stay) : undefined
          }
          onSelectSnapshot={
            onSelectSnapshot ? (snapshotId) => onSelectSnapshot(record.id, snapshotId) : undefined
          }
          onRefreshExplore={
            onRefreshExplore
              ? (items, destination) => onRefreshExplore(record.id, items, destination)
              : undefined
          }
          refreshingExplore={refreshingExplore}
          refreshExploreError={refreshExploreError}
          reanchoringStayId={reanchoringStayId}
          reanchoringSeconds={reanchoringSeconds}
          reanchorError={reanchorError}
          claritySlot={claritySlot}
          quickAnswers={quickAnswers}
          exportTitle={displayTitle}
          costEstimateLine={costEstimateLine}
          onRegisterExporter={handleRegisterExporter}
          onRegisterLivePrompt={handleRegisterLivePrompt}
        />
      ) : useCommuteDashboard ? (
        <CommuteResponseDashboard record={record} />
      ) : useBuyerChoiceDashboard ? (
        <BuyerChoiceDashboard
          record={record}
          onDigDeepPrompt={onDigDeepPrompt}
          existingDigDeepLabels={existingDigDeepLabels}
          onSelectDigDeepRecord={onSelectDigDeepRecord}
        />
      ) : useMedicalHelpDashboard ? (
        <MedicalHelpDashboard record={record} threadTitle={threadTitle} />
      ) : (
        <div className="flex flex-col gap-4">
          {/* At-a-Glance Elevated Hero Stage */}
          {(parsed.takeaway || parsed.highlights.length > 0) && (
            <TiltCard3D
              maxTilt={2.2}
              glowColor="rgba(13, 148, 136, 0.14)"
              className="rounded-2xl bg-gradient-to-br from-teal-50/95 via-white/95 to-indigo-50/75 border border-teal-200/75 border-b-2 border-b-teal-700/20 p-4 sm:p-5 shadow-[0_18px_36px_-20px_rgba(15,118,110,0.34),0_4px_12px_-4px_rgba(15,23,42,0.08),inset_0_1px_0_rgba(255,255,255,0.98)]"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-900">
                <span>At a Glance</span>
              </div>
              {parsed.takeaway && (
                <p className="text-sm sm:text-[15.5px] font-semibold text-slate-900 leading-snug">
                  {renderInlineMarkdown(parsed.takeaway)}
                </p>
              )}
              {parsed.highlights.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
                  {parsed.highlights.map((hl, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl bg-white/90 border border-white border-b-slate-200/80 px-3 py-2 text-xs text-slate-800 flex items-start gap-2 shadow-[0_4px_12px_-6px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,1)]"
                    >
                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-teal-600 shadow-[0_0_0_3px_rgba(20,184,166,0.16)] shrink-0" />
                      <span>{renderInlineMarkdown(hl)}</span>
                    </div>
                  ))}
                </div>
              )}
            </TiltCard3D>
          )}

          {/* Responsive 3D-Depth Option Card Grid */}
          {parsed.cards.length > 0 && (
            <div
              className={`grid grid-cols-1 gap-4 ${
                parsed.cards.length >= 2 ? 'md:grid-cols-2' : ''
              }`}
            >
              {parsed.cards.map((card, idx) => {
                const accent = getTagAccent(card.tag || card.title);
                const spanFull =
                  card.tables.length > 0 ||
                  (parsed.cards.length >= 3 &&
                    parsed.cards.length % 2 === 1 &&
                    idx === parsed.cards.length - 1);
                return (
                  <TiltCard3D
                    key={`${card.title}-${idx}`}
                    glowColor={accent.glow}
                    maxTilt={spanFull ? 2 : 4}
                    className={`rounded-2xl bg-gradient-to-b from-white via-white/95 to-slate-50/90 border border-slate-200/75 border-b-2 ${accent.edge} shadow-[0_18px_36px_-18px_rgba(15,23,42,0.24),0_6px_14px_-6px_rgba(15,23,42,0.10),inset_0_1px_0_rgba(255,255,255,1)] hover:shadow-[0_28px_52px_-20px_rgba(15,23,42,0.32),0_10px_22px_-8px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,1)] ${
                      spanFull ? 'md:col-span-2' : ''
                    }`}
                  >
                    {/* Gradient 3D Top Accent Ribbon */}
                    <div
                      aria-hidden="true"
                      className={`h-1.5 w-full bg-gradient-to-r ${accent.ribbon} shadow-[inset_0_-1px_0_rgba(15,23,42,0.14)]`}
                    />
                    <div className="p-4 pt-3 flex flex-col gap-3.5 h-full">
                      <div className="flex items-start justify-between gap-2.5">
                        <h3 className="text-[14.5px] font-bold text-slate-900 leading-snug tracking-tight">
                          {card.title}
                        </h3>
                        {card.tag && (
                          <span
                            className={`shrink-0 px-2.5 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider border ${accent.badge}`}
                          >
                            {card.tag}
                          </span>
                        )}
                      </div>

                      {/* Tactile 3D Metric Tiles */}
                      {card.metrics.length > 0 && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {card.metrics.map((m, mIdx) => (
                            <div
                              key={`${m.label}-${mIdx}`}
                              className="rounded-xl bg-gradient-to-b from-slate-50/95 to-slate-100/80 border border-slate-200/80 border-b-slate-300/75 px-3 py-2 flex flex-col gap-0.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_6px_-3px_rgba(15,23,42,0.09)]"
                            >
                              <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                                {getMetricIcon(m.label)}
                                <span>{m.label}</span>
                              </div>
                              <div className="text-xs font-semibold text-slate-900 leading-snug break-words">
                                {renderInlineMarkdown(m.value)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Concise Bullets */}
                      {card.bullets.length > 0 && (
                        <ul className="flex flex-col gap-2 text-xs text-slate-700 leading-relaxed">
                          {card.bullets.map((b, bIdx) => (
                            <li key={bIdx} className="flex items-start gap-2.5">
                              <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${accent.bullet}`} />
                              <span>{renderInlineMarkdown(b)}</span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {/* Short Supporting Lines */}
                      {card.paragraphs.length > 0 && (
                        <div className="flex flex-col gap-1.5 text-xs text-slate-700 leading-relaxed">
                          {card.paragraphs.map((p, pIdx) => (
                            <p key={pIdx}>{renderInlineMarkdown(p)}</p>
                          ))}
                        </div>
                      )}

                      {/* Styled Markdown Tables */}
                      {card.tables.map((table, tIdx) => (
                        <div
                          key={tIdx}
                          className="overflow-x-auto rounded-xl border border-slate-200/85 bg-white shadow-[inset_0_1px_2px_rgba(15,23,42,0.04),0_2px_8px_-4px_rgba(15,23,42,0.08)]"
                        >
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-gradient-to-b from-slate-100 to-slate-50 text-slate-700">
                              <tr>
                                {table.headers.map((h, hIdx) => (
                                  <th key={hIdx} className="px-3 py-2 font-bold border-b border-slate-200/80 whitespace-nowrap">
                                    {h}
                                  </th>
                                ))}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200/60">
                              {table.rows.map((row, rIdx) => (
                                <tr key={rIdx} className="hover:bg-teal-50/45 transition-colors">
                                  {row.map((cell, cIdx) => (
                                    <td key={cIdx} className="px-3 py-2 text-slate-800 align-top">
                                      {renderInlineMarkdown(cell)}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}

                      {/* Lifted Actionable Trusted Link Pills */}
                      {card.links.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 pt-2.5 mt-auto border-t border-slate-200/65">
                          {card.links.slice(0, 4).map((l, lIdx) => (
                            <a
                              key={`${l.uri}-${lIdx}`}
                              href={l.uri}
                              target="_blank"
                              rel="noopener noreferrer nofollow"
                              title={l.official ? 'Verified official/trusted HTTPS domain' : 'Safe HTTPS link'}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-b from-teal-50 to-teal-100/85 hover:from-white hover:to-teal-50 border border-teal-200/90 border-b-teal-300 text-[11px] font-semibold text-teal-900 shadow-[0_3px_8px_-3px_rgba(15,118,110,0.28),inset_0_1px_0_rgba(255,255,255,0.95)] hover:-translate-y-0.5 transition-all max-w-full"
                            >
                              {l.official ? (
                                <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                              ) : (
                                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                              )}
                              <span className="truncate max-w-[190px]">{l.label}</span>
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  </TiltCard3D>
                );
              })}
            </div>
          )}

          {/* Elevated Backup & Watch-Outs Callout */}
          {parsed.backups.length > 0 && (
            <div className="rounded-2xl bg-gradient-to-br from-amber-50/95 via-orange-50/60 to-white/90 border border-amber-200/90 border-b-2 border-b-amber-400/50 p-4 flex flex-col gap-2 shadow-[0_14px_28px_-18px_rgba(180,83,9,0.32),inset_0_1px_0_rgba(255,255,255,0.95)]">
              <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-amber-950">
                <span className="w-5 h-5 rounded-md bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shadow-[0_3px_8px_-2px_rgba(217,119,6,0.45)]">
                  <AlertTriangle className="w-3 h-3" aria-hidden="true" />
                </span>
                <span>Backup &amp; Watch-Outs</span>
              </div>
              <ul className="flex flex-col gap-1.5 text-xs text-amber-950/90">
                {parsed.backups.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-600 shadow-[0_0_0_3px_rgba(245,158,11,0.18)] shrink-0" />
                    <span>{renderInlineMarkdown(item)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Verified Source Links (filtered to trusted HTTPS only) */}
      {record.groundingLinks && record.groundingLinks.length > 0 && (() => {
        const evaluated = record.groundingLinks.map((link) => ({
          link,
          check: evaluateUrlTrust(link.uri),
        }));
        const safeLinks = evaluated.filter((item) => item.check.trusted && item.check.href);
        const blockedCount = evaluated.length - safeLinks.length;
        if (safeLinks.length === 0 && blockedCount === 0) return null;
        return (
          <div className="rounded-xl bg-white/50 border border-white/75 p-3.5 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-bold uppercase tracking-wider text-slate-600">
                Verified Sources ({safeLinks.length})
              </span>
              {blockedCount > 0 && (
                <span className="text-slate-500 font-medium">
                  {blockedCount} untrusted link{blockedCount === 1 ? '' : 's'} blocked
                </span>
              )}
            </div>
            {safeLinks.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {safeLinks.map(({ link, check }, idx) => (
                  <a
                    key={`${check.href}-${idx}`}
                    href={check.href}
                    target="_blank"
                    rel="noopener noreferrer nofollow"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white border border-white/90 text-xs font-medium text-teal-800 hover:underline max-w-full"
                  >
                    {check.level === 'official' ? (
                      <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
                    ) : (
                      <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate max-w-[220px]">{link.title || check.hostname}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
};
