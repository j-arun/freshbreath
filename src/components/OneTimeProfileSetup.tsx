import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Lock,
  LogOut,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  PROFILE_QUESTIONS,
  PROFILE_SECTIONS,
  SAMPLE_VARANASI_PROFILE,
} from '../data/profileQuestions';
import {
  AnswerValue,
  CustomProfileFact,
  InferredProfileState,
  InferredWeeklyVersion,
  PrivacyPolicy,
  ProfileDraftState,
  ProfileSectionId,
} from '../types/profile';
import { parsePortableProfileBackup } from '../utils/inferredProfile';
import { computeProfileStats, isQuestionAnswered } from '../utils/profileContext';
import { QuestionCard } from './QuestionCard';
import { LiveFeedInspector } from './LiveFeedInspector';
import {
  AVATAR_PRESETS,
  DEFAULT_AVATAR_ID,
  ProfileAvatar,
} from './ProfileAvatar';
import { AuthenticatorEnrollmentPanel } from './SensitiveModeUnlockModal';

interface OneTimeProfileSetupProps {
  token: string;
  username: string;
  totpEnabled: boolean;
  initialProfile: ProfileDraftState;
  saving: boolean;
  error: string | null;
  onTotpEnrolled: () => void;
  onCompleteAndEncrypt: (
    profile: ProfileDraftState,
    importedExtras?: {
      inferredProfile?: InferredProfileState;
      inferredWeeklyVersions?: InferredWeeklyVersion[];
    },
  ) => void;
  onLogout: () => void;
}

export const OneTimeProfileSetup: React.FC<OneTimeProfileSetupProps> = ({
  token,
  username,
  totpEnabled,
  initialProfile,
  saving,
  error,
  onTotpEnrolled,
  onCompleteAndEncrypt,
  onLogout,
}) => {
  const [draft, setDraft] = useState<ProfileDraftState>(() => ({
    ...initialProfile,
    avatarId: initialProfile.avatarId ?? DEFAULT_AVATAR_ID,
  }));
  const [importedExtras, setImportedExtras] = useState<{
    inferredProfile?: InferredProfileState;
    inferredWeeklyVersions?: InferredWeeklyVersion[];
  } | undefined>(undefined);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [activeSection, setActiveSection] = useState<ProfileSectionId>('identity');
  const [viewMode, setViewMode] = useState<'section' | 'all'>('section');

  const [newFactLabel, setNewFactLabel] = useState('');
  const [newFactValue, setNewFactValue] = useState('');
  const [newFactPolicy, setNewFactPolicy] = useState<PrivacyPolicy>('private_only');

  const stats = useMemo(() => computeProfileStats(draft), [draft]);

  const sectionCounts = useMemo(() => {
    const map: Record<ProfileSectionId, { answered: number; skipped: number; total: number }> = {
      identity: { answered: 0, skipped: 0, total: 0 },
      finances: { answered: 0, skipped: 0, total: 0 },
      mobility: { answered: 0, skipped: 0, total: 0 },
      family: { answered: 0, skipped: 0, total: 0 },
      ties: { answered: 0, skipped: 0, total: 0 },
    };

    for (const q of PROFILE_QUESTIONS) {
      map[q.section].total += 1;
      if (draft.skippedIds.includes(q.id)) {
        map[q.section].skipped += 1;
      } else if (isQuestionAnswered(q.id, draft.answers, draft.skippedIds)) {
        map[q.section].answered += 1;
      }
    }
    return map;
  }, [draft]);

  const handleAnswerChange = (questionId: string, nextValue: AnswerValue) => {
    setDraft((prev) => ({
      ...prev,
      answers: { ...prev.answers, [questionId]: nextValue },
      skippedIds: prev.skippedIds.filter((id) => id !== questionId),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleToggleSkip = (questionId: string) => {
    setDraft((prev) => {
      const currentlySkipped = prev.skippedIds.includes(questionId);
      return {
        ...prev,
        skippedIds: currentlySkipped
          ? prev.skippedIds.filter((id) => id !== questionId)
          : [...prev.skippedIds, questionId],
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleAddCustomFact = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFactLabel.trim() || !newFactValue.trim()) return;
    const nextFact: CustomProfileFact = {
      id: `custom-${Date.now()}`,
      label: newFactLabel.trim(),
      value: newFactValue.trim(),
      privacyPolicy: newFactPolicy,
    };
    setDraft((prev) => ({
      ...prev,
      customFacts: [...prev.customFacts, nextFact],
      updatedAt: new Date().toISOString(),
    }));
    setNewFactLabel('');
    setNewFactValue('');
  };

  const handleRemoveCustomFact = (factId: string) => {
    setDraft((prev) => ({
      ...prev,
      customFacts: prev.customFacts.filter((f) => f.id !== factId),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleLoadSample = () => {
    setDraft({
      answers: { ...SAMPLE_VARANASI_PROFILE.answers },
      skippedIds: [...SAMPLE_VARANASI_PROFILE.skippedIds],
      customFacts: [],
      updatedAt: new Date().toISOString(),
    });
  };

  const handleReset = () => {
    setDraft({
      avatarId: DEFAULT_AVATAR_ID,
      answers: {},
      skippedIds: [],
      customFacts: [],
      updatedAt: new Date().toISOString(),
    });
    setImportedExtras(undefined);
    setImportNotice(null);
    setImportError(null);
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportError(null);
    setImportNotice(null);
    try {
      const text = await file.text();
      const parsed = parsePortableProfileBackup(text);
      setDraft({
        ...parsed.originalProfile,
        avatarId: parsed.originalProfile.avatarId ?? DEFAULT_AVATAR_ID,
      });
      setImportedExtras(
        parsed.inferredProfile || parsed.inferredWeeklyVersions
          ? {
              inferredProfile: parsed.inferredProfile,
              inferredWeeklyVersions: parsed.inferredWeeklyVersions,
            }
          : undefined,
      );
      const ansCount = Object.keys(parsed.originalProfile.answers).length;
      const factCount = parsed.originalProfile.customFacts.length;
      const infCount = parsed.inferredProfile?.facts.length ?? 0;
      setImportNotice(
        `Imported backup (${ansCount} profile answers, ${factCount} custom facts${
          infCount > 0 ? `, ${infCount} Copy 2 inferred facts` : ''
        }). Review below and click Save & Encrypt Profile when ready.`,
      );
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Failed to import profile backup.');
    }
  };

  const handleNavSectionClick = (sectionId: ProfileSectionId) => {
    setActiveSection(sectionId);
    if (viewMode === 'all') {
      document.getElementById(`section-${sectionId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const activeSectionIdx = PROFILE_SECTIONS.findIndex((s) => s.id === activeSection);
  const visibleSections =
    viewMode === 'all'
      ? PROFILE_SECTIONS
      : PROFILE_SECTIONS.filter((s) => s.id === activeSection);

  return (
    <div className="min-h-screen flex flex-col text-[#0F172A]">
      <header className="sticky top-0 z-30 glass-header px-6 py-3.5">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <ProfileAvatar avatarId={draft.avatarId} size="sm" />
            <span className="text-lg font-bold tracking-tight text-slate-900">
              Fresh Breath
            </span>
          </div>

          <nav
            aria-label="Profile sections"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-700"
          >
            {PROFILE_SECTIONS.map((sec) => {
              const isActive = viewMode === 'section' && activeSection === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => handleNavSectionClick(sec.id)}
                  className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                    isActive
                      ? 'text-teal-800 border-b-2 border-teal-700'
                      : 'hover:text-slate-900 border-b-2 border-transparent'
                  }`}
                >
                  {sec.indexLabel}. {sec.title.split(',')[0].split('&')[0].trim()}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => onCompleteAndEncrypt(draft, importedExtras)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Encrypting...' : 'Save & Encrypt Profile'}</span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 hover:text-slate-900 glass-subpanel hover:bg-white/75 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Rail */}
          <aside className="lg:col-span-3 xl:col-span-2 flex flex-col gap-5 lg:sticky lg:top-20">
            <div className="glass-panel rounded-2xl p-4">
              <div className="text-xs font-medium text-slate-600 mb-1">
                One-Time Profile · {username}
              </div>
              <div className="flex items-baseline justify-between gap-2 mb-2">
                <span className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {stats.completionPct}%
                </span>
                <span className="text-xs font-mono tabular-nums text-slate-600">
                  {stats.answered} answered · {stats.skipped} skipped
                </span>
              </div>
              <div className="w-full h-1.5 bg-white/60 rounded-full overflow-hidden mb-3">
                <div
                  className="h-full bg-teal-700 transition-all duration-200"
                  style={{ width: `${stats.completionPct}%` }}
                />
              </div>
              <div className="text-xs text-slate-600 leading-relaxed">
                This setup appears once. Future updates happen via Settings.
              </div>
            </div>

            <div className="glass-panel rounded-2xl p-3 flex flex-col gap-1">
              <div className="px-2 py-1 text-xs font-semibold text-slate-600">
                5 Profile Sections
              </div>
              {PROFILE_SECTIONS.map((sec) => {
                const counts = sectionCounts[sec.id];
                const isSelected = viewMode === 'section' && activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => handleNavSectionClick(sec.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left text-xs transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-teal-50/85 text-teal-950 font-semibold border border-teal-200/70'
                        : 'text-slate-700 hover:bg-white/55'
                    }`}
                  >
                    <span className="truncate">
                      <span className="font-mono text-slate-400 mr-1.5">{sec.indexLabel}.</span>
                      {sec.title}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 shrink-0">
                      {counts.answered + counts.skipped}/{counts.total}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="glass-panel rounded-2xl p-4 flex flex-col gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.fbprofile.json"
                onChange={handleImportBackupFile}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-900 bg-white/80 hover:bg-white border border-white rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Import Profile Backup</span>
              </button>
              <button
                type="button"
                onClick={handleLoadSample}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-900 bg-teal-50/75 hover:bg-teal-100/80 border border-teal-200/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Load Varanasi Sample</span>
              </button>
              <button
                type="button"
                onClick={handleReset}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-white/60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Clear Answers</span>
              </button>
            </div>
          </aside>

          {/* Center Form */}
          <section className="lg:col-span-9 xl:col-span-6 flex flex-col gap-6">
            <div className="glass-panel rounded-2xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-4 mb-3">
                <div className="text-xs font-medium text-slate-600">
                  One-Time Profile Creation · Encrypted with AES-256-GCM
                </div>
                <div className="flex items-center gap-1 p-1 glass-subpanel rounded-xl">
                  <button
                    type="button"
                    onClick={() => setViewMode('section')}
                    className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      viewMode === 'section'
                        ? 'bg-white/90 text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Step by Section
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('all')}
                    className={`px-3 py-1 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      viewMode === 'all'
                        ? 'bg-white/90 text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    View All {stats.total}
                  </button>
                </div>
              </div>

              <h1 className="text-2xl font-bold text-slate-900 tracking-tight text-balance mb-2">
                Create your encrypted personal profile (Copy 1)
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed max-w-2xl">
                Answer whatever feels helpful, import a backed-up <code className="font-mono text-xs">.fbprofile.json</code> file, or bind your Authenticator app below. Once saved, this encrypts into your Authoritative Explicit Profile (Copy 1) and never auto-changes without your action.
              </p>

              {importNotice && (
                <div className="mt-4 rounded-xl bg-teal-50/80 border border-teal-200/80 px-4 py-3 text-xs text-teal-950 font-medium">
                  {importNotice}
                </div>
              )}

              {importError && (
                <div className="mt-4 rounded-xl bg-red-50/80 border border-red-200/80 px-4 py-3 text-xs text-red-800">
                  {importError}
                </div>
              )}

              {error && (
                <div className="mt-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-800">
                  {error}
                </div>
              )}
            </div>

            {/* In-App Avatar Selector (Default pre-selected, strictly local inside Fresh Breath) */}
            <div className="glass-panel rounded-2xl p-5 flex flex-col gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  Choose Your In-App Avatar
                </h2>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  Optional display emblem shown beside Fresh Breath once you log in. No personal photo is uploaded, and this avatar stays strictly inside the app.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {AVATAR_PRESETS.map((preset) => {
                  const selected = (draft.avatarId ?? DEFAULT_AVATAR_ID) === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          avatarId: preset.id,
                          updatedAt: new Date().toISOString(),
                        }))
                      }
                      aria-pressed={selected}
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'border-teal-700 bg-teal-50/85 text-teal-950'
                          : 'border-white/75 bg-white/55 hover:bg-white/85 text-slate-800'
                      }`}
                    >
                      <ProfileAvatar avatarId={preset.id} size="md" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold truncate">{preset.label}</div>
                        <div className="text-[11px] text-slate-500 truncate">{preset.subtitle}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Authenticator (2FA for Sensitive Mode) Onboarding Card */}
            <div className="glass-panel rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Authenticator App Binding (Required for Sensitive Mode)
                    </h2>
                    <p className="text-xs text-slate-600">
                      Bind Google Authenticator, Microsoft Authenticator, or Authy during onboarding (or later in Settings) to protect Copy 2 Inferred Knowledge.
                    </p>
                  </div>
                </div>
              </div>
              <AuthenticatorEnrollmentPanel
                token={token}
                totpEnabled={totpEnabled}
                onEnrolled={onTotpEnrolled}
              />
            </div>

            {visibleSections.map((section) => {
              const questions = PROFILE_QUESTIONS.filter((q) => q.section === section.id);
              const counts = sectionCounts[section.id];

              return (
                <div key={section.id} id={`section-${section.id}`} className="flex flex-col gap-3.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                    <div>
                      <h2 className="text-lg font-semibold text-slate-900">
                        {section.indexLabel}. {section.title}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">{section.subtitle}</p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-slate-500">
                      {counts.answered} answered · {counts.skipped} skipped · {counts.total} total
                    </span>
                  </div>

                  <div className="flex flex-col gap-3.5">
                    {questions.map((q) => (
                      <QuestionCard
                        key={q.id}
                        question={q}
                        value={draft.answers[q.id]}
                        isSkipped={draft.skippedIds.includes(q.id)}
                        onChange={handleAnswerChange}
                        onToggleSkip={handleToggleSkip}
                      />
                    ))}
                  </div>
                </div>
              );
            })}

            {viewMode === 'section' && (
              <div className="flex items-center justify-between gap-4 glass-panel rounded-2xl px-5 py-3.5">
                <button
                  type="button"
                  disabled={activeSectionIdx <= 0}
                  onClick={() => setActiveSection(PROFILE_SECTIONS[activeSectionIdx - 1].id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-white/60 rounded-lg disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  <span>Previous Section</span>
                </button>

                <span className="font-mono text-xs tabular-nums text-slate-600">
                  Section {activeSectionIdx + 1} of {PROFILE_SECTIONS.length}
                </span>

                {activeSectionIdx < PROFILE_SECTIONS.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => setActiveSection(PROFILE_SECTIONS[activeSectionIdx + 1].id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <span>Next Section</span>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => onCompleteAndEncrypt(draft, importedExtras)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{saving ? 'Encrypting...' : 'Save & Encrypt Profile'}</span>
                  </button>
                )}
              </div>
            )}

            {/* Custom Facts Adder */}
            <div className="glass-panel rounded-2xl p-5 flex flex-col gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Add Custom Profile Facts</h2>
                <p className="text-xs text-slate-600 mt-0.5">
                  Feed extra personal details not covered above before encrypting your vault.
                </p>
              </div>

              {draft.customFacts.length > 0 && (
                <div className="divide-y divide-slate-200/60 glass-subpanel rounded-xl">
                  {draft.customFacts.map((fact) => (
                    <div
                      key={fact.id}
                      className="px-3.5 py-2.5 flex items-start justify-between gap-3 text-sm"
                    >
                      <div>
                        <span className="font-semibold text-slate-900">{fact.label}</span>
                        <div className="text-xs text-slate-600 mt-0.5">{fact.value}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveCustomFact(fact.id)}
                        aria-label={`Remove ${fact.label}`}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <form onSubmit={handleAddCustomFact} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  value={newFactLabel}
                  onChange={(e) => setNewFactLabel(e.target.value)}
                  placeholder="Fact label"
                  className="sm:col-span-4 rounded-xl glass-input px-3 py-2 text-xs"
                />
                <input
                  type="text"
                  value={newFactValue}
                  onChange={(e) => setNewFactValue(e.target.value)}
                  placeholder="Detail"
                  className="sm:col-span-4 rounded-xl glass-input px-3 py-2 text-xs"
                />
                <select
                  value={newFactPolicy}
                  onChange={(e) => setNewFactPolicy(e.target.value as PrivacyPolicy)}
                  aria-label="Privacy policy"
                  className="sm:col-span-2 rounded-xl glass-input px-2.5 py-2 text-xs text-slate-800"
                >
                  <option value="private_only">Private only</option>
                  <option value="generalize_on_escalate">Mask on escalate</option>
                  <option value="abstract_safe">Abstract safe</option>
                </select>
                <button
                  type="submit"
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add Fact</span>
                </button>
              </form>
            </div>
          </section>

          <div className="lg:col-span-12 xl:col-span-4 xl:sticky xl:top-20">
            <LiveFeedInspector draft={draft} />
          </div>
        </div>
      </main>
    </div>
  );
};
