import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  Globe,
  Lock,
  MapPin,
  RefreshCw,
  Send,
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
import { buildScrubbedEscalationDraft } from '../utils/profileContext';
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
  const [responseText, setResponseText] = useState('');
  const [groundingLinks, setGroundingLinks] = useState<GroundingLink[]>([]);

  const [busy, setBusy] = useState(true);
  const thinkingSeconds = useElapsedSeconds(busy);
  const formattedThinkingTime = formatElapsedDuration(thinkingSeconds);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const runContextDraft = useCallback(
    async (steerNote: string, keepLocations: boolean) => {
      setError(null);
      setNotice(null);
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
        const steerPrefix = steerNote.trim() ? `Question / Focus: ${steerNote.trim()}\n\n` : '';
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
          `${err instanceof Error ? err.message : 'Local Private LLM is offline.'} Built the PII-scrubbed prompt from your full thread locally so you can review, edit, and post it right away.`,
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
    void runContextDraft(goalNote, checked);
  };

  const handleSubmitLiteralPrompt = async () => {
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

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="escalation-gate-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header clearly signaling Outbound Boundary */}
        <div className="px-6 py-4 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-800 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="escalation-gate-title" className="text-base font-bold text-slate-900">
                Superior Thought Process · Outbound Inspection Gate
              </h2>
              <p className="text-xs text-amber-900">
                Inspects your full thread context, strips PII, keeps live search locations, and shows the exact prompt before posting.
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

        <div className="p-6 overflow-y-auto flex flex-col gap-5">
          {step === 'preparing' && (
            <div className="py-10 flex flex-col items-center text-center gap-3">
              <RefreshCw className="w-6 h-6 text-teal-700 animate-spin" aria-hidden="true" />
              <div className="text-sm font-semibold text-slate-900 tabular-nums">
                Private LLM is reading the entire thread &amp; preparing your outbound prompt... ({formattedThinkingTime})
              </div>
              <p className="text-xs text-slate-500 max-w-md">
                Analyzing your thread, resolved bubbles, workarounds, and paths while stripping personal PII before showing you what to post to Gemini or Fable.
              </p>
            </div>
          )}

          {step === 'review' && (
            <>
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
                    Adjust what you want to ask Gemini / Fable (optional)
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
                      <span>Personal Data Stripped / Protected</span>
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
                    onClick={() => setProvider('gemini')}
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
                    onClick={() => setProvider('fable')}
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
                      onChange={(e) => setUseLiveSearch(e.target.checked)}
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
                    What Will Be Posted to {provider === 'gemini' ? 'Gemini' : 'Fable'} (Inspect &amp; Edit Freely)
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {literalPrompt.length} chars
                  </span>
                </div>
                <textarea
                  id="literal-outbound-prompt"
                  rows={8}
                  value={literalPrompt}
                  onChange={(e) => setLiteralPrompt(e.target.value)}
                  className="w-full rounded-lg border border-amber-300 bg-amber-50/20 px-3.5 py-2.5 text-xs font-mono leading-relaxed text-slate-900 focus:bg-white focus:border-amber-700 focus:outline-none"
                />
                <p className="text-[11px] text-slate-500 mt-1.5">
                  Zero hidden additions: the gateway transmits strictly the text shown inside this box and nothing else from your private profile.
                </p>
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
                  Stay Local
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSubmitLiteralPrompt}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {busy
                      ? `Posting to ${provider === 'gemini' ? 'Gemini' : 'Fable'}... (${formattedThinkingTime})`
                      : `Post to ${provider === 'gemini' ? 'Gemini' : 'Fable'} & Get Live Output`}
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
                  onClick={() => setStep('review')}
                  className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Edit &amp; Ask Again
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
