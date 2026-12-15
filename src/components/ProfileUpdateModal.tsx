import React, { useState } from 'react';
import { Check, Lock, RefreshCw, X } from 'lucide-react';
import { PROFILE_QUESTIONS } from '../data/profileQuestions';
import { LocalLlmConfig } from '../types/planner';
import { AnswerValue, ProfileDraftState } from '../types/profile';
import { ParsedProfileUpgrade, parseProfileUpgradeWithLocalLlm } from '../utils/localLlm';
import { formatAnswerValue } from '../utils/profileContext';

interface ProfileUpdateModalProps {
  profile: ProfileDraftState;
  localLlmConfig: LocalLlmConfig;
  saving: boolean;
  onClose: () => void;
  onApplyUpgrade: (updatedProfile: ProfileDraftState) => Promise<void>;
}

export const ProfileUpdateModal: React.FC<ProfileUpdateModalProps> = ({
  profile,
  localLlmConfig,
  saving,
  onClose,
  onApplyUpgrade,
}) => {
  const [tab, setTab] = useState<'upgrade' | 'view'>('upgrade');
  const [upgradeInput, setUpgradeInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [parsedDiff, setParsedDiff] = useState<ParsedProfileUpgrade | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleAnalyzeWithPrivateLlm = async (e: React.FormEvent) => {
    e.preventDefault();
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
      setError(err instanceof Error ? err.message : 'Local Private LLM could not parse profile update.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleConfirmAndEncrypt = async () => {
    if (!parsedDiff) return;
    setError(null);
    try {
      const nextAnswers: Record<string, AnswerValue> = {
        ...profile.answers,
        ...parsedDiff.answerUpdates,
      };
      const updatedIds = Object.keys(parsedDiff.answerUpdates);
      const nextProfile: ProfileDraftState = {
        answers: nextAnswers,
        skippedIds: profile.skippedIds.filter((id) => !updatedIds.includes(id)),
        customFacts: [...profile.customFacts, ...parsedDiff.newCustomFacts],
        updatedAt: new Date().toISOString(),
      };
      await onApplyUpgrade(nextProfile);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to encrypt and save profile update.');
    }
  };

  const questionMap = new Map(PROFILE_QUESTIONS.map((q) => [q.id, q]));

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-update-title"
    >
      <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-4 bg-white border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Lock className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
            <div>
              <h2 id="profile-update-title" className="text-base font-bold text-slate-900">
                Profile Update · Local Private LLM
              </h2>
              <p className="text-xs text-slate-500">
                Describe what changed in your life—your Local Private LLM updates and re-encrypts your vault.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile update"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 pt-4">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setTab('upgrade')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'upgrade' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Upgrade via Private LLM
            </button>
            <button
              type="button"
              onClick={() => setTab('view')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                tab === 'view' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Current Encrypted Profile
            </button>
          </div>
        </div>

        <div className="p-6 overflow-y-auto flex flex-col gap-4">
          {tab === 'upgrade' ? (
            <>
              <form onSubmit={handleAnalyzeWithPrivateLlm} className="flex flex-col gap-3">
                <label htmlFor="upgrade-prompt" className="text-sm font-semibold text-slate-900">
                  What are you going to upgrade?
                </label>
                <p className="text-xs text-slate-500">
                  Type naturally—for example: &ldquo;I moved to Kumudipundi, my monthly rent is now ₹0 at family home, and I sold my TV and fridge&rdquo; or &ldquo;Update my Aadhaar to Chennai and salary to ₹1,35,000/month.&rdquo;
                </p>
                <textarea
                  id="upgrade-prompt"
                  rows={3}
                  value={upgradeInput}
                  onChange={(e) => setUpgradeInput(e.target.value)}
                  placeholder="Describe what changed in your identity, job, salary, vehicles, household items, or family..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:border-teal-700 focus:outline-none"
                />

                <div className="flex items-center justify-end">
                  <button
                    type="submit"
                    disabled={analyzing || !upgradeInput.trim()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${analyzing ? 'animate-spin' : ''}`} aria-hidden="true" />
                    <span>{analyzing ? 'Private LLM Parsing...' : 'Parse Update Locally'}</span>
                  </button>
                </div>
              </form>

              {error && (
                <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-red-800">
                  {error}
                </div>
              )}

              {parsedDiff && (
                <div className="border border-teal-200 bg-teal-50/40 rounded-xl p-4 flex flex-col gap-3">
                  <div>
                    <div className="text-xs font-semibold text-teal-900">
                      Proposed Vault Changes
                    </div>
                    <p className="text-xs text-slate-700 mt-0.5">{parsedDiff.summary}</p>
                  </div>

                  <div className="divide-y divide-slate-200 bg-white border border-slate-200 rounded-lg">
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

                    {parsedDiff.newCustomFacts.map((fact) => (
                      <div key={fact.id} className="px-3.5 py-2.5 text-xs flex flex-col gap-0.5">
                        <span className="font-semibold text-slate-900">
                          New Custom Fact · {fact.label}
                        </span>
                        <div className="text-teal-800 font-medium">{fact.value}</div>
                      </div>
                    ))}

                    {Object.keys(parsedDiff.answerUpdates).length === 0 &&
                      parsedDiff.newCustomFacts.length === 0 && (
                        <div className="px-3.5 py-3 text-xs text-slate-500">
                          No matching field changes were detected. Try naming the detail more explicitly.
                        </div>
                      )}
                  </div>

                  {(Object.keys(parsedDiff.answerUpdates).length > 0 ||
                    parsedDiff.newCustomFacts.length > 0) && (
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
                        <span>{saving ? 'Re-Encrypting Vault...' : 'Apply & Re-Encrypt Vault'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {PROFILE_QUESTIONS.map((q) => {
                const val = formatAnswerValue(profile.answers[q.id]);
                const skipped = profile.skippedIds.includes(q.id);
                return (
                  <div key={q.id} className="px-3.5 py-2.5 text-xs flex flex-col gap-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">
                        Q{String(q.number).padStart(2, '0')} · {q.prompt}
                      </span>
                    </div>
                    <span className={val ? 'text-teal-800 font-medium' : 'text-slate-400'}>
                      {skipped ? 'Skipped' : val || 'Not provided'}
                    </span>
                  </div>
                );
              })}
              {profile.customFacts.map((fact) => (
                <div key={fact.id} className="px-3.5 py-2.5 text-xs flex flex-col gap-0.5">
                  <span className="font-semibold text-slate-800">Custom · {fact.label}</span>
                  <span className="text-teal-800 font-medium">{fact.value}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
