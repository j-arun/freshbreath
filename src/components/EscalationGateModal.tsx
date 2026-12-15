import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  Globe,
  Lock,
  MapPin,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ChallengeItem,
  EscalationRecord,
  FableConfig,
  GroundingLink,
  LocalLlmConfig,
} from '../types/planner';
import { ProfileDraftState } from '../types/profile';
import {
  buildFullThreadContextSummary,
  draftSanitizedEscalationLocally,
} from '../utils/localLlm';
import { escalateToSuperiorThought } from '../utils/gatewayApi';
import {
  buildScrubbedEscalationDraft,
  detectPrivateProfileLeaks,
  redactDetectedProfileLeaks,
} from '../utils/profileContext';
import { formatElapsedDuration, useElapsedSeconds } from '../utils/useElapsedTimer';

interface EscalationGateModalProps {
  token: string;
  challenge: ChallengeItem;
  profile: ProfileDraftState;
  localLlmConfig: LocalLlmConfig;
  fableConfig: FableConfig;
  initialGoalNote?: string;
  onClose: () => void;
  onConsolidate: (record: EscalationRecord) => Promise<void>;
}

export const EscalationGateModal: React.FC<EscalationGateModalProps> = ({
  token,
  challenge,
  profile,
  localLlmConfig,
  fableConfig,
  initialGoalNote = '',
  onClose,
  onConsolidate,
}) => {
  const [step, setStep] = useState<'preparing' | 'review' | 'response'>('preparing');
  const [goalNote, setGoalNote] = useState(initialGoalNote);
  const [whyEscalate, setWhyEscalate] = useState('');
  const [includeLiveLocations, setIncludeLiveLocations] = useState(true);

  const [provider, setProvider] = useState<'gemini' | 'fable'>('gemini');
  const [useLiveSearch, setUseLiveSearch] = useState(true);
  const [fableApiKey, setFableApiKey] = useState('');

  const [redactedFields, setRedactedFields] = useState<string[]>([]);
  const [literalPrompt, setLiteralPrompt] = useState('');
  const [mitmApproved, setMitmApproved] = useState(false);
  const [showRawPayload, setShowRawPayload] = useState(false);
  const [responseText, setResponseText] = useState('');
  const [groundingLinks, setGroundingLinks] = useState<GroundingLink[]>([]);

  const [busy, setBusy] = useState(true);
  const thinkingSeconds = useElapsedSeconds(busy);
  const formattedThinkingTime = formatElapsedDuration(thinkingSeconds);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const detectedLeaks = useMemo(
    () => detectPrivateProfileLeaks(literalPrompt, profile),
    [literalPrompt, profile],
  );

  const runContextDraft = useCallback(
    async (steerNote: string, keepLocations: boolean) => {
      setError(null);
      setNotice(null);
      setMitmApproved(false);
      setBusy(true);
      setStep('preparing');

      const threadSummary = buildFullThreadContextSummary(challenge);

      try {
        const drafted = await draftSanitizedEscalationLocally(
          localLlmConfig,
          profile,
          challenge,
          steerNote,
          { includeLiveLocations: keepLocations },
        );
        setWhyEscalate(drafted.whyEscalate);
        setLiteralPrompt(drafted.sanitizedPrompt);
        setRedactedFields(drafted.redactedFields);
        setStep('review');
      } catch (err) {
        const fallback = buildScrubbedEscalationDraft(profile, {
          includeLiveLocations: keepLocations,
          threadSummary,
        });
        const steerPrefix = steerNote.trim() ? `Question / Focus:\n${steerNote.trim()}\n\n` : '';
        setWhyEscalate(
          keepLocations
            ? 'Synthesized the full thread context while keeping public city/location names so Gemini or Fable can run live web search for current routes, rules, and local options.'
            : 'Synthesized the full thread context with city names generalized into broad regional tiers.',
        );
        setLiteralPrompt(`${steerPrefix}${fallback.promptText}`);
        setRedactedFields(
          fallback.redactions.map((r) => `${r.field}: ${r.action}`),
        );
        setNotice(
          `${err instanceof Error ? err.message : 'Local Private LLM is offline.'} Built the PII-scrubbed prompt from your full thread locally so you can review, edit, and approve it in the Man-in-the-Middle gate below.`,
        );
        setStep('review');
      } finally {
        setBusy(false);
      }
    },
    [challenge, localLlmConfig, profile],
  );

  const initializedRef = useRef(false);
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;
    void runContextDraft(initialGoalNote, true);
  }, [initialGoalNote, runContextDraft]);

  const handleToggleLocations = (checked: boolean) => {
    setIncludeLiveLocations(checked);
    setMitmApproved(false);
    void runContextDraft(goalNote, checked);
  };

  const handlePromptChange = (nextPrompt: string) => {
    setLiteralPrompt(nextPrompt);
    setMitmApproved(false);
  };

  const handleScrubDetectedLeaks = () => {
    if (detectedLeaks.length === 0) return;
    const scrubbed = redactDetectedProfileLeaks(literalPrompt, detectedLeaks);
    setLiteralPrompt(scrubbed);
    setMitmApproved(false);
  };

  const handleSubmitLiteralPrompt = async () => {
    if (!mitmApproved) {
      setError('Please check the Man-in-the-Middle approval box confirming you reviewed this exact prompt before sending.');
      return;
    }
    if (!literalPrompt.trim()) {
      setError('Outbound prompt cannot be empty.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const result = await escalateToSuperiorThought(token, {
        provider,
        exactPrompt: literalPrompt,
        useLiveSearch: provider === 'gemini' ? useLiveSearch : false,
        mitmApproved: true,
        fableConfig:
          provider === 'fable'
            ? { ...fableConfig, apiKey: fableApiKey.trim() || undefined }
            : undefined,
      });
      setResponseText(result.text);
      setGroundingLinks(result.groundingLinks);
      setStep('response');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Escalation request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleFinishConsolidation = async () => {
    setError(null);
    setBusy(true);
    try {
      const record: EscalationRecord = {
        id: `esc-${Date.now()}`,
        provider,
        literalPrompt,
        responseText,
        groundingLinks,
        createdAt: new Date().toISOString(),
      };
      await onConsolidate(record);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to consolidate with Local Private LLM.');
    } finally {
      setBusy(false);
    }
  };

  const rawOutboundPreview = useMemo(
    () =>
      JSON.stringify(
        {
          provider,
          useLiveSearch: provider === 'gemini' ? useLiveSearch : false,
          mitmApproved,
          exactPrompt: literalPrompt,
        },
        null,
        2,
      ),
    [literalPrompt, mitmApproved, provider, useLiveSearch],
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="escalation-gate-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header clearly signaling Outbound Man-in-the-Middle Boundary */}
        <div className="px-6 py-4 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-800 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="escalation-gate-title" className="text-base font-bold text-slate-900">
                Man-in-the-Middle Gate · Review Before Escalation
              </h2>
              <p className="text-xs text-amber-900">
                Nothing leaves your device until you inspect, edit, and explicitly approve the exact outbound prompt below.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close escalation gate"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* 4-Stage Man-in-the-Middle Pipeline Strip */}
        <div className="px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-500">
          <span className={step === 'preparing' ? 'text-teal-800 font-semibold' : 'text-slate-700'}>
            1. Local Prompt Draft
          </span>
          <span aria-hidden="true">→</span>
          <span className={step === 'review' ? 'text-amber-900 font-bold underline underline-offset-4' : 'text-slate-700'}>
            2. Man-in-the-Middle Review (You)
          </span>
          <span aria-hidden="true">→</span>
          <span className={step === 'response' ? 'text-teal-800 font-semibold' : ''}>
            3. External Output
          </span>
          <span aria-hidden="true">→</span>
          <span>4. Private Local Consolidation</span>
        </div>

        <div className="p-6 overflow-y-auto flex flex-col gap-5">
          {step === 'preparing' && (
            <div className="py-10 flex flex-col items-center text-center gap-3">
              <RefreshCw className="w-6 h-6 text-teal-700 animate-spin" aria-hidden="true" />
              <div className="text-sm font-semibold text-slate-900 tabular-nums">
                Private LLM is reading the entire thread &amp; preparing your outbound prompt... ({formattedThinkingTime})
              </div>
              <p className="text-xs text-slate-500 max-w-md">
                Drafting a PII-scrubbed prompt locally and stopping at the Man-in-the-Middle gate so you can review and approve every word before anything reaches Gemini or Fable.
              </p>
            </div>
          )}

          {step === 'review' && (
            <>
              {/* How to Review Guide (Man-in-the-Middle Checklist) */}
              <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-3.5 flex flex-col gap-1.5">
                <div className="text-xs font-semibold text-teal-950 flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                  <span>How to Review This Prompt (Man-in-the-Middle Checkpoint)</span>
                </div>
                <ol className="text-xs text-teal-900 space-y-1 list-decimal list-inside leading-relaxed">
                  <li>
                    <span className="font-semibold">Check for personal leaks:</span> Verify your name, salary, rent, workplace, family counts, health notes, and private facts are absent.
                  </li>
                  <li>
                    <span className="font-semibold">Check scope &amp; live locations:</span> Keep only the public cities/routes and specific questions needed for live search.
                  </li>
                  <li>
                    <span className="font-semibold">Edit &amp; approve verbatim:</span> Modify or delete any line inside the prompt box below—strictly that text (and nothing else) will be sent.
                  </li>
                </ol>
              </div>

              {/* Why escalate + optional steering */}
              <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3.5 flex flex-col gap-2.5">
                <div>
                  <div className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-amber-800 shrink-0" aria-hidden="true" />
                    <span>Why Escalate This Thread</span>
                  </div>
                  <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                    {whyEscalate}
                  </p>
                </div>

                <div className="pt-2 border-t border-amber-200/70 flex flex-col gap-1.5">
                  <label htmlFor="escalation-steer" className="text-[11px] font-semibold text-slate-700">
                    Focus or adjust what you want to ask Gemini / Fable (optional)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="escalation-steer"
                      type="text"
                      value={goalNote}
                      onChange={(e) => setGoalNote(e.target.value)}
                      placeholder="e.g., Check live train bike parcel rules, current moving costs, or local KYC sequence"
                      className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-amber-700 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runContextDraft(goalNote, includeLiveLocations)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white border border-amber-300 hover:bg-amber-50 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      <span>Re-draft from Thread</span>
                    </button>
                  </div>
                </div>
              </div>

              {notice && (
                <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
                  {notice}
                </div>
              )}

              {/* Live Local Privacy Leak Scanner */}
              {detectedLeaks.length > 0 ? (
                <div className="rounded-lg border border-red-300 bg-red-50 p-3.5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-red-900">
                      <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
                      <span>
                        Privacy Alert: {detectedLeaks.length} private profile item(s) detected in draft prompt
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleScrubDetectedLeaks}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
                    >
                      Auto-Scrub Detected Info
                    </button>
                  </div>
                  <ul className="text-xs text-red-900 space-y-1">
                    {detectedLeaks.map((leak, idx) => (
                      <li key={idx}>
                        · <span className="font-semibold">{leak.fieldLabel}:</span>{' '}
                        <code className="bg-red-100 px-1 py-0.5 rounded font-mono text-[11px]">
                          {leak.matchedText}
                        </code>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="rounded-lg border border-teal-200 bg-teal-50/40 px-3.5 py-2 text-xs text-teal-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>
                    Local Privacy Scan: 0 private profile values detected in the outbound prompt below.
                  </span>
                </div>
              )}

              {/* Location & PII Wall Summary */}
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 flex flex-col gap-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeLiveLocations}
                    onChange={(e) => handleToggleLocations(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>Keep public city/location names so Gemini / Fable can search live locations</span>
                </label>

                {redactedFields.length > 0 && (
                  <div className="pt-2 border-t border-slate-200/80">
                    <div className="text-xs font-semibold text-slate-800 mb-1 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5 text-teal-800" aria-hidden="true" />
                      <span>Personal Data Stripped / Protected Locally</span>
                    </div>
                    <ul className="text-xs text-slate-600 space-y-1">
                      {redactedFields.map((item, idx) => (
                        <li key={idx}>· {item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Provider Selector */}
              <div className="flex flex-col gap-2">
                <span className="text-xs font-semibold text-slate-800">
                  Choose Outbound Public LLM
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setProvider('gemini');
                      setMitmApproved(false);
                    }}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      provider === 'gemini'
                        ? 'border-amber-700 bg-amber-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-sm font-semibold text-slate-900">Gemini (Superior Gateway)</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Server-side Gemini with live Google Search grounding for real locations &amp; rules.
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setProvider('fable');
                      setMitmApproved(false);
                    }}
                    className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                      provider === 'fable'
                        ? 'border-amber-700 bg-amber-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-sm font-semibold text-slate-900">Fable (External Endpoint)</div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      {fableConfig.endpointUrl
                        ? `Target: ${fableConfig.endpointUrl}`
                        : 'Configure URL in Settings before selecting.'}
                    </div>
                  </button>
                </div>

                {provider === 'gemini' && (
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 mt-1 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={useLiveSearch}
                      onChange={(e) => {
                        setUseLiveSearch(e.target.checked);
                        setMitmApproved(false);
                      }}
                      className="rounded border-slate-300 text-amber-700"
                    />
                    <Globe className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                    <span>Enable Live Web Search Grounding for current location &amp; real-world info</span>
                  </label>
                )}

                {provider === 'fable' && (
                  <div className="mt-1">
                    <label htmlFor="fable-key" className="block text-xs font-medium text-slate-700 mb-1">
                      Fable Session Bearer Token (optional, never stored on disk)
                    </label>
                    <input
                      id="fable-key"
                      type="password"
                      value={fableApiKey}
                      onChange={(e) => setFableApiKey(e.target.value)}
                      placeholder="Optional endpoint token"
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono text-slate-900 focus:border-amber-700 focus:outline-none"
                    />
                  </div>
                )}
              </div>

              {/* Exact Literal Prompt Editor */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="literal-outbound-prompt" className="text-xs font-semibold text-slate-900">
                    Exact Outbound Prompt for {provider === 'gemini' ? 'Gemini' : 'Fable'} (Review &amp; Edit)
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {literalPrompt.length} chars
                  </span>
                </div>
                <textarea
                  id="literal-outbound-prompt"
                  rows={8}
                  value={literalPrompt}
                  onChange={(e) => handlePromptChange(e.target.value)}
                  className="w-full rounded-lg border border-amber-300 bg-amber-50/20 px-3.5 py-2.5 text-xs font-mono leading-relaxed text-slate-900 focus:bg-white focus:border-amber-700 focus:outline-none"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-500">
                    Zero hidden additions: the gateway transmits strictly the text inside this box.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowRawPayload((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 hover:text-slate-950 cursor-pointer"
                  >
                    {showRawPayload ? (
                      <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>{showRawPayload ? 'Hide Exact Wire Payload' : 'Inspect Exact Wire Payload'}</span>
                  </button>
                </div>

                {showRawPayload && (
                  <pre className="mt-2 rounded-lg border border-slate-200 bg-slate-900 text-slate-100 p-3 text-[11px] font-mono overflow-x-auto max-h-48 leading-relaxed">
                    {rawOutboundPreview}
                  </pre>
                )}
              </div>

              {/* Mandatory Man-in-the-Middle Explicit Approval Gate */}
              <div
                className={`rounded-lg border p-3.5 ${
                  mitmApproved
                    ? 'border-teal-300 bg-teal-50/60'
                    : 'border-amber-300 bg-amber-50/70'
                }`}
              >
                <label className="flex items-start gap-2.5 text-xs text-slate-900 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={mitmApproved}
                    onChange={(e) => setMitmApproved(e.target.checked)}
                    className="mt-0.5 rounded border-slate-400 text-amber-700"
                  />
                  <span>
                    <span className="font-semibold">Man-in-the-Middle Approval:</span> I have reviewed the exact outbound prompt above and approve sending strictly this text to{' '}
                    {provider === 'gemini' ? 'Gemini' : 'Fable'}.
                    {detectedLeaks.length > 0 && (
                      <span className="block text-[11px] text-red-800 font-medium mt-0.5">
                        Note: Private items were flagged above—consider clicking “Auto-Scrub Detected Info” first.
                      </span>
                    )}
                  </span>
                </label>
              </div>

              {error && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel &amp; Stay Local
                </button>
                <button
                  type="button"
                  disabled={busy || !mitmApproved || !literalPrompt.trim()}
                  onClick={handleSubmitLiteralPrompt}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {busy
                      ? `Sending to ${provider === 'gemini' ? 'Gemini' : 'Fable'}... (${formattedThinkingTime})`
                      : `Approve & Send to ${provider === 'gemini' ? 'Gemini' : 'Fable'}`}
                  </span>
                </button>
              </div>
            </>
          )}

          {step === 'response' && (
            <>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex flex-col gap-2">
                <div className="text-xs font-semibold text-slate-700">
                  Response from {provider === 'gemini' ? 'Gemini Superior Gateway' : 'Fable Endpoint'}
                </div>
                <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed max-h-[300px] overflow-y-auto">
                  {responseText}
                </div>

                {groundingLinks.length > 0 && (
                  <div className="pt-2.5 mt-2 border-t border-slate-200">
                    <div className="text-xs font-semibold text-slate-700 mb-1.5">Live Sources</div>
                    <div className="flex flex-col gap-1">
                      {groundingLinks.slice(0, 5).map((link, idx) => (
                        <a
                          key={idx}
                          href={link.uri}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 text-xs text-teal-800 hover:underline truncate"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate">{link.title}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMitmApproved(false);
                    setStep('review');
                  }}
                  className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Edit &amp; Review Again
                </button>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleFinishConsolidation}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <span>
                      {busy
                        ? `Private LLM thinking... (${formattedThinkingTime})`
                        : 'Consolidate Privately with Local LLM'}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
