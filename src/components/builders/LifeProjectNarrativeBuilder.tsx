import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Minus,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  BuilderFieldDef,
  BuilderValues,
  LIFE_PROJECT_BUILDERS,
  getInitialBuilderValues,
} from '../../data/lifeProjectBuilders';
import { appendQuickReadFormat } from '../../data/quickReadFormat';
import { LifeProjectTemplateId } from '../../types/planner';
import {
  applyPromptNarrative,
  fetchPromptManifest,
  fetchPromptTemplate,
  resolveActivePromptVersion,
} from '../../utils/promptRegistry';
import { PromptCostInfoButton } from '../PromptCostInfoButton';

interface LifeProjectNarrativeBuilderProps {
  templateId: Exclude<LifeProjectTemplateId, 'commute'>;
  disabled?: boolean;
  activePromptVersion?: string;
  onSync: (payload: {
    title: string;
    prompt: string;
    isReady: boolean;
  }) => void;
}

export function LifeProjectNarrativeBuilder({
  templateId,
  disabled = false,
  activePromptVersion,
  onSync,
}: LifeProjectNarrativeBuilderProps) {
  const spec = LIFE_PROJECT_BUILDERS[templateId];
  const [values, setValues] = useState<BuilderValues>(() => getInitialBuilderValues(spec));
  const [templateChoiceId, setTemplateChoiceId] = useState<string>(spec.templates[0].id);
  const [customNarrative, setCustomNarrative] = useState<string | null>(null);
  const [editingNarrative, setEditingNarrative] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [resolvedVersion, setResolvedVersion] = useState<string>(
    activePromptVersion || (templateId === 'shopping' ? 'v3' : templateId === 'trips' ? 'v3' : 'v1'),
  );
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
        templateId,
        activePromptVersion ? { [templateId]: activePromptVersion } : undefined,
        manifest,
      );
      if (!cancelled) setResolvedVersion(targetVersion);
      const loaded = await fetchPromptTemplate(templateId, targetVersion);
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
  }, [activePromptVersion, templateId]);

  const generatedNarrative = useMemo(() => spec.buildNarrative(values), [spec, values]);
  const activeNarrative =
    customNarrative !== null ? customNarrative : generatedNarrative;
  const activeTemplate = useMemo(
    () => spec.templates.find((t) => t.id === templateChoiceId) || spec.templates[0],
    [spec.templates, templateChoiceId],
  );
  const assembledPrompt = useMemo(() => {
    const clean = activeNarrative.trim();
    // Apply exact filesystem template when user rolled back to an older version (or for primary default mode)
    if (fileTemplateOverride && (!fileTemplateOverride.isLatest || templateChoiceId === spec.templates[0].id)) {
      return appendQuickReadFormat(applyPromptNarrative(fileTemplateOverride.content, clean));
    }
    return appendQuickReadFormat(activeTemplate.buildPrompt(clean));
  }, [activeNarrative, activeTemplate, fileTemplateOverride, spec.templates, templateChoiceId]);
  const suggestedTitle = useMemo(() => spec.buildTitle(values), [spec, values]);
  const isReady = useMemo(() => spec.isReady(values), [spec, values]);

  useEffect(() => {
    onSync({
      title: suggestedTitle,
      prompt: assembledPrompt,
      isReady,
    });
  }, [assembledPrompt, isReady, onSync, suggestedTitle]);

  const setFieldValue = (key: string, nextValue: string | string[] | number) => {
    setValues((prev) => ({ ...prev, [key]: nextValue }));
  };

  const toggleMultiOption = (key: string, optionId: string) => {
    setValues((prev) => {
      const current = Array.isArray(prev[key]) ? (prev[key] as string[]) : [];
      const exists = current.includes(optionId);
      return {
        ...prev,
        [key]: exists ? current.filter((x) => x !== optionId) : [...current, optionId],
      };
    });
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

  const renderField = (field: BuilderFieldDef, index: number) => {
    const val = values[field.key];
    const fieldId = `builder-${spec.id}-${field.key}`;
    const spanClass = field.fullWidth ? 'md:col-span-2' : '';

    if (field.kind === 'text') {
      return (
        <div key={field.key} className={spanClass}>
          <label
            htmlFor={fieldId}
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            {field.label}
            {field.required && <span className="text-rose-600 ml-0.5">*</span>}
          </label>
          <input
            id={fieldId}
            type="text"
            required={field.required}
            autoFocus={index === 0}
            disabled={disabled}
            value={typeof val === 'string' ? val : ''}
            onChange={(e) => setFieldValue(field.key, e.target.value)}
            placeholder={field.placeholder}
            className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
          />
          {field.hint && (
            <p className="text-[11px] text-slate-500 mt-1">{field.hint}</p>
          )}
        </div>
      );
    }

    if (field.kind === 'textarea') {
      return (
        <div key={field.key} className={spanClass}>
          <label
            htmlFor={fieldId}
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            {field.label}
            {field.required && <span className="text-rose-600 ml-0.5">*</span>}
          </label>
          <textarea
            id={fieldId}
            rows={3}
            required={field.required}
            disabled={disabled}
            value={typeof val === 'string' ? val : ''}
            onChange={(e) => setFieldValue(field.key, e.target.value)}
            placeholder={field.placeholder}
            className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm leading-relaxed"
          />
        </div>
      );
    }

    if (field.kind === 'date' || field.kind === 'time') {
      return (
        <div key={field.key} className={spanClass}>
          <label
            htmlFor={fieldId}
            className="block text-xs font-semibold text-slate-700 mb-1"
          >
            {field.label}
          </label>
          <input
            id={fieldId}
            type={field.kind}
            disabled={disabled}
            value={typeof val === 'string' ? val : ''}
            onChange={(e) => setFieldValue(field.key, e.target.value)}
            className="w-full rounded-xl glass-input px-3 py-2 text-sm font-mono tabular-nums"
          />
        </div>
      );
    }

    if (field.kind === 'number') {
      const min = field.min ?? 1;
      const max = field.max ?? 99;
      const numVal = typeof val === 'number' ? val : min;
      return (
        <div key={field.key} className={spanClass}>
          <span className="block text-xs font-semibold text-slate-700 mb-1">
            {field.label}
          </span>
          <div className="inline-flex items-center gap-2 rounded-xl bg-white/60 border border-white/80 p-1">
            <button
              type="button"
              disabled={disabled || numVal <= min}
              aria-label={`Decrease ${field.label}`}
              onClick={() => setFieldValue(field.key, Math.max(min, numVal - 1))}
              className="w-8 h-8 rounded-lg bg-white/80 hover:bg-white text-slate-700 flex items-center justify-center border border-white/80 cursor-pointer disabled:opacity-40"
            >
              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <span className="min-w-[2.25rem] text-center text-sm font-bold font-mono tabular-nums text-slate-900">
              {numVal}
            </span>
            <button
              type="button"
              disabled={disabled || numVal >= max}
              aria-label={`Increase ${field.label}`}
              onClick={() => setFieldValue(field.key, Math.min(max, numVal + 1))}
              className="w-8 h-8 rounded-lg bg-white/80 hover:bg-white text-slate-700 flex items-center justify-center border border-white/80 cursor-pointer disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      );
    }

    if (field.kind === 'segmented') {
      return (
        <div key={field.key} className={spanClass}>
          <span className="block text-xs font-semibold text-slate-700 mb-1">
            {field.label}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {field.options?.map((opt) => {
              const active = val === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => setFieldValue(field.key, opt.id)}
                  className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'bg-teal-700 text-white shadow-xs'
                      : 'bg-white/60 text-slate-700 border border-white/80 hover:bg-white'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    if (field.kind === 'cards') {
      const colClass =
        (field.options?.length ?? 3) >= 4
          ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
          : (field.options?.length ?? 3) === 2
            ? 'grid-cols-1 sm:grid-cols-2'
            : 'grid-cols-1 sm:grid-cols-3';
      return (
        <div key={field.key} className={spanClass}>
          <span className="block text-xs font-semibold text-slate-700 mb-1.5">
            {field.label}
          </span>
          <div className={`grid ${colClass} gap-2`}>
            {field.options?.map((opt) => {
              const active = val === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => setFieldValue(field.key, opt.id)}
                  className={`text-left rounded-xl p-3 border transition-all cursor-pointer disabled:opacity-50 ${
                    active
                      ? 'bg-teal-700/10 border-teal-700 ring-1 ring-teal-700/30'
                      : 'bg-white/55 border-white/80 hover:bg-white/85'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900">{opt.label}</div>
                  {opt.subtitle && (
                    <div className="text-[11px] text-slate-600 mt-0.5 leading-snug">
                      {opt.subtitle}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      );
    }

    const selected = Array.isArray(val) ? val : [];
    const isDarkActive = field.kind === 'toggles';
    return (
      <div key={field.key} className={spanClass}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
          <span className="text-xs font-semibold text-slate-700">{field.label}</span>
          <span className="text-[11px] text-slate-500">
            {selected.length === 0 ? 'Optional' : `${selected.length} selected`}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {field.options?.map((opt) => {
            const active = selected.includes(opt.id);
            return (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => toggleMultiOption(field.key, opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer disabled:opacity-50 ${
                  active
                    ? isDarkActive
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white/60 text-slate-700 border-white/80 hover:bg-white'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    );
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
              {spec.heading}
            </h2>
          </div>
          {spec.privacyNote && (
            <span className="inline-flex items-center gap-1 text-[11px] text-teal-900 bg-teal-50/75 border border-teal-200/70 px-2.5 py-1 rounded-lg">
              <ShieldCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span>{spec.privacyNote}</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
          {spec.fields.map((field, index) => renderField(field, index))}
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
            {spec.missingRequiredMessage}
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
          {spec.templates.map((tmpl) => {
            const active = activeTemplate.id === tmpl.id;
            return (
              <button
                key={tmpl.id}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => setTemplateChoiceId(tmpl.id)}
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
                  templateId={templateId}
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
