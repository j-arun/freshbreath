import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Info, X } from 'lucide-react';
import {
  estimateRunCostInr,
  formatInr,
  formatInrRange,
  USD_TO_INR,
} from '../utils/costEstimate';

interface PromptCostInfoButtonProps {
  promptText?: string;
  responseText?: string;
  recordedInputTokens?: number;
  recordedOutputTokens?: number;
  tokensEstimated?: boolean;
  modelId?: string;
  provider?: string;
  useSearchGrounding?: boolean;
  templateId?: string;
  variant?: 'light' | 'dark';
  align?: 'right' | 'left';
}

export const PromptCostInfoButton: React.FC<PromptCostInfoButtonProps> = ({
  promptText,
  responseText,
  recordedInputTokens,
  recordedOutputTokens,
  tokensEstimated,
  modelId,
  provider,
  useSearchGrounding = true,
  templateId,
  variant = 'light',
  align = 'right',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const estimate = useMemo(
    () =>
      estimateRunCostInr({
        promptText,
        responseText,
        recordedInputTokens,
        recordedOutputTokens,
        tokensEstimated,
        modelId,
        provider,
        useSearchGrounding,
        templateId,
      }),
    [
      promptText,
      responseText,
      recordedInputTokens,
      recordedOutputTokens,
      tokensEstimated,
      modelId,
      provider,
      useSearchGrounding,
      templateId,
    ],
  );

  const buttonClasses =
    variant === 'dark'
      ? 'inline-flex items-center justify-center w-6 h-6 rounded-md bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white transition-colors cursor-pointer shrink-0'
      : 'inline-flex items-center justify-center w-7 h-7 rounded-lg bg-white/80 hover:bg-white border border-slate-200/85 text-slate-600 hover:text-teal-800 transition-colors cursor-pointer shrink-0';

  const outputTokensLabel = estimate.outputTokensExact
    ? estimate.outputTokensLow.toLocaleString('en-IN')
    : `~${estimate.outputTokensLow.toLocaleString('en-IN')}–${estimate.outputTokensHigh.toLocaleString('en-IN')}`;

  return (
    <div ref={containerRef} className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-label="Estimated cost in Indian Rupees"
        aria-expanded={open}
        title="Estimated Gemini cost (₹)"
        className={buttonClasses}
      >
        <Info className="w-3.5 h-3.5" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Estimated API cost in Indian Rupees"
          className={`absolute top-full mt-2 z-50 w-[min(90vw,330px)] rounded-2xl bg-white/98 backdrop-blur-xl border border-slate-200/95 shadow-[0_22px_50px_-18px_rgba(15,23,42,0.34),0_4px_12px_-4px_rgba(15,23,42,0.12)] p-3.5 text-left text-slate-800 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-200/75">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 leading-tight">
                Approx. Cost in Indian Rupees (₹)
              </div>
              <div className="text-[10.5px] font-medium text-teal-800 mt-0.5 truncate">
                {estimate.profile.label}
                {estimate.useSearchGrounding ? ' · Live Search' : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close cost estimate"
              className="p-0.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2.5 rounded-xl bg-teal-50/75 border border-teal-200/70 px-3 py-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[11px] font-semibold text-teal-950">
                1 full run (this plan)
              </span>
              <span className="text-sm font-bold text-teal-900 tabular-nums whitespace-nowrap">
                {formatInrRange(estimate.singleRunInrLow, estimate.singleRunInrHigh)}
              </span>
            </div>
            <div className="text-[10.5px] text-teal-900/80 mt-0.5 tabular-nums">
              Tokens only: {formatInrRange(estimate.tokenOnlyInrLow, estimate.tokenOnlyInrHigh)}
              {estimate.useSearchGrounding
                ? ` · Paid search can add ${formatInrRange(estimate.groundingInrLow, estimate.groundingInrHigh)}`
                : ''}
            </div>
          </div>

          <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[10.5px]">
            <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-1.5">
              <div className="text-slate-500 font-medium">
                Input tokens{estimate.inputTokensExact ? '' : ' (est.)'}
              </div>
              <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                {estimate.inputTokensExact ? '' : '~'}
                {estimate.inputTokens.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200/70 px-2.5 py-1.5">
              <div className="text-slate-500 font-medium">
                Output{estimate.outputTokensExact ? '' : ' + thinking'}
              </div>
              <div className="font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                {outputTokensLabel}
              </div>
            </div>
          </div>

          <div className="mt-2.5 rounded-xl bg-amber-50/65 border border-amber-200/75 px-3 py-2 flex flex-col gap-1">
            <div className="text-[10.5px] font-bold text-amber-950 uppercase tracking-wide">
              If you change / rebuild itinerary
            </div>
            <div className="flex items-center justify-between text-[11px] text-amber-950/90 tabular-nums">
              <span>Each rebuild (starred hotel)</span>
              <span className="font-semibold whitespace-nowrap">
                {formatInrRange(estimate.rebuildInrLow, estimate.rebuildInrHigh)}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-amber-950/90 tabular-nums">
              <span>Initial + 2 changes (3 runs)</span>
              <span className="font-bold whitespace-nowrap">
                {formatInrRange(
                  estimate.totalWith2ChangesInrLow,
                  estimate.totalWith2ChangesInrHigh,
                )}
              </span>
            </div>
            <div className="flex items-center justify-between text-[11px] text-amber-950/90 tabular-nums">
              <span>Initial + 3 changes (4 runs)</span>
              <span className="font-bold whitespace-nowrap">
                {formatInrRange(
                  estimate.totalWith3ChangesInrLow,
                  estimate.totalWith3ChangesInrHigh,
                )}
              </span>
            </div>
          </div>

          <p className="mt-2.5 text-[10px] leading-relaxed text-slate-500">
            Based on {estimate.profile.label} global rates (
            <span className="tabular-nums">${estimate.profile.inputPer1MUsd}/1M</span> in,{' '}
            <span className="tabular-nums">${estimate.profile.outputPer1MUsd}/1M</span> out at{' '}
            <span className="tabular-nums">₹{USD_TO_INR}/$1</span>).{' '}
            {estimate.profile.note} Actual spend is lower inside Google&apos;s free daily
            quota; paid search adds extra only after free limits (typical full trip + 2–3 edits
            costs roughly {formatInr(estimate.totalWith2ChangesInrLow)}–
            {formatInr(estimate.totalWith3ChangesInrHigh)} total, far less than ₹92/$1 per run).
          </p>
        </div>
      )}
    </div>
  );
};
