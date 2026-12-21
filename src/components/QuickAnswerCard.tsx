import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  MessageSquareText,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { EscalationRecord } from '../types/planner';
import { evaluateUrlTrust } from '../utils/urlTrust';

interface QuickAnswerCardProps {
  record: EscalationRecord;
  providerLabel: string;
  defaultCollapsed?: boolean;
  /** Optional short label showing which plan will be targeted (e.g., "Plan A only") */
  detectedScopeLabel?: string;
  onRefreshPlan?: (answerRecord: EscalationRecord) => void;
  onDelete?: (recordId: string) => void;
}

function renderTextWithSafeLinks(line: string, lineKey: string): React.ReactNode[] {
  const tokenRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"')\]]+)/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      parts.push(line.slice(lastIndex, match.index));
    }
    const label = match[1] ? match[1].trim() : '';
    const rawUrl = match[2] || match[3] || '';
    const check = evaluateUrlTrust(rawUrl);
    if (check.trusted && check.href) {
      parts.push(
        <a
          key={`${lineKey}-lnk-${idx++}`}
          href={check.href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:text-teal-950 underline decoration-teal-600/50 underline-offset-2"
        >
          {check.level === 'official' ? (
            <ShieldCheck className="w-3 h-3 text-emerald-700 shrink-0" aria-hidden="true" />
          ) : (
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          )}
          <span>{label || check.hostname || 'Verified Link'}</span>
        </a>,
      );
    } else {
      parts.push(
        <span key={`${lineKey}-blk-${idx++}`} className="text-slate-500 italic">
          {label ? `${label} (unverified link hidden)` : '(unverified link hidden)'}
        </span>,
      );
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < line.length) {
    parts.push(line.slice(lastIndex));
  }
  return parts;
}

export const QuickAnswerCard: React.FC<QuickAnswerCardProps> = ({
  record,
  providerLabel,
  defaultCollapsed = false,
  detectedScopeLabel,
  onRefreshPlan,
  onDelete,
}) => {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [copied, setCopied] = useState(false);

  const lines = record.responseText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trimEnd());

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(record.responseText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures in restricted iframes
    }
  };

  const title = record.questionNote?.trim() || 'Follow-up Question';

  return (
    <div className="rounded-2xl bg-white/76 backdrop-blur-2xl border border-teal-600/30 shadow-[0_14px_34px_-18px_rgba(15,23,42,0.28),inset_0_1px_0_rgba(255,255,255,0.92)] overflow-hidden transition-all">
      {/* Compact minimizable header bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 bg-gradient-to-r from-teal-50/90 via-white/80 to-sky-50/85 border-b border-teal-600/15">
        <button
          type="button"
          onClick={() => setCollapsed((prev) => !prev)}
          aria-expanded={!collapsed}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer group"
        >
          <span className="w-7 h-7 rounded-xl bg-teal-600/15 border border-teal-600/25 flex items-center justify-center shrink-0">
            <MessageSquareText className="w-3.5 h-3.5 text-teal-800" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-teal-800">
                Quick Answer
              </span>
              <span className="text-[10.5px] font-medium text-slate-500">
                · {providerLabel}
                {detectedScopeLabel ? ` · ${detectedScopeLabel}` : ''}
              </span>
            </div>
            <div className="text-xs sm:text-[13px] font-bold text-slate-900 truncate group-hover:text-teal-900">
              {title}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {!collapsed && (
            <button
              type="button"
              onClick={handleCopy}
              aria-label="Copy quick answer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/80 hover:bg-white border border-slate-200/80 text-[11px] font-semibold text-slate-700 cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="w-3 h-3 text-emerald-700" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              onClick={() => onDelete(record.id)}
              aria-label="Delete question and answer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/80 hover:bg-rose-50 border border-rose-200/85 text-[11px] font-semibold text-rose-700 hover:text-rose-800 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" aria-hidden="true" />
              <span>Delete</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            aria-label={collapsed ? 'Expand quick answer' : 'Minimize quick answer'}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/85 hover:bg-white border border-teal-700/25 text-[11px] font-semibold text-teal-900 cursor-pointer"
          >
            {collapsed ? (
              <>
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Show</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Minimize</span>
              </>
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="px-4 py-3.5 flex flex-col gap-3">
          <div className="flex flex-col gap-1.5 text-[13px] text-slate-800 leading-relaxed max-h-[320px] overflow-y-auto pr-1">
            {lines.map((rawLine, i) => {
              const trimmed = rawLine.trim();
              if (!trimmed) {
                return <div key={`sp-${i}`} className="h-1" />;
              }
              const cleanBullet = trimmed.replace(/^[-*•]\s+/, '');
              const isBullet = /^[-*•]\s+/.test(trimmed);
              const cleanText = cleanBullet.replace(/\*\*/g, '');
              if (isBullet) {
                return (
                  <div key={`li-${i}`} className="flex items-start gap-2">
                    <span
                      aria-hidden="true"
                      className="w-1.5 h-1.5 rounded-full bg-teal-600 mt-2 shrink-0"
                    />
                    <span>{renderTextWithSafeLinks(cleanText, `li-${i}`)}</span>
                  </div>
                );
              }
              return <p key={`p-${i}`}>{renderTextWithSafeLinks(cleanText, `p-${i}`)}</p>;
            })}
          </div>

          {(onDelete || onRefreshPlan) && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-slate-900/8">
              <span className="text-[11px] text-slate-500">
                {detectedScopeLabel
                  ? `Happy with this? Delete it. Need a swap? Refresh ${detectedScopeLabel}.`
                  : 'Happy with this? Delete it. Need a change? Refresh the affected plan.'}
              </span>
              <div className="flex items-center gap-2">
                {onDelete && (
                  <button
                    type="button"
                    onClick={() => onDelete(record.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/85 hover:bg-rose-50 border border-rose-200/85 text-rose-700 hover:text-rose-800 text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                )}
                {onRefreshPlan && (
                  <button
                    type="button"
                    onClick={() => onRefreshPlan(record)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-teal-900 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    <span>
                      Refresh Plan{detectedScopeLabel ? ` (${detectedScopeLabel})` : ''}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
