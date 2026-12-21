import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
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
import { PromptCostInfoButton } from './PromptCostInfoButton';

interface EscalationGateModalProps {
  token: string;
  totpEnabled: boolean;
  isTestMode: boolean;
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
  onCancelFlow?: () => void;
  onConsolidate: (record: EscalationRecord) => void | Promise<void>;
}

const PROVIDER_ICON_MAP: Record<OutboundProviderId, React.ReactNode> = {
  gemini: <Zap className="w-3.5 h-3.5 text-teal-700 shrink-0" aria-hidden="true" />,
  claude: <Brain className="w-3.5 h-3.5 text-indigo-700 shrink-0" aria-hidden="true" />,
};

function parsePastedConsumerResponse(rawInput: string): {
  text: string;
  links: GroundingLink[];
} {
  const trimmed = rawInput.trim();
  let text = trimmed;
  let explicitLinks: GroundingLink[] = [];

  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        text?: unknown;
        responseText?: unknown;
        content?: unknown;
        groundingLinks?: Array<{ uri?: unknown; title?: unknown }>;
      };
      const candidate =
        typeof parsed.text === 'string'
          ? parsed.text
          : typeof parsed.responseText === 'string'
            ? parsed.responseText
            : typeof parsed.content === 'string'
              ? parsed.content
              : '';
      if (candidate.trim()) {
        text = candidate.trim();
      }
      if (Array.isArray(parsed.groundingLinks)) {
        explicitLinks = parsed.groundingLinks
          .filter(
            (l): l is { uri: string; title?: string } =>
              Boolean(l && typeof l.uri === 'string' && l.uri.trim().startsWith('http')),
          )
          .map((l) => ({
            uri: l.uri.trim(),
            title:
              typeof l.title === 'string' && l.title.trim() ? l.title.trim() : l.uri.trim(),
          }));
      }
    } catch {
      // Plain text / Markdown from consumer Gemini app — use verbatim
    }
  }

  const seen = new Set<string>(explicitLinks.map((l) => l.uri));
  const links: GroundingLink[] = [...explicitLinks];

  // Extract Markdown links [Label](https://...)
  const mdLinkRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  for (const match of text.matchAll(mdLinkRegex)) {
    const uri = match[2].replace(/[.,;!?]+$/, '');
    const title = match[1].trim();
    if (!seen.has(uri)) {
      seen.add(uri);
      links.push({ uri, title: title || uri });
    }
  }

  // Extract bare URLs https://...
  const bareUrlRegex = /https?:\/\/[^\s<>"')\]]+/g;
  for (const match of text.matchAll(bareUrlRegex)) {
    const uri = match[0].replace(/[.,;!?]+$/, '');
    if (!seen.has(uri)) {
      seen.add(uri);
      try {
        const host = new URL(uri).hostname.replace(/^www\./, '');
        links.push({ uri, title: host });
      } catch {
        links.push({ uri, title: uri });
      }
    }
  }

  return { text, links: links.slice(0, 8) };
}

export const EscalationGateModal: React.FC<EscalationGateModalProps> = ({
  token,
  totpEnabled,
  isTestMode,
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
  onClose,
  onCancelFlow,
  onConsolidate,
}) => {
  const [step, setStep] = useState<'preparing' | 'review' | 'otp' | 'response'>(
    initialPreparedDraft ? 'review' : 'preparing',
  );
  const [selectedProvider, setSelectedProvider] = useState<OutboundProviderId>(
    initialSuggestedProvider || outboundProviders.activeProvider || 'gemini',
  );
  const [providerSessionKeys, setProviderSessionKeys] = useState<Record<string, string>>({
    claude: sessionProviderKeys.claude ?? '',
  });
  const [totpCode, setTotpCode] = useState('');
  const [needsTotpSetup, setNeedsTotpSetup] = useState(!totpEnabled);

  const [literalPrompt, setLiteralPrompt] = useState(
    initialPreparedDraft?.sanitizedPrompt ?? '',
  );
  const [pastedTestResponse, setPastedTestResponse] = useState('');
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [mitmApproved, setMitmApproved] = useState(false);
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

  const cancelledRef = useRef(false);

  const handleCancelEscalation = () => {
    cancelledRef.current = true;
    setMitmApproved(false);
    setTotpCode('');
    setBusy(false);
    if (onCancelFlow) {
      onCancelFlow();
    } else {
      onClose();
    }
  };

  const runContextDraft = useCallback(
    async (steerNote: string) => {
      cancelledRef.current = false;
      setError(null);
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
          { includeLiveLocations: true },
        );
        if (cancelledRef.current) return;
        setLiteralPrompt(prepared.sanitizedPrompt);
        setStep('review');
      } finally {
        if (!cancelledRef.current) {
          setBusy(false);
        }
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
    void runContextDraft(initialGoalNote);
  }, [initialGoalNote, initialPreparedDraft, runContextDraft]);

  const handleCopyPrompt = async () => {
    if (!literalPrompt.trim()) return;
    try {
      await navigator.clipboard.writeText(literalPrompt);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      setError('Could not copy to clipboard automatically—select the prompt text and copy manually.');
    }
  };

  const handleApplyExternalTestResponse = () => {
    setError(null);
    if (!literalPrompt.trim()) {
      setError('Prompt cannot be empty.');
      return;
    }
    if (!pastedTestResponse.trim()) {
      setError(`Paste the external response from ${activeMeta.name} before applying.`);
      return;
    }
    const { text, links } = parsePastedConsumerResponse(pastedTestResponse);
    const record: EscalationRecord = {
      id: `esc-${Date.now()}`,
      provider: selectedProvider,
      model: `external-${selectedProvider}-paste (test)`,
      adapter: 'manual-test-injection',
      literalPrompt,
      responseText: text,
      groundingLinks: links,
      createdAt: new Date().toISOString(),
    };
    void onConsolidate(record);
    onClose();
  };

  const handleConfirmPrompt = () => {
    setError(null);
    if (!isProviderReady) {
      setError(
        `${activeMeta.name} is disabled or missing an endpoint URL. Configure it in Settings first.`,
      );
      return;
    }
    if (!literalPrompt.trim()) {
      setError('Prompt cannot be empty.');
      return;
    }
    setMitmApproved(true);
    setTotpCode('');
    setStep('otp');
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
        `${activeMeta.name} is disabled or missing an endpoint URL. Configure it in Settings first.`,
      );
      return;
    }
    if (!mitmApproved) {
      setStep('review');
      return;
    }
    if (!totpEnabled || needsTotpSetup) {
      setError('Bind your Authenticator app first to send this prompt.');
      return;
    }
    if (totpCode.trim().length !== 6) {
      setError(`Enter your 6-digit Authenticator code to send to ${activeMeta.name}.`);
      return;
    }
    if (!literalPrompt.trim()) {
      setError('Prompt cannot be empty.');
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

  const handleFinishConsolidation = () => {
    setError(null);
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
    void onConsolidate(record);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="escalation-gate-title"
    >
      <div className="w-full max-w-2xl glass-modal rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-6 py-4 bg-amber-50/75 backdrop-blur-md border-b border-amber-200/75 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="w-5 h-5 text-amber-800 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="escalation-gate-title" className="text-base font-bold text-slate-900">
                {isTestMode
                  ? 'Test Mode · External Escalation Gate'
                  : 'Man-in-the-Middle Escalation Gate'}
              </h2>
              <p className="text-xs text-amber-900">
                {isTestMode
                  ? 'Copy the generated prompt, run it outside in Gemini or Claude, paste the reply below, and apply directly.'
                  : 'Review what will be sent, confirm it looks okay, then unlock with your Authenticator code.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={step === 'response' ? onClose : handleCancelEscalation}
            aria-label="Close escalation gate"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Simple Progress Strip */}
        <div className="px-6 py-2.5 bg-white/45 border-b border-white/65 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-slate-600">
          {isTestMode ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className={step === 'preparing' ? 'text-amber-950 font-bold' : 'text-teal-800 font-semibold'}>
                1. Preparing Prompt
              </span>
              <span aria-hidden="true">→</span>
              <span className={step === 'review' ? 'text-amber-950 font-bold' : ''}>
                2. Copy Prompt, Paste External Reply &amp; Apply Locally
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <span className={step === 'review' ? 'text-amber-950 font-bold' : 'text-teal-800 font-semibold'}>
                {step === 'preparing' ? '1. Preparing Prompt' : '1. Review & Confirm Prompt'}
              </span>
              <span aria-hidden="true">→</span>
              <span
                className={
                  step === 'otp'
                    ? 'text-amber-950 font-bold'
                    : step === 'response'
                      ? 'text-teal-800 font-semibold'
                      : ''
                }
              >
                2. Authenticator OTP
              </span>
              <span aria-hidden="true">→</span>
              <span className={step === 'response' ? 'text-teal-800 font-bold' : ''}>
                3. Apply to Focused Path
              </span>
            </div>
          )}
          {isTestMode && (
            <span className="font-mono text-[10px] uppercase tracking-wider text-amber-900 font-semibold">
              External Paste Only · No Cloud API Call
            </span>
          )}
        </div>

        <div className="p-6 overflow-y-auto flex flex-col gap-4">
          {step === 'preparing' && (
            <div className="py-10 flex flex-col items-center text-center gap-3">
              <RefreshCw className="w-6 h-6 text-teal-700 animate-spin" aria-hidden="true" />
              <div className="text-sm font-semibold text-slate-900 tabular-nums">
                Preparing outbound prompt... ({formattedThinkingTime})
              </div>
              <p className="text-xs text-slate-500 max-w-md">
                {isTestMode
                  ? 'Building your sanitized prompt so you can copy it to your external Gemini or Claude app.'
                  : 'Nothing leaves your device unless you review, confirm, and enter your 6-digit OTP.'}
              </p>
              <button
                type="button"
                onClick={handleCancelEscalation}
                className="mt-2 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:text-slate-950 glass-subpanel hover:bg-white/80 rounded-lg cursor-pointer"
              >
                Cancel Escalation &amp; Go Back
              </button>
            </div>
          )}

          {step === 'review' && isTestMode && (
            <>
              {/* External Provider Attribution Switcher (works for Gemini OR Claude consumer app) */}
              <div className="grid grid-cols-2 gap-2.5">
                {OUTBOUND_PROVIDER_ORDER.map((id) => {
                  const meta = OUTBOUND_PROVIDER_CATALOG[id];
                  const selected = selectedProvider === id;
                  const recommended = initialSuggestedProvider === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setSelectedProvider(id);
                        setError(null);
                      }}
                      className={`text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
                        selected
                          ? 'border-teal-700/80 bg-teal-50/85 text-slate-900'
                          : 'border-white/75 bg-white/55 text-slate-700 hover:bg-white/80'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                          {PROVIDER_ICON_MAP[id]}
                          <span>External {meta.name}</span>
                        </span>
                        {recommended && (
                          <span className="text-[10px] font-semibold text-teal-800">
                            Suggested
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        Copy prompt &amp; paste reply from {meta.name} app
                      </div>
                    </button>
                  );
                })}
              </div>

              {detectedLeaks.length > 0 && (
                <div className="rounded-xl border border-red-300/80 bg-red-50/75 backdrop-blur-md p-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-red-900">
                      <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
                      <span>
                        {detectedLeaks.length} personal detail(s) noticed in the prompt below.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleScrubDetectedLeaks}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer shrink-0"
                    >
                      Remove Personal Details
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {detectedLeaks.map((leak, idx) => (
                      <span
                        key={`${leak.fieldLabel}-${leak.matchedText}-${idx}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/85 border border-red-200/90 text-[11px] text-red-950"
                      >
                        <span className="font-semibold text-red-800">{leak.fieldLabel}:</span>
                        <span className="font-mono">{leak.matchedText}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* 1. Copy Generated Prompt */}
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="literal-outbound-prompt" className="text-xs font-semibold text-slate-900">
                    1. Generated Prompt (copy into external {activeMeta.name} app)
                  </label>
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-[11px] tabular-nums text-slate-500">
                      {literalPrompt.length} chars
                    </span>
                    <button
                      type="button"
                      disabled={!literalPrompt.trim() || busy}
                      onClick={() => void handleCopyPrompt()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-teal-900 bg-teal-50/85 hover:bg-teal-100/90 border border-teal-200/80 disabled:opacity-45 rounded-md cursor-pointer whitespace-nowrap"
                    >
                      {copiedPrompt ? (
                        <>
                          <Check className="w-3 h-3 text-teal-700" aria-hidden="true" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" aria-hidden="true" />
                          <span>Copy Prompt</span>
                        </>
                      )}
                    </button>
                    <PromptCostInfoButton
                      promptText={literalPrompt}
                      modelId={outboundProviders[selectedProvider]?.model}
                      provider={selectedProvider}
                      useSearchGrounding={
                        selectedProvider === 'gemini'
                          ? outboundProviders.gemini.useSearchGrounding !== false
                          : false
                      }
                      templateId={challenge.templateId}
                      variant="light"
                      align="right"
                    />
                  </div>
                </div>
                <textarea
                  id="literal-outbound-prompt"
                  rows={6}
                  readOnly={busy}
                  value={literalPrompt}
                  onChange={(e) => setLiteralPrompt(e.target.value)}
                  placeholder={`Generated prompt to copy into ${activeMeta.name}...`}
                  className="w-full rounded-xl glass-input border-amber-300/80 px-3.5 py-2.5 text-xs font-mono leading-relaxed"
                />
              </div>

              {/* 2. Paste External Response in Same Window */}
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="manual-test-response" className="text-xs font-semibold text-slate-900">
                    2. Paste Response from External {activeMeta.name}
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Plain text, Markdown, or JSON
                  </span>
                </div>
                <textarea
                  id="manual-test-response"
                  rows={8}
                  readOnly={busy}
                  value={pastedTestResponse}
                  onChange={(e) => setPastedTestResponse(e.target.value)}
                  placeholder={`Paste the full answer from your external ${activeMeta.name} app right here...`}
                  className="w-full rounded-xl glass-input border-teal-300/80 px-3.5 py-2.5 text-xs leading-relaxed"
                />
                <p className="text-[11px] text-slate-500">
                  Your private local LLM (Qwen3 14B) will embed this external reply directly into your thread just like a live response. Any URLs in the text become clickable sources.
                </p>
              </div>

              {error && (
                <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleCancelEscalation}
                  className="px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                >
                  Cancel Escalation
                </button>
                <button
                  type="button"
                  disabled={busy || !literalPrompt.trim() || !pastedTestResponse.trim()}
                  onClick={() => void handleApplyExternalTestResponse()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="tabular-nums">
                    {busy
                      ? `Applying External Response... (${formattedThinkingTime})`
                      : 'Apply External Response'}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </>
          )}

          {step === 'review' && !isTestMode && (
            <>
              {/* Provider Switcher */}
              <div className="grid grid-cols-2 gap-2.5">
                {OUTBOUND_PROVIDER_ORDER.map((id) => {
                  const meta = OUTBOUND_PROVIDER_CATALOG[id];
                  const cfg = outboundProviders[id];
                  const selected = selectedProvider === id;
                  const recommended = initialSuggestedProvider === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setSelectedProvider(id);
                        setError(null);
                      }}
                      className={`text-left rounded-xl border px-3.5 py-2.5 transition-colors cursor-pointer ${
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
                        {recommended && (
                          <span className="text-[10px] font-semibold text-teal-800">
                            Suggested
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {cfg.enabled ? meta.category : 'Not enabled in Settings'}
                      </div>
                    </button>
                  );
                })}
              </div>

              {selectedProvider !== 'gemini' && !activeConfig.endpointUrl.trim() && (
                <div className="text-xs text-amber-950 bg-amber-50/75 border border-amber-200/80 rounded-lg px-3 py-2">
                  {activeMeta.name} endpoint URL is not configured yet. Set it up in{' '}
                  <span className="font-semibold">Settings → Secondary Outbound Providers</span> before sending.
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

              {/* Safety alert shown ONLY if private info accidentally appears in the prompt */}
              {detectedLeaks.length > 0 && (
                <div className="rounded-xl border border-red-300/80 bg-red-50/75 backdrop-blur-md p-3 flex flex-col gap-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-red-900">
                      <ShieldAlert className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
                      <span>
                        {detectedLeaks.length} personal detail(s) noticed in the prompt below.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleScrubDetectedLeaks}
                      className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer shrink-0"
                    >
                      Remove Personal Details
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {detectedLeaks.map((leak, idx) => (
                      <span
                        key={`${leak.fieldLabel}-${leak.matchedText}-${idx}`}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/85 border border-red-200/90 text-[11px] text-red-950"
                      >
                        <span className="font-semibold text-red-800">{leak.fieldLabel}:</span>
                        <span className="font-mono">{leak.matchedText}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Exact Outbound Prompt Only */}
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor="literal-outbound-prompt" className="text-xs font-semibold text-slate-900">
                    This is what I am going to send to {activeMeta.name}. Are you okay with this?
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500">
                    {literalPrompt.length} chars
                  </span>
                </div>
                <textarea
                  id="literal-outbound-prompt"
                  rows={8}
                  value={literalPrompt}
                  onChange={(e) => {
                    setLiteralPrompt(e.target.value);
                    setMitmApproved(false);
                  }}
                  placeholder={`Type or edit the exact prompt to send to ${activeMeta.name}...`}
                  className="w-full rounded-xl glass-input border-amber-300/80 px-3.5 py-2.5 text-xs font-mono leading-relaxed"
                />
                <p className="text-[11px] text-slate-500">
                  Edit any line above. Strictly the text in this box will be sent.
                </p>
              </div>

              {error && (
                <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleCancelEscalation}
                  className="px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                >
                  Cancel Escalation
                </button>
                <button
                  type="button"
                  disabled={!isProviderReady || !literalPrompt.trim()}
                  onClick={handleConfirmPrompt}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  <span>Confirm Prompt &amp; Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </>
          )}

          {step === 'otp' && (
            <>
              <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                    {PROVIDER_ICON_MAP[selectedProvider]}
                    <span>Confirmed Prompt for {activeMeta.name}</span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setMitmApproved(false);
                      setError(null);
                      setStep('review');
                    }}
                    className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                  >
                    Edit Prompt
                  </button>
                </div>
                <div className="rounded-lg bg-white/70 border border-white/85 px-3 py-2.5 text-xs font-mono text-slate-800 whitespace-pre-wrap max-h-44 overflow-y-auto leading-relaxed">
                  {literalPrompt}
                </div>
              </div>

              <div className="rounded-xl border border-amber-300/80 bg-amber-50/70 p-4 flex flex-col gap-2.5">
                {!totpEnabled || needsTotpSetup ? (
                  <>
                    <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-amber-800 shrink-0" aria-hidden="true" />
                      <span>Bind Authenticator App to Send to {activeMeta.name}</span>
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
                      <Lock className="w-3.5 h-3.5 text-amber-800 shrink-0" aria-hidden="true" />
                      <span>Enter 6-Digit Authenticator OTP to Send to {activeMeta.name}</span>
                    </label>
                    <input
                      id="escalation-totp"
                      type="text"
                      autoFocus
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm font-mono tracking-widest"
                    />
                  </>
                )}
              </div>

              {error && (
                <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleCancelEscalation}
                    className="px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel Escalation
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setMitmApproved(false);
                      setError(null);
                      setStep('review');
                    }}
                    className="px-3 py-2 text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                  >
                    Back to Edit
                  </button>
                </div>
                <button
                  type="button"
                  disabled={
                    busy ||
                    !totpEnabled ||
                    needsTotpSetup ||
                    totpCode.length !== 6
                  }
                  onClick={handleSubmitLiteralPrompt}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  <span className="tabular-nums">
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
                      {OUTBOUND_PROVIDER_CATALOG[lastUsedProvider].name} Response
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                      {outboundProviders[lastUsedProvider].model ||
                        OUTBOUND_PROVIDER_CATALOG[lastUsedProvider].defaultModel}
                    </div>
                  </div>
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
                  Edit &amp; Escalate Again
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
                    <span>Save &amp; Show in Thread</span>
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
