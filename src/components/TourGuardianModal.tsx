import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileJson,
  Radio,
  X,
} from 'lucide-react';
import {
  buildTourGuardianPrompt,
  type TourGuardianPromptResult,
} from '../utils/tourGuardianPrompt';
import { triggerBlobDownload } from '../utils/threadArchive';
import type { ParsedTripsBlueprint } from './TripsResponseDashboard';

interface TourGuardianModalProps {
  open: boolean;
  initialPlanIndex: number;
  parsed: ParsedTripsBlueprint;
  title?: string;
  destination?: string;
  providerLabel?: string;
  snapshotNumber?: number;
  snapshotLabel?: string;
  activeHotelName?: string;
  activeHotelArea?: string;
  activeHotelPrice?: string;
  activeHotelVerdict?: string;
  costEstimateLine?: string;
  onClose: () => void;
}

export const TourGuardianModal: React.FC<TourGuardianModalProps> = ({
  open,
  initialPlanIndex,
  parsed,
  title,
  destination,
  providerLabel,
  snapshotNumber,
  snapshotLabel,
  activeHotelName,
  activeHotelArea,
  activeHotelPrice,
  activeHotelVerdict,
  costEstimateLine,
  onClose,
}) => {
  const [selectedIndex, setSelectedIndex] = useState(initialPlanIndex);
  const [viewMode, setViewMode] = useState<'prompt' | 'json'>('prompt');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  useEffect(() => {
    if (open) {
      setSelectedIndex(
        Math.min(Math.max(initialPlanIndex, 0), Math.max(parsed.plans.length - 1, 0)),
      );
      setViewMode('prompt');
      setCopiedPrompt(false);
      setCopiedJson(false);
    }
  }, [open, initialPlanIndex, parsed.plans.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const builtPlans = useMemo<TourGuardianPromptResult[]>(() => {
    return parsed.plans.map((plan, idx) =>
      buildTourGuardianPrompt({
        plan,
        planIndex: idx,
        allPlans: parsed.plans,
        parsed,
        title,
        destination,
        providerLabel,
        snapshotNumber,
        snapshotLabel,
        activeHotelName,
        activeHotelArea,
        activeHotelPrice,
        activeHotelVerdict,
        costEstimateLine,
      }),
    );
  }, [
    parsed,
    title,
    destination,
    providerLabel,
    snapshotNumber,
    snapshotLabel,
    activeHotelName,
    activeHotelArea,
    activeHotelPrice,
    activeHotelVerdict,
    costEstimateLine,
  ]);

  if (!open || builtPlans.length === 0) return null;

  const current = builtPlans[selectedIndex] ?? builtPlans[0];
  const displayText = viewMode === 'prompt' ? current.fullPrompt : current.jsonString;

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(current.fullPrompt);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(current.jsonString);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDownloadPromptTxt = () => {
    const blob = new Blob([current.fullPrompt], { type: 'text/plain;charset=utf-8' });
    triggerBlobDownload(blob, `${current.fileSlug}-tour-guardian-prompt.txt`);
  };

  const handleDownloadJson = () => {
    const blob = new Blob([current.jsonString], { type: 'application/json;charset=utf-8' });
    triggerBlobDownload(blob, `${current.fileSlug}-live-itinerary.json`);
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-guardian-modal-title"
        className="w-full max-w-4xl max-h-[90vh] rounded-3xl bg-white shadow-[0_32px_90px_-24px_rgba(15,23,42,0.55)] border border-slate-200/85 overflow-hidden flex flex-col"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 shrink-0 bg-gradient-to-r from-teal-50/70 via-white to-indigo-50/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Radio className="w-4 h-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3
                id="tour-guardian-modal-title"
                className="text-sm sm:text-base font-extrabold text-slate-900 truncate"
              >
                Tour Guardian · Gemini Live Prompt
              </h3>
              <p className="text-[11px] text-slate-600 truncate">
                Copy into Gemini Live on travel day — stays in standby until you say &ldquo;Plan starts&rdquo;.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Tour Guardian Prompt"
            className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Plan Switcher + View Toggle */}
        <div className="px-5 py-2.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {builtPlans.map((bp, idx) => {
              const active = idx === selectedIndex;
              return (
                <button
                  key={`${bp.planShortLabel}-${idx}`}
                  type="button"
                  onClick={() => {
                    setSelectedIndex(idx);
                    setCopiedPrompt(false);
                    setCopiedJson(false);
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white hover:bg-slate-100 text-slate-700 border border-slate-200/80'
                  }`}
                >
                  {bp.planShortLabel} — {bp.planName.slice(0, 26)}
                  {bp.planName.length > 26 ? '…' : ''}
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-xl bg-white border border-slate-200/80">
            <button
              type="button"
              onClick={() => setViewMode('prompt')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                viewMode === 'prompt' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Full Prompt
            </button>
            <button
              type="button"
              onClick={() => setViewMode('json')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                viewMode === 'json' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              JSON Only
            </button>
          </div>
        </div>

        {/* Tip strip: Gem + Save status */}
        <div className="px-5 py-2 bg-teal-50/55 border-b border-teal-100 text-[11px] text-teal-950 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span>
            <strong>Pro tip:</strong> Save this prompt once as a <strong>Gemini Gem</strong> for instant mobile launch — and say <strong>&ldquo;Save status&rdquo;</strong> anytime to checkpoint your progress for the next day.
          </span>
          <span className="font-mono text-[10.5px] text-teal-800 whitespace-nowrap tabular-nums">
            {current.fullPrompt.length.toLocaleString()} chars · {parsed.explore.length} Explore · {parsed.alerts.length} Alerts
          </span>
        </div>

        {/* Read-only prompt/JSON preview */}
        <div className="flex-1 overflow-auto p-4 bg-slate-50/50 min-h-[260px]">
          <pre className="w-full rounded-2xl bg-slate-950 text-slate-100 p-4 text-[11.5px] font-mono leading-relaxed whitespace-pre-wrap break-words border border-slate-800">
            {displayText}
          </pre>
        </div>

        {/* Action Footer */}
        <div className="px-5 py-3 border-t border-slate-100 bg-white flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPromptTxt}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download Prompt (.txt)</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              <FileJson className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download JSON</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyJson()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              {copiedJson ? (
                <>
                  <Check className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                  <span>JSON Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy JSON</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleCopyPrompt()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
            >
              {copiedPrompt ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copied {current.planShortLabel} Prompt!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Copy {current.planShortLabel} Live Prompt</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
