import React, { useState } from 'react';
import { Check, Lock, RefreshCw, ShieldCheck, Smartphone, X } from 'lucide-react';
import { PROFILE_QUESTIONS } from '../data/profileQuestions';
import { LocalLlmConfig } from '../types/planner';
import { AnswerValue, ProfileDraftState } from '../types/profile';
import { SensitiveUnlockError, verifyTotpOnServer } from '../utils/gatewayApi';
import { ParsedProfileUpgrade, parseProfileUpgradeWithLocalLlm } from '../utils/localLlm';
import { formatAnswerValue } from '../utils/profileContext';
import { formatElapsedDuration, useElapsedSeconds } from '../utils/useElapsedTimer';
import { AuthenticatorEnrollmentPanel } from './SensitiveModeUnlockModal';

interface ProfileUpdateModalProps {
  token: string;
  totpEnabled: boolean;
  onTotpEnrolled: () => void;
  profile: ProfileDraftState;
  localLlmConfig: LocalLlmConfig;
  saving: boolean;
  onClose: () => void;
  onApplyUpgrade: (updatedProfile: ProfileDraftState, queueInferenceText?: string) => Promise<void>;
}

export const ProfileUpdateModal: React.FC<ProfileUpdateModalProps> = ({
  token,
  totpEnabled,
  onTotpEnrolled,
  profile,
  localLlmConfig,
  saving,
  onClose,
  onApplyUpgrade,
}) => {
  const [totpInput, setTotpInput] = useState('');
  const [verifyingTotp, setVerifyingTotp] = useState(false);
  const [totpUnlocked, setTotpUnlocked] = useState(false);
  const [needsTotpSetup, setNeedsTotpSetup] = useState(!totpEnabled);
  const [unlockError, setUnlockError] = useState<string | null>(null);

  const [upgradeInput, setUpgradeInput] = useState('');
  const [queueForInference, setQueueForInference] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const thinkingSeconds = useElapsedSeconds(analyzing);
  const [parsedDiff, setParsedDiff] = useState<ParsedProfileUpgrade | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleClose = () => {
    setTotpInput('');
    setTotpUnlocked(false);
    setUnlockError(null);
    onClose();
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = totpInput.trim();
    if (trimmed.length !== 6) {
      setUnlockError('Enter your 6-digit Authenticator code to unlock Profile Update.');
      return;
    }
    setUnlockError(null);
    setVerifyingTotp(true);
    try {
      await verifyTotpOnServer(token, trimmed);
      setTotpInput('');
      setTotpUnlocked(true);
    } catch (err) {
      if (err instanceof SensitiveUnlockError && err.needsTotpSetup) {
        setNeedsTotpSetup(true);
      }
      setUnlockError(err instanceof Error ? err.message : 'Invalid 6-digit Authenticator code.');
    } finally {
      setVerifyingTotp(false);
    }
  };

  const handleAnalyzeWithPrivateLlm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!totpUnlocked) return;
    if (!upgradeInput.trim()) return;
    setError(null);
    setAnalyzing(true);
    setParsedDiff(null);
    try {
      const result = await parseProfileUpgradeWithLocalLlm(
        localLlmConfig,
        profile,
        upgradeInput.trim(),
      );
      setParsedDiff(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Local Private LLM could not parse profile update.',
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleConfirmAndEncrypt = async () => {
    if (!totpUnlocked || !parsedDiff) return;
    setError(null);
    try {
      const nextAnswers: Record<string, AnswerValue> = {
        ...profile.answers,
        ...parsedDiff.answerUpdates,
      };
      const updatedIds = Object.keys(parsedDiff.answerUpdates);
      const mergedCustomFacts = [...profile.customFacts];

      for (const updatedFact of parsedDiff.updatedCustomFacts) {
        const idx = mergedCustomFacts.findIndex((existing) => existing.id === updatedFact.id);
        if (idx !== -1) {
          mergedCustomFacts[idx] = {
            ...mergedCustomFacts[idx],
            section: updatedFact.section || mergedCustomFacts[idx].section,
            value: updatedFact.value,
            privacyPolicy: updatedFact.privacyPolicy,
          };
        }
      }

      for (const incoming of parsedDiff.newCustomFacts) {
        const matchIdx = mergedCustomFacts.findIndex(
          (existing) =>
            (existing.section || '').trim().toLowerCase() ===
              (incoming.section || '').trim().toLowerCase() &&
            existing.label.trim().toLowerCase() === incoming.label.trim().toLowerCase(),
        );
        if (matchIdx !== -1) {
          mergedCustomFacts[matchIdx] = {
            ...mergedCustomFacts[matchIdx],
            value: incoming.value,
            privacyPolicy: incoming.privacyPolicy,
          };
        } else {
          mergedCustomFacts.push(incoming);
        }
      }

      const nextProfile: ProfileDraftState = {
        answers: nextAnswers,
        skippedIds: profile.skippedIds.filter((id) => !updatedIds.includes(id)),
        customFacts: mergedCustomFacts,
        updatedAt: new Date().toISOString(),
      };
      await onApplyUpgrade(
        nextProfile,
        queueForInference ? upgradeInput.trim() : undefined,
      );
      handleClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to encrypt and save profile update.');
    }
  };

  const questionMap = new Map(PROFILE_QUESTIONS.map((q) => [q.id, q]));

  return (
    <div
      className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-update-title"
    >
      <div className="w-full max-w-2xl glass-modal rounded-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 bg-white/55 border-b border-white/70 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="profile-update-title" className="text-base font-bold text-slate-900">
                Manual Upgrade · Standard Profile
              </h2>
              <p className="text-xs text-slate-600">
                {totpUnlocked
                  ? 'Authenticator verified—describe what changed and your Local Private LLM will upgrade and re-encrypt your Standard Profile.'
                  : 'Verify with your 6-digit Authenticator OTP to manually upgrade your Standard Profile.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            aria-label="Close profile update"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex flex-col gap-4">
          {!totpUnlocked ? (
            !totpEnabled || needsTotpSetup ? (
              <div className="flex flex-col gap-3">
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 backdrop-blur-md p-4 flex items-start gap-3">
                  <Smartphone className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs text-amber-950 leading-relaxed">
                    <span className="font-semibold">Authenticator Required: </span>
                    Bind your Authenticator app once below so profile edits and other in-app actions use 6-digit OTP verification.
                  </div>
                </div>
                <AuthenticatorEnrollmentPanel
                  token={token}
                  totpEnabled={totpEnabled}
                  onEnrolled={() => {
                    onTotpEnrolled();
                    setNeedsTotpSetup(false);
                  }}
                />
              </div>
            ) : (
              <form onSubmit={handleVerifyTotp} className="flex flex-col gap-4">
                <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 backdrop-blur-md p-4 flex items-start gap-3">
                  <Smartphone className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="text-xs text-amber-950 leading-relaxed">
                    <span className="font-semibold">Authenticator Verification Required: </span>
                    Updating your profile requires a 6-digit Authenticator code so no one else using this device can modify your personal context.
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="profile-update-totp"
                    className="block text-xs font-semibold text-slate-800 mb-1.5"
                  >
                    Enter 6-Digit Authenticator Code
                  </label>
                  <input
                    id="profile-update-totp"
                    type="text"
                    required
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={totpInput}
                    onChange={(e) => setTotpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm font-mono tracking-widest"
                  />
                </div>

                {unlockError && (
                  <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                    {unlockError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    disabled={verifyingTotp}
                    onClick={handleClose}
                    className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={verifyingTotp || totpInput.length !== 6}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {verifyingTotp ? 'Verifying OTP...' : 'Verify & Unlock Profile Update'}
                    </span>
                  </button>
                </div>
              </form>
            )
          ) : (
            <>
              <div className="rounded-xl border border-teal-200/80 bg-teal-50/65 backdrop-blur-md px-3.5 py-2 text-xs text-teal-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                <span>Authenticator verified for this profile update session.</span>
              </div>

              <form onSubmit={handleAnalyzeWithPrivateLlm} className="flex flex-col gap-3">
                <label htmlFor="upgrade-prompt" className="text-sm font-semibold text-slate-900">
                  Share any update or abrupt detail for your profile vault
                </label>
                <p className="text-xs text-slate-600">
                  Your Private LLM reads your entire existing profile first, finds every section that matches, and merges updates without erasing unrelated facts—for example: &ldquo;I&apos;m a poor water intaker&rdquo;, &ldquo;I&apos;m a very good protein intaker&rdquo;, &ldquo;I eat vegetarian food&rdquo;, or &ldquo;My rent increased to ₹20,000.&rdquo;
                </p>
                <textarea
                  id="upgrade-prompt"
                  rows={3}
                  value={upgradeInput}
                  onChange={(e) => setUpgradeInput(e.target.value)}
                  placeholder="Share any detail abruptly—e.g., I'm a poor water intaker, I'm a very good protein intaker, sleep hours, diet, health, salary, or routine..."
                  className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
                />

                <div className="flex items-center justify-end">
                  <button
                    type="submit"
                    disabled={analyzing || !upgradeInput.trim()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>
                      {analyzing
                        ? `Private LLM thinking... (${formatElapsedDuration(thinkingSeconds)})`
                        : 'Match & Prepare Vault Update'}
                    </span>
                  </button>
                </div>
              </form>

              {error && (
                <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              {parsedDiff && (
                <div className="border border-teal-200/80 bg-teal-50/60 backdrop-blur-md rounded-2xl p-4 flex flex-col gap-3">
                  <div>
                    <div className="text-xs font-semibold text-teal-900">
                      Proposed Vault Maintenance
                    </div>
                    <p className="text-xs text-slate-700 mt-0.5">{parsedDiff.summary}</p>
                    {parsedDiff.matchedSections.length > 0 && (
                      <p className="text-[11px] text-teal-900 mt-1">
                        <span className="font-semibold">Matched sections: </span>
                        {parsedDiff.matchedSections.join(' · ')}
                      </p>
                    )}
                    {parsedDiff.maintenanceNote && (
                      <p className="text-[11px] text-slate-600 mt-0.5">
                        {parsedDiff.maintenanceNote}
                      </p>
                    )}
                  </div>

                  {parsedDiff.notice && (
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/75 px-3 py-2 text-[11px] text-amber-950 leading-relaxed">
                      {parsedDiff.notice}
                    </div>
                  )}

                  <div className="divide-y divide-white/60 glass-subpanel rounded-xl">
                    {Object.entries(parsedDiff.answerUpdates).map(([qId, nextVal]) => {
                      const q = questionMap.get(qId);
                      const prevFormatted = formatAnswerValue(profile.answers[qId]) || '(empty)';
                      const nextFormatted = formatAnswerValue(nextVal);
                      return (
                        <div key={qId} className="px-3.5 py-2.5 text-xs flex flex-col gap-1">
                          <span className="font-semibold text-slate-900">
                            {q ? `Q${String(q.number).padStart(2, '0')} · ${q.prompt}` : qId}
                          </span>
                          <div className="text-slate-500 line-through">{prevFormatted}</div>
                          <div className="text-teal-800 font-medium">{nextFormatted}</div>
                        </div>
                      );
                    })}

                    {parsedDiff.updatedCustomFacts.map((fact) => (
                      <div key={fact.id} className="px-3.5 py-2.5 text-xs flex flex-col gap-1">
                        <span className="font-semibold text-slate-900">
                          Section: {fact.section} · {fact.label}
                        </span>
                        <div className="text-slate-500 line-through">{fact.previousValue}</div>
                        <div className="text-teal-800 font-medium">{fact.value}</div>
                      </div>
                    ))}

                    {parsedDiff.newCustomFacts.map((fact) => (
                      <div key={fact.id} className="px-3.5 py-2.5 text-xs flex flex-col gap-0.5">
                        <span className="font-semibold text-slate-900">
                          {fact.section ? `New in ${fact.section} · ` : 'New Vault Fact · '}
                          {fact.label}
                        </span>
                        <div className="text-teal-800 font-medium">{fact.value}</div>
                      </div>
                    ))}

                    {Object.keys(parsedDiff.answerUpdates).length === 0 &&
                      parsedDiff.updatedCustomFacts.length === 0 &&
                      parsedDiff.newCustomFacts.length === 0 && (
                        <div className="px-3.5 py-3 text-xs text-slate-500">
                          No matching field changes were detected. Try naming the detail more explicitly.
                        </div>
                      )}
                  </div>

                  {(Object.keys(parsedDiff.answerUpdates).length > 0 ||
                    parsedDiff.updatedCustomFacts.length > 0 ||
                    parsedDiff.newCustomFacts.length > 0) && (
                    <div className="flex flex-col gap-3 pt-1">
                      <label className="flex items-start gap-2.5 rounded-xl border border-teal-200/80 bg-white/75 px-3.5 py-2.5 text-xs text-slate-800 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={queueForInference}
                          onChange={(e) => setQueueForInference(e.target.checked)}
                          className="mt-0.5 rounded border-slate-300 text-teal-700"
                        />
                        <span>
                          <span className="font-semibold text-slate-900">
                            Also queue this manual upgrade for Inferred Profile
                          </span>
                          <span className="block text-[11px] text-slate-600 mt-0.5">
                            Writes this update into your encrypted pending queue so your next Manual Inference click also extracts deeper patterns into your Inferred Profile. Leave unchecked to update Standard Profile strictly.
                          </span>
                        </span>
                      </label>

                      <div className="flex items-center justify-end gap-3">
                        <button
                          type="button"
                          onClick={() => setParsedDiff(null)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={handleConfirmAndEncrypt}
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{saving ? 'Re-Encrypting Standard Profile...' : 'Apply & Re-Encrypt Vault'}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
