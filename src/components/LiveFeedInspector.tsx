import React, { useEffect, useState } from 'react';
import { Lock, Eye, ShieldCheck, Copy, Check } from 'lucide-react';
import { ProfileDraftState } from '../types/profile';
import {
  buildPrivateLocalPromptContext,
  buildScrubbedEscalationDraft,
  buildSimulatedEncryptedVaultPreview,
  computeProfileStats,
} from '../utils/profileContext';

interface LiveFeedInspectorProps {
  draft: ProfileDraftState;
}

type InspectorTab = 'local' | 'escalate' | 'vault';

export const LiveFeedInspector: React.FC<LiveFeedInspectorProps> = ({ draft }) => {
  const [activeTab, setActiveTab] = useState<InspectorTab>('local');
  const [vaultJson, setVaultJson] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const stats = computeProfileStats(draft);
  const localContext = buildPrivateLocalPromptContext(draft);
  const escalation = buildScrubbedEscalationDraft(draft);

  useEffect(() => {
    let cancelled = false;
    buildSimulatedEncryptedVaultPreview(draft).then((res) => {
      if (!cancelled) {
        setVaultJson(res);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [draft]);

  const activeCopyPayload =
    activeTab === 'local'
      ? localContext
      : activeTab === 'escalate'
        ? escalation.promptText
        : vaultJson;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeCopyPayload);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in some iframe contexts
    }
  };

  return (
    <aside className="glass-panel rounded-2xl p-5 flex flex-col gap-4">
      <div>
        <div className="flex items-center justify-between gap-2 mb-1">
          <h2 className="text-base font-semibold text-slate-900">
            Live AI Context & Privacy Preview
          </h2>
          <span className="font-mono text-xs tabular-nums text-slate-600">
            {stats.answered}/{stats.total} fed
          </span>
        </div>
        <p className="text-xs text-slate-600 leading-relaxed">
          Inspect exactly how your answers feed your Local Private LLM, what gets masked before any Superior Thought escalation, and how it encrypts on disk.
        </p>
      </div>

      {/* Segmented interactive mode tabs */}
      <div
        className="grid grid-cols-3 gap-1 p-1 glass-subpanel rounded-xl"
        role="tablist"
        aria-label="Preview mode"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'local'}
          onClick={() => setActiveTab('local')}
          className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap truncate cursor-pointer ${
            activeTab === 'local'
              ? 'bg-white/90 text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Private LLM
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'escalate'}
          onClick={() => setActiveTab('escalate')}
          className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap truncate cursor-pointer ${
            activeTab === 'escalate'
              ? 'bg-white/90 text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Escalation Gate
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'vault'}
          onClick={() => setActiveTab('vault')}
          className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap truncate cursor-pointer ${
            activeTab === 'vault'
              ? 'bg-white/90 text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          Encrypted File
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'local' && (
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2.5 rounded-xl bg-teal-50/70 backdrop-blur-md border border-teal-200/75 p-3">
            <Lock className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs text-teal-950 leading-relaxed">
              <span className="font-semibold">Local Boundary Only: </span>
              All {stats.answered} answered fields ({stats.privateOnlyCount} private-only + {stats.customCount} custom) feed directly into your Local Private LLM prompt in memory.
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>Prompt context attached to local bubbles</span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-teal-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <pre className="rounded-xl glass-code text-slate-100 p-3.5 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-[380px] whitespace-pre-wrap break-words">
            {localContext}
          </pre>
        </div>
      )}

      {activeTab === 'escalate' && (
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2.5 rounded-xl bg-amber-50/70 backdrop-blur-md border border-amber-200/80 p-3">
            <Eye className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs text-amber-950 leading-relaxed">
              <span className="font-semibold">Superior Thought Outbound Wall: </span>
              When escalating to Google&apos;s Gemini or Anthropic&apos;s Claude, sensitive PII is stripped first. You inspect and edit this exact literal prompt before anything is sent.
            </div>
          </div>

          {escalation.redactions.length > 0 && (
            <div className="glass-subpanel rounded-xl divide-y divide-white/60">
              <div className="px-3 py-2 bg-white/40 text-xs font-medium text-slate-700">
                Automatic PII Scrubbing Applied
              </div>
              {escalation.redactions.map((item) => (
                <div key={item.field} className="px-3 py-2 text-xs flex flex-col gap-0.5">
                  <span className="font-medium text-slate-800">{item.field}</span>
                  <span className="text-slate-600">{item.action}</span>
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>Literal outbound prompt preview</span>
            <span className="font-mono tabular-nums">{escalation.promptText.length} chars</span>
          </div>

          <pre className="rounded-xl glass-code text-amber-100 p-3.5 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-[280px] whitespace-pre-wrap break-words">
            {escalation.promptText}
          </pre>
        </div>
      )}

      {activeTab === 'vault' && (
        <div className="flex flex-col gap-3">
          <div className="flex items-start gap-2.5 rounded-xl glass-subpanel p-3">
            <ShieldCheck className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs text-slate-700 leading-relaxed">
              <span className="font-semibold">Encrypted Filesystem Storage: </span>
              Once integrated behind the login & passphrase screen, your answers are encrypted client-side via AES-256-GCM before being written to disk.
            </div>
          </div>

          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>Live .fbvault ciphertext preview</span>
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-900 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-teal-700" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>

          <pre className="rounded-xl glass-code text-emerald-200 p-3.5 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-[360px] whitespace-pre-wrap break-words">
            {vaultJson}
          </pre>
        </div>
      )}
    </aside>
  );
};
