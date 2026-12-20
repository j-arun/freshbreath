import React, { useMemo, useState } from 'react';
import {
  Brain,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Layers,
  Pause,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { EscalationRecord } from '../types/planner';
import { formatProviderDisplayName } from '../utils/outboundProviders';
import { formatElapsedDuration, useElapsedSeconds } from '../utils/useElapsedTimer';

interface ParsedSectionCard {
  heading: string;
  bodyLines: string[];
}

/**
 * Lightweight synchronous parser that splits a public LLM's Markdown reply
 * into clean scannable cards immediately—zero Private LLM delay.
 */
function parseResponseIntoCards(rawText: string): ParsedSectionCard[] {
  const text = rawText.trim();
  if (!text) return [];
  const lines = text.split('\n');
  const cards: ParsedSectionCard[] = [];
  let current: ParsedSectionCard | null = null;

  const headingRegex = /^(?:#{1,3}\s+(.+)|\*\*(.+?)\*\*:?)$/;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      if (current && current.bodyLines.length > 0 && current.bodyLines[current.bodyLines.length - 1] !== '') {
        current.bodyLines.push('');
      }
      continue;
    }
    const match = trimmed.match(headingRegex);
    const maybeHeading = (match?.[1] || match?.[2] || '').replace(/\*\*/g, '').trim();
    const isRealHeading = Boolean(match && maybeHeading.length > 0 && maybeHeading.length <= 96);

    if (isRealHeading) {
      if (current && current.bodyLines.some((l) => l.trim().length > 0)) {
        cards.push(current);
      }
      current = { heading: maybeHeading, bodyLines: [] };
    } else {
      if (!current) {
        current = { heading: 'Overview', bodyLines: [] };
      }
      current.bodyLines.push(rawLine);
    }
  }

  if (current && (current.heading || current.bodyLines.some((l) => l.trim().length > 0))) {
    cards.push(current);
  }

  return cards.length > 0 ? cards : [{ heading: 'Response', bodyLines: lines }];
}

function renderInlineMarkdown(line: string): React.ReactNode {
  // Turn [Label](https://...) and **bold** into clean React nodes safely (no dangerouslySetInnerHTML)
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
          className="text-teal-800 font-medium underline underline-offset-2 hover:text-teal-950"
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

  const cards = useMemo(() => parseResponseIntoCards(record.responseText), [record.responseText]);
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
              <h2 className="text-sm font-bold text-slate-900">{providerName} Response</h2>
              <span className="text-[11px] font-mono text-slate-500">
                {new Date(record.createdAt).toLocaleString()}
              </span>
            </div>
            <p className="text-[11px] text-slate-600">
              Shown directly from {providerName} with zero Private LLM wait.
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

      {/* Instant Section Cards or Raw Text */}
      {viewMode === 'cards' ? (
        <div className="grid grid-cols-1 gap-3">
          {cards.map((card, idx) => (
            <div
              key={`${card.heading}-${idx}`}
              className="glass-subpanel rounded-xl p-4 flex flex-col gap-2"
            >
              <h3 className="text-xs font-bold uppercase tracking-wider text-teal-900">
                {card.heading}
              </h3>
              <div className="text-sm text-slate-800 leading-relaxed flex flex-col gap-1.5">
                {card.bodyLines.map((line, lIdx) => {
                  const trimmed = line.trim();
                  if (!trimmed) return <div key={lIdx} className="h-1" />;
                  const isBullet = /^[-*•]\s+/.test(trimmed);
                  if (isBullet) {
                    return (
                      <div key={lIdx} className="flex items-start gap-2 pl-1">
                        <span className="mt-2 w-1.5 h-1.5 rounded-full bg-teal-700/70 shrink-0" />
                        <span>{renderInlineMarkdown(trimmed.replace(/^[-*•]\s+/, ''))}</span>
                      </div>
                    );
                  }
                  return <p key={lIdx}>{renderInlineMarkdown(trimmed)}</p>;
                })}
              </div>
            </div>
          ))}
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
            <div className="rounded-xl bg-white/85 border border-teal-200/80 p-4 flex flex-col gap-2">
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
              <div className="text-sm text-slate-800 leading-relaxed flex flex-col gap-1.5">
                {record.privateJudgment.split('\n').map((line, i) => {
                  const t = line.trim();
                  if (!t) return <div key={i} className="h-1" />;
                  if (/^#{1,3}\s+/.test(t)) {
                    return (
                      <h4 key={i} className="text-xs font-bold uppercase tracking-wider text-slate-900 pt-1">
                        {t.replace(/^#{1,3}\s+/, '')}
                      </h4>
                    );
                  }
                  if (/^[-*•]\s+/.test(t)) {
                    return (
                      <div key={i} className="flex items-start gap-2 pl-1">
                        <span className="mt-2 w-1.5 h-1.5 rounded-full bg-teal-700 shrink-0" />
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
