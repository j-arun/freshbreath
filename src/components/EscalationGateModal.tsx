import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  Lock,
  MapPin,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
  Zap,
} from 'lucide-react';
import {
  ChallengeItem,
  EscalationRecord,
  GroundingLink,
  LocalLlmConfig,
  OutboundProviderId,
  OutboundProvidersConfig,
  PreparedEscalationDraft,
} from '../types/planner';
import { InferredProfileState, ProfileDraftState } from '../types/profile';
import {
  escalateToSuperiorThought,
  SensitiveUnlockError,
} from '../utils/gatewayApi';
import { prepareEscalationDraftLocally } from '../utils/localLlm';
import {
  OUTBOUND_PROVIDER_CATALOG,
  OUTBOUND_PROVIDER_ORDER,
} from '../utils/outboundProviders';
import {
  detectPrivateProfileLeaks,
  redactDetectedProfileLeaks,
} from '../utils/profileContext';
import { formatElapsedDuration, useElapsedSeconds } from '../utils/useElapsedTimer';
import { AuthenticatorEnrollmentPanel } from './SensitiveModeUnlockModal';

interface EscalationGateModalProps {
  token: string;
  totpEnabled: boolean;
  onTotpEnrolled: () => void;
  challenge: ChallengeItem;
  profile: ProfileDraftState;
  inferredProfile?: InferredProfileState;
  localLlmConfig: LocalLlmConfig;
  outboundProviders: OutboundProvidersConfig;
  sessionProviderKeys?: Partial<Record<OutboundProviderId, string>>;
  initialGoalNote?: string;
  initialPreparedDraft?: PreparedEscalationDraft | null;
  initialSuggestedProvider?: OutboundProviderId;
  initialSuggestedReason?: string;
  onClose: () => void;
  onConsolidate: (record: EscalationRecord) => Promise<void>;
}

const PROVIDER_ICON_MAP: Record<OutboundProviderId, React.ReactNode> = {
  gemini: <Zap className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />,
  claude: <Brain className="w-3.5 h-3.5 text-indigo-700 shrink-0" aria-hidden="true" />,
};

export const EscalationGateModal: React.FC<EscalationGateModalProps> = ({
  token,
  totpEnabled,
  onTotpEnrolled,
  challenge,
  profile,
  inferredProfile,
  localLlmConfig,
  outboundProviders,
  sessionProviderKeys = {},
  initialGoalNote = '',
  initialPreparedDraft = null,
  initialSuggestedProvider,
  initialSuggestedReason,
  onClose,
  onConsolidate,
}) => {
  const [step, setStep] = useState<'preparing' | 'review' | 'response'>(
    initialPreparedDraft ? 'review' : 'preparing',
  );
  const [selectedProvider, setSelectedProvider] = useState<OutboundProviderId>(
    initialSuggestedProvider || outboundProviders.activeProvider || 'gemini',
  );
  const [goalNote, setGoalNote] = useState(initialGoalNote);
  const [whyEscalate, setWhyEscalate] = useState(initialPreparedDraft?.whyEscalate ?? '');
  const [includeLiveLocations, setIncludeLiveLocations] = useState(
    initialPreparedDraft?.includeLiveLocations ?? true,
  );

  const [providerSessionKeys, setProviderSessionKeys] = useState<Record<string, string>>({
    claude: sessionProviderKeys.claude ?? '',
  });
  const [totpCode, setTotpCode] = useState('');
  const [needsTotpSetup, setNeedsTotpSetup] = useState(!totpEnabled);

  const [redactedFields, setRedactedFields] = useState<string[]>(
    initialPreparedDraft?.redactedFields ?? [],
  );
  const [literalPrompt, setLiteralPrompt] = useState(
    initialPreparedDraft?.sanitizedPrompt ?? '',
  );
  const [draftDurationSeconds, setDraftDurationSeconds] = useState<number | undefined>(
    initialPreparedDraft?.durationSeconds,
  );
  const [mitmApproved, setMitmApproved] = useState(false);
  const [showRawPayload, setShowRawPayload] = useState(false);
  const [responseText, setResponseText] = useState('');
  const [groundingLinks, setGroundingLinks] = useState<GroundingLink[]>([]);
  const [lastUsedProvider, setLastUsedProvider] = useState<OutboundProviderId>(
    initialSuggestedProvider || outboundProviders.activeProvider || 'gemini',
  );
  const [lastTelemetry, setLastTelemetry] = useState<{
    model?: string;
    adapter?: string;
    latencyMs?: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
    tokensEstimated?: boolean;
  } | null>(null);

  const [busy, setBusy] = useState(!initialPreparedDraft);
  const thinkingSeconds = useElapsedSeconds(busy);
  const formattedThinkingTime = formatElapsedDuration(thinkingSeconds);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(initialPreparedDraft?.notice ?? null);

  const activeMeta = OUTBOUND_PROVIDER_CATALOG[selectedProvider];
  const activeConfig = outboundProviders[selectedProvider];
  const isProviderReady =
    selectedProvider === 'gemini'
      ? activeConfig.enabled
      : activeConfig.enabled && Boolean(activeConfig.endpointUrl.trim());

  const detectedLeaks = useMemo(
    () => detectPrivateProfileLeaks(literalPrompt, profile, inferredProfile),
    [inferredProfile, literalPrompt, profile],
  );

  const runContextDraft = useCallback(
    async (steerNote: string, keepLocations: boolean) => {
      setError(null);
      setNotice(null);
      setMitmApproved(false);
      setTotpCode('');
      setBusy(true);
      setStep('preparing');

      try {
        const prepared = await prepareEscalationDraftLocally(
          localLlmConfig,
          profile,
          challenge,
          steerNote,
          `modal-${Date.now()}`,
          { includeLiveLocations: keepLocations },
        );
        setWhyEscalate(prepared.whyEscalate);
        setLiteralPrompt(prepared.sanitizedPrompt);
        setRedactedFields(prepared.redactedFields);
        setNotice(prepared.notice ?? null);
        setDraftDurationSeconds(prepared.durationSeconds);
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
    if (initialPreparedDraft) {
      return;
    }
    void runContextDraft(initialGoalNote, true);
  }, [initialGoalNote, initialPreparedDraft, runContextDraft]);

  const handleToggleLocations = (checked: boolean) => {
    setIncludeLiveLocations(checked);
    setMitmApproved(false);
    setTotpCode('');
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
    if (!isProviderReady) {
      setError(
        `${activeMeta.name} is disabled or missing an endpoint URL. Configure it in Settings → Secondary Outbound Providers first—no data was sent.`,
      );
      return;
    }
    if (!mitmApproved) {
      setError(
        'Please check the Man-in-the-Middle approval box confirming you reviewed this exact prompt before sending.',
      );
      return;
    }
    if (!totpEnabled || needsTotpSetup) {
      setError('Bind your Authenticator app first to unlock the outbound escalation gateway.');
      return;
    }
    if (totpCode.trim().length !== 6) {
      setError(
        `Please enter your 6-digit Authenticator code to unlock the ${activeMeta.name} escalation gateway.`,
      );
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
        provider: selectedProvider,
        totpCode: totpCode.trim(),
        exactPrompt: literalPrompt,
        mitmApproved: true,
        providerConfig: activeConfig,
        apiKey:
          selectedProvider === 'gemini'
            ? undefined
            : providerSessionKeys[selectedProvider]?.trim() || undefined,
      });
      setTotpCode('');
      setLastUsedProvider(result.provider);
      setResponseText(result.text);
      setGroundingLinks(result.groundingLinks);
      setLastTelemetry({
        model: result.model,
        adapter: result.adapter,
        latencyMs: result.latencyMs,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        totalTokens: result.totalTokens,
        tokensEstimated: result.tokensEstimated,
      });
      setStep('response');
    } catch (err) {
      if (err instanceof SensitiveUnlockError && err.needsTotpSetup) {
        setNeedsTotpSetup(true);
      }
      setError(err instanceof Error ? err.message : `${activeMeta.name} escalation failed.`);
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
        provider: lastUsedProvider,
        model: lastTelemetry?.model,
        adapter: lastTelemetry?.adapter,
        literalPrompt,
        responseText,
        groundingLinks,
        latencyMs: lastTelemetry?.latencyMs,
        inputTokens: lastTelemetry?.inputTokens,
        outputTokens: lastTelemetry?.outputTokens,
        totalTokens: lastTelemetry?.totalTokens,
        tokensEstimated: lastTelemetry?.tokensEstimated,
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
          provider: selectedProvider,
          category: activeMeta.category,
          adapter: activeMeta.adapterLabel,
          endpointUrl:
            selectedProvider === 'gemini'
              ? activeConfig.endpointUrl.trim() || 'native @google/genai server SDK'
              : activeConfig.endpointUrl || '(not configured)',
          model: activeConfig.model || activeMeta.defaultModel,
          ...(selectedProvider === 'gemini'
            ? { useSearchGrounding: activeConfig.useSearchGrounding !== false }
            : {}),
          mitmApproved,
          authenticatorCodeProvided: totpCode.length === 6,
          exactPrompt: literalPrompt,
        },
        null,
        2,
      ),
    [
      activeConfig.endpointUrl,
      activeConfig.model,
      activeConfig.useSearchGrounding,
      activeMeta.adapterLabel,
      activeMeta.category,
      activeMeta.defaultModel,
      literalPrompt,
      mitmApproved,
      selectedProvider,
      totpCode,
    ],
  );

  return (
    <div
      className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="escalation-gate-title"
    >
      <div className="w-full max-w-2xl glass-modal rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header clearly signaling Outbound Man-in-the-Middle + Authenticator OTP Boundary */}
        <div className="px-6 py-4 bg-amber-50/75 backdrop-blur-md border-b border-amber-200/75 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-800 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="escalation-gate-title" className="text-base font-bold text-slate-900">
                Secondary Outbound Escalation Gate · Review &amp; Authenticator OTP Required
              </h2>
              <p className="text-xs text-amber-900">
                Nothing leaves your Private Local LLM automatically. Choose Google&apos;s Gemini or Anthropic&apos;s Claude (Fable), review the exact prompt, and unlock with your 6-digit Authenticator code.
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
        <div className="px-6 py-2.5 bg-white/45 border-b border-white/65 flex flex-wrap items-center gap-2 text-[11px] font-medium text-slate-600">
          <span className="text-teal-800 font-semibold">
            {step === 'preparing'
              ? '1. Local Prompt Draft'
              : `✓ 1. Local Prompt Draft Ready${
                  draftDurationSeconds !== undefined
                    ? ` (${formatElapsedDuration(draftDurationSeconds)})`
                    : ''
                }`}
          </span>
          <span aria-hidden="true">→</span>
          <span className={step === 'review' ? 'text-amber-900 font-bold underline underline-offset-4' : 'text-slate-700'}>
            2. Man-in-the-Middle + Authenticator OTP (You)
          </span>
          <span aria-hidden="true">→</span>
          <span className={step === 'response' ? 'text-teal-800 font-semibold' : ''}>
            3. {activeMeta.name} Output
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
                Drafting a PII-scrubbed prompt locally and stopping at the Man-in-the-Middle + Authenticator gate so nothing leaves your device without your 6-digit OTP.
              </p>
            </div>
          )}

          {step === 'review' && (
            <>
              {/* How to Review Guide */}
              <div className="rounded-xl border border-teal-200/80 bg-teal-50/60 backdrop-blur-md p-3.5 flex flex-col gap-1.5">
                <div className="text-xs font-semibold text-teal-950 flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                  <span>How to Review Before Sending (Man-in-the-Middle + Authenticator Gate)</span>
                </div>
                <ol className="text-xs text-teal-900 space-y-1 list-decimal list-inside leading-relaxed">
                  <li>
                    <span className="font-semibold">Check for personal leaks:</span> Verify your name, salary, rent, workplace, family counts, health notes, and private facts are absent.
                  </li>
                  <li>
                    <span className="font-semibold">Edit verbatim &amp; choose provider:</span> Modify any line inside the prompt box below—strictly that text goes to {activeMeta.name}.
                  </li>
                  <li>
                    <span className="font-semibold">Enter your 6-digit Authenticator code:</span> Nothing can leave your local boundary without your Authenticator OTP.
                  </li>
                </ol>
              </div>

              {/* Why escalate + optional steering */}
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/55 backdrop-blur-md p-3.5 flex flex-col gap-2.5">
                <div>
                  <div className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-amber-800 shrink-0" aria-hidden="true" />
                    <span>Why Escalate This Thread</span>
                  </div>
                  <p className="text-xs text-slate-700 mt-1 leading-relaxed">{whyEscalate}</p>
                </div>

                <div className="pt-2 border-t border-amber-200/70 flex flex-col gap-1.5">
                  <label htmlFor="escalation-steer" className="text-[11px] font-semibold text-slate-700">
                    Focus or adjust what you want to ask {activeMeta.name} (optional)
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="escalation-steer"
                      type="text"
                      value={goalNote}
                      onChange={(e) => setGoalNote(e.target.value)}
                      placeholder="e.g., Check train two-wheeler parcel steps, moving checklist, or analytical trade-offs"
                      className="flex-1 rounded-xl glass-input px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runContextDraft(goalNote, includeLiveLocations)}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white/75 border border-amber-300/80 hover:bg-amber-50/90 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="w-3 h-3" aria-hidden="true" />
                      <span>Re-draft from Thread</span>
                    </button>
                  </div>
                </div>
              </div>

              {notice && (
                <div className="rounded-xl glass-subpanel px-3.5 py-2.5 text-xs text-slate-700">
                  {notice}
                </div>
              )}

              {/* Live Local Privacy Leak Scanner */}
              {detectedLeaks.length > 0 ? (
                <div className="rounded-xl border border-red-300/80 bg-red-50/75 backdrop-blur-md p-3.5 flex flex-col gap-2">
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
                        <code className="bg-red-100/80 px-1 py-0.5 rounded font-mono text-[11px]">
                          {leak.matchedText}
                        </code>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="rounded-xl border border-teal-200/80 bg-teal-50/60 backdrop-blur-md px-3.5 py-2 text-xs text-teal-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>
                    Local Privacy Scan: 0 private profile values detected in the outbound prompt below.
                  </span>
                </div>
              )}

              {/* Location & PII Wall Summary */}
              <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeLiveLocations}
                    onChange={(e) => handleToggleLocations(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <MapPin className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />
                  <span>Keep public city/location names in the outbound prompt</span>
                </label>

                {redactedFields.length > 0 && (
                  <div className="pt-2 border-t border-white/60">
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

              {/* Categorized Secondary Outbound Provider Selector */}
              <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-slate-900">
                    Select Secondary Outbound Provider Category
                  </div>
                  <span className="text-[11px] font-mono text-slate-600">
                    {activeMeta.adapterLabel}
                  </span>
                </div>

                {(initialSuggestedProvider || initialSuggestedReason) && (
                  <div className="rounded-lg border border-teal-300/80 bg-teal-50/75 px-3 py-2 text-xs text-teal-950 leading-relaxed">
                    <span className="font-semibold">
                      Private LLM Suggestion:{' '}
                      {initialSuggestedProvider
                        ? `Try ${OUTBOUND_PROVIDER_CATALOG[initialSuggestedProvider].name}`
                        : 'Select Best-Fit Outbound Provider'}
                    </span>
                    {initialSuggestedReason ? ` — ${initialSuggestedReason}` : ''}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {OUTBOUND_PROVIDER_ORDER.map((id) => {
                    const meta = OUTBOUND_PROVIDER_CATALOG[id];
                    const cfg = outboundProviders[id];
                    const selected = selectedProvider === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => {
                          setSelectedProvider(id);
                          setError(null);
                        }}
                        className={`text-left rounded-xl border p-2.5 transition-colors cursor-pointer ${
                          selected
                            ? 'border-teal-700/80 bg-teal-50/85 text-slate-900'
                            : 'border-white/75 bg-white/55 text-slate-700 hover:bg-white/80'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                            {PROVIDER_ICON_MAP[id]}
                            <span>{meta.name}</span>
                          </span>
                          {!cfg.enabled && (
                            <span className="text-[10px] font-mono text-slate-500">Disabled</span>
                          )}
                        </div>
                        <div className="text-[11px] font-medium text-teal-800 mt-1">
                          {meta.category}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5 truncate">
                          {cfg.model || meta.defaultModel}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="rounded-lg bg-white/60 border border-white/80 px-3 py-2 text-[11px] text-slate-700 leading-relaxed">
                  <span className="font-semibold text-slate-900">{activeMeta.badge}: </span>
                  {activeMeta.suggestion}
                </div>

                {selectedProvider === 'gemini' ? (
                  <div className="text-xs font-mono text-slate-700 bg-white/55 border border-white/75 rounded-lg px-3 py-2 break-all">
                    Adapter: @google/genai ({activeConfig.model || activeMeta.defaultModel}) · Google Search Grounding{' '}
                    {activeConfig.useSearchGrounding !== false ? 'Enabled' : 'Disabled'}
                    {activeConfig.endpointUrl.trim() ? ` · Proxy: ${activeConfig.endpointUrl.trim()}` : ' · Direct SDK'}
                  </div>
                ) : activeConfig.endpointUrl.trim() ? (
                  <div className="text-xs font-mono text-slate-700 bg-white/55 border border-white/75 rounded-lg px-3 py-2 break-all">
                    Model: {activeConfig.model || activeMeta.defaultModel} · Target / Proxy URL: {activeConfig.endpointUrl}
                  </div>
                ) : (
                  <div className="text-xs text-amber-950 bg-amber-50/75 border border-amber-200/80 rounded-lg px-3 py-2">
                    {activeMeta.name} endpoint URL is not configured yet. Open{' '}
                    <span className="font-semibold">Settings → Secondary Outbound Providers</span> to configure and test its adapter before sending.
                  </div>
                )}

                {activeMeta.supportsTransientSessionKey && (
                  <div>
                    <label htmlFor="outbound-session-key" className="block text-xs font-medium text-slate-700 mb-1">
                      {activeMeta.sessionKeyLabel}
                    </label>
                    <input
                      id="outbound-session-key"
                      type="password"
                      autoComplete="off"
                      value={providerSessionKeys[selectedProvider] ?? ''}
                      onChange={(e) =>
                        setProviderSessionKeys((prev) => ({
                          ...prev,
                          [selectedProvider]: e.target.value,
                        }))
                      }
                      placeholder={`Optional session token for ${activeMeta.name}`}
                      className="w-full rounded-xl glass-input px-3 py-2 text-xs font-mono"
                    />
                  </div>
                )}
              </div>

              {/* Exact Literal Prompt Editor */}
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label htmlFor="literal-outbound-prompt" className="text-xs font-semibold text-slate-900">
                    Exact Outbound Prompt for {activeMeta.name} (Review &amp; Edit)
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {literalPrompt.length} chars
                  </span>
                </div>
                <textarea
                  id="literal-outbound-prompt"
                  rows={7}
                  value={literalPrompt}
                  onChange={(e) => handlePromptChange(e.target.value)}
                  className="w-full rounded-xl glass-input border-amber-300/80 px-3.5 py-2.5 text-xs font-mono leading-relaxed"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-600">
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
                  <pre className="mt-2 rounded-xl glass-code text-slate-100 p-3 text-[11px] font-mono overflow-x-auto max-h-48 leading-relaxed">
                    {rawOutboundPreview}
                  </pre>
                )}
              </div>

              {/* Mandatory Two-Lock Gate: Man-in-the-Middle Approval + 6-Digit Authenticator OTP */}
              <div
                className={`rounded-xl border p-4 backdrop-blur-md flex flex-col gap-3 ${
                  mitmApproved && totpCode.length === 6 && totpEnabled && !needsTotpSetup
                    ? 'border-teal-300/80 bg-teal-50/70'
                    : 'border-amber-300/80 bg-amber-50/70'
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
                    <span className="font-semibold">1. Man-in-the-Middle Approval:</span> I have reviewed the exact outbound prompt above and approve sending strictly this text to {activeMeta.name}.
                    {detectedLeaks.length > 0 && (
                      <span className="block text-[11px] text-red-800 font-medium mt-0.5">
                        Note: Private items were flagged above—consider clicking “Auto-Scrub Detected Info” first.
                      </span>
                    )}
                  </span>
                </label>

                <div className="pt-2.5 border-t border-amber-200/75 flex flex-col gap-2">
                  {!totpEnabled || needsTotpSetup ? (
                    <>
                      <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <Smartphone className="w-3.5 h-3.5 text-amber-800 shrink-0" aria-hidden="true" />
                        <span>2. Bind Authenticator App Required to Send to {activeMeta.name}</span>
                      </div>
                      <AuthenticatorEnrollmentPanel
                        token={token}
                        totpEnabled={totpEnabled}
                        onEnrolled={() => {
                          onTotpEnrolled();
                          setNeedsTotpSetup(false);
                        }}
                      />
                    </>
                  ) : (
                    <>
                      <label
                        htmlFor="escalation-totp"
                        className="text-xs font-semibold text-slate-900 flex items-center gap-1.5"
                      >
                        <Smartphone className="w-3.5 h-3.5 text-amber-800 shrink-0" aria-hidden="true" />
                        <span>2. 6-Digit Authenticator Code Required to Send to {activeMeta.name}</span>
                      </label>
                      <p className="text-[11px] text-slate-600">
                        Enter your live 6-digit Authenticator code to authorize this one-time outbound gateway call. Prevents accidental escalations.
                      </p>
                      <input
                        id="escalation-totp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        className="w-full rounded-xl glass-input px-3.5 py-2 text-sm font-mono tracking-widest"
                      />
                    </>
                  )}
                </div>
              </div>

              {error && (
                <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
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
                  disabled={
                    busy ||
                    !isProviderReady ||
                    !mitmApproved ||
                    !totpEnabled ||
                    needsTotpSetup ||
                    totpCode.length !== 6 ||
                    !literalPrompt.trim()
                  }
                  onClick={handleSubmitLiteralPrompt}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {busy
                      ? `Sending to ${activeMeta.name}... (${formattedThinkingTime})`
                      : `Verify OTP & Send to ${activeMeta.name}`}
                  </span>
                </button>
              </div>
            </>
          )}

          {step === 'response' && (
            <>
              <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/60">
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      {OUTBOUND_PROVIDER_CATALOG[lastUsedProvider].name} · Gateway Response
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      {OUTBOUND_PROVIDER_CATALOG[lastUsedProvider].adapterLabel} · Model:{' '}
                      {outboundProviders[lastUsedProvider].model ||
                        OUTBOUND_PROVIDER_CATALOG[lastUsedProvider].defaultModel}
                    </div>
                  </div>
                  <span className="text-[11px] font-semibold text-teal-800 bg-teal-50/80 border border-teal-200/80 px-2 py-0.5 rounded-md">
                    {OUTBOUND_PROVIDER_CATALOG[lastUsedProvider].category}
                  </span>
                </div>
                <div className="rounded-xl bg-white/65 border border-white/80 p-3.5 text-sm text-slate-800 whitespace-pre-wrap leading-relaxed max-h-[320px] overflow-y-auto">
                  {responseText}
                </div>

                {groundingLinks.length > 0 && (
                  <div className="pt-2.5 mt-2 border-t border-white/60">
                    <div className="text-xs font-semibold text-slate-700 mb-1.5">Sources</div>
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
                <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setMitmApproved(false);
                    setTotpCode('');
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
