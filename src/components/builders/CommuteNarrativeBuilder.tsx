import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  Check,
  MapPin,
  Navigation,
  Pencil,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  COMMUTE_MODE_OPTIONS,
  COMMUTE_PRIORITY_OPTIONS,
  COMMUTE_PROMPT_TEMPLATES,
  COMMUTE_SAFEGUARD_OPTIONS,
  CommuteBuilderState,
  CommuteDayOption,
  CommuteModeId,
  CommuteSafeguardId,
  DEFAULT_COMMUTE_STATE,
  buildCommuteNarrative,
  buildCommutePrompt,
  buildCommuteTitle,
} from '../../data/commuteBuilder';
import {
  applyPromptNarrative,
  fetchPromptManifest,
  fetchPromptTemplate,
  resolveActivePromptVersion,
} from '../../utils/promptRegistry';
import { PromptCostInfoButton } from '../PromptCostInfoButton';

interface CommuteNarrativeBuilderProps {
  disabled?: boolean;
  activePromptVersion?: string;
  onSync: (payload: {
    title: string;
    prompt: string;
    isReady: boolean;
  }) => void;
}

export function CommuteNarrativeBuilder({
  disabled = false,
  activePromptVersion,
  onSync,
}: CommuteNarrativeBuilderProps) {
  const [state, setState] = useState<CommuteBuilderState>(DEFAULT_COMMUTE_STATE);
  const [customNarrative, setCustomNarrative] = useState<string | null>(null);
  const [editingNarrative, setEditingNarrative] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [resolvedVersion, setResolvedVersion] = useState<string>(activePromptVersion || 'v1');
  const [fileTemplateOverride, setFileTemplateOverride] = useState<{
    version: string;
    isLatest: boolean;
    content: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadVersion = async () => {
      const manifest = await fetchPromptManifest();
      const targetVersion = resolveActivePromptVersion(
        'commute',
        activePromptVersion ? { commute: activePromptVersion } : undefined,
        manifest,
      );
      if (!cancelled) setResolvedVersion(targetVersion);
      const loaded = await fetchPromptTemplate('commute', targetVersion);
      if (!cancelled && loaded) {
        setFileTemplateOverride({
          version: loaded.version,
          isLatest: loaded.isLatest,
          content: loaded.content,
        });
      } else if (!cancelled) {
        setFileTemplateOverride(null);
      }
    };
    void loadVersion();
    return () => {
      cancelled = true;
    };
  }, [activePromptVersion]);

  const generatedNarrative = useMemo(() => buildCommuteNarrative(state), [state]);
  const activeNarrative =
    customNarrative !== null ? customNarrative : generatedNarrative;
  const assembledPrompt = useMemo(() => {
    if (fileTemplateOverride && (!fileTemplateOverride.isLatest || state.promptTemplateId === 'all_tiers')) {
      return applyPromptNarrative(fileTemplateOverride.content, activeNarrative);
    }
    return buildCommutePrompt(activeNarrative, state);
  }, [activeNarrative, fileTemplateOverride, state]);
  const suggestedTitle = useMemo(() => buildCommuteTitle(state), [state]);
  const isReady = Boolean(state.origin.trim() && state.destination.trim());

  useEffect(() => {
    onSync({
      title: suggestedTitle,
      prompt: assembledPrompt,
      isReady,
    });
  }, [assembledPrompt, isReady, onSync, suggestedTitle]);

  const updateField = <K extends keyof CommuteBuilderState>(
    key: K,
    value: CommuteBuilderState[K],
  ) => {
    setState((prev) => ({ ...prev, [key]: value }));
  };

  const toggleMode = (modeId: CommuteModeId) => {
    setState((prev) => {
      const exists = prev.preferredModes.includes(modeId);
      return {
        ...prev,
        preferredModes: exists
          ? prev.preferredModes.filter((id) => id !== modeId)
          : [...prev.preferredModes, modeId],
      };
    });
  };

  const toggleSafeguard = (id: CommuteSafeguardId) => {
    setState((prev) => {
      const exists = prev.safeguards.includes(id);
      return {
        ...prev,
        safeguards: exists
          ? prev.safeguards.filter((s) => s !== id)
          : [...prev.safeguards, id],
      };
    });
  };

  const handleSwapRoute = () => {
    setState((prev) => ({
      ...prev,
      origin: prev.destination,
      destination: prev.origin,
    }));
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(assembledPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Ignore clipboard permission errors inside restricted frames
    }
  };

  return (
    <div className="flex flex-col gap-5">
      {/* Step 1: Guided UI Controls */}
      <div className="glass-subpanel rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-teal-700 text-white text-[11px] font-bold font-mono">
              1
            </span>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Shape Your Trip
            </h2>
          </div>
          <span className="text-[11px] text-slate-500">
            Pick options below — no prompt writing needed
          </span>
        </div>

        {/* Route: Origin <-> Destination */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2.5 items-end">
          <div>
            <label
              htmlFor="commute-origin"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1"
            >
              <MapPin className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              <span>From (Origin)</span>
              <span className="text-rose-600">*</span>
            </label>
            <input
              id="commute-origin"
              type="text"
              required
              autoFocus
              disabled={disabled}
              value={state.origin}
              onChange={(e) => updateField('origin', e.target.value)}
              placeholder="e.g., Indiranagar Metro"
              className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
            />
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={handleSwapRoute}
            title="Swap origin and destination"
            aria-label="Swap origin and destination"
            className="hidden sm:inline-flex items-center justify-center w-9 h-9 mb-0.5 rounded-xl bg-white/70 hover:bg-white border border-white/80 text-slate-600 hover:text-teal-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <ArrowLeftRight className="w-4 h-4" aria-hidden="true" />
          </button>

          <div>
            <label
              htmlFor="commute-destination"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1"
            >
              <Navigation className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              <span>To (Destination)</span>
              <span className="text-rose-600">*</span>
            </label>
            <input
              id="commute-destination"
              type="text"
              required
              disabled={disabled}
              value={state.destination}
              onChange={(e) => updateField('destination', e.target.value)}
              placeholder="e.g., Airport Terminal 1"
              className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        {/* Day & Timings */}
        <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr_1fr] gap-3 items-end">
          <div>
            <span className="block text-xs font-semibold text-slate-700 mb-1">
              Travel Day
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'today', label: 'Today' },
                  { id: 'tomorrow', label: 'Tomorrow' },
                  { id: 'custom', label: 'Pick date' },
                ] as Array<{ id: CommuteDayOption; label: string }>
              ).map((opt) => {
                const active = state.dayOption === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={disabled}
                    aria-pressed={active}
                    onClick={() => updateField('dayOption', opt.id)}
                    className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-teal-700 text-white shadow-xs'
                        : 'bg-white/60 text-slate-700 border border-white/75 hover:bg-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {state.dayOption === 'custom' && (
              <input
                type="date"
                aria-label="Travel date"
                disabled={disabled}
                value={state.customDate}
                onChange={(e) => updateField('customDate', e.target.value)}
                className="mt-2 w-full rounded-xl glass-input px-3 py-2 text-xs font-mono"
              />
            )}
          </div>

          <div>
            <label
              htmlFor="commute-reach-by"
              className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mb-1"
            >
              <Clock className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
              <span>Must Reach By</span>
            </label>
            <input
              id="commute-reach-by"
              type="time"
              disabled={disabled}
              value={state.reachByTime}
              onChange={(e) => updateField('reachByTime', e.target.value)}
              className="w-full rounded-xl glass-input px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>

          <div>
            <label
              htmlFor="commute-depart-after"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Earliest Departure <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              id="commute-depart-after"
              type="time"
              disabled={disabled}
              value={state.departAfterTime}
              onChange={(e) => updateField('departAfterTime', e.target.value)}
              className="w-full rounded-xl glass-input px-3 py-2 text-sm font-mono tabular-nums"
            />
          </div>
        </div>

        {/* Trip Criticality */}
        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-1.5">
            Trip Priority
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {COMMUTE_PRIORITY_OPTIONS.map((opt) => {
              const active = state.priority === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => updateField('priority', opt.id)}
                  className={`text-left rounded-xl p-3 border transition-all cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'bg-teal-700/10 border-teal-700 ring-1 ring-teal-700/30'
                      : 'bg-white/55 border-white/80 hover:bg-white/85'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900">{opt.label}</div>
                  <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                    {opt.subtitle}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Mode Preferences */}
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
            <span className="text-xs font-semibold text-slate-700">
              Modes to Consider
            </span>
            <span className="text-[11px] text-slate-500">
              {state.preferredModes.length === 0
                ? 'All modes included'
                : `${state.preferredModes.length} selected`}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {COMMUTE_MODE_OPTIONS.map((mode) => {
              const active = state.preferredModes.includes(mode.id);
              return (
                <button
                  key={mode.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => toggleMode(mode.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white/60 text-slate-700 border-white/80 hover:bg-white'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Comfort & Safeguards */}
        <div>
          <span className="block text-xs font-semibold text-slate-700 mb-1.5">
            Preferences &amp; Safeguards
          </span>
          <div className="flex flex-wrap gap-1.5">
            {COMMUTE_SAFEGUARD_OPTIONS.map((opt) => {
              const active = state.safeguards.includes(opt.id);
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => toggleSafeguard(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white/55 text-slate-700 border-white/80 hover:bg-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Optional Quick Note */}
        <div>
          <label
            htmlFor="commute-extra-note"
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            Any quick detail? <span className="text-slate-400 font-normal">(optional)</span>
          </label>
          <input
            id="commute-extra-note"
            type="text"
            disabled={disabled}
            value={state.extraNote}
            onChange={(e) => updateField('extraNote', e.target.value)}
            placeholder="e.g., Prefer AC, avoid toll road, step-free access"
            className="w-full rounded-xl glass-input px-3.5 py-2 text-xs"
          />
        </div>
      </div>

      {/* Step 2: Live Narrative Preview */}
      <div className="glass-subpanel rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-teal-700 text-white text-[11px] font-bold font-mono">
              2
            </span>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Your Narrative
            </h2>
            <span className="text-[11px] text-slate-500">
              {customNarrative !== null ? '· Edited manually' : '· Live from controls'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {customNarrative !== null && (
              <button
                type="button"
                disabled={disabled}
                onClick={() => {
                  setCustomNarrative(null);
                  setEditingNarrative(false);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                <span>Sync from controls</span>
              </button>
            )}
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                if (!editingNarrative && customNarrative === null) {
                  setCustomNarrative(generatedNarrative);
                }
                setEditingNarrative((prev) => !prev);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800 hover:underline cursor-pointer"
            >
              <Pencil className="w-3 h-3" aria-hidden="true" />
              <span>{editingNarrative ? 'Done editing' : 'Tweak wording'}</span>
            </button>
          </div>
        </div>

        {editingNarrative ? (
          <textarea
            rows={4}
            disabled={disabled}
            aria-label="Edit generated narrative"
            value={activeNarrative}
            onChange={(e) => setCustomNarrative(e.target.value)}
            className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm leading-relaxed"
          />
        ) : (
          <p className="rounded-xl bg-white/65 border border-white/80 px-4 py-3 text-sm text-slate-800 leading-relaxed">
            {activeNarrative}
          </p>
        )}

        {!isReady && (
          <p className="text-[11px] text-amber-800 font-medium">
            Enter both From (Origin) and To (Destination) above to complete your narrative.
          </p>
        )}
      </div>

      {/* Step 3: Prompt Template Selector + Collapsible Prompt Preview */}
      <div className="glass-subpanel rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-5 h-5 rounded-md bg-teal-700 text-white text-[11px] font-bold font-mono">
              3
            </span>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-800">
              Prompt Template
            </h2>
            <span className="font-mono text-[10.5px] font-bold px-2 py-0.5 rounded-md bg-white/75 border border-slate-200/80 text-teal-900">
              {resolvedVersion}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowPromptPreview((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
          >
            <Compass className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{showPromptPreview ? 'Hide prompt preview' : 'Preview prompt'}</span>
            {showPromptPreview ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {COMMUTE_PROMPT_TEMPLATES.map((tmpl) => {
            const active = state.promptTemplateId === tmpl.id;
            return (
              <button
                key={tmpl.id}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => updateField('promptTemplateId', tmpl.id)}
                className={`text-left rounded-xl p-2.5 border transition-all cursor-pointer disabled:opacity-50 ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white/55 text-slate-800 border-white/80 hover:bg-white/85'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-bold">
                  <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span>{tmpl.label}</span>
                </div>
                <div
                  className={`text-[11px] mt-0.5 leading-snug ${
                    active ? 'text-slate-200' : 'text-slate-600'
                  }`}
                >
                  {tmpl.shortHint}
                </div>
              </button>
            );
          })}
        </div>

        {showPromptPreview && (
          <div className="rounded-xl glass-code p-3.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-slate-300">
                Assembled Prompt Sent to Fresh Breath
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white cursor-pointer"
                >
                  {copiedPrompt ? (
                    <>
                      <Check className="w-3 h-3 text-teal-300" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
                <PromptCostInfoButton
                  promptText={assembledPrompt}
                  templateId="commute"
                  provider="gemini"
                  useSearchGrounding={true}
                  variant="dark"
                  align="right"
                />
              </div>
            </div>
            <pre className="text-[12px] font-mono text-slate-100 whitespace-pre-wrap leading-relaxed max-h-56 overflow-y-auto">
              {assembledPrompt}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
