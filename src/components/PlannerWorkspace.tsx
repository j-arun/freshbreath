import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  UserCog,
} from 'lucide-react';
import type { PayloadUpdater } from '../App';
import { PROFILE_QUESTIONS } from '../data/profileQuestions';
import {
  ActionTask,
  ChallengeItem,
  ChallengeKind,
  EncryptedVaultPayload,
  EscalationRecord,
  FableConfig,
  LocalLlmConfig,
  SolutionPathOption,
} from '../types/planner';
import { ProfileDraftState } from '../types/profile';
import { verifyPassphraseOnServer } from '../utils/gatewayApi';
import {
  buildStructuredThreadSummary,
  buildTaskBlueprintForPath,
  consolidateSuperiorResponseLocally,
  generateNextReasoningBubble,
  generateThreadSummaryLocally,
  proposeSolutionPaths,
  testLocalLlmConnection,
} from '../utils/localLlm';
import { formatAnswerValue } from '../utils/profileContext';
import { formatElapsedDuration, useElapsedSeconds } from '../utils/useElapsedTimer';
import { WrappedVaultBlob } from '../utils/vaultCrypto';
import { EscalationGateModal } from './EscalationGateModal';
import { ProfileUpdateModal } from './ProfileUpdateModal';

interface PlannerWorkspaceProps {
  token: string;
  username: string;
  payload: EncryptedVaultPayload;
  vaultBlob: WrappedVaultBlob;
  savingVault: boolean;
  onUpdatePayload: (next: PayloadUpdater) => Promise<void>;
  onLockVault: () => void;
  onDeleteVault: (passphrase: string) => Promise<void>;
}

type WorkspaceView = 'challenges' | 'daily' | 'settings';

export const PlannerWorkspace: React.FC<PlannerWorkspaceProps> = ({
  token,
  username,
  payload,
  vaultBlob,
  savingVault,
  onUpdatePayload,
  onLockVault,
  onDeleteVault,
}) => {
  const [view, setView] = useState<WorkspaceView>('challenges');
  // Pre-existing/stored threads start locked behind passphrase so nobody can see old discussions without unlocking
  const [lockedThreadIds, setLockedThreadIds] = useState<string[]>(() =>
    payload.challenges.map((c) => c.id),
  );
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(payload.challenges.length === 0);

  // Passphrase prompt state for unlocking an old encrypted thread
  const [threadUnlockPassphrase, setThreadUnlockPassphrase] = useState('');
  const [unlockingThread, setUnlockingThread] = useState(false);
  const [threadUnlockError, setThreadUnlockError] = useState<string | null>(null);
  const [confirmDeleteThreadId, setConfirmDeleteThreadId] = useState<string | null>(null);
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null);

  // New Thread intake form
  const [newTitle, setNewTitle] = useState('');
  const [newContext, setNewContext] = useState('');
  const [newKind, setNewKind] = useState<ChallengeKind>('project');

  // Active bubble inputs
  const [bubbleAnswer, setBubbleAnswer] = useState('');
  const [chosenWorkaround, setChosenWorkaround] = useState('');
  const [selectedEscalationItems, setSelectedEscalationItems] = useState<string[]>([]);

  // Task expansion & inline editing
  const [expandedTaskIds, setExpandedTaskIds] = useState<string[]>([]);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState('');
  const [editTaskStepsText, setEditTaskStepsText] = useState('');
  const [customTaskTitle, setCustomTaskTitle] = useState('');
  const [customTaskHowTo, setCustomTaskHowTo] = useState('');

  // Thread summary state
  const [summarizingThread, setSummarizingThread] = useState(false);
  const [summaryNotice, setSummaryNotice] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [backgroundReadyTitle, setBackgroundReadyTitle] = useState<string | null>(null);

  // Modals
  const [showProfileUpdateModal, setShowProfileUpdateModal] = useState(false);
  const [escalationGoalNote, setEscalationGoalNote] = useState<string | null>(null);

  // Local LLM Settings & diagnostics
  const [llmDraft, setLlmDraft] = useState<LocalLlmConfig>(payload.localLlmConfig);
  const [fableDraft, setFableDraft] = useState<FableConfig>(payload.fableConfig);
  const [connectionStatus, setConnectionStatus] = useState<{
    ok: boolean;
    models: string[];
    message: string;
  } | null>(null);
  const [testingConn, setTestingConn] = useState(false);

  // Settings > View & Delete Profile (passphrase-protected)
  const [profileViewPromptOpen, setProfileViewPromptOpen] = useState(false);
  const [profileViewUnlocked, setProfileViewUnlocked] = useState(false);
  const [viewPassphrase, setViewPassphrase] = useState('');
  const [verifyingView, setVerifyingView] = useState(false);
  const [viewError, setViewError] = useState<string | null>(null);
  const [copiedProfileText, setCopiedProfileText] = useState(false);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletePassphrase, setDeletePassphrase] = useState('');
  const [deletingVault, setDeletingVault] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [thinking, setThinking] = useState(false);
  const anyThinking = thinking || summarizingThread;
  const thinkingSeconds = useElapsedSeconds(anyThinking);
  const formattedThinkingTime = formatElapsedDuration(thinkingSeconds);
  const thinkingLabel = `Private LLM thinking... (${formattedThinkingTime})`;
  const [error, setError] = useState<string | null>(null);

  const activeChallenge =
    payload.challenges.find((c) => c.id === activeChallengeId) ?? null;
  const isActiveThreadLocked = activeChallenge
    ? lockedThreadIds.includes(activeChallenge.id)
    : false;

  const replaceChallenge = async (updated: ChallengeItem) => {
    await onUpdatePayload((prev) => {
      const exists = prev.challenges.some((c) => c.id === updated.id);
      const next = exists
        ? prev.challenges.map((c) => (c.id === updated.id ? updated : c))
        : [updated, ...prev.challenges];
      return {
        ...prev,
        challenges: next,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleDeleteThread = async (threadId: string) => {
    setError(null);
    setDeletingThreadId(threadId);
    try {
      const remainingCount = payload.challenges.filter((c) => c.id !== threadId).length;
      await onUpdatePayload((prev) => ({
        ...prev,
        challenges: prev.challenges.filter((c) => c.id !== threadId),
        updatedAt: new Date().toISOString(),
      }));
      setLockedThreadIds((prev) => prev.filter((id) => id !== threadId));
      if (activeChallengeId === threadId) {
        setActiveChallengeId(null);
        setEscalationGoalNote(null);
        if (remainingCount === 0) {
          setCreatingNew(true);
        }
      }
      setConfirmDeleteThreadId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete thread from vault.');
    } finally {
      setDeletingThreadId(null);
    }
  };

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContext.trim()) return;
    setError(null);
    setThinking(true);

    const now = new Date().toISOString();
    const draftChallenge: ChallengeItem = {
      id: `ch-${Date.now()}`,
      title: newTitle.trim(),
      initialContext: newContext.trim(),
      kind: newKind,
      stage: 'discovering',
      bubbles: [],
      escalationHistory: [],
      proposedPaths: [],
      tasks: [],
      createdAt: now,
      updatedAt: now,
    };

    try {
      const firstBubble = await generateNextReasoningBubble(
        payload.localLlmConfig,
        payload.profile,
        draftChallenge,
      );
      const saved: ChallengeItem = {
        ...draftChallenge,
        bubbles: [firstBubble],
      };
      await replaceChallenge(saved);
      setActiveChallengeId(saved.id);
      setCreatingNew(false);
      setNewTitle('');
      setNewContext('');
      setBubbleAnswer('');
      setChosenWorkaround('');
      setBackgroundReadyTitle(saved.title);
    } catch (err) {
      // Still save the thread locally so user can open Settings or Escalate
      await replaceChallenge(draftChallenge);
      setActiveChallengeId(draftChallenge.id);
      setCreatingNew(false);
      setError(err instanceof Error ? err.message : 'Local Private LLM is unreachable.');
    } finally {
      setThinking(false);
    }
  };

  const handleLoadVaranasiChallengeSample = () => {
    setNewTitle('Relocating from Varanasi to Kumudipundi');
    setNewKind('project');
    setNewContext(
      'I am currently staying in Varanasi and planning to shift back to my native place Kumudipundi. Help me identify all dependencies, notice/closure steps, household shifting, two-wheeler handling, and what I need to take care of.',
    );
  };

  const handleResolveBubbleAndThinkNext = async () => {
    if (!activeChallenge) return;
    const activeBubble = activeChallenge.bubbles.find((b) => !b.resolved);
    if (!activeBubble) return;
    if (!bubbleAnswer.trim() && !chosenWorkaround.trim()) {
      setError('Enter your answer or pick one of the options inside the bubble.');
      return;
    }

    setError(null);
    setThinking(true);

    const resolvedBubbles = activeChallenge.bubbles.map((b) =>
      b.id === activeBubble.id
        ? {
            ...b,
            answer: bubbleAnswer.trim() || chosenWorkaround.trim(),
            chosenWorkaround: chosenWorkaround.trim() || undefined,
            resolved: true,
          }
        : b,
    );

    const updatedChallenge: ChallengeItem = {
      ...activeChallenge,
      bubbles: resolvedBubbles,
      updatedAt: new Date().toISOString(),
    };

    try {
      await replaceChallenge(updatedChallenge);
      setBubbleAnswer('');
      setChosenWorkaround('');

      const nextBubble = await generateNextReasoningBubble(
        payload.localLlmConfig,
        payload.profile,
        updatedChallenge,
      );
      await replaceChallenge({
        ...updatedChallenge,
        bubbles: [...resolvedBubbles, nextBubble],
        updatedAt: new Date().toISOString(),
      });
      setBackgroundReadyTitle(updatedChallenge.title);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Local Private LLM could not generate next bubble.');
    } finally {
      setThinking(false);
    }
  };

  const handleTriggerFirstBubble = async () => {
    if (!activeChallenge) return;
    setError(null);
    setThinking(true);
    try {
      const bubble = await generateNextReasoningBubble(
        payload.localLlmConfig,
        payload.profile,
        activeChallenge,
      );
      await replaceChallenge({
        ...activeChallenge,
        bubbles: [...activeChallenge.bubbles, bubble],
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Local Private LLM is unreachable.');
    } finally {
      setThinking(false);
    }
  };

  const handleProposePaths = async () => {
    if (!activeChallenge) return;
    setError(null);
    setThinking(true);
    try {
      // Auto-resolve an open bubble if user typed an answer before clicking Propose Paths
      const resolvedBubbles = activeChallenge.bubbles.map((b) =>
        !b.resolved && bubbleAnswer.trim()
          ? { ...b, answer: bubbleAnswer.trim(), resolved: true }
          : b,
      );
      const interim: ChallengeItem = {
        ...activeChallenge,
        bubbles: resolvedBubbles,
      };
      const paths = await proposeSolutionPaths(
        payload.localLlmConfig,
        payload.profile,
        interim,
      );
      setBubbleAnswer('');
      setChosenWorkaround('');
      await replaceChallenge({
        ...interim,
        stage: 'choosing_path',
        proposedPaths: paths,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate 2/3-way paths locally.');
    } finally {
      setThinking(false);
    }
  };

  const handleSelectPathAndBuildTasks = async (path: SolutionPathOption) => {
    if (!activeChallenge) return;
    setError(null);
    setThinking(true);
    try {
      const tasks = await buildTaskBlueprintForPath(
        payload.localLlmConfig,
        payload.profile,
        activeChallenge,
        path,
      );
      await replaceChallenge({
        ...activeChallenge,
        stage: 'blueprint',
        selectedPathId: path.id,
        tasks,
        updatedAt: new Date().toISOString(),
      });
      if (tasks.length > 0) {
        setExpandedTaskIds([tasks[0].id]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build task blueprint locally.');
    } finally {
      setThinking(false);
    }
  };

  const handleConsolidateEscalation = async (record: EscalationRecord) => {
    if (!activeChallenge) return;
    const result = await consolidateSuperiorResponseLocally(
      payload.localLlmConfig,
      payload.profile,
      activeChallenge,
      record,
    );
    const fullRecord: EscalationRecord = {
      ...record,
      consolidatedSummary: result.consolidatedSummary,
    };
    const nextBubbles = [
      ...activeChallenge.bubbles.map((b) =>
        !b.resolved ? { ...b, resolved: true, answer: b.answer || 'Escalated to Superior Thought Process' } : b,
      ),
      result.followUpBubble,
    ];
    await replaceChallenge({
      ...activeChallenge,
      stage: 'discovering',
      escalationHistory: [...activeChallenge.escalationHistory, fullRecord],
      bubbles: nextBubbles,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleToggleTaskComplete = async (challenge: ChallengeItem, taskId: string) => {
    const nextTasks = challenge.tasks.map((t) =>
      t.id === taskId ? { ...t, completed: !t.completed } : t,
    );
    await replaceChallenge({ ...challenge, tasks: nextTasks, updatedAt: new Date().toISOString() });
  };

  const handleToggleTaskDailyFocus = async (challenge: ChallengeItem, taskId: string) => {
    const nextTasks = challenge.tasks.map((t) =>
      t.id === taskId ? { ...t, dailyFocus: !t.dailyFocus } : t,
    );
    await replaceChallenge({ ...challenge, tasks: nextTasks, updatedAt: new Date().toISOString() });
  };

  const handleDeleteTask = async (challenge: ChallengeItem, taskId: string) => {
    const nextTasks = challenge.tasks.filter((t) => t.id !== taskId);
    await replaceChallenge({ ...challenge, tasks: nextTasks, updatedAt: new Date().toISOString() });
  };

  const handleStartEditTask = (task: ActionTask) => {
    setEditingTaskId(task.id);
    setEditTaskTitle(task.title);
    setEditTaskStepsText(task.howToSteps.join('\n'));
  };

  const handleSaveTaskEdit = async (challenge: ChallengeItem, taskId: string) => {
    const nextSteps = editTaskStepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const nextTasks = challenge.tasks.map((t) =>
      t.id === taskId
        ? {
            ...t,
            title: editTaskTitle.trim() || t.title,
            howToSteps: nextSteps.length > 0 ? nextSteps : t.howToSteps,
          }
        : t,
    );
    await replaceChallenge({ ...challenge, tasks: nextTasks, updatedAt: new Date().toISOString() });
    setEditingTaskId(null);
  };

  const handleAddCustomTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChallenge || !customTaskTitle.trim()) return;
    const steps = customTaskHowTo
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const newTask: ActionTask = {
      id: `task-${Date.now()}`,
      title: customTaskTitle.trim(),
      phase: 'Custom Addition',
      priority: 'medium',
      estimatedTime: '30 mins',
      howToSteps: steps.length > 0 ? steps : ['Execute step according to your personal schedule.'],
      workaroundNote: '',
      completed: false,
      dailyFocus: true,
    };
    await replaceChallenge({
      ...activeChallenge,
      tasks: [...activeChallenge.tasks, newTask],
      updatedAt: new Date().toISOString(),
    });
    setCustomTaskTitle('');
    setCustomTaskHowTo('');
  };

  const handleDownloadEncryptedVault = () => {
    const blob = new Blob([JSON.stringify(vaultBlob, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${username}.fbvault.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportChallengeMarkdown = (ch: ChallengeItem) => {
    const lines = [
      `# ${ch.title}`,
      '',
      ch.initialContext,
      '',
      '## Action Tasks & How-To Steps',
      ...ch.tasks.flatMap((t, idx) => [
        `- [${t.completed ? 'x' : ' '}] **${idx + 1}. ${t.title}** (${t.phase} · ${t.estimatedTime})`,
        ...t.howToSteps.map((s) => `  - ${s}`),
        ...(t.workaroundNote ? [`  - Workaround: ${t.workaroundNote}`] : []),
      ]),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ch.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdatePayload((prev) => ({
      ...prev,
      localLlmConfig: llmDraft,
      fableConfig: fableDraft,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    const res = await testLocalLlmConnection(llmDraft);
    setConnectionStatus(res);
    setTestingConn(false);
  };

  const handleApplyProfileUpgrade = async (updatedProfile: ProfileDraftState) => {
    await onUpdatePayload((prev) => ({
      ...prev,
      profile: updatedProfile,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleUnlockThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChallenge) return;
    if (!threadUnlockPassphrase.trim()) {
      setThreadUnlockError('Enter your passphrase to unlock and view this encrypted thread.');
      return;
    }
    setThreadUnlockError(null);
    setUnlockingThread(true);
    try {
      await verifyPassphraseOnServer(token, threadUnlockPassphrase.trim());
      setLockedThreadIds((prev) => prev.filter((id) => id !== activeChallenge.id));
      setThreadUnlockPassphrase('');
    } catch (err) {
      setThreadUnlockError(err instanceof Error ? err.message : 'Invalid passphrase.');
    } finally {
      setUnlockingThread(false);
    }
  };

  const handleLockThread = (threadId: string) => {
    setLockedThreadIds((prev) => (prev.includes(threadId) ? prev : [...prev, threadId]));
    setThreadUnlockPassphrase('');
    setThreadUnlockError(null);
  };

  const handleGenerateThreadSummary = async () => {
    if (!activeChallenge) return;
    setSummaryNotice(null);
    setSummarizingThread(true);
    try {
      const summary = await generateThreadSummaryLocally(
        payload.localLlmConfig,
        payload.profile,
        activeChallenge,
      );
      await replaceChallenge({
        ...activeChallenge,
        threadSummary: summary,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      const fallback = buildStructuredThreadSummary(activeChallenge);
      await replaceChallenge({
        ...activeChallenge,
        threadSummary: fallback,
        updatedAt: new Date().toISOString(),
      });
      setSummaryNotice(
        `${err instanceof Error ? err.message : 'Local Private LLM unavailable.'} Built an itemized summary directly from every item in this thread.`,
      );
    } finally {
      setSummarizingThread(false);
      document
        .getElementById('thread-summary-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const toggleExpandTask = (taskId: string) => {
    setExpandedTaskIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId],
    );
  };

  const activeBubble = activeChallenge?.bubbles.find((b) => !b.resolved) ?? null;
  const resolvedBubbles = activeChallenge?.bubbles.filter((b) => b.resolved) ?? [];

  useEffect(() => {
    setSelectedEscalationItems(activeBubble?.capabilityAssessment?.escalationItems ?? []);
  }, [activeBubble?.id]);

  const allDailyTasks = payload.challenges
    .filter((ch) => !lockedThreadIds.includes(ch.id))
    .flatMap((ch) =>
      ch.tasks.filter((t) => t.dailyFocus).map((task) => ({ challenge: ch, task })),
    );

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Top Bar Contract: Zone 1 Wordmark — Zone 2 Views — Zone 3 Corner "Profile Update" button */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-6 py-3.5">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            Fresh Breath
          </span>

          <nav aria-label="Workspace views" className="flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => {
                setView('challenges');
                setBackgroundReadyTitle(null);
                setProfileViewUnlocked(false);
                setProfileViewPromptOpen(false);
                setConfirmDeleteOpen(false);
              }}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                view === 'challenges'
                  ? 'text-teal-800 border-b-2 border-teal-700'
                  : 'hover:text-slate-900 border-b-2 border-transparent'
              }`}
            >
              Threads
            </button>
            <button
              type="button"
              onClick={() => {
                setView('daily');
                setProfileViewUnlocked(false);
                setProfileViewPromptOpen(false);
                setConfirmDeleteOpen(false);
              }}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                view === 'daily'
                  ? 'text-teal-800 border-b-2 border-teal-700'
                  : 'hover:text-slate-900 border-b-2 border-transparent'
              }`}
            >
              Daily Focus ({allDailyTasks.filter((x) => !x.task.completed).length})
            </button>
            <button
              type="button"
              onClick={() => setView('settings')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                view === 'settings'
                  ? 'text-teal-800 border-b-2 border-teal-700'
                  : 'hover:text-slate-900 border-b-2 border-transparent'
              }`}
            >
              Settings
            </button>
          </nav>

          {/* Corner Icon-Only Log Out Button */}
          <div className="shrink-0 flex items-center">
            <button
              type="button"
              onClick={onLockVault}
              aria-label="Lock Vault & Log Out"
              title="Lock Vault & Log Out"
              className="inline-flex items-center justify-center p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Navigation Rail */}
          <aside className="lg:col-span-3 flex flex-col gap-4 lg:sticky lg:top-20">
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-semibold text-slate-800">
                  Profile Vault · {username}
                </div>
                <span className="text-[11px] font-mono text-teal-800">
                  {savingVault ? 'Encrypting...' : 'Encrypted'}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setView('challenges');
                  setCreatingNew(true);
                  setError(null);
                  setBackgroundReadyTitle(null);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>New Thread</span>
              </button>
            </div>

            {/* Encrypted Working Threads Stored as Part of Profile */}
            <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-col gap-1">
              <div className="px-2 py-1 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-500">
                  Working Threads ({payload.challenges.length})
                </span>
                {payload.challenges.some((c) => !lockedThreadIds.includes(c.id)) && (
                  <button
                    type="button"
                    onClick={() => {
                      setLockedThreadIds(payload.challenges.map((c) => c.id));
                      setThreadUnlockPassphrase('');
                      setThreadUnlockError(null);
                    }}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                  >
                    Lock all
                  </button>
                )}
              </div>
              {payload.challenges.length === 0 ? (
                <div className="px-2 py-3 text-xs text-slate-400">
                  No threads yet. Start one to open your first reasoning bubble.
                </div>
              ) : (
                payload.challenges.map((ch, idx) => {
                  const selected = view === 'challenges' && !creatingNew && activeChallengeId === ch.id;
                  const isLocked = lockedThreadIds.includes(ch.id);
                  const isConfirmingDelete = confirmDeleteThreadId === ch.id;
                  const isDeleting = deletingThreadId === ch.id;
                  const displayTitle = isLocked
                    ? `Encrypted Thread #${String(idx + 1).padStart(2, '0')}`
                    : ch.title;

                  return (
                    <div
                      key={ch.id}
                      className={`rounded-lg transition-colors ${
                        selected ? 'bg-teal-50' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setView('challenges');
                            setCreatingNew(false);
                            setActiveChallengeId(ch.id);
                            setThreadUnlockPassphrase('');
                            setThreadUnlockError(null);
                            setConfirmDeleteThreadId(null);
                            setError(null);
                            setBackgroundReadyTitle(null);
                          }}
                          className={`flex-1 min-w-0 text-left px-2.5 py-2 rounded-lg text-xs cursor-pointer ${
                            selected ? 'text-teal-950 font-semibold' : 'text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isLocked && (
                              <Lock className="w-3 h-3 text-amber-700 shrink-0" aria-hidden="true" />
                            )}
                            <span className="truncate">{displayTitle}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {isLocked
                              ? `Passphrase required · ${new Date(ch.updatedAt).toLocaleDateString()}`
                              : `${ch.kind === 'daily' ? 'Daily' : 'Project'} · ${
                                  ch.stage === 'discovering'
                                    ? `${ch.bubbles.filter((b) => b.resolved).length} bubbles`
                                    : ch.stage === 'choosing_path'
                                      ? `${ch.proposedPaths.length} paths`
                                      : `${ch.tasks.filter((t) => t.completed).length}/${ch.tasks.length} tasks`
                                }`}
                          </div>
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDeleteThreadId(isConfirmingDelete ? null : ch.id);
                          }}
                          aria-label={`Delete ${displayTitle}`}
                          title={`Delete ${displayTitle}`}
                          className="mt-1.5 mr-1 p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 transition-colors shrink-0 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      {isConfirmingDelete && (
                        <div className="mx-2 mb-2 px-2.5 py-2 rounded-md bg-red-50 border border-red-200 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-red-900 font-medium">Delete thread?</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteThreadId(null)}
                              className="px-2 py-0.5 text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => void handleDeleteThread(ch.id)}
                              className="px-2 py-0.5 font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded cursor-pointer"
                            >
                              {isDeleting ? 'Deleting...' : 'Delete'}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Private LLM Quick Card + Vault Controls */}
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col gap-2.5 text-xs">
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5 text-teal-800" aria-hidden="true" />
                <span>Private Local LLM</span>
              </div>
              <div className="text-slate-600 font-mono text-[11px] truncate">
                {payload.localLlmConfig.model} · {payload.localLlmConfig.baseUrl}
              </div>
              <button
                type="button"
                onClick={() => setView('settings')}
                className="text-left text-teal-800 hover:underline font-medium cursor-pointer"
              >
                Configure or Test Local LLM
              </button>

              <div className="pt-2 mt-1 border-t border-slate-100 flex flex-col gap-1.5">
                <button
                  type="button"
                  onClick={handleDownloadEncryptedVault}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Backup .fbvault File</span>
                </button>
                <button
                  type="button"
                  onClick={onLockVault}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-50 rounded-lg cursor-pointer"
                >
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Lock Vault & Log Out</span>
                </button>
              </div>
            </div>
          </aside>

          {/* Main Workspace Area */}
          <section className="lg:col-span-9 flex flex-col gap-5">
            {error && (
              <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-3 text-xs text-red-900 flex items-start justify-between gap-3">
                <div>{error}</div>
                <button
                  type="button"
                  onClick={() => setView('settings')}
                  className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Open Settings
                </button>
              </div>
            )}

            {anyThinking && (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-950 flex items-center justify-between gap-3 max-w-4xl"
              >
                <div className="flex items-center gap-2.5">
                  <RefreshCw className="w-3.5 h-3.5 text-teal-700 animate-spin shrink-0" aria-hidden="true" />
                  <span className="font-medium">
                    Private LLM is thinking...{' '}
                    <span className="font-mono tabular-nums font-semibold">({formattedThinkingTime})</span>
                  </span>
                </div>
                {view !== 'challenges' && (
                  <button
                    type="button"
                    onClick={() => setView('challenges')}
                    className="text-xs font-semibold text-teal-800 hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Return to Thread
                  </button>
                )}
              </div>
            )}

            {!anyThinking && backgroundReadyTitle && view !== 'challenges' && (
              <div className="rounded-xl bg-teal-50 border border-teal-200 px-4 py-3 text-xs text-teal-950 flex items-center justify-between gap-3 max-w-4xl">
                <span>
                  Thread updated: <span className="font-semibold">{backgroundReadyTitle}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setView('challenges');
                    setBackgroundReadyTitle(null);
                  }}
                  className="font-semibold text-teal-800 hover:underline whitespace-nowrap cursor-pointer"
                >
                  Open Thread
                </button>
              </div>
            )}

            {view === 'challenges' && creatingNew && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-3xl">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                  <div className="text-xs font-medium text-slate-500">
                    Tier 1 · Local Private LLM First Contact
                  </div>
                  {newTitle.trim() ? (
                    <div
                      className="text-xs font-semibold text-teal-800 truncate max-w-sm"
                      title={newTitle.trim()}
                    >
                      {newTitle.trim()}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={handleLoadVaranasiChallengeSample}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Try Varanasi → Kumudipundi Example</span>
                    </button>
                  )}
                </div>

                <h1 className="text-2xl font-bold text-slate-900 text-balance mb-1.5">
                  What thread or goal are you working through?
                </h1>
                <p className="text-sm text-slate-600 mb-5">
                  Your Local Private LLM already knows your decrypted profile and will begin asking conversational bubble questions to map dependencies and workarounds.
                </p>

                <form onSubmit={handleCreateChallenge} className="flex flex-col gap-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="ch-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Goal or Thread Title
                      </label>
                      <input
                        id="ch-title"
                        type="text"
                        required
                        value={newTitle}
                        onChange={(e) => setNewTitle(e.target.value)}
                        placeholder="e.g., Relocating from Varanasi to Kumudipundi"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:border-teal-700 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="ch-kind" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Category
                      </label>
                      <select
                        id="ch-kind"
                        value={newKind}
                        onChange={(e) => setNewKind(e.target.value as ChallengeKind)}
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2.5 text-sm text-slate-900 focus:bg-white focus:border-teal-700 focus:outline-none"
                      >
                        <option value="project">Life / Project Thread</option>
                        <option value="daily">Daily Thread</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="ch-context" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Describe your situation in detail
                    </label>
                    <textarea
                      id="ch-context"
                      rows={4}
                      required
                      value={newContext}
                      onChange={(e) => setNewContext(e.target.value)}
                      placeholder="Explain what you want to accomplish, what feels complicated, or any deadline..."
                      className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-3">
                    {payload.challenges.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCreatingNew(false)}
                        className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={thinking}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <span className="tabular-nums">{thinking ? thinkingLabel : 'Start Private Bubble Reasoning'}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </form>
              </div>
            )}

            {view === 'challenges' && !creatingNew && !activeChallenge && (
              <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-3xl text-center flex flex-col items-center gap-3">
                <Lock className="w-6 h-6 text-teal-800" aria-hidden="true" />
                <h1 className="text-lg font-bold text-slate-900">
                  Encrypted Working Threads
                </h1>
                <p className="text-xs text-slate-600 max-w-md leading-relaxed">
                  Your saved threads are stored encrypted inside your profile vault on the left. Click any encrypted thread and enter your passphrase to view what was discussed, or start a new thread.
                </p>
                <button
                  type="button"
                  onClick={() => setCreatingNew(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>New Thread</span>
                </button>
              </div>
            )}

            {view === 'challenges' && !creatingNew && activeChallenge && isActiveThreadLocked && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-xl flex flex-col gap-4">
                <div className="flex items-start gap-3">
                  <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <h1 className="text-lg font-bold text-slate-900">
                      Passphrase Required to Open Stored Thread
                    </h1>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Old threads are kept encrypted inside your profile vault so nobody else can view their topics, discussions, or agreed summaries. Enter your passphrase to unlock this thread.
                    </p>
                  </div>
                </div>

                <form onSubmit={handleUnlockThread} className="flex flex-col gap-3">
                  <div>
                    <label htmlFor="thread-unlock-passphrase" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      Generated Passphrase
                    </label>
                    <input
                      id="thread-unlock-passphrase"
                      type="password"
                      required
                      value={threadUnlockPassphrase}
                      onChange={(e) => setThreadUnlockPassphrase(e.target.value)}
                      placeholder="word-word-word-word-word-word"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50/60 px-3.5 py-2.5 text-sm font-mono text-slate-900 focus:bg-white focus:border-teal-700 focus:outline-none"
                    />
                  </div>

                  {threadUnlockError && (
                    <div className="rounded-lg bg-red-50 border border-red-200 px-3.5 py-2 text-xs text-red-800">
                      {threadUnlockError}
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2.5">
                    <button
                      type="button"
                      onClick={() => setActiveChallengeId(null)}
                      className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={unlockingThread || !threadUnlockPassphrase.trim()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{unlockingThread ? 'Unlocking...' : 'Unlock & Open Thread'}</span>
                    </button>
                  </div>
                </form>
              </div>
            )}

            {view === 'challenges' && !creatingNew && activeChallenge && !isActiveThreadLocked && (
              <div className="flex flex-col gap-5 max-w-4xl">
                {/* Active Thread Header */}
                <div className="bg-white border border-slate-200 rounded-xl p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-slate-500 mb-1">
                        {activeChallenge.kind === 'daily' ? 'Daily Thread' : 'Life / Project Thread'} ·{' '}
                        {resolvedBubbles.length} resolved bubble(s) ·{' '}
                        {activeChallenge.escalationHistory.length} escalation(s)
                      </div>
                      <h1 className="text-xl font-bold text-slate-900 text-balance">
                        {activeChallenge.title}
                      </h1>
                      <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                        {activeChallenge.initialContext}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEscalationGoalNote('')}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Escalate to Superior Thought</span>
                      </button>
                      <button
                        type="button"
                        disabled={thinking}
                        onClick={handleProposePaths}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Propose 2/3-Way Paths</span>
                      </button>
                      <button
                        type="button"
                        disabled={summarizingThread}
                        onClick={handleGenerateThreadSummary}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {summarizingThread
                            ? `Summarizing... (${formattedThinkingTime})`
                            : 'Thread Summary'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLockThread(activeChallenge.id)}
                        title="Lock thread behind passphrase"
                        className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Lock</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Consolidated External Insights Log (if any) */}
                {activeChallenge.escalationHistory.map((esc, idx) => (
                  <div
                    key={esc.id}
                    className="bg-white border border-amber-200 rounded-xl p-4 text-xs flex flex-col gap-1.5"
                  >
                    <div className="font-semibold text-amber-900">
                      Superior Thought Consolidation #{idx + 1} · {esc.provider === 'gemini' ? 'Gemini' : 'Fable'}
                    </div>
                    <div className="text-slate-700 leading-relaxed">
                      {esc.consolidatedSummary || esc.responseText.slice(0, 320)}
                    </div>
                  </div>
                ))}

                {/* Resolved Bubble Stack */}
                {resolvedBubbles.length > 0 && (
                  <div className="flex flex-col gap-2">
                    <div className="text-xs font-semibold text-slate-500 px-1">
                      Resolved Context Bubbles ({resolvedBubbles.length})
                    </div>
                    {resolvedBubbles.map((b, idx) => (
                      <div
                        key={b.id}
                        className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-xs flex flex-col gap-1"
                      >
                        <div className="flex items-center justify-between gap-2 text-slate-500">
                          <span className="font-mono">Bubble {String(idx + 1).padStart(2, '0')} · Resolved</span>
                          <span>{b.source === 'consolidated' ? 'Consolidated locally' : 'Local Private LLM'}</span>
                        </div>
                        <div className="font-semibold text-slate-800">{b.question}</div>
                        <div className="text-teal-800 font-medium">
                          Your answer: {b.answer}
                          {b.chosenWorkaround ? ` · Workaround: ${b.chosenWorkaround}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Active Reasoning Bubble Card */}
                {activeChallenge.stage === 'discovering' && activeBubble && (
                  <div className="bg-white border border-teal-700/40 rounded-xl p-6 flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-teal-800">
                        {activeBubble.source === 'consolidated'
                          ? 'Consolidated Reasoning Bubble · Private Local LLM'
                          : 'Active Reasoning Bubble · Private Local LLM'}
                      </span>
                      <span>Answer to resolve & think deeper</span>
                    </div>

                    <div>
                      <h2 className="text-lg font-bold text-slate-900 leading-snug">
                        {activeBubble.question}
                      </h2>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        {activeBubble.rationale}
                      </p>
                    </div>

                    {activeBubble.options.length > 0 && (
                      <div>
                        <div className="text-xs font-semibold text-slate-700 mb-2">
                          Quick Options (click to select or customize below)
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {activeBubble.options.map((opt) => {
                            const selected = bubbleAnswer === opt;
                            return (
                              <button
                                key={opt}
                                type="button"
                                onClick={() => setBubbleAnswer(opt)}
                                className={`px-3.5 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                                  selected
                                    ? 'border-teal-700 bg-teal-50 text-teal-950 font-semibold'
                                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                                }`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {activeBubble.workarounds.length > 0 && (
                      <div>
                        <div className="text-xs font-semibold text-slate-700 mb-2">
                          Suggested Workarounds
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {activeBubble.workarounds.map((w) => {
                            const selected = chosenWorkaround === w;
                            return (
                              <button
                                key={w}
                                type="button"
                                onClick={() => setChosenWorkaround(selected ? '' : w)}
                                className={`text-left px-3.5 py-2.5 rounded-lg border text-xs leading-relaxed transition-colors cursor-pointer ${
                                  selected
                                    ? 'border-teal-700 bg-teal-50/70 text-teal-950 font-medium'
                                    : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:bg-slate-100/70'
                                }`}
                              >
                                {w}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {(activeBubble.capabilityAssessment || activeBubble.suggestEscalation) && (() => {
                      const cap = activeBubble.capabilityAssessment;
                      const needsEscalation =
                        Boolean(activeBubble.suggestEscalation) || cap?.canHandleLocally === false;
                      const items = cap?.escalationItems ?? [];
                      const summaryText =
                        cap?.reasoning ||
                        activeBubble.escalationReason ||
                        'Live external lookup could strengthen this decision.';

                      return (
                        <div
                          className={`rounded-lg border p-3.5 flex flex-col gap-2.5 ${
                            needsEscalation
                              ? 'bg-amber-50/90 border-amber-200'
                              : 'bg-teal-50/60 border-teal-200/80'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-start gap-2 text-xs">
                              {needsEscalation ? (
                                <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
                              ) : (
                                <ShieldCheck className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" aria-hidden="true" />
                              )}
                              <div>
                                <div
                                  className={`font-semibold ${
                                    needsEscalation ? 'text-amber-950' : 'text-teal-950'
                                  }`}
                                >
                                  {needsEscalation
                                    ? 'Local Capability Check: Escalation Recommended (or Feed Info Locally)'
                                    : 'Local Capability Check: Can Analyze Locally'}
                                </div>
                                <p
                                  className={`mt-0.5 leading-relaxed ${
                                    needsEscalation ? 'text-amber-900' : 'text-teal-900'
                                  }`}
                                >
                                  {summaryText}
                                </p>
                              </div>
                            </div>
                          </div>

                          {items.length > 0 && (
                            <div className="rounded-md bg-white/80 border border-amber-200/80 p-3 flex flex-col gap-1.5">
                              <div className="text-[11px] font-semibold text-slate-800">
                                Specific items Private LLM wants to escalate (review, feed locally, or escalate):
                              </div>
                              {items.map((item, idx) => {
                                const checked = selectedEscalationItems.includes(item);
                                return (
                                  <label
                                    key={idx}
                                    className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer select-none"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setSelectedEscalationItems((prev) => [...prev, item]);
                                        } else {
                                          setSelectedEscalationItems((prev) =>
                                            prev.filter((x) => x !== item),
                                          );
                                        }
                                      }}
                                      className="mt-0.5 rounded border-slate-300 text-amber-700"
                                    />
                                    <span>{item}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}

                          {needsEscalation && (
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const toFeed =
                                    selectedEscalationItems.length > 0
                                      ? selectedEscalationItems
                                      : items;
                                  const template =
                                    toFeed.length > 0
                                      ? toFeed.map((item) => `- ${item}: `).join('\n')
                                      : `${summaryText}\nMy details: `;
                                  setBubbleAnswer((prev) =>
                                    prev.trim() ? `${prev.trim()}\n${template}` : template,
                                  );
                                  document.getElementById('bubble-answer-input')?.focus();
                                }}
                                className="px-3 py-1.5 text-xs font-semibold text-teal-900 bg-white hover:bg-teal-50 border border-teal-300 rounded-md whitespace-nowrap cursor-pointer"
                              >
                                Feed This Info Locally Instead
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const chosen =
                                    selectedEscalationItems.length > 0
                                      ? selectedEscalationItems
                                      : items;
                                  const note =
                                    chosen.length > 0
                                      ? `Escalate these specific items:\n- ${chosen.join('\n- ')}`
                                      : activeBubble.escalationReason || activeBubble.question;
                                  setEscalationGoalNote(note);
                                }}
                                className="px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md whitespace-nowrap cursor-pointer"
                              >
                                Review &amp; Escalate Selected
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="flex flex-col gap-2.5 pt-2 border-t border-slate-100">
                      <textarea
                        id="bubble-answer-input"
                        rows={3}
                        value={bubbleAnswer}
                        onChange={(e) => setBubbleAnswer(e.target.value)}
                        placeholder="Type your detailed answer or feed missing information directly inside this bubble..."
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:border-teal-700 focus:outline-none"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          disabled={thinking}
                          onClick={handleProposePaths}
                          className="text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                        >
                          Path is clear — propose 2 or 3 solution paths now
                        </button>
                        <button
                          type="button"
                          disabled={thinking}
                          onClick={handleResolveBubbleAndThinkNext}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                        >
                          <span>{thinking ? thinkingLabel : 'Resolve Bubble & Think Next'}</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Recovery trigger if a challenge was created while local LLM was offline */}
                {activeChallenge.stage === 'discovering' && !activeBubble && (
                  <div className="bg-white border border-slate-200 rounded-xl p-6 text-center flex flex-col items-center gap-3">
                    <div className="text-sm font-semibold text-slate-900">
                      Ready to start or continue bubble reasoning
                    </div>
                    <p className="text-xs text-slate-500 max-w-md">
                      Once your Local Private LLM is connected, click below to generate your next contextual bubble.
                    </p>
                    <button
                      type="button"
                      disabled={thinking}
                      onClick={handleTriggerFirstBubble}
                      className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      <span>{thinking ? thinkingLabel : 'Generate Reasoning Bubble'}</span>
                    </button>
                  </div>
                )}

                {/* 2-Way / 3-Way Solution Path Selection */}
                {activeChallenge.stage === 'choosing_path' && (
                  <div className="flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">
                          Proposed 2-Way / 3-Way Solution Paths
                        </h2>
                        <p className="text-xs text-slate-500">
                          Compare trade-offs and choose one path to expand into step-by-step &ldquo;how to do it&rdquo; tasks.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          replaceChallenge({ ...activeChallenge, stage: 'discovering' })
                        }
                        className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Back to Bubbles
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      {activeChallenge.proposedPaths.map((path) => (
                        <div
                          key={path.id}
                          className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                        >
                          <div className="flex flex-col gap-2.5">
                            <div className="text-xs font-mono text-slate-500">
                              {path.timeline} · {path.effortLevel} effort
                            </div>
                            <h3 className="text-base font-bold text-slate-900">{path.label}</h3>
                            <p className="text-xs text-slate-600 leading-relaxed">{path.summary}</p>

                            {path.tradeOffs.length > 0 && (
                              <div className="pt-2 border-t border-slate-100">
                                <div className="text-[11px] font-semibold text-slate-700 mb-1">
                                  Trade-offs
                                </div>
                                <ul className="text-xs text-slate-600 space-y-1">
                                  {path.tradeOffs.map((t, i) => (
                                    <li key={i}>· {t}</li>
                                  ))}
                                </ul>
                              </div>
                            )}

                            {path.workarounds.length > 0 && (
                              <div className="pt-2 border-t border-slate-100">
                                <div className="text-[11px] font-semibold text-slate-700 mb-1">
                                  Workarounds
                                </div>
                                <ul className="text-xs text-slate-600 space-y-1">
                                  {path.workarounds.map((w, i) => (
                                    <li key={i}>· {w}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            disabled={thinking}
                            onClick={() => handleSelectPathAndBuildTasks(path)}
                            className="w-full px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                          >
                            {thinking ? thinkingLabel : 'Select Path & Build How-To Tasks'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actionable Task & "How Each Task Can Be Done" Blueprint */}
                {activeChallenge.stage === 'blueprint' && (
                  <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">
                          Execution Blueprint · How Each Task Can Be Done
                        </h2>
                        <p className="text-xs text-slate-500">
                          Modify any step, toggle Daily Focus stars, or export as Markdown.
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            replaceChallenge({ ...activeChallenge, stage: 'choosing_path' })
                          }
                          className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          Switch Path
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportChallengeMarkdown(activeChallenge)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Export Markdown</span>
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                      {activeChallenge.tasks.map((task, idx) => {
                        const expanded = expandedTaskIds.includes(task.id);
                        const isEditing = editingTaskId === task.id;
                        return (
                          <div key={task.id} className="p-4 flex flex-col gap-2.5">
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-start gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggleTaskComplete(activeChallenge, task.id)}
                                  aria-label={`Mark ${task.title} complete`}
                                  className="mt-0.5 text-teal-700 cursor-pointer"
                                >
                                  {task.completed ? (
                                    <CheckSquare className="w-4 h-4" />
                                  ) : (
                                    <Square className="w-4 h-4 text-slate-400" />
                                  )}
                                </button>
                                <div>
                                  <div
                                    className={`text-sm font-semibold ${
                                      task.completed ? 'line-through text-slate-400' : 'text-slate-900'
                                    }`}
                                  >
                                    {String(idx + 1).padStart(2, '0')}. {task.title}
                                  </div>
                                  <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                                    {task.phase} · {task.estimatedTime} · {task.priority} priority
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleTaskDailyFocus(activeChallenge, task.id)}
                                  title="Pin to Daily Focus"
                                  className={`p-1.5 rounded-md cursor-pointer ${
                                    task.dailyFocus ? 'text-amber-600' : 'text-slate-400 hover:text-slate-700'
                                  }`}
                                >
                                  <Star className="w-4 h-4" fill={task.dailyFocus ? 'currentColor' : 'none'} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStartEditTask(task)}
                                  title="Edit task & steps"
                                  className="p-1.5 text-slate-400 hover:text-slate-800 rounded-md cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTask(activeChallenge, task.id)}
                                  title="Remove task"
                                  className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleExpandTask(task.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-teal-800 hover:bg-teal-50 rounded-md cursor-pointer"
                                >
                                  <span>How to do it</span>
                                  {expanded ? (
                                    <ChevronDown className="w-3.5 h-3.5" />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </div>

                            {isEditing && (
                              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 flex flex-col gap-2.5">
                                <input
                                  type="text"
                                  value={editTaskTitle}
                                  onChange={(e) => setEditTaskTitle(e.target.value)}
                                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900"
                                />
                                <textarea
                                  rows={4}
                                  value={editTaskStepsText}
                                  onChange={(e) => setEditTaskStepsText(e.target.value)}
                                  placeholder="One how-to step per line..."
                                  className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingTaskId(null)}
                                    className="px-3 py-1 text-xs text-slate-600 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleSaveTaskEdit(activeChallenge, task.id)}
                                    className="px-3 py-1 text-xs font-semibold text-white bg-teal-700 rounded-md cursor-pointer"
                                  >
                                    Save Changes
                                  </button>
                                </div>
                              </div>
                            )}

                            {expanded && !isEditing && (
                              <div className="ml-6 pl-3 border-l border-slate-200 flex flex-col gap-2">
                                <ol className="list-decimal list-inside text-xs text-slate-700 space-y-1.5 leading-relaxed">
                                  {task.howToSteps.map((stepText, sIdx) => (
                                    <li key={sIdx}>{stepText}</li>
                                  ))}
                                </ol>
                                {task.workaroundNote && (
                                  <div className="text-xs text-amber-900 bg-amber-50/70 rounded-md px-3 py-2">
                                    <span className="font-semibold">Workaround: </span>
                                    {task.workaroundNote}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Add Custom Task Form */}
                    <form onSubmit={handleAddCustomTask} className="pt-2 flex flex-col gap-2">
                      <div className="text-xs font-semibold text-slate-700">Add Custom Task</div>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                        <input
                          type="text"
                          value={customTaskTitle}
                          onChange={(e) => setCustomTaskTitle(e.target.value)}
                          placeholder="Task title"
                          className="sm:col-span-5 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        />
                        <input
                          type="text"
                          value={customTaskHowTo}
                          onChange={(e) => setCustomTaskHowTo(e.target.value)}
                          placeholder="How to do it (step summary)"
                          className="sm:col-span-5 rounded-lg border border-slate-200 px-3 py-2 text-xs"
                        />
                        <button
                          type="submit"
                          className="sm:col-span-2 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer"
                        >
                          Add Task
                        </button>
                      </div>
                    </form>
                  </div>
                )}

                {/* Bottom Thread Summary — What We Discussed & Agreed Upon */}
                <div
                  id="thread-summary-section"
                  className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <FileText className="w-4 h-4 text-teal-800" aria-hidden="true" />
                        <span>Thread Summary · What We Discussed &amp; Agreed</span>
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Complete summary of everything discussed and agreed upon for each item in this thread.
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      {activeChallenge.threadSummary && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!activeChallenge.threadSummary) return;
                            const text = [
                              `THREAD SUMMARY: ${activeChallenge.title}`,
                              `Agreed Upon: ${activeChallenge.threadSummary.overallAgreement}`,
                              '',
                              ...activeChallenge.threadSummary.items.map(
                                (item, i) =>
                                  `${String(i + 1).padStart(2, '0')}. ${item.topic}\n   Discussed: ${item.discussed}\n   Agreed: ${item.agreedOutcome}`,
                              ),
                            ].join('\n');
                            try {
                              await navigator.clipboard.writeText(text);
                              setCopiedSummary(true);
                              setTimeout(() => setCopiedSummary(false), 1800);
                            } catch {
                              // Ignore clipboard errors
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                        >
                          {copiedSummary ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Copy Summary</span>
                            </>
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={summarizingThread}
                        onClick={handleGenerateThreadSummary}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${summarizingThread ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>
                          {summarizingThread
                            ? `Private LLM thinking... (${formattedThinkingTime})`
                            : activeChallenge.threadSummary
                              ? 'Refresh Thread Summary'
                              : 'Thread Summary'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {summaryNotice && (
                    <div className="rounded-lg bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700">
                      {summaryNotice}
                    </div>
                  )}

                  {activeChallenge.threadSummary ? (
                    <div className="flex flex-col gap-4">
                      <div className="rounded-lg bg-teal-50/70 border border-teal-200/80 p-4">
                        <div className="text-xs font-semibold text-teal-900 mb-1">
                          Summary We Agreed Upon
                        </div>
                        <p className="text-sm text-slate-800 leading-relaxed">
                          {activeChallenge.threadSummary.overallAgreement}
                        </p>
                      </div>

                      <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                        {activeChallenge.threadSummary.items.map((item, idx) => (
                          <div key={idx} className="p-4 flex flex-col gap-1.5 text-xs">
                            <div className="font-semibold text-slate-900">
                              <span className="font-mono text-slate-500 mr-1.5">
                                {String(idx + 1).padStart(2, '0')}.
                              </span>
                              {item.topic}
                            </div>
                            {item.discussed && (
                              <div className="text-slate-600 leading-relaxed">
                                <span className="font-medium text-slate-700">Discussed: </span>
                                {item.discussed}
                              </div>
                            )}
                            {item.agreedOutcome && (
                              <div className="text-teal-900 leading-relaxed">
                                <span className="font-semibold">Agreed / Outcome: </span>
                                {item.agreedOutcome}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      <div className="text-[11px] font-mono text-slate-400">
                        Generated via{' '}
                        {activeChallenge.threadSummary.generatedBy === 'local-llm'
                          ? 'Local Private LLM'
                          : 'Thread Record'}{' '}
                        · {new Date(activeChallenge.threadSummary.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-center text-xs text-slate-500">
                      Click <span className="font-semibold text-slate-700">Thread Summary</span> to generate a complete item-by-item summary of everything discussed and agreed upon in this thread.
                    </div>
                  )}
                </div>
              </div>
            )}

            {view === 'daily' && (
              <div className="bg-white border border-slate-200 rounded-xl p-6 max-w-4xl flex flex-col gap-4">
                <div>
                  <h1 className="text-xl font-bold text-slate-900">Daily Focus Checklist</h1>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Pinned tasks across all your active threads, each with expandable how-to steps.
                  </p>
                </div>

                {allDailyTasks.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    No tasks pinned to Daily Focus yet. Create a thread and generate an execution blueprint, or star any task to pin it here.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl">
                    {allDailyTasks.map(({ challenge, task }) => {
                      const expanded = expandedTaskIds.includes(task.id);
                      return (
                        <div key={task.id} className="p-4 flex flex-col gap-2">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5">
                              <button
                                type="button"
                                onClick={() => handleToggleTaskComplete(challenge, task.id)}
                                className="mt-0.5 text-teal-700 cursor-pointer"
                              >
                                {task.completed ? (
                                  <CheckSquare className="w-4 h-4" />
                                ) : (
                                  <Square className="w-4 h-4 text-slate-400" />
                                )}
                              </button>
                              <div>
                                <div
                                  className={`text-sm font-semibold ${
                                    task.completed ? 'line-through text-slate-400' : 'text-slate-900'
                                  }`}
                                >
                                  {task.title}
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5">
                                  {challenge.title} · {task.estimatedTime}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleExpandTask(task.id)}
                              className="text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                            >
                              {expanded ? 'Hide steps' : 'How to do it'}
                            </button>
                          </div>

                          {expanded && (
                            <ol className="ml-6 list-decimal list-inside text-xs text-slate-700 space-y-1">
                              {task.howToSteps.map((s, idx) => (
                                <li key={idx}>{s}</li>
                              ))}
                            </ol>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {view === 'settings' && (() => {
              const formattedProfileText = [
                `FRESH BREATH — ENCRYPTED PROFILE RECORD (${username})`,
                `Last Updated: ${new Date(payload.profile.updatedAt).toLocaleString()}`,
                '------------------------------------------------------------',
                ...PROFILE_QUESTIONS.map((q) => {
                  const skipped = payload.profile.skippedIds.includes(q.id);
                  const val = formatAnswerValue(payload.profile.answers[q.id]);
                  const display = skipped ? '[Skipped]' : val || '[Not provided]';
                  return `Q${String(q.number).padStart(2, '0')}. ${q.prompt}\n    -> ${display}`;
                }),
                ...(payload.profile.customFacts.length > 0
                  ? [
                      '',
                      'CUSTOM FACTS',
                      ...payload.profile.customFacts.map(
                        (f) => `- ${f.label}: ${f.value} (${f.privacyPolicy})`,
                      ),
                    ]
                  : []),
              ].join('\n');

              return (
              <div className="flex flex-col gap-5 max-w-3xl">
                {/* Settings > Profile, View Profile (Text), Update & Delete Profile */}
                <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col gap-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h1 className="text-xl font-bold text-slate-900">
                        Profile & Encrypted Vault
                      </h1>
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        Account <span className="font-mono text-slate-700">{username}</span> ·{' '}
                        {Object.keys(payload.profile.answers).length} profile answers ·{' '}
                        {payload.profile.customFacts.length} custom facts ·{' '}
                        {payload.challenges.length} thread(s) stored in your encrypted vault.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowProfileUpdateModal(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      <UserCog className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Update Profile via Private LLM</span>
                    </button>
                  </div>

                  {/* Passphrase-Protected View Profile (Text Format) */}
                  <div className="pt-4 border-t border-slate-200 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">
                          View Stored Profile (Text Format)
                        </h2>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Live plain-text view of everything loaded into your Local Private LLM. Automatically updates when you run Profile Update. Passphrase protected.
                        </p>
                      </div>

                      {!profileViewUnlocked && !profileViewPromptOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setProfileViewPromptOpen(true);
                            setViewError(null);
                            setViewPassphrase('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-slate-100 hover:bg-slate-200/80 border border-slate-200 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>View Profile</span>
                        </button>
                      )}

                      {profileViewUnlocked && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(formattedProfileText);
                                setCopiedProfileText(true);
                                setTimeout(() => setCopiedProfileText(false), 1800);
                              } catch {
                                // Ignore clipboard block
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
                          >
                            {copiedProfileText ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Copy Text</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setProfileViewUnlocked(false);
                              setProfileViewPromptOpen(false);
                              setViewPassphrase('');
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                          >
                            <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Lock Profile View</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {profileViewPromptOpen && !profileViewUnlocked && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!viewPassphrase.trim()) {
                            setViewError('Enter your generated passphrase to view your profile.');
                            return;
                          }
                          setViewError(null);
                          setVerifyingView(true);
                          try {
                            await verifyPassphraseOnServer(token, viewPassphrase.trim());
                            setProfileViewUnlocked(true);
                            setProfileViewPromptOpen(false);
                            setViewPassphrase('');
                          } catch (err) {
                            setViewError(
                              err instanceof Error ? err.message : 'Invalid passphrase.',
                            );
                          } finally {
                            setVerifyingView(false);
                          }
                        }}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-4 flex flex-col gap-3"
                      >
                        <label
                          htmlFor="view-profile-passphrase"
                          className="text-xs font-semibold text-slate-800"
                        >
                          Enter your passphrase to view your loaded profile in text format
                        </label>
                        <input
                          id="view-profile-passphrase"
                          type="password"
                          required
                          value={viewPassphrase}
                          onChange={(e) => setViewPassphrase(e.target.value)}
                          placeholder="word-word-word-word-word-word"
                          className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-teal-700 focus:outline-none"
                        />

                        {viewError && (
                          <div className="text-xs font-medium text-red-700">{viewError}</div>
                        )}

                        <div className="flex items-center justify-end gap-2.5">
                          <button
                            type="button"
                            disabled={verifyingView}
                            onClick={() => {
                              setProfileViewPromptOpen(false);
                              setViewPassphrase('');
                              setViewError(null);
                            }}
                            className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={verifyingView || !viewPassphrase.trim()}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{verifyingView ? 'Verifying...' : 'Unlock Profile Text'}</span>
                          </button>
                        </div>
                      </form>
                    )}

                    {profileViewUnlocked && (
                      <pre className="rounded-lg bg-slate-900 text-slate-100 p-4 text-xs leading-relaxed font-mono overflow-x-auto max-h-[380px] whitespace-pre-wrap break-words">
                        {formattedProfileText}
                      </pre>
                    )}
                  </div>

                  {/* Passphrase-Protected Delete Profile & Vault */}
                  <div className="pt-4 border-t border-slate-200 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-red-900">
                          Delete Profile & Vault
                        </h2>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Permanently erase all captured profile answers, threads, bubbles, and your encrypted vault file. Requires your generated passphrase.
                        </p>
                      </div>
                      {!confirmDeleteOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteOpen(true);
                            setDeleteError(null);
                            setDeletePassphrase('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-800 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Delete Profile</span>
                        </button>
                      )}
                    </div>

                    {confirmDeleteOpen && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!deletePassphrase.trim()) {
                            setDeleteError('Enter one of your generated passphrases to confirm deletion.');
                            return;
                          }
                          setDeleteError(null);
                          setDeletingVault(true);
                          try {
                            await onDeleteVault(deletePassphrase.trim());
                          } catch (err) {
                            setDeleteError(
                              err instanceof Error ? err.message : 'Passphrase verification failed.',
                            );
                          } finally {
                            setDeletingVault(false);
                          }
                        }}
                        className="rounded-lg border border-red-200 bg-red-50/50 p-4 flex flex-col gap-3"
                      >
                        <label
                          htmlFor="delete-passphrase-confirm"
                          className="text-xs font-semibold text-red-950"
                        >
                          Enter your passphrase to permanently delete your profile and vault
                        </label>
                        <input
                          id="delete-passphrase-confirm"
                          type="password"
                          required
                          value={deletePassphrase}
                          onChange={(e) => setDeletePassphrase(e.target.value)}
                          placeholder="word-word-word-word-word-word"
                          className="w-full rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-mono text-slate-900 focus:border-red-600 focus:outline-none"
                        />

                        {deleteError && (
                          <div className="text-xs font-medium text-red-800">{deleteError}</div>
                        )}

                        <div className="flex items-center justify-end gap-2.5">
                          <button
                            type="button"
                            disabled={deletingVault}
                            onClick={() => {
                              setConfirmDeleteOpen(false);
                              setDeletePassphrase('');
                              setDeleteError(null);
                            }}
                            className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="submit"
                            disabled={deletingVault || !deletePassphrase.trim()}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {deletingVault ? 'Deleting Vault...' : 'Confirm Permanent Delete'}
                            </span>
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>

                {/* Private Local LLM & Outbound Endpoint Settings */}
                <form
                  onSubmit={handleSaveSettings}
                  className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col gap-5"
                >
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      Private Local LLM & Outbound Endpoint Settings
                    </h2>
                    <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                      Your Local Private LLM is always the first point of contact for bubbles, Profile Update parsing, and consolidation. Start Ollama locally with{' '}
                      <code className="font-mono bg-slate-100 px-1.5 py-0.5 rounded text-slate-800">
                        OLLAMA_ORIGINS=&quot;*&quot; ollama serve
                      </code>{' '}
                      so your browser can talk to it directly.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="llm-type" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Local Runtime Type
                      </label>
                      <select
                        id="llm-type"
                        value={llmDraft.providerType}
                        onChange={(e) =>
                          setLlmDraft({
                            ...llmDraft,
                            providerType: e.target.value as 'ollama' | 'openai-compatible',
                          })
                        }
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900"
                      >
                        <option value="ollama">Ollama (localhost:11434)</option>
                        <option value="openai-compatible">LM Studio / OpenAI-Compatible Local</option>
                      </select>
                    </div>

                    <div>
                      <label htmlFor="llm-url" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Local Endpoint URL
                      </label>
                      <input
                        id="llm-url"
                        type="text"
                        value={llmDraft.baseUrl}
                        onChange={(e) => setLlmDraft({ ...llmDraft, baseUrl: e.target.value })}
                        placeholder="http://localhost:11434"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono text-slate-900"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label htmlFor="llm-model" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Local Model Name
                      </label>
                      <input
                        id="llm-model"
                        type="text"
                        value={llmDraft.model}
                        onChange={(e) => setLlmDraft({ ...llmDraft, model: e.target.value })}
                        placeholder="llama3.2"
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={testingConn}
                      onClick={handleTestConnection}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${testingConn ? 'animate-spin' : ''}`} />
                      <span>{testingConn ? 'Testing...' : 'Test Local Connection'}</span>
                    </button>
                    {connectionStatus && (
                      <span
                        className={`text-xs font-medium ${
                          connectionStatus.ok ? 'text-teal-800' : 'text-red-700'
                        }`}
                      >
                        {connectionStatus.message}
                      </span>
                    )}
                  </div>

                  {connectionStatus?.models && connectionStatus.models.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {connectionStatus.models.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setLlmDraft({ ...llmDraft, model: m })}
                          className={`px-2.5 py-1 rounded-md border text-xs font-mono cursor-pointer ${
                            llmDraft.model === m
                              ? 'border-teal-700 bg-teal-50 text-teal-950'
                              : 'border-slate-200 bg-slate-50 text-slate-700'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="pt-4 border-t border-slate-200 flex flex-col gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Optional Secondary Outbound Provider (Fable)
                      </h3>
                      <p className="text-xs text-slate-500">
                        Gemini is already wired on the server for Superior Thought escalations. Configure Fable here if you also want to route scrubbed escalations to a second public OpenAI-compatible endpoint.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <input
                        type="text"
                        value={fableDraft.endpointUrl}
                        onChange={(e) => setFableDraft({ ...fableDraft, endpointUrl: e.target.value })}
                        placeholder="https://api.example.com/v1/chat/completions"
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                      />
                      <input
                        type="text"
                        value={fableDraft.model}
                        onChange={(e) => setFableDraft({ ...fableDraft, model: e.target.value })}
                        placeholder="Fable model ID"
                        className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingVault}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{savingVault ? 'Encrypting & Saving...' : 'Save Settings to Encrypted Vault'}</span>
                    </button>
                  </div>
                </form>
              </div>
              );
            })()}
          </section>
        </div>
      </main>

      {/* Corner "Profile Update" Modal */}
      {showProfileUpdateModal && (
        <ProfileUpdateModal
          profile={payload.profile}
          localLlmConfig={payload.localLlmConfig}
          saving={savingVault}
          onClose={() => setShowProfileUpdateModal(false)}
          onApplyUpgrade={handleApplyProfileUpgrade}
        />
      )}

      {/* Transparent Outbound Escalation Gate Modal */}
      {escalationGoalNote !== null && activeChallenge && (
        <EscalationGateModal
          token={token}
          challenge={activeChallenge}
          profile={payload.profile}
          localLlmConfig={payload.localLlmConfig}
          fableConfig={payload.fableConfig}
          initialGoalNote={escalationGoalNote}
          onClose={() => setEscalationGoalNote(null)}
          onConsolidate={handleConsolidateEscalation}
        />
      )}
    </div>
  );
};
