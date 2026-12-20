import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  ExternalLink,
  FileText,
  Globe,
  Hourglass,
  MapPin,
  Navigation,
  Phone,
  Sparkles,
  Square,
  Star,
  Tag,
  Volume2,
} from 'lucide-react';
import { AppliedEscalationView, GroundingLink } from '../types/planner';
import { formatElapsedDuration } from '../utils/useElapsedTimer';

interface AppliedSolutionRendererProps {
  title?: string;
  biggerPicture?: string;
  appliedNarrative?: string;
  appliedLayout?: AppliedEscalationView;
  groundingLinks?: GroundingLink[];
  durationSeconds?: number;
  compact?: boolean;
}

function cleanTextForSpeech(input: string): string {
  return input
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/https?:\/\/[^\s<>"')\]]+/g, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildResolutionSpeechScript(params: {
  biggerPicture?: string;
  bestPickTitle?: string;
  bestPickReasoning?: string;
  backupAndWatchOuts?: string[];
}): string {
  const sections: string[] = [];

  if (params.biggerPicture?.trim()) {
    const cleaned = cleanTextForSpeech(params.biggerPicture);
    if (cleaned) {
      sections.push(`Bigger Picture. ${cleaned}`);
    }
  }

  const verdictParts: string[] = [];
  if (params.bestPickTitle?.trim()) {
    const cleanedTitle = cleanTextForSpeech(params.bestPickTitle);
    if (cleanedTitle) verdictParts.push(cleanedTitle);
  }
  if (params.bestPickReasoning?.trim()) {
    const cleanedReason = cleanTextForSpeech(params.bestPickReasoning);
    if (cleanedReason) verdictParts.push(cleanedReason);
  }
  if (verdictParts.length > 0) {
    sections.push(`Personal Fit Verdict. ${verdictParts.join('. ')}`);
  }

  const fallbacks = (params.backupAndWatchOuts ?? [])
    .map((item) => cleanTextForSpeech(item))
    .filter(Boolean);
  if (fallbacks.length > 0) {
    sections.push(`Fallbacks, Contingencies and Watch-Outs. ${fallbacks.join('. ')}`);
  }

  return sections.join('. ');
}

function pickPreferredVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  return (
    voices.find((v) => /microsoft/i.test(v.name) && /^en/i.test(v.lang)) ||
    voices.find((v) => /^en-US/i.test(v.lang)) ||
    voices.find((v) => /^en/i.test(v.lang)) ||
    null
  );
}

export const VoiceOutButton: React.FC<{
  text: string;
  label?: string;
  ariaLabel?: string;
  className?: string;
}> = ({
  text,
  label = 'Read aloud',
  ariaLabel = 'Read resolution aloud using system speaker',
  className = '',
}) => {
  const [speaking, setSpeaking] = useState(false);
  const supported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  useEffect(() => {
    return () => {
      if (supported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [supported]);

  useEffect(() => {
    // Stop active speech if the underlying text changes
    if (speaking && supported) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  if (!supported || !text.trim()) return null;

  const handleToggleSpeak = () => {
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voice = pickPreferredVoice();
    if (voice) utterance.voice = voice;
    utterance.rate = 1;
    utterance.pitch = 1;
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    setSpeaking(true);
    window.speechSynthesis.speak(utterance);
  };

  return (
    <button
      type="button"
      onClick={handleToggleSpeak}
      aria-pressed={speaking}
      aria-label={speaking ? 'Stop reading aloud' : ariaLabel}
      title={speaking ? 'Stop playback' : 'Play Bigger Picture, Personal Fit Verdict, and Fallbacks'}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
        speaking
          ? 'bg-teal-700 border-teal-800 text-white hover:bg-teal-800'
          : 'bg-white/85 border-teal-200/85 text-teal-900 hover:bg-teal-50'
      } ${className}`}
    >
      {speaking ? (
        <>
          <Square className="w-3 h-3 fill-current shrink-0" aria-hidden="true" />
          <span>Stop</span>
        </>
      ) : (
        <>
          <Volume2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
};

function getHostname(uri: string): string {
  try {
    return new URL(uri).hostname.replace(/^www\./, '');
  } catch {
    return uri;
  }
}

function isSafeHttpUrl(uri?: string): string | null {
  if (!uri || !uri.trim()) return null;
  try {
    const parsed = new URL(uri.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

const SafeOptionCardImage: React.FC<{ src?: string; alt: string }> = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);
  const safeSrc = useMemo(() => isSafeHttpUrl(src), [src]);

  useEffect(() => {
    setFailed(false);
  }, [safeSrc]);

  if (!safeSrc || failed) return null;

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200/80 bg-slate-100/70 aspect-[16/9]">
      <img
        src={safeSrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
};

/**
 * Safely renders inline Markdown (**bold**, `code`, [label](https://...), and bare https://... URLs)
 * into clean React nodes without ever injecting raw HTML.
 */
function renderInlineRichText(text: string): React.ReactNode[] {
  const tokenRegex =
    /(\[[^\]]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>"')\]]+|\*\*[^*]+\*\*|`[^`]+`)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }

    const token = match[0];
    if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (linkMatch) {
        const label = linkMatch[1].trim();
        const uri = linkMatch[2].replace(/[.,;!?]+$/, '');
        nodes.push(
          <a
            key={`md-link-${keyIdx++}`}
            href={uri}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 mx-0.5 px-1.5 py-0.5 rounded-md bg-teal-50/90 hover:bg-teal-100 border border-teal-200/85 text-teal-900 font-semibold underline decoration-teal-700/40 underline-offset-2 transition-colors"
          >
            <span>{label}</span>
            <ExternalLink className="w-3 h-3 shrink-0 text-teal-700" aria-hidden="true" />
          </a>,
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('http://') || token.startsWith('https://')) {
      const uri = token.replace(/[.,;!?]+$/, '');
      const trailing = token.slice(uri.length);
      nodes.push(
        <a
          key={`url-${keyIdx++}`}
          href={uri}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 mx-0.5 px-1.5 py-0.5 rounded-md bg-teal-50/90 hover:bg-teal-100 border border-teal-200/85 text-teal-900 font-medium underline decoration-teal-700/40 underline-offset-2 transition-colors"
        >
          <Globe className="w-3 h-3 shrink-0 text-teal-700" aria-hidden="true" />
          <span>{getHostname(uri)}</span>
          <ExternalLink className="w-3 h-3 shrink-0 text-teal-700" aria-hidden="true" />
        </a>,
      );
      if (trailing) nodes.push(trailing);
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-semibold text-slate-950">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="px-1.5 py-0.5 rounded bg-slate-100/90 border border-slate-200/80 font-mono text-[11px] text-slate-900"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else {
      nodes.push(token);
    }

    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes;
}

interface ParsedMarkdownSection {
  heading?: string;
  lines: string[];
}

function splitMarkdownSections(markdown: string): ParsedMarkdownSection[] {
  const rawLines = markdown.split(/\r?\n/);
  const sections: ParsedMarkdownSection[] = [];
  let current: ParsedMarkdownSection = { lines: [] };

  const headingRegex = /^(?:#{1,4}\s+(.+)|-\s+\*\*([^*]{3,80})\*\*\s*$|(?:\d+\.\s+)?\*\*([^*]{3,80})\*\*:?\s*$)/;

  for (const line of rawLines) {
    const trimmed = line.trim();
    const match = headingRegex.exec(trimmed);
    if (match) {
      const headingText = (match[1] || match[2] || match[3] || '').replace(/[:#]+$/, '').trim();
      if (current.heading || current.lines.some((l) => l.trim().length > 0)) {
        sections.push(current);
      }
      current = { heading: headingText, lines: [] };
    } else {
      current.lines.push(line);
    }
  }

  if (current.heading || current.lines.some((l) => l.trim().length > 0)) {
    sections.push(current);
  }

  return sections;
}

const RichMarkdownBlockLines: React.FC<{ lines: string[] }> = ({ lines }) => {
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Markdown table block
    if (trimmed.startsWith('|') && trimmed.includes('|', 1)) {
      const tableLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        tableLines.push(lines[i].trim());
        i += 1;
      }
      const rows = tableLines
        .filter((row) => !/^\|[\s:|-]+\|$/.test(row))
        .map((row) =>
          row
            .replace(/^\|/, '')
            .replace(/\|$/, '')
            .split('|')
            .map((cell) => cell.trim()),
        );
      if (rows.length > 0) {
        const [headerRow, ...bodyRows] = rows;
        blocks.push(
          <div
            key={`tbl-${i}`}
            className="overflow-x-auto rounded-xl border border-slate-200/85 bg-white/85 shadow-sm my-1"
          >
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-100/80 border-b border-slate-200/85">
                <tr>
                  {headerRow.map((cell, cIdx) => (
                    <th key={cIdx} className="px-3 py-2 font-semibold text-slate-900">
                      {renderInlineRichText(cell)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/65">
                {bodyRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-teal-50/35">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-3 py-2 text-slate-700 align-top leading-relaxed">
                        {renderInlineRichText(cell)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
      }
      continue;
    }

    // Bullet / numbered list block
    if (/^(?:[-*•]\s+|\d+[.)]\s+)/.test(trimmed)) {
      const listItems: string[] = [];
      while (i < lines.length && /^(?:[-*•]\s+|\d+[.)]\s+)/.test(lines[i].trim())) {
        listItems.push(lines[i].trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={`list-${i}`} className="flex flex-col gap-1.5 pl-1">
          {listItems.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2 text-xs text-slate-800 leading-relaxed">
              <span
                aria-hidden="true"
                className="mt-1.5 w-1.5 h-1.5 rounded-full bg-teal-700 shrink-0"
              />
              <span>{renderInlineRichText(item)}</span>
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Paragraph block
    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== '' &&
      !lines[i].trim().startsWith('|') &&
      !/^(?:[-*•]\s+|\d+[.)]\s+)/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push(
        <p key={`p-${i}`} className="text-xs text-slate-800 leading-relaxed">
          {renderInlineRichText(paraLines.join(' '))}
        </p>,
      );
    }
  }

  return <div className="flex flex-col gap-2.5">{blocks}</div>;
};

export const AppliedSolutionRenderer: React.FC<AppliedSolutionRendererProps> = ({
  title = 'Applied Solution from Escalation',
  biggerPicture,
  appliedNarrative,
  appliedLayout,
  groundingLinks,
  durationSeconds,
  compact = false,
}) => {
  const [showFullNarrative, setShowFullNarrative] = useState(false);

  const hasCards = Boolean(appliedLayout && appliedLayout.optionCards.length > 0);
  const hasBestPick = Boolean(appliedLayout?.bestPickTitle || appliedLayout?.bestPickReasoning);
  const hasStructuredView = hasCards || hasBestPick;
  const parsedMarkdownSections =
    !hasStructuredView && appliedNarrative ? splitMarkdownSections(appliedNarrative) : [];

  const speechScript = useMemo(
    () =>
      buildResolutionSpeechScript({
        biggerPicture,
        bestPickTitle: appliedLayout?.bestPickTitle,
        bestPickReasoning: appliedLayout?.bestPickReasoning,
        backupAndWatchOuts: appliedLayout?.backupAndWatchOuts,
      }),
    [
      appliedLayout?.backupAndWatchOuts,
      appliedLayout?.bestPickReasoning,
      appliedLayout?.bestPickTitle,
      biggerPicture,
    ],
  );

  return (
    <div className="rounded-2xl bg-gradient-to-br from-amber-50/75 via-white/75 to-teal-50/65 border border-amber-200/80 p-4 sm:p-5 shadow-[0_14px_34px_-14px_rgba(15,23,42,0.14),inset_0_1px_0_rgba(255,255,255,0.95)] flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-amber-200/70">
        <div className="font-bold text-xs text-amber-950 flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
          <span>{title}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {(durationSeconds !== undefined || (groundingLinks && groundingLinks.length > 0)) && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-teal-900 tabular-nums">
              {durationSeconds !== undefined && (
                <span className="inline-flex items-center gap-1 text-amber-900">
                  <Hourglass className="w-3 h-3 text-amber-700 shrink-0" aria-hidden="true" />
                  <span>Applied in {formatElapsedDuration(durationSeconds)}</span>
                </span>
              )}
              {durationSeconds !== undefined && groundingLinks && groundingLinks.length > 0 && (
                <span aria-hidden="true" className="text-slate-400">
                  ·
                </span>
              )}
              {groundingLinks && groundingLinks.length > 0 && (
                <span>
                  {groundingLinks.length} verified source{groundingLinks.length === 1 ? '' : 's'} linked
                </span>
              )}
            </div>
          )}
          {speechScript && (
            <VoiceOutButton
              text={speechScript}
              label="Read aloud"
              ariaLabel="Read Bigger Picture, Personal Fit Verdict, and Fallbacks aloud"
            />
          )}
        </div>
      </div>

      {/* 1. Structured Elevated Presentation (when Local LLM returned optionCards / bestPick) */}
      {hasStructuredView && appliedLayout && (
        <div className="flex flex-col gap-4">
          {hasBestPick && (
            <div className="rounded-xl bg-gradient-to-r from-teal-50/95 via-white/90 to-amber-50/75 border border-teal-300/75 border-l-4 border-l-teal-700 p-4 shadow-[0_10px_24px_-10px_rgba(15,118,110,0.22),inset_0_1px_0_rgba(255,255,255,0.95)] flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-teal-900">
                  <CheckCircle2 className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  <span>Personal Fit Verdict</span>
                </span>
                <span className="text-[11px] font-medium text-teal-800">
                  Matched locally to your profile &amp; constraints
                </span>
              </div>
              {appliedLayout.bestPickTitle && (
                <h3 className="text-sm font-bold text-slate-950 leading-snug">
                  {renderInlineRichText(appliedLayout.bestPickTitle)}
                </h3>
              )}
              {appliedLayout.bestPickReasoning && (
                <p className="text-xs text-slate-800 leading-relaxed">
                  {renderInlineRichText(appliedLayout.bestPickReasoning)}
                </p>
              )}
            </div>
          )}

          {appliedLayout.optionCards.length > 0 && (
            <div
              className={`grid gap-3.5 ${
                compact || appliedLayout.optionCards.length === 1
                  ? 'grid-cols-1'
                  : 'grid-cols-1 md:grid-cols-2'
              }`}
            >
              {appliedLayout.optionCards.map((card, idx) => (
                <div
                  key={`${card.title}-${idx}`}
                  className={`rounded-xl p-4 flex flex-col justify-between gap-3 transition-all duration-200 hover:-translate-y-0.5 ${
                    card.isRecommended
                      ? 'bg-white/92 border border-teal-400/75 shadow-[0_12px_28px_-10px_rgba(15,118,110,0.2),inset_0_1px_0_rgba(255,255,255,0.98)]'
                      : 'bg-white/82 border border-white/90 shadow-[0_8px_22px_-8px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.95)] hover:shadow-[0_14px_28px_-8px_rgba(15,118,110,0.16)]'
                  }`}
                >
                  <div className="flex flex-col gap-2.5">
                    {card.imageUrl && (
                      <SafeOptionCardImage src={card.imageUrl} alt={card.title} />
                    )}

                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        {card.tierLabel && (
                          <div className="text-[10px] font-bold uppercase tracking-wider text-teal-800 mb-0.5">
                            {card.tierLabel}
                          </div>
                        )}
                        <h4 className="text-sm font-bold text-slate-900 leading-snug">
                          {renderInlineRichText(card.title)}
                        </h4>
                      </div>
                      {card.isRecommended && (
                        <span className="text-[11px] font-bold text-teal-900 bg-teal-50 border border-teal-200/85 px-2 py-0.5 rounded-md whitespace-nowrap">
                          Best Fit
                        </span>
                      )}
                    </div>

                    {card.metrics && card.metrics.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {card.metrics.map((metric, mIdx) => (
                          <span
                            key={mIdx}
                            className="px-2 py-0.5 rounded-md bg-slate-100/90 border border-slate-200/85 font-mono text-[11px] tabular-nums text-slate-800"
                          >
                            {metric}
                          </span>
                        ))}
                      </div>
                    )}

                    {(card.highlight || card.offer || card.bestTime) && (
                      <div className="flex flex-col gap-1.5 rounded-lg bg-amber-50/75 border border-amber-200/75 px-3 py-2 text-[11px] text-slate-800">
                        {card.highlight && (
                          <div className="flex items-start gap-1.5 leading-relaxed">
                            <Star className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                              <strong className="font-semibold text-amber-950">Best about it: </strong>
                              {renderInlineRichText(card.highlight)}
                            </span>
                          </div>
                        )}
                        {card.bestTime && (
                          <div className="flex items-start gap-1.5 leading-relaxed">
                            <CalendarClock className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                              <strong className="font-semibold text-slate-900">Best time: </strong>
                              {renderInlineRichText(card.bestTime)}
                            </span>
                          </div>
                        )}
                        {card.offer && (
                          <div className="flex items-start gap-1.5 leading-relaxed">
                            <Tag className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                              <strong className="font-semibold text-emerald-950">Offer: </strong>
                              {renderInlineRichText(card.offer)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {(card.location || card.hours || card.contact || card.howToApproach) && (
                      <div className="flex flex-col gap-1.5 rounded-lg bg-slate-50/90 border border-slate-200/80 px-3 py-2 text-[11px] text-slate-700">
                        {card.location && (
                          <div className="flex items-start gap-1.5 leading-relaxed">
                            <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                              <strong className="font-semibold text-slate-900">Location: </strong>
                              {renderInlineRichText(card.location)}
                            </span>
                          </div>
                        )}
                        {card.hours && (
                          <div className="flex items-start gap-1.5 leading-relaxed">
                            <Clock className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                              <strong className="font-semibold text-slate-900">Hours: </strong>
                              {renderInlineRichText(card.hours)}
                            </span>
                          </div>
                        )}
                        {card.contact && (
                          <div className="flex items-start gap-1.5 leading-relaxed">
                            <Phone className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                              <strong className="font-semibold text-slate-900">Contact / WhatsApp: </strong>
                              {renderInlineRichText(card.contact)}
                            </span>
                          </div>
                        )}
                        {card.howToApproach && (
                          <div className="flex items-start gap-1.5 leading-relaxed">
                            <Navigation className="w-3.5 h-3.5 text-teal-700 shrink-0 mt-0.5" aria-hidden="true" />
                            <span>
                              <strong className="font-semibold text-slate-900">How to approach: </strong>
                              {renderInlineRichText(card.howToApproach)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}

                    {card.summary && (
                      <p className="text-xs text-slate-800 leading-relaxed">
                        {renderInlineRichText(card.summary)}
                      </p>
                    )}

                    {card.details.length > 0 && (
                      <ul className="flex flex-col gap-1.5 pt-1 border-t border-slate-200/60">
                        {card.details.map((detail, dIdx) => (
                          <li
                            key={dIdx}
                            className="flex items-start gap-2 text-xs text-slate-700 leading-relaxed"
                          >
                            <span
                              aria-hidden="true"
                              className="mt-1.5 w-1.5 h-1.5 rounded-full bg-teal-700 shrink-0"
                            />
                            <span>{renderInlineRichText(detail)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {card.links && card.links.length > 0 && (
                    <div className="pt-2.5 border-t border-slate-200/70 flex flex-wrap gap-1.5">
                      {card.links.map((link, lIdx) => (
                        <a
                          key={`${link.uri}-${lIdx}`}
                          href={link.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-teal-50/85 hover:bg-teal-100 border border-teal-200/85 text-[11px] font-semibold text-teal-950 transition-colors max-w-full"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0 text-teal-700" aria-hidden="true" />
                          <span className="truncate max-w-[220px]">
                            {link.title || getHostname(link.uri)}
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {appliedLayout.backupAndWatchOuts && appliedLayout.backupAndWatchOuts.length > 0 && (
            <div className="rounded-xl bg-amber-100/55 border border-amber-300/70 p-3.5 flex flex-col gap-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-950">
                <AlertCircle className="w-3.5 h-3.5 text-amber-800 shrink-0" aria-hidden="true" />
                <span>Fallbacks, Contingencies &amp; Watch-Outs</span>
              </div>
              <ul className="flex flex-col gap-1.5">
                {appliedLayout.backupAndWatchOuts.map((note, nIdx) => (
                  <li
                    key={nIdx}
                    className="flex items-start gap-2 text-xs text-slate-800 leading-relaxed"
                  >
                    <span
                      aria-hidden="true"
                      className="mt-1.5 w-1.5 h-1.5 rounded-full bg-amber-700 shrink-0"
                    />
                    <span>{renderInlineRichText(note)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {appliedNarrative && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => setShowFullNarrative((prev) => !prev)}
                aria-expanded={showFullNarrative}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-900 hover:text-teal-950 hover:underline cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                <span>
                  {showFullNarrative
                    ? 'Hide Complete Local Reasoning Narrative'
                    : 'View Complete Local Reasoning Narrative'}
                </span>
                {showFullNarrative ? (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
              {showFullNarrative && (
                <div className="mt-2.5 rounded-xl bg-white/75 border border-white/90 p-4 shadow-inner">
                  <RichMarkdownBlockLines lines={appliedNarrative.split(/\r?\n/)} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. Markdown Section Cards Fallback (renders rich elevated sections when appliedLayout isn't present) */}
      {!hasStructuredView && parsedMarkdownSections.length > 0 && (
        <div className="flex flex-col gap-3">
          {parsedMarkdownSections.map((sec, sIdx) => (
            <div
              key={sIdx}
              className="rounded-xl bg-white/82 backdrop-blur-md border border-white/90 p-4 shadow-[0_8px_22px_-8px_rgba(15,23,42,0.1),inset_0_1px_0_rgba(255,255,255,0.95)] flex flex-col gap-2"
            >
              {sec.heading && (
                <h4 className="text-xs font-bold uppercase tracking-wide text-teal-900 pb-1.5 border-b border-slate-200/75">
                  {renderInlineRichText(sec.heading)}
                </h4>
              )}
              <RichMarkdownBlockLines lines={sec.lines} />
            </div>
          ))}
        </div>
      )}

      {/* 3. Verified Locations & Real-Time Sources Tray */}
      {groundingLinks && groundingLinks.length > 0 && (
        <div className="pt-3 border-t border-amber-200/75">
          <div className="text-[11px] font-bold uppercase tracking-wider text-amber-950 mb-2">
            Verified Locations &amp; Real-Time Sources
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {groundingLinks.map((link, lIdx) => (
              <a
                key={`${link.uri}-${lIdx}`}
                href={link.uri}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/88 hover:bg-white border border-amber-200/85 shadow-[0_4px_12px_-6px_rgba(15,23,42,0.12)] hover:-translate-y-0.5 transition-all text-xs text-teal-950 group"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Globe className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <div className="font-semibold truncate group-hover:underline">
                      {link.title || getHostname(link.uri)}
                    </div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">
                      {getHostname(link.uri)}
                    </div>
                  </div>
                </div>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400 group-hover:text-teal-700 shrink-0" aria-hidden="true" />
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
