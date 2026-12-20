import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Brain,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Layers,
  MapPin,
  Pause,
  Phone,
  ShieldCheck,
  Sparkles,
  Tag,
  Wallet,
  Zap,
} from 'lucide-react';
import { EscalationRecord } from '../types/planner';
import { formatProviderDisplayName } from '../utils/outboundProviders';
import { formatElapsedDuration, useElapsedSeconds } from '../utils/useElapsedTimer';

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
  links: Array<{ label: string; uri: string }>;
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
]);

function extractLinksFromText(raw: string): Array<{ label: string; uri: string }> {
  const out: Array<{ label: string; uri: string }> = [];
  const seen = new Set<string>();
  const mdRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  for (const m of raw.matchAll(mdRegex)) {
    const uri = m[2].replace(/[.,;!?]+$/, '');
    if (!seen.has(uri)) {
      seen.add(uri);
      out.push({ label: m[1].trim() || uri, uri });
    }
  }
  const urlRegex = /https?:\/\/[^\s<>"')\]]+/g;
  for (const m of raw.matchAll(urlRegex)) {
    const uri = m[0].replace(/[.,;!?]+$/, '');
    if (!seen.has(uri)) {
      seen.add(uri);
      try {
        out.push({ label: new URL(uri).hostname.replace(/^www\./, ''), uri });
      } catch {
        out.push({ label: 'Open Link', uri });
      }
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
      parts.push(
        <a
          key={key++}
          href={mdLink[2]}
          target="_blank"
          rel="noreferrer"
          className="text-teal-800 font-semibold underline underline-offset-2 hover:text-teal-950"
        >
          {mdLink[1]}
        </a>,
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('http')) {
      parts.push(
        <a
          key={key++}
          href={token}
          target="_blank"
          rel="noreferrer"
          className="text-teal-800 font-medium underline underline-offset-2 hover:text-teal-950 break-all"
        >
          {token}
        </a>,
      );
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
  if (upper.includes('TIME') || upper.includes('HOUR') || upper.includes('DURATION') || upper.includes('DEPART') || upper.includes('ARRIVE') || upper.includes('CUT')) {
    return <Clock className="w-3 h-3 text-teal-700 shrink-0" aria-hidden="true" />;
  }
  if (upper.includes('COST') || upper.includes('FARE') || upper.includes('PRICE') || upper.includes('BUDGET') || upper.includes('OFFER') || upper.includes('DEAL')) {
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

function getTagAccent(tag?: string): { border: string; badge: string } {
  const t = (tag || '').toLowerCase();
  if (t.includes('fastest') || t.includes('top') || t.includes('recommend') || t.includes('best') || t.includes('critical')) {
    return {
      border: 'border-t-teal-600',
      badge: 'bg-teal-50/95 text-teal-900 border-teal-200',
    };
  }
  if (t.includes('balance') || t.includes('mixed') || t.includes('mid') || t.includes('smart')) {
    return {
      border: 'border-t-indigo-600',
      badge: 'bg-indigo-50/95 text-indigo-900 border-indigo-200',
    };
  }
  if (t.includes('budget') || t.includes('afford') || t.includes('value') || t.includes('save')) {
    return {
      border: 'border-t-amber-600',
      badge: 'bg-amber-50/95 text-amber-900 border-amber-200',
    };
  }
  return {
    border: 'border-t-slate-400',
    badge: 'bg-white/80 text-slate-700 border-slate-200',
  };
}

const QUICK_JUDGMENT_PROMPTS = [
  'How can this be tailored to me?',
  'Which single option fits me best and why?',
  'Spot risks, hidden friction, or what I should skip.',
  'Compare trade-offs against my saved preferences.',
];

interface PublicResponseCardProps {
  record: EscalationRecord;
  isJudging: boolean;
  isThreadLive: boolean;
  privateCoachNoteCount: number;
  onAskPrivateLlm: (recordId: string, question: string) => void;
  onStopJudging: () => void;
  onOpenCoach: () => void;
}

export const PublicResponseCard: React.FC<PublicResponseCardProps> = ({
  record,
  isJudging,
  isThreadLive,
  privateCoachNoteCount,
  onAskPrivateLlm,
  onStopJudging,
  onOpenCoach,
}) => {
  const [viewMode, setViewMode] = useState<'cards' | 'raw'>('cards');
  const [copied, setCopied] = useState(false);
  const [question, setQuestion] = useState(
    record.privateJudgmentQuestion || QUICK_JUDGMENT_PROMPTS[0],
  );
  const elapsedSec = useElapsedSeconds(isJudging);

  const parsed = useMemo(() => parseQuickReadResponse(record.responseText), [record.responseText]);
  const providerName = formatProviderDisplayName(record.provider);
  const isClaude = record.provider === 'claude';

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(record.responseText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  return (
    <div className="glass-panel rounded-2xl p-5 sm:p-6 flex flex-col gap-4 border-white/80">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/60">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center border shrink-0 ${
              isClaude
                ? 'bg-indigo-50/90 border-indigo-200 text-indigo-800'
                : 'bg-teal-50/90 border-teal-200 text-teal-800'
            }`}
          >
            {isClaude ? (
              <Brain className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Zap className="w-4 h-4" aria-hidden="true" />
            )}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900">{providerName} Quick-Read Brief</h2>
              <span className="text-[11px] font-mono text-slate-500">
                {new Date(record.createdAt).toLocaleString()}
              </span>
            </div>
            <p className="text-[11px] text-slate-600">
              Instant summary cards — {parsed.cards.length} card{parsed.cards.length === 1 ? '' : 's'} · zero Private LLM wait.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-lg bg-white/55 border border-white/80 p-0.5">
            <button
              type="button"
              aria-pressed={viewMode === 'cards'}
              onClick={() => setViewMode('cards')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                viewMode === 'cards'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3 h-3" aria-hidden="true" />
              <span>Cards</span>
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'raw'}
              onClick={() => setViewMode('raw')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                viewMode === 'raw'
                  ? 'bg-teal-700 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3 h-3" aria-hidden="true" />
              <span>Raw</span>
            </button>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/60 hover:bg-white border border-white/80 text-[11px] font-semibold text-slate-700 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3 h-3 text-teal-700" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" aria-hidden="true" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Quick-Read Card Dashboard OR Raw Text */}
      {viewMode === 'cards' ? (
        <div className="flex flex-col gap-3.5">
          {/* At-a-Glance Hero Takeaway */}
          {(parsed.takeaway || parsed.highlights.length > 0) && (
            <div className="rounded-2xl bg-gradient-to-br from-teal-700/10 via-white/75 to-indigo-500/5 border border-teal-700/25 p-4 flex flex-col gap-2.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-900">
                <Sparkles className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                <span>At a Glance</span>
              </div>
              {parsed.takeaway && (
                <p className="text-sm sm:text-[15px] font-semibold text-slate-900 leading-snug">
                  {renderInlineMarkdown(parsed.takeaway)}
                </p>
              )}
              {parsed.highlights.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {parsed.highlights.map((hl, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg bg-white/75 border border-white/90 px-2.5 py-1.5 text-xs text-slate-700 flex items-start gap-2"
                    >
                      <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-teal-600 shrink-0" />
                      <span>{renderInlineMarkdown(hl)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Responsive Card Grid */}
          {parsed.cards.length > 0 && (
            <div
              className={`grid grid-cols-1 gap-3 ${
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
                  <div
                    key={`${card.title}-${idx}`}
                    className={`rounded-2xl bg-white/72 backdrop-blur-sm border border-white/90 border-t-[3px] ${accent.border} p-4 shadow-[0_6px_20px_-10px_rgba(15,23,42,0.12)] flex flex-col gap-3 ${
                      spanFull ? 'md:col-span-2' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-slate-900 leading-snug">
                        {card.title}
                      </h3>
                      {card.tag && (
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide border ${accent.badge}`}
                        >
                          {card.tag}
                        </span>
                      )}
                    </div>

                    {/* Glanceable Metrics Mini-Grid */}
                    {card.metrics.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {card.metrics.map((m, mIdx) => (
                          <div
                            key={`${m.label}-${mIdx}`}
                            className="rounded-lg bg-slate-50/85 border border-slate-200/70 px-2.5 py-1.5 flex flex-col gap-0.5"
                          >
                            <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-slate-500">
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
                      <ul className="flex flex-col gap-1.5 text-xs text-slate-700 leading-relaxed">
                        {card.bullets.map((b, bIdx) => (
                          <li key={bIdx} className="flex items-start gap-2">
                            <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-teal-600/80 shrink-0" />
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
                        className="overflow-x-auto rounded-xl border border-slate-200/80 bg-white/80"
                      >
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-100/80 text-slate-700">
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
                              <tr key={rIdx} className="hover:bg-teal-50/40">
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

                    {/* Actionable Links */}
                    {card.links.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1 mt-auto border-t border-slate-200/60">
                        {card.links.slice(0, 4).map((l, lIdx) => (
                          <a
                            key={`${l.uri}-${lIdx}`}
                            href={l.uri}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50/90 hover:bg-teal-100 border border-teal-200/80 text-[11px] font-semibold text-teal-900 max-w-full"
                          >
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span className="truncate max-w-[190px]">{l.label}</span>
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Backup & Watch-Outs Callout */}
          {parsed.backups.length > 0 && (
            <div className="rounded-xl bg-amber-50/80 border border-amber-200/85 p-3.5 flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-950">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-700" aria-hidden="true" />
                <span>Backup &amp; Watch-Outs</span>
              </div>
              <ul className="flex flex-col gap-1 text-xs text-amber-950/90">
                {parsed.backups.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-600 shrink-0" />
                    <span>{renderInlineMarkdown(item)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <pre className="rounded-xl bg-white/70 border border-white/85 p-4 text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed max-h-[420px] overflow-y-auto">
          {record.responseText}
        </pre>
      )}

      {/* Verified Source Links */}
      {record.groundingLinks && record.groundingLinks.length > 0 && (
        <div className="rounded-xl bg-white/50 border border-white/75 p-3.5 flex flex-col gap-1.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
            Verified Sources ({record.groundingLinks.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {record.groundingLinks.map((link, idx) => (
              <a
                key={`${link.uri}-${idx}`}
                href={link.uri}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white border border-white/90 text-xs font-medium text-teal-800 hover:underline max-w-full"
              >
                <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span className="truncate max-w-[220px]">{link.title || link.uri}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {/* On-Demand Private LLM Second-Level Judgment */}
      <div className="rounded-2xl border border-teal-700/30 bg-teal-50/45 p-4 flex flex-col gap-3 relative overflow-hidden">
        {isJudging && <div aria-hidden="true" className="fan-box-sweep" />}
        <div className="relative z-10 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-xs font-bold text-slate-900">
                  Private LLM · Second-Level Judgment (On Demand)
                </div>
                <div className="text-[11px] text-slate-600">
                  Sitting quietly until you ask. Uses your Standard Profile +{' '}
                  {privateCoachNoteCount} manual Private Coach note{privateCoachNoteCount === 1 ? '' : 's'}.
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenCoach}
              className="text-[11px] font-semibold text-teal-800 hover:underline cursor-pointer"
            >
              Manage Private Coach →
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_JUDGMENT_PROMPTS.map((chip) => {
              const active = question === chip;
              return (
                <button
                  key={chip}
                  type="button"
                  disabled={isJudging}
                  onClick={() => setQuestion(chip)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white/70 text-slate-700 border-white/85 hover:bg-white'
                  }`}
                >
                  {chip}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              disabled={isJudging || !isThreadLive}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask your Private LLM how to tailor or judge these options..."
              className="flex-1 rounded-xl glass-input px-3 py-2 text-xs"
            />
            {isJudging ? (
              <button
                type="button"
                onClick={onStopJudging}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-amber-950 bg-amber-50/90 hover:bg-amber-100 border border-amber-300/80 rounded-xl cursor-pointer shrink-0"
              >
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="tabular-nums">Stop ({formatElapsedDuration(elapsedSec)})</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!isThreadLive}
                onClick={() => onAskPrivateLlm(record.id, question)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-xl cursor-pointer shrink-0"
              >
                <Brain className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{record.privateJudgment ? 'Re-Judge with Private LLM' : 'Ask Private LLM'}</span>
              </button>
            )}
          </div>

          {record.privateJudgment && (
            <div className="rounded-xl bg-white/88 border border-teal-200/80 p-4 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-teal-900">
                <span className="font-bold">Private LLM Verdict</span>
                <span className="font-mono text-slate-500">
                  {record.privateJudgmentDurationSeconds
                    ? `${formatElapsedDuration(record.privateJudgmentDurationSeconds)}`
                    : ''}
                  {record.privateJudgmentAt
                    ? ` · ${new Date(record.privateJudgmentAt).toLocaleTimeString()}`
                    : ''}
                </span>
              </div>
              <div className="text-xs sm:text-sm text-slate-800 leading-relaxed flex flex-col gap-1.5">
                {record.privateJudgment.split('\n').map((line, i) => {
                  const t = line.trim();
                  if (!t) return <div key={i} className="h-1" />;
                  if (/^#{1,3}\s+/.test(t)) {
                    return (
                      <h4 key={i} className="text-[11px] font-bold uppercase tracking-wider text-teal-900 pt-1">
                        {t.replace(/^#{1,3}\s+/, '')}
                      </h4>
                    );
                  }
                  if (/^[-*•]\s+/.test(t)) {
                    return (
                      <div key={i} className="flex items-start gap-2 pl-1">
                        <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-teal-700 shrink-0" />
                        <span>{renderInlineMarkdown(t.replace(/^[-*•]\s+/, ''))}</span>
                      </div>
                    );
                  }
                  return <p key={i}>{renderInlineMarkdown(t)}</p>;
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
