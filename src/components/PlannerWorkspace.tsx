import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  CalendarCheck,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  GitBranch,
  History,
  Lock,
  LogOut,
  Pause,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Square,
  Star,
  Trash2,
  UserCog,
  X,
  Zap,
} from 'lucide-react';
import type { PayloadUpdater } from '../App';
import { PROFILE_QUESTIONS, PROFILE_SECTIONS } from '../data/profileQuestions';
import {
  ActionTask,
  AdapterTestResult,
  ChallengeItem,
  ChallengeKind,
  EncryptedVaultPayload,
  EscalationRecord,
  LocalLlmConfig,
  OutboundProviderEndpointConfig,
  OutboundProviderId,
  OutboundProvidersConfig,
  PreparedEscalationDraft,
  SolutionPathOption,
} from '../types/planner';
import {
  AppOperatingMode,
  PendingInferencePrompt,
  ProfileDraftState,
} from '../types/profile';
import {
  clearPendingInferenceBlob,
  fetchPendingInferenceBlob,
  savePendingInferenceBlob,
  SensitiveUnlockError,
  testOutboundAdapter,
  verifyTotpOnServer,
} from '../utils/gatewayApi';
import {
  applyInferredFactsWithWeeklyVersion,
  buildPortableProfileBackup,
  EMPTY_INFERRED_PROFILE,
  ignoreInferredRecentWindow,
  removeSingleInferredFact,
  revertInferredToWeek,
} from '../utils/inferredProfile';
import {
  buildFallbackDailyFocusEventsFromThread,
  buildStructuredThreadSummary,
  buildTaskBlueprintForPath,
  consolidateSuperiorResponseLocally,
  generateDailyFocusEventsFromThread,
  generateNextReasoningBubble,
  generateThreadSummaryLocally,
  inferKnowledgeFromPendingPrompts,
  LocalLlmPausedError,
  prepareEscalationDraftLocally,
  ProfileRuntimeContext,
  proposeSolutionPaths,
  testLocalLlmConnection,
} from '../utils/localLlm';
import {
  formatProviderDisplayName,
  normalizeOutboundProviders,
  OUTBOUND_PROVIDER_CATALOG,
  OUTBOUND_PROVIDER_ORDER,
} from '../utils/outboundProviders';
import { formatAnswerValue } from '../utils/profileContext';
import { formatElapsedDuration, useElapsedSeconds } from '../utils/useElapsedTimer';
import {
  decryptPendingQueueWithMasterKey,
  encryptPendingQueueWithMasterKey,
  WrappedPendingQueueBlob,
  WrappedVaultBlob,
} from '../utils/vaultCrypto';
import { EscalationGateModal } from './EscalationGateModal';
import { GoogleSignInButton } from './GoogleSignInButton';
import { GoogleTasksSyncModal } from './GoogleTasksSyncModal';
import { ProfileUpdateModal } from './ProfileUpdateModal';
import {
  formatVaultOwnerName,
  ProfileAvatar,
} from './ProfileAvatar';
import {
  AuthenticatorEnrollmentPanel,
  SensitiveModeUnlockModal,
} from './SensitiveModeUnlockModal';
import { SetupGuideContent } from './SetupGuide';
import {
  clearCachedGoogleAccessToken,
  getDefaultGoogleOAuthClientId,
  GoogleUnauthorizedDomainError,
  GoogleUserSummary,
  initGoogleWorkspaceAuth,
  normalizeGoogleClientId,
  signInWithGoogleDirectGis,
  signInWithGoogleWorkspace,
  signOutGoogleWorkspace,
} from '../utils/googleWorkspaceAuth';
import {
  buildGoogleTasksSyncPlan,
  buildImportedGoogleActionTask,
  createGoogleTask,
  fetchGoogleTaskLists,
  fetchGoogleTasksInList,
  GoogleTaskListItem,
  GoogleTasksAuthError,
  GoogleTasksSyncPlan,
  InboundGoogleTaskAddition,
  OutboundGoogleTaskChange,
  updateGoogleTask,
} from '../utils/googleTasksApi';

interface PlannerWorkspaceProps {
  token: string;
  username: string;
  masterKey: CryptoKey;
  totpEnabled: boolean;
  payload: EncryptedVaultPayload;
  vaultBlob: WrappedVaultBlob;
  savingVault: boolean;
  onTotpEnrolled: () => void;
  onUpdatePayload: (next: PayloadUpdater) => Promise<void>;
  onLockVault: () => void;
  onDeleteVault: (code: string) => Promise<void>;
}

type WorkspaceView = 'challenges' | 'daily' | 'escalations' | 'settings' | 'guide';

export const PlannerWorkspace: React.FC<PlannerWorkspaceProps> = ({
  token,
  username,
  masterKey,
  totpEnabled,
  payload,
  vaultBlob,
  savingVault,
  onTotpEnrolled,
  onUpdatePayload,
  onLockVault,
  onDeleteVault,
}) => {
  const [view, setView] = useState<WorkspaceView>('challenges');
  const ownerName = formatVaultOwnerName(username);
  // Session operating mode always starts cleanly in Normal Mode (Copy 1 only)
  const [operatingMode, setOperatingMode] = useState<AppOperatingMode>('normal');
  const [showSensitiveUnlockModal, setShowSensitiveUnlockModal] = useState(false);

  // Manual Inference Pipeline: RAM cache + AES-256-GCM pre-encrypted offload buffer
  const [pendingQueue, setPendingQueue] = useState<PendingInferencePrompt[]>([]);
  const pendingQueueRef = useRef<PendingInferencePrompt[]>([]);
  const preEncryptedPendingRef = useRef<WrappedPendingQueueBlob | null>(null);
  const [inferringProfile, setInferringProfile] = useState(false);
  const [inferenceNotice, setInferenceNotice] = useState<string | null>(null);

  // Pre-existing/stored threads start locked behind Authenticator OTP so nobody can see old discussions without unlocking
  const [lockedThreadIds, setLockedThreadIds] = useState<string[]>(() =>
    payload.challenges.map((c) => c.id),
  );
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(null);
  const [creatingNew, setCreatingNew] = useState(payload.challenges.length === 0);

  // Authenticator OTP prompt state for unlocking an old encrypted thread
  const [threadUnlockCode, setThreadUnlockCode] = useState('');
  const [threadNeedsTotpSetup, setThreadNeedsTotpSetup] = useState(!totpEnabled);
  const [unlockingThread, setUnlockingThread] = useState(false);
  const [threadUnlockError, setThreadUnlockError] = useState<string | null>(null);
  const [confirmDeleteThreadId, setConfirmDeleteThreadId] = useState<string | null>(null);
  const [deletingThreadId, setDeletingThreadId] = useState<string | null>(null);

  // New Thread intake form
  const [newTitle, setNewTitle] = useState('');
  const [newContext, setNewContext] = useState('');
  const [newKind, setNewKind] = useState<ChallengeKind>('project');

  // Active bubble inputs & path drill-down
  const [bubbleAnswer, setBubbleAnswer] = useState('');
  const [chosenWorkaround, setChosenWorkaround] = useState('');
  const [selectedEscalationItems, setSelectedEscalationItems] = useState<string[]>([]);
  const [pathExtraInput, setPathExtraInput] = useState('');
  const [pausedNotice, setPausedNotice] = useState<string | null>(null);
  const localLlmAbortRef = useRef<AbortController | null>(null);

  // Task expansion & inline editing
  const [expandedTaskIds, setExpandedTaskIds] = useState<string[]>([]);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState('');
  const [editTaskStepsText, setEditTaskStepsText] = useState('');
  const [customTaskTitle, setCustomTaskTitle] = useState('');
  const [customTaskHowTo, setCustomTaskHowTo] = useState('');

  // Thread summary & Daily Focus events state
  const [summarizingThread, setSummarizingThread] = useState(false);
  const [summaryNotice, setSummaryNotice] = useState<string | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [generatingEvents, setGeneratingEvents] = useState(false);
  const [eventsNotice, setEventsNotice] = useState<string | null>(null);
  const [copiedEventId, setCopiedEventId] = useState<string | null>(null);
  const [backgroundReadyTitle, setBackgroundReadyTitle] = useState<string | null>(null);

  // Modals, Resolved Context Locker, Last Handoff Inspector & OTP-Locked Escalations Audit
  const [showProfileUpdateModal, setShowProfileUpdateModal] = useState(false);
  const [resolvedLockerOpen, setResolvedLockerOpen] = useState(false);
  const [lastHandoffModalRecord, setLastHandoffModalRecord] = useState<EscalationRecord | null>(null);
  const [escalationsAuditUnlocked, setEscalationsAuditUnlocked] = useState(false);
  const [escalationsTotpCode, setEscalationsTotpCode] = useState('');
  const [escalationsNeedsTotpSetup, setEscalationsNeedsTotpSetup] = useState(!totpEnabled);
  const [verifyingEscalations, setVerifyingEscalations] = useState(false);
  const [escalationsUnlockError, setEscalationsUnlockError] = useState<string | null>(null);
  const [expandedAuditIds, setExpandedAuditIds] = useState<string[]>([]);
  const [escalationModalState, setEscalationModalState] = useState<{
    goalNote: string;
    preparedDraft?: PreparedEscalationDraft | null;
    suggestedProvider?: OutboundProviderId;
    suggestedReason?: string;
  } | null>(null);
  const [preparedDrafts, setPreparedDrafts] = useState<Record<string, PreparedEscalationDraft>>({});
  const [preparingDraftKey, setPreparingDraftKey] = useState<string | null>(null);
  const draftPrepSeqRef = useRef(0);

  // Local LLM & Secondary Outbound Providers Settings + diagnostics
  const normalizedOutbound = normalizeOutboundProviders(payload);
  const [llmDraft, setLlmDraft] = useState<LocalLlmConfig>(payload.localLlmConfig);
  const [outboundDraft, setOutboundDraft] = useState<OutboundProvidersConfig>(normalizedOutbound);
  const [sessionProviderKeys, setSessionProviderKeys] = useState<
    Partial<Record<OutboundProviderId, string>>
  >({});
  const [adapterTestResults, setAdapterTestResults] = useState<
    Partial<Record<OutboundProviderId, AdapterTestResult>>
  >({});
  const [testingAdapterId, setTestingAdapterId] = useState<OutboundProviderId | null>(null);
  const [settingsSavedNotice, setSettingsSavedNotice] = useState<string | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<{
    ok: boolean;
    models: string[];
    message: string;
  } | null>(null);
  const [testingConn, setTestingConn] = useState(false);

  // Settings > Authenticator one-liner toggle, Standard & Inferred Profiles (OTP-protected)
  const [showAuthenticatorSetupInSettings, setShowAuthenticatorSetupInSettings] = useState(false);
  const [profileViewPromptOpen, setProfileViewPromptOpen] = useState(false);
  const [profileViewUnlocked, setProfileViewUnlocked] = useState(false);
  const [profileViewTab, setProfileViewTab] = useState<'copy1' | 'copy2'>('copy1');
  const [exportIncludeCopy2, setExportIncludeCopy2] = useState(true);
  const [pendingCopy2Action, setPendingCopy2Action] = useState<string | null>(null);
  const [copy2Notice, setCopy2Notice] = useState<string | null>(null);
  const [viewTotpCode, setViewTotpCode] = useState('');
  const [viewNeedsTotpSetup, setViewNeedsTotpSetup] = useState(!totpEnabled);
  const [verifyingView, setVerifyingView] = useState(false);
  const [viewError, setViewError] = useState<string | null>(null);
  const [copiedProfileText, setCopiedProfileText] = useState(false);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleteTotpCode, setDeleteTotpCode] = useState('');
  const [deleteNeedsTotpSetup, setDeleteNeedsTotpSetup] = useState(!totpEnabled);
  const [deletingVault, setDeletingVault] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [thinking, setThinking] = useState(false);
  const anyThinking = thinking || summarizingThread || generatingEvents;
  const thinkingSeconds = useElapsedSeconds(anyThinking);
  const formattedThinkingTime = formatElapsedDuration(thinkingSeconds);
  const thinkingLabel = `Private LLM thinking... (${formattedThinkingTime})`;
  const [error, setError] = useState<string | null>(null);

  // Google Sync (Firebase GoogleAuthProvider in-memory token + GIS fallback + Google Tasks API)
  const [googleUser, setGoogleUser] = useState<GoogleUserSummary | null>(null);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(null);
  const [googleAuthChecking, setGoogleAuthChecking] = useState(true);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [googleAuthError, setGoogleAuthError] = useState<string | null>(null);
  const [googleDomainIssue, setGoogleDomainIssue] =
    useState<GoogleUnauthorizedDomainError | null>(null);
  const [copiedDomainName, setCopiedDomainName] = useState(false);
  const [googleTaskLists, setGoogleTaskLists] = useState<GoogleTaskListItem[]>([]);
  const [loadingGoogleLists, setLoadingGoogleLists] = useState(false);
  const [googleSyncPlan, setGoogleSyncPlan] = useState<GoogleTasksSyncPlan | null>(null);
  const [preparingGoogleSync, setPreparingGoogleSync] = useState(false);
  const [executingGoogleSync, setExecutingGoogleSync] = useState(false);
  const [googleSyncNotice, setGoogleSyncNotice] = useState<string | null>(null);
  const [googleSyncError, setGoogleSyncError] = useState<string | null>(null);
  const [quickDailyTodoTitle, setQuickDailyTodoTitle] = useState('');
  const [customGoogleClientIdDraft, setCustomGoogleClientIdDraft] = useState(
    payload.googleSyncConfig?.customOAuthClientId ?? '',
  );
  const [showSelfHostedGoogleSetup, setShowSelfHostedGoogleSetup] = useState(true);

  useEffect(() => {
    setCustomGoogleClientIdDraft(payload.googleSyncConfig?.customOAuthClientId ?? '');
  }, [payload.googleSyncConfig?.customOAuthClientId]);

  const savedCustomGoogleClientId = normalizeGoogleClientId(
    payload.googleSyncConfig?.customOAuthClientId,
  );
  const draftCustomGoogleClientId = normalizeGoogleClientId(customGoogleClientIdDraft);
  const effectiveCustomGoogleClientId =
    draftCustomGoogleClientId || savedCustomGoogleClientId;
  const defaultGoogleClientId = getDefaultGoogleOAuthClientId();
  const currentBrowserOrigin =
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost';

  const currentInferredProfile = payload.inferredProfile ?? EMPTY_INFERRED_PROFILE();
  const currentWeeklyVersions = payload.inferredWeeklyVersions ?? [];
  const profileRuntimeContext: ProfileRuntimeContext = {
    mode: operatingMode,
    inferredProfile: operatingMode === 'sensitive' ? currentInferredProfile : undefined,
  };

  const loadGoogleTaskListsWithToken = async (accessToken: string) => {
    setLoadingGoogleLists(true);
    setGoogleAuthError(null);
    try {
      const lists = await fetchGoogleTaskLists(accessToken);
      setGoogleTaskLists(lists);
      if (lists.length > 0 && !payload.googleSyncConfig?.taskListId) {
        const defaultList = lists[0];
        await onUpdatePayload((prev) => ({
          ...prev,
          googleSyncConfig: {
            enabled: prev.googleSyncConfig?.enabled ?? true,
            ...prev.googleSyncConfig,
            taskListId: defaultList.id,
            taskListTitle: defaultList.title,
          },
          updatedAt: new Date().toISOString(),
        }));
      }
    } catch (err) {
      if (err instanceof GoogleTasksAuthError) {
        clearCachedGoogleAccessToken();
        setGoogleAccessToken(null);
        setGoogleAuthError('Google authorization expired. Sign in with Google again to load your task lists.');
      } else {
        setGoogleAuthError(err instanceof Error ? err.message : 'Failed to load Google Task lists.');
      }
    } finally {
      setLoadingGoogleLists(false);
    }
  };

  useEffect(() => {
    const unsubscribe = initGoogleWorkspaceAuth(
      (signedInUser, accessToken) => {
        setGoogleUser(signedInUser);
        setGoogleAccessToken(accessToken);
        setGoogleAuthChecking(false);
      },
      (rememberedUser) => {
        setGoogleUser(rememberedUser);
        setGoogleAccessToken(null);
        setGoogleAuthChecking(false);
      },
    );
    return unsubscribe;
  }, []);

  const finalizeGoogleConnectedSession = async (
    userSummary: GoogleUserSummary,
    accessToken: string,
  ) => {
    setGoogleUser(userSummary);
    setGoogleAccessToken(accessToken);
    setGoogleDomainIssue(null);
    setGoogleAuthError(null);
    await onUpdatePayload((prev) => ({
      ...prev,
      googleSyncConfig: {
        ...prev.googleSyncConfig,
        enabled: true,
        connectedEmail: userSummary.email ?? prev.googleSyncConfig?.connectedEmail,
      },
      updatedAt: new Date().toISOString(),
    }));
    await loadGoogleTaskListsWithToken(accessToken);
    setGoogleSyncNotice(
      `Connected Google account${userSummary.email ? ` (${userSummary.email})` : ''}.`,
    );
  };

  const persistDraftCustomClientIfChanged = async (cleanedCustomId: string) => {
    if (!cleanedCustomId || cleanedCustomId === savedCustomGoogleClientId) {
      return;
    }
    setCustomGoogleClientIdDraft(cleanedCustomId);
    await onUpdatePayload((prev) => ({
      ...prev,
      googleSyncConfig: {
        enabled: prev.googleSyncConfig?.enabled ?? true,
        ...prev.googleSyncConfig,
        customOAuthClientId: cleanedCustomId,
      },
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleConnectGoogleAccount = async () => {
    const clientToUse = effectiveCustomGoogleClientId;
    if (clientToUse && !clientToUse.endsWith('.apps.googleusercontent.com')) {
      setGoogleAuthError(
        'Invalid Google OAuth Client ID. Paste the Web Client ID ending in ".apps.googleusercontent.com" from Google Auth Platform → Clients.',
      );
      return;
    }
    setGoogleSigningIn(true);
    setGoogleAuthError(null);
    setGoogleDomainIssue(null);
    setGoogleSyncError(null);
    setGoogleSyncNotice(null);
    try {
      const session = await signInWithGoogleWorkspace(clientToUse || undefined);
      await persistDraftCustomClientIfChanged(clientToUse);
      await finalizeGoogleConnectedSession(session.user, session.accessToken);
    } catch (err) {
      if (err instanceof GoogleUnauthorizedDomainError) {
        setGoogleDomainIssue(err);
        setGoogleAuthError(err.message);
      } else {
        setGoogleAuthError(
          err instanceof Error
            ? err.message
            : 'Google sign-in was cancelled or blocked. Please allow pop-ups and try again.',
        );
      }
    } finally {
      setGoogleSigningIn(false);
    }
  };

  const handleConnectGoogleDirectFallback = async () => {
    const clientToUse = effectiveCustomGoogleClientId;
    if (clientToUse && !clientToUse.endsWith('.apps.googleusercontent.com')) {
      setGoogleAuthError(
        'Invalid Google OAuth Client ID. Paste the Web Client ID ending in ".apps.googleusercontent.com" from Google Auth Platform → Clients.',
      );
      return;
    }
    setGoogleSigningIn(true);
    setGoogleAuthError(null);
    setGoogleSyncError(null);
    setGoogleSyncNotice(null);
    try {
      const session = await signInWithGoogleDirectGis(clientToUse || undefined);
      await persistDraftCustomClientIfChanged(clientToUse);
      await finalizeGoogleConnectedSession(session.user, session.accessToken);
    } catch (err) {
      setGoogleAuthError(
        err instanceof Error
          ? err.message
          : 'Direct Google Sign-In failed. Add this domain to Firebase Authorized Domains and Google Cloud OAuth origins.',
      );
    } finally {
      setGoogleSigningIn(false);
    }
  };

  const handleSaveCustomGoogleClientId = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = normalizeGoogleClientId(customGoogleClientIdDraft);
    if (cleaned && !cleaned.endsWith('.apps.googleusercontent.com')) {
      setGoogleAuthError(
        'Invalid Google OAuth Client ID. Paste the Web Client ID ending in ".apps.googleusercontent.com" (not a Project ID or secret).',
      );
      return;
    }
    setCustomGoogleClientIdDraft(cleaned);
    setGoogleAuthError(null);
    setGoogleDomainIssue(null);
    await onUpdatePayload((prev) => ({
      ...prev,
      googleSyncConfig: {
        enabled: prev.googleSyncConfig?.enabled ?? true,
        ...prev.googleSyncConfig,
        customOAuthClientId: cleaned || undefined,
      },
      updatedAt: new Date().toISOString(),
    }));
    setGoogleSyncNotice(
      cleaned
        ? `Saved your custom Google OAuth Client ID (${cleaned.slice(0, 18)}…). Click Sign in with Google to connect.`
        : 'Cleared custom Google OAuth Client ID (reverted to default project config).',
    );
  };

  const handleDisconnectGoogleAccount = async () => {
    setGoogleAuthError(null);
    setGoogleDomainIssue(null);
    setGoogleSyncNotice(null);
    setGoogleSyncError(null);
    await signOutGoogleWorkspace();
    setGoogleUser(null);
    setGoogleAccessToken(null);
    setGoogleTaskLists([]);
    await onUpdatePayload((prev) => ({
      ...prev,
      googleSyncConfig: {
        ...prev.googleSyncConfig,
        enabled: false,
        connectedEmail: undefined,
      },
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleToggleGoogleSyncEnabled = async (nextEnabled: boolean) => {
    await onUpdatePayload((prev) => ({
      ...prev,
      googleSyncConfig: {
        ...prev.googleSyncConfig,
        enabled: nextEnabled,
      },
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleSelectGoogleTaskList = async (listId: string) => {
    const selected = googleTaskLists.find((l) => l.id === listId);
    await onUpdatePayload((prev) => ({
      ...prev,
      googleSyncConfig: {
        enabled: prev.googleSyncConfig?.enabled ?? true,
        ...prev.googleSyncConfig,
        taskListId: listId,
        taskListTitle: selected?.title ?? listId,
      },
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleAddQuickDailyTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickDailyTodoTitle.trim();
    if (!title) return;
    const now = new Date().toISOString();
    const newTask: ActionTask = {
      id: `task-${Date.now()}`,
      title,
      phase: 'Daily Focus',
      priority: 'medium',
      estimatedTime: '30 mins',
      howToSteps: ['Added directly from Daily Focus.'],
      workaroundNote: '',
      completed: false,
      dailyFocus: true,
      source: 'custom',
    };

    const existingInbox = payload.challenges.find((c) => c.id === 'daily-focus-custom');
    if (existingInbox) {
      await replaceChallenge({
        ...existingInbox,
        tasks: [...existingInbox.tasks, newTask],
        updatedAt: now,
      });
    } else {
      await replaceChallenge({
        id: 'daily-focus-custom',
        title: 'Daily Focus To-Dos',
        initialContext: 'Direct Daily Focus tasks created inside Fresh Breath.',
        kind: 'daily',
        stage: 'blueprint',
        bubbles: [],
        escalationHistory: [],
        proposedPaths: [],
        tasks: [newTask],
        createdAt: now,
        updatedAt: now,
      });
    }
    setLockedThreadIds((prev) => prev.filter((id) => id !== 'daily-focus-custom'));
    setQuickDailyTodoTitle('');
  };

  const handlePrepareGoogleTasksSync = async () => {
    if (!googleAccessToken) {
      setGoogleSyncError('Sign in with Google first to sync with Google Tasks.');
      return;
    }
    setPreparingGoogleSync(true);
    setGoogleSyncError(null);
    setGoogleSyncNotice(null);
    try {
      let activeListId = payload.googleSyncConfig?.taskListId;
      let activeListTitle = payload.googleSyncConfig?.taskListTitle;
      if (!activeListId) {
        const lists = googleTaskLists.length > 0 ? googleTaskLists : await fetchGoogleTaskLists(googleAccessToken);
        if (lists.length > 0) {
          setGoogleTaskLists(lists);
          activeListId = lists[0].id;
          activeListTitle = lists[0].title;
        } else {
          activeListId = '@default';
          activeListTitle = 'My Tasks';
        }
      }
      const remoteTasks = await fetchGoogleTasksInList(googleAccessToken, activeListId);
      const plan = buildGoogleTasksSyncPlan({
        challenges: payload.challenges,
        lockedThreadIds,
        remoteTasks,
        taskListId: activeListId,
        taskListTitle: activeListTitle || 'My Tasks',
      });
      if (plan.outboundChanges.length === 0 && plan.inboundAdditions.length === 0) {
        setGoogleSyncNotice(
          `Already in sync with "${plan.taskListTitle}" (${plan.remoteCount} task(s) checked).`,
        );
        return;
      }
      setGoogleSyncPlan(plan);
    } catch (err) {
      if (err instanceof GoogleTasksAuthError) {
        clearCachedGoogleAccessToken();
        setGoogleAccessToken(null);
        setGoogleSyncError('Google session expired. Click Sign in with Google again to authorize sync.');
      } else {
        setGoogleSyncError(err instanceof Error ? err.message : 'Failed to fetch tasks from Google Tasks.');
      }
    } finally {
      setPreparingGoogleSync(false);
    }
  };

  const handleConfirmGoogleTasksSync = async (finalPlan: {
    outbound: OutboundGoogleTaskChange[];
    inbound: InboundGoogleTaskAddition[];
  }) => {
    if (!googleAccessToken || !googleSyncPlan) return;
    setExecutingGoogleSync(true);
    setGoogleSyncError(null);
    const listId = googleSyncPlan.taskListId;
    const syncedAt = new Date().toISOString();

    try {
      const selectedOutbound = finalPlan.outbound.filter(
        (item) => item.includeItem && item.outboundTitle.trim().length > 0,
      );
      const selectedInbound = finalPlan.inbound.filter((item) => item.includeItem);

      const createdOrUpdatedLinks = new Map<string, string>();
      for (const outItem of selectedOutbound) {
        if (outItem.operation === 'create') {
          const created = await createGoogleTask(googleAccessToken, listId, {
            title: outItem.outboundTitle.trim(),
            status: outItem.completed ? 'completed' : 'needsAction',
          });
          createdOrUpdatedLinks.set(outItem.taskId, created.id);
        } else if (outItem.googleTaskId) {
          const updated = await updateGoogleTask(
            googleAccessToken,
            listId,
            outItem.googleTaskId,
            {
              title: outItem.outboundTitle.trim(),
              status: outItem.completed ? 'completed' : 'needsAction',
              completed: outItem.completed ? syncedAt : null,
            },
          );
          createdOrUpdatedLinks.set(outItem.taskId, updated.id);
        }
      }

      const importedTasks = selectedInbound.map((inItem) =>
        buildImportedGoogleActionTask(inItem, listId),
      );

      await onUpdatePayload((prev) => {
        const nextChallenges = prev.challenges.map((ch) => ({
          ...ch,
          tasks: ch.tasks.map((task) => {
            const linkedGoogleId = createdOrUpdatedLinks.get(task.id);
            if (!linkedGoogleId) return task;
            return {
              ...task,
              googleTaskId: linkedGoogleId,
              googleTaskListId: listId,
              googleSyncedAt: syncedAt,
            };
          }),
        }));

        if (importedTasks.length > 0) {
          const inboxIdx = nextChallenges.findIndex((c) => c.id === 'google-tasks-inbox');
          if (inboxIdx >= 0) {
            const existing = nextChallenges[inboxIdx];
            const existingGoogleIds = new Set(
              existing.tasks.map((t) => t.googleTaskId).filter(Boolean),
            );
            const dedupedNew = importedTasks.filter(
              (t) => !t.googleTaskId || !existingGoogleIds.has(t.googleTaskId),
            );
            nextChallenges[inboxIdx] = {
              ...existing,
              tasks: [...existing.tasks, ...dedupedNew],
              updatedAt: syncedAt,
            };
          } else {
            nextChallenges.unshift({
              id: 'google-tasks-inbox',
              title: 'Google Tasks Inbox',
              initialContext: `Imported from Google Tasks list "${googleSyncPlan.taskListTitle}" into your encrypted vault.`,
              kind: 'daily',
              stage: 'blueprint',
              bubbles: [],
              escalationHistory: [],
              proposedPaths: [],
              tasks: importedTasks,
              createdAt: syncedAt,
              updatedAt: syncedAt,
            });
          }
        }

        return {
          ...prev,
          challenges: nextChallenges,
          googleSyncConfig: {
            enabled: prev.googleSyncConfig?.enabled ?? true,
            taskListId: listId,
            taskListTitle: googleSyncPlan.taskListTitle,
            lastSyncedAt: syncedAt,
            connectedEmail: googleUser?.email ?? prev.googleSyncConfig?.connectedEmail,
          },
          updatedAt: syncedAt,
        };
      });

      if (importedTasks.length > 0) {
        setLockedThreadIds((prev) => prev.filter((id) => id !== 'google-tasks-inbox'));
      }

      setGoogleSyncPlan(null);
      setGoogleSyncNotice(
        `Synced ${selectedOutbound.length} item(s) to Google Tasks and imported ${importedTasks.length} item(s) into Daily Focus.`,
      );
    } catch (err) {
      if (err instanceof GoogleTasksAuthError) {
        clearCachedGoogleAccessToken();
        setGoogleAccessToken(null);
        setGoogleSyncPlan(null);
        setGoogleSyncError('Google session expired mid-sync. Click Sign in with Google again.');
      } else {
        setGoogleSyncError(err instanceof Error ? err.message : 'Google Tasks sync failed.');
      }
    } finally {
      setExecutingGoogleSync(false);
    }
  };

  // Load any previously offloaded encrypted pending inference prompts on login (NO auto-inference!)
  useEffect(() => {
    let active = true;
    fetchPendingInferenceBlob(token)
      .then(async (blob) => {
        if (!active || !blob) return;
        const decrypted = await decryptPendingQueueWithMasterKey<PendingInferencePrompt>(
          masterKey,
          blob,
        );
        if (!active) return;
        pendingQueueRef.current = decrypted;
        preEncryptedPendingRef.current = decrypted.length > 0 ? blob : null;
        setPendingQueue(decrypted);
      })
      .catch(() => {
        // Ignore corrupt/unreadable pending file on mount
      });

    const flushEncryptedOnHideOrExit = () => {
      if (pendingQueueRef.current.length > 0 && preEncryptedPendingRef.current) {
        void savePendingInferenceBlob(token, preEncryptedPendingRef.current, true);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushEncryptedOnHideOrExit();
      }
    };

    window.addEventListener('pagehide', flushEncryptedOnHideOrExit);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener('pagehide', flushEncryptedOnHideOrExit);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [masterKey, token]);

  const enqueuePendingPrompt = async (
    entry: Omit<PendingInferencePrompt, 'id' | 'createdAt'>,
    options: { persistEncryptedNow?: boolean } = {},
  ) => {
    const item: PendingInferencePrompt = {
      ...entry,
      id: `pq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
    };
    const nextQueue = [...pendingQueueRef.current, item];
    pendingQueueRef.current = nextQueue;
    setPendingQueue(nextQueue);
    const encryptedBlob = await encryptPendingQueueWithMasterKey(masterKey, nextQueue);
    preEncryptedPendingRef.current = encryptedBlob;
    if (options.persistEncryptedNow) {
      await savePendingInferenceBlob(token, encryptedBlob);
    }
  };

  const navigateToView = (nextView: WorkspaceView) => {
    setView((prevView) => {
      if (prevView !== nextView) {
        // One-time visit access token: navigating away immediately re-locks Escalations Audit
        setEscalationsAuditUnlocked(false);
        setEscalationsTotpCode('');
        setEscalationsUnlockError(null);
        setExpandedAuditIds([]);
        setProfileViewUnlocked(false);
        setProfileViewPromptOpen(false);
        setShowAuthenticatorSetupInSettings(false);
        setConfirmDeleteOpen(false);
      }
      return nextView;
    });
    if (nextView === 'challenges') {
      setBackgroundReadyTitle(null);
    }
  };

  const handleLockWithFlush = async () => {
    if (pendingQueueRef.current.length > 0 && preEncryptedPendingRef.current) {
      try {
        await savePendingInferenceBlob(token, preEncryptedPendingRef.current);
      } catch {
        // Still proceed to lock vault cleanly
      }
    }
    if (localLlmAbortRef.current) {
      localLlmAbortRef.current.abort();
      localLlmAbortRef.current = null;
    }
    setThinking(false);
    setSummarizingThread(false);
    setGeneratingEvents(false);
    setPathExtraInput('');
    setPausedNotice(null);
    setOperatingMode('normal');
    setEscalationsAuditUnlocked(false);
    setEscalationsTotpCode('');
    setEscalationsUnlockError(null);
    setExpandedAuditIds([]);
    setLastHandoffModalRecord(null);
    clearCachedGoogleAccessToken();
    setGoogleAccessToken(null);
    setGoogleSyncPlan(null);
    onLockVault();
  };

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
        setEscalationModalState(null);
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

  const startLocalLlmAbortable = (): AbortController => {
    if (localLlmAbortRef.current) {
      localLlmAbortRef.current.abort();
    }
    const controller = new AbortController();
    localLlmAbortRef.current = controller;
    setPausedNotice(null);
    return controller;
  };

  const handlePauseLocalLlm = () => {
    if (localLlmAbortRef.current) {
      localLlmAbortRef.current.abort();
      localLlmAbortRef.current = null;
    }
    setThinking(false);
    setSummarizingThread(false);
    setGeneratingEvents(false);
    setPausedNotice(
      'Private LLM thinking paused. Your draft input is preserved—add or edit details and restart whenever ready.',
    );
  };

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContext.trim()) return;
    setError(null);
    const controller = startLocalLlmAbortable();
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
        profileRuntimeContext,
        { signal: controller.signal },
      );
      const saved: ChallengeItem = {
        ...draftChallenge,
        bubbles: [firstBubble],
      };
      await replaceChallenge(saved);
      await enqueuePendingPrompt({
        source: 'thread_goal',
        threadId: saved.id,
        threadTitle: saved.title,
        promptText: `Goal: ${saved.title}\nContext: ${saved.initialContext}`,
      });
      setActiveChallengeId(saved.id);
      setCreatingNew(false);
      setResolvedLockerOpen(false);
      setLastHandoffModalRecord(null);
      setNewTitle('');
      setNewContext('');
      setBubbleAnswer('');
      setChosenWorkaround('');
      setPathExtraInput('');
      setBackgroundReadyTitle(saved.title);
    } catch (err) {
      if (err instanceof LocalLlmPausedError) {
        // Keep form inputs untouched so user can edit and restart
        return;
      }
      // Still save the thread locally so user can open Settings or Escalate
      await replaceChallenge(draftChallenge);
      setActiveChallengeId(draftChallenge.id);
      setCreatingNew(false);
      setError(err instanceof Error ? err.message : 'Local Private LLM is unreachable.');
    } finally {
      if (localLlmAbortRef.current === controller) {
        localLlmAbortRef.current = null;
      }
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
    const controller = startLocalLlmAbortable();
    setThinking(true);
    const resolveStartedAt = Date.now();
    const answerTextSnapshot = bubbleAnswer.trim() || chosenWorkaround.trim();
    const workaroundSnapshot = chosenWorkaround.trim() || undefined;

    const makeResolvedBubbles = (durationSec?: number) =>
      activeChallenge.bubbles.map((b) =>
        b.id === activeBubble.id
          ? {
              ...b,
              answer: answerTextSnapshot,
              chosenWorkaround: workaroundSnapshot,
              resolvedDurationSeconds: durationSec ?? b.thinkingDurationSeconds,
              resolved: true,
            }
          : b,
      );

    const interimChallenge: ChallengeItem = {
      ...activeChallenge,
      bubbles: makeResolvedBubbles(),
      updatedAt: new Date().toISOString(),
    };

    try {
      const nextBubble = await generateNextReasoningBubble(
        payload.localLlmConfig,
        payload.profile,
        interimChallenge,
        profileRuntimeContext,
        { signal: controller.signal },
      );
      const totalResolveSeconds = Math.max(
        1,
        Math.round((Date.now() - resolveStartedAt) / 1000),
      );
      const finalResolvedBubbles = makeResolvedBubbles(totalResolveSeconds);
      await replaceChallenge({
        ...interimChallenge,
        bubbles: [...finalResolvedBubbles, nextBubble],
        updatedAt: new Date().toISOString(),
      });
      setBubbleAnswer('');
      setChosenWorkaround('');
      await enqueuePendingPrompt({
        source: 'bubble_answer',
        threadId: interimChallenge.id,
        threadTitle: interimChallenge.title,
        promptText: `Question: ${activeBubble.question}\nUser Answer: ${answerTextSnapshot}${
          workaroundSnapshot ? `\nChosen Workaround: ${workaroundSnapshot}` : ''
        }`,
      });
      setBackgroundReadyTitle(interimChallenge.title);
    } catch (err) {
      if (err instanceof LocalLlmPausedError) {
        // Keep active bubble open and preserve user's typed answer so they can add to it and restart
        return;
      }
      setError(err instanceof Error ? err.message : 'Local Private LLM could not generate next bubble.');
    } finally {
      if (localLlmAbortRef.current === controller) {
        localLlmAbortRef.current = null;
      }
      setThinking(false);
    }
  };

  const handleTriggerFirstBubble = async () => {
    if (!activeChallenge) return;
    setError(null);
    const controller = startLocalLlmAbortable();
    setThinking(true);
    try {
      const bubble = await generateNextReasoningBubble(
        payload.localLlmConfig,
        payload.profile,
        activeChallenge,
        profileRuntimeContext,
        { signal: controller.signal },
      );
      await replaceChallenge({
        ...activeChallenge,
        bubbles: [...activeChallenge.bubbles, bubble],
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      if (err instanceof LocalLlmPausedError) return;
      setError(err instanceof Error ? err.message : 'Local Private LLM is unreachable.');
    } finally {
      if (localLlmAbortRef.current === controller) {
        localLlmAbortRef.current = null;
      }
      setThinking(false);
    }
  };

  const handleProposePaths = async () => {
    if (!activeChallenge) return;
    setError(null);
    const controller = startLocalLlmAbortable();
    setThinking(true);
    try {
      // Auto-resolve an open bubble if user typed an answer before clicking Explore Focused Path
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
        profileRuntimeContext,
        {
          previousPath: activeChallenge.proposedPaths[0],
          signal: controller.signal,
        },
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
      if (err instanceof LocalLlmPausedError) return;
      setError(err instanceof Error ? err.message : 'Could not generate focused path locally.');
    } finally {
      if (localLlmAbortRef.current === controller) {
        localLlmAbortRef.current = null;
      }
      setThinking(false);
    }
  };

  const handleExpandFocusedPath = async (overrideInput?: string) => {
    if (!activeChallenge) return;
    const extraText = (overrideInput ?? pathExtraInput).trim();
    if (!extraText) {
      setError('Add extra inputs, requirements, or questions to widen and clarify the focused path.');
      return;
    }
    setError(null);
    const controller = startLocalLlmAbortable();
    setThinking(true);
    try {
      const currentPath = activeChallenge.proposedPaths[0];
      const paths = await proposeSolutionPaths(
        payload.localLlmConfig,
        payload.profile,
        activeChallenge,
        profileRuntimeContext,
        {
          extraInput: extraText,
          previousPath: currentPath,
          signal: controller.signal,
        },
      );
      setPathExtraInput('');
      await replaceChallenge({
        ...activeChallenge,
        stage: 'choosing_path',
        proposedPaths: paths,
        updatedAt: new Date().toISOString(),
      });
      await enqueuePendingPrompt({
        source: 'path_selection',
        threadId: activeChallenge.id,
        threadTitle: activeChallenge.title,
        promptText: `Widened Focused Path Input: ${extraText}`,
      });
    } catch (err) {
      if (err instanceof LocalLlmPausedError) return;
      setError(err instanceof Error ? err.message : 'Could not widen focused path locally.');
    } finally {
      if (localLlmAbortRef.current === controller) {
        localLlmAbortRef.current = null;
      }
      setThinking(false);
    }
  };

  const handleDigDeeperBubbleFromPath = async (overrideInput?: string) => {
    if (!activeChallenge) return;
    const steerText = (overrideInput ?? pathExtraInput).trim();
    const currentPath = activeChallenge.proposedPaths[0];
    setError(null);
    const controller = startLocalLlmAbortable();
    setThinking(true);
    try {
      const resolvedOnly = activeChallenge.bubbles.filter((b) => b.resolved);
      const updatedPathNotes =
        steerText && currentPath
          ? [
              ...(currentPath.refinementNotes ?? []),
              { input: steerText, createdAt: new Date().toISOString() },
            ]
          : currentPath?.refinementNotes;
      const nextPaths = currentPath
        ? [{ ...currentPath, refinementNotes: updatedPathNotes }]
        : activeChallenge.proposedPaths;
      const challengeForBubble: ChallengeItem = {
        ...activeChallenge,
        bubbles: resolvedOnly,
        proposedPaths: nextPaths,
      };
      const followUpBubble = await generateNextReasoningBubble(
        payload.localLlmConfig,
        payload.profile,
        challengeForBubble,
        profileRuntimeContext,
        { steerInput: steerText || undefined, signal: controller.signal },
      );
      setPathExtraInput('');
      await replaceChallenge({
        ...challengeForBubble,
        stage: 'discovering',
        bubbles: [...resolvedOnly, followUpBubble],
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      if (err instanceof LocalLlmPausedError) return;
      setError(err instanceof Error ? err.message : 'Could not generate follow-up bubble locally.');
    } finally {
      if (localLlmAbortRef.current === controller) {
        localLlmAbortRef.current = null;
      }
      setThinking(false);
    }
  };

  const handleSelectPathAndBuildTasks = async (path: SolutionPathOption) => {
    if (!activeChallenge) return;
    setError(null);
    const controller = startLocalLlmAbortable();
    setThinking(true);
    try {
      const tasks = await buildTaskBlueprintForPath(
        payload.localLlmConfig,
        payload.profile,
        activeChallenge,
        path,
        profileRuntimeContext,
        controller.signal,
      );
      await replaceChallenge({
        ...activeChallenge,
        stage: 'blueprint',
        selectedPathId: path.id,
        tasks,
        updatedAt: new Date().toISOString(),
      });
      await enqueuePendingPrompt({
        source: 'path_selection',
        threadId: activeChallenge.id,
        threadTitle: activeChallenge.title,
        promptText: `Chosen Focused Path: ${path.label} (${path.timeline}, ${path.effortLevel} effort)\nSummary: ${path.summary}`,
      });
      if (tasks.length > 0) {
        setExpandedTaskIds([tasks[0].id]);
      }
    } catch (err) {
      if (err instanceof LocalLlmPausedError) return;
      setError(err instanceof Error ? err.message : 'Could not build task blueprint locally.');
    } finally {
      if (localLlmAbortRef.current === controller) {
        localLlmAbortRef.current = null;
      }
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
      profileRuntimeContext,
    );
    const fullRecord: EscalationRecord = {
      ...record,
      consolidatedSummary: result.consolidatedSummary,
    };
    const nextBubbles = [
      ...activeChallenge.bubbles.map((b) =>
        !b.resolved ? { ...b, resolved: true, answer: b.answer || 'Handed off for external insight' } : b,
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
    setPathExtraInput('');
    setPausedNotice(null);
    setResolvedLockerOpen(false);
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
    setSettingsSavedNotice(null);
    await onUpdatePayload((prev) => ({
      ...prev,
      localLlmConfig: llmDraft,
      outboundProviders: outboundDraft,
      updatedAt: new Date().toISOString(),
    }));
    setSettingsSavedNotice('Settings encrypted & saved to your vault.');
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    const res = await testLocalLlmConnection(llmDraft);
    setConnectionStatus(res);
    setTestingConn(false);
  };

  const updateOutboundProviderDraft = (
    providerId: OutboundProviderId,
    patch: Partial<OutboundProviderEndpointConfig>,
  ) => {
    setOutboundDraft((prev) => ({
      ...prev,
      [providerId]: {
        ...prev[providerId],
        ...patch,
      },
    }));
    setSettingsSavedNotice(null);
  };

  const handleTestOutboundAdapter = async (providerId: OutboundProviderId) => {
    setTestingAdapterId(providerId);
    try {
      const result = await testOutboundAdapter(token, {
        provider: providerId,
        config: outboundDraft[providerId],
        apiKey:
          providerId === 'gemini' ? undefined : sessionProviderKeys[providerId]?.trim() || undefined,
      });
      setAdapterTestResults((prev) => ({ ...prev, [providerId]: result }));
    } catch (err) {
      setAdapterTestResults((prev) => ({
        ...prev,
        [providerId]: {
          ok: false,
          provider: providerId,
          adapter: OUTBOUND_PROVIDER_CATALOG[providerId].adapterLabel,
          model: outboundDraft[providerId].model,
          targetRoute:
            outboundDraft[providerId].endpointUrl.trim() ||
            (providerId === 'gemini'
              ? 'Native @google/genai Server SDK'
              : 'https://api.anthropic.com/v1/messages'),
          latencyMs: 0,
          message: err instanceof Error ? err.message : 'Adapter test failed.',
          testedAt: new Date().toISOString(),
        },
      }));
    } finally {
      setTestingAdapterId(null);
    }
  };

  const handleApplyProfileUpgrade = async (
    updatedProfile: ProfileDraftState,
    queueInferenceText?: string,
  ) => {
    await onUpdatePayload((prev) => ({
      ...prev,
      profile: updatedProfile,
      updatedAt: new Date().toISOString(),
    }));
    if (queueInferenceText && queueInferenceText.trim()) {
      await enqueuePendingPrompt(
        {
          source: 'manual_profile_update',
          threadTitle: 'Manual Standard Profile Upgrade',
          promptText: `User manually upgraded Standard Profile with: "${queueInferenceText.trim()}"`,
        },
        { persistEncryptedNow: true },
      );
      setInferenceNotice(
        'Standard Profile upgraded and queued for your next Manual Inference run.',
      );
    }
  };

  const handleRunManualInference = async () => {
    if (pendingQueue.length === 0 || inferringProfile) return;
    setError(null);
    setInferenceNotice(null);
    setInferringProfile(true);
    try {
      const result = await inferKnowledgeFromPendingPrompts(
        payload.localLlmConfig,
        payload.profile,
        currentInferredProfile,
        pendingQueue,
      );
      const { nextInferred, nextVersions, addedOrUpdatedCount } =
        applyInferredFactsWithWeeklyVersion(
          currentInferredProfile,
          currentWeeklyVersions,
          result.candidates,
        );
      await onUpdatePayload((prev) => ({
        ...prev,
        inferredProfile: nextInferred,
        inferredWeeklyVersions: nextVersions,
        updatedAt: new Date().toISOString(),
      }));
      // Clear processed prompts from BOTH RAM cache and encrypted pending file
      pendingQueueRef.current = [];
      preEncryptedPendingRef.current = null;
      setPendingQueue([]);
      await clearPendingInferenceBlob(token);

      setInferenceNotice(
        `${result.summary} Saved encrypted weekly snapshot for Inferred Profile (${addedOrUpdatedCount} item(s) updated; up to 5 weekly snapshots kept).`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? `${err.message} (Pending prompts were kept intact in cache/encrypted queue.)`
          : 'Manual inference failed. Pending prompts were preserved.',
      );
    } finally {
      setInferringProfile(false);
    }
  };

  const handleRevertToWeek = async (weekKey: string) => {
    setCopy2Notice(null);
    const { nextInferred, nextVersions } = revertInferredToWeek(currentWeeklyVersions, weekKey);
    await onUpdatePayload((prev) => ({
      ...prev,
      inferredProfile: nextInferred,
      inferredWeeklyVersions: nextVersions,
      updatedAt: new Date().toISOString(),
    }));
    setPendingCopy2Action(null);
    setCopy2Notice(`Switched Inferred Profile back to encrypted weekly snapshot ${weekKey}.`);
  };

  const handleIgnoreRecentWindow = async (daysBack: 7 | 30) => {
    setCopy2Notice(null);
    const { nextInferred, nextVersions, removedFactsCount, removedWeeksCount } =
      ignoreInferredRecentWindow(currentInferredProfile, currentWeeklyVersions, daysBack);
    await onUpdatePayload((prev) => ({
      ...prev,
      inferredProfile: nextInferred,
      inferredWeeklyVersions: nextVersions,
      updatedAt: new Date().toISOString(),
    }));
    setPendingCopy2Action(null);
    setCopy2Notice(
      `Updated Inferred Profile (Ignored last ${
        daysBack === 7 ? 'week' : 'month'
      }): removed ${removedFactsCount} inferred item(s) and ${removedWeeksCount} snapshot(s). Standard Profile was untouched.`,
    );
  };

  const handleDeleteSingleInferred = async (factId: string) => {
    const nextInferred = removeSingleInferredFact(currentInferredProfile, factId);
    await onUpdatePayload((prev) => ({
      ...prev,
      inferredProfile: nextInferred,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleDownloadPortableBackup = () => {
    const backup = buildPortableProfileBackup({
      username,
      originalProfile: payload.profile,
      inferredProfile: currentInferredProfile,
      inferredWeeklyVersions: currentWeeklyVersions,
      includeInferred: exportIncludeCopy2,
    });
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${username}.fbprofile.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleUnlockThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChallenge) return;
    if (threadUnlockCode.trim().length !== 6) {
      setThreadUnlockError('Enter your 6-digit Authenticator code to unlock your encrypted threads for this session.');
      return;
    }
    setThreadUnlockError(null);
    setUnlockingThread(true);
    try {
      await verifyTotpOnServer(token, threadUnlockCode.trim());
      setLockedThreadIds([]);
      setThreadUnlockCode('');
    } catch (err) {
      if (err instanceof SensitiveUnlockError && err.needsTotpSetup) {
        setThreadNeedsTotpSetup(true);
      }
      setThreadUnlockError(
        err instanceof Error ? err.message : 'Invalid 6-digit Authenticator code.',
      );
    } finally {
      setUnlockingThread(false);
    }
  };

  const handleLockThread = (threadId: string) => {
    setLockedThreadIds((prev) => (prev.includes(threadId) ? prev : [...prev, threadId]));
    setThreadUnlockCode('');
    setThreadUnlockError(null);
  };

  const handleUnlockEscalationsAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (escalationsTotpCode.trim().length !== 6) {
      setEscalationsUnlockError('Enter your 6-digit Authenticator code to open Escalations for this visit.');
      return;
    }
    setEscalationsUnlockError(null);
    setVerifyingEscalations(true);
    try {
      await verifyTotpOnServer(token, escalationsTotpCode.trim());
      setEscalationsAuditUnlocked(true);
      setEscalationsTotpCode('');
    } catch (err) {
      if (err instanceof SensitiveUnlockError && err.needsTotpSetup) {
        setEscalationsNeedsTotpSetup(true);
      }
      setEscalationsUnlockError(
        err instanceof Error ? err.message : 'Invalid 6-digit Authenticator code.',
      );
    } finally {
      setVerifyingEscalations(false);
    }
  };

  const handleGenerateThreadSummary = async () => {
    if (!activeChallenge) return;
    setSummaryNotice(null);
    const controller = startLocalLlmAbortable();
    setSummarizingThread(true);
    try {
      const summary = await generateThreadSummaryLocally(
        payload.localLlmConfig,
        payload.profile,
        activeChallenge,
        profileRuntimeContext,
        controller.signal,
      );
      await replaceChallenge({
        ...activeChallenge,
        threadSummary: summary,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      if (err instanceof LocalLlmPausedError) return;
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
      if (localLlmAbortRef.current === controller) {
        localLlmAbortRef.current = null;
      }
      setSummarizingThread(false);
      document
        .getElementById('thread-summary-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleGenerateDailyFocusEvents = async () => {
    if (!activeChallenge) return;
    setEventsNotice(null);
    const controller = startLocalLlmAbortable();
    setGeneratingEvents(true);
    try {
      const events = await generateDailyFocusEventsFromThread(
        payload.localLlmConfig,
        payload.profile,
        activeChallenge,
        profileRuntimeContext,
        controller.signal,
      );
      const preserved = activeChallenge.tasks.filter((t) => t.completed || t.dailyFocus);
      const nextTasks = [...preserved, ...events];
      await replaceChallenge({
        ...activeChallenge,
        tasks: nextTasks,
        updatedAt: new Date().toISOString(),
      });
      setExpandedTaskIds((prev) => [...new Set([...prev, ...events.map((e) => e.id)])]);
    } catch (err) {
      if (err instanceof LocalLlmPausedError) return;
      const fallback = buildFallbackDailyFocusEventsFromThread(activeChallenge);
      const preserved = activeChallenge.tasks.filter((t) => t.completed || t.dailyFocus);
      await replaceChallenge({
        ...activeChallenge,
        tasks: [...preserved, ...fallback],
        updatedAt: new Date().toISOString(),
      });
      setExpandedTaskIds((prev) => [...new Set([...prev, ...fallback.map((e) => e.id)])]);
      setEventsNotice(
        `${err instanceof Error ? err.message : 'Local Private LLM unavailable.'} Built structured Daily Focus events directly from this thread so you can review and send them to Daily Focus.`,
      );
    } finally {
      if (localLlmAbortRef.current === controller) {
        localLlmAbortRef.current = null;
      }
      setGeneratingEvents(false);
      document
        .getElementById('daily-focus-events-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleGoToDailyFocusForTask = async (challenge: ChallengeItem, taskId: string) => {
    const target = challenge.tasks.find((t) => t.id === taskId);
    if (target && !target.dailyFocus) {
      const nextTasks = challenge.tasks.map((t) =>
        t.id === taskId ? { ...t, dailyFocus: true } : t,
      );
      await replaceChallenge({
        ...challenge,
        tasks: nextTasks,
        updatedAt: new Date().toISOString(),
      });
    }
    setExpandedTaskIds((prev) => (prev.includes(taskId) ? prev : [...prev, taskId]));
    navigateToView('daily');
  };

  const handleSendAllToDailyFocus = async (challenge: ChallengeItem) => {
    if (challenge.tasks.length === 0) return;
    const nextTasks = challenge.tasks.map((t) => ({ ...t, dailyFocus: true }));
    await replaceChallenge({
      ...challenge,
      tasks: nextTasks,
      updatedAt: new Date().toISOString(),
    });
    setExpandedTaskIds((prev) => [...new Set([...prev, ...nextTasks.map((t) => t.id)])]);
    navigateToView('daily');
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

  const activeBubbleItems = activeBubble?.capabilityAssessment?.escalationItems ?? [];
  const activeBubbleNeedsEscalation = Boolean(
    activeBubble &&
      (activeBubble.suggestEscalation ||
        activeBubble.capabilityAssessment?.canHandleLocally === false),
  );
  const chosenBubbleEscalationItems =
    selectedEscalationItems.length > 0 ? selectedEscalationItems : activeBubbleItems;
  const bubbleEscalationNote = activeBubble
    ? chosenBubbleEscalationItems.length > 0
      ? `Escalate these specific items:\n- ${chosenBubbleEscalationItems.join('\n- ')}`
      : activeBubble.escalationReason || activeBubble.question
    : '';

  const draftEnvKey = `${payload.localLlmConfig.baseUrl}::${payload.localLlmConfig.model}::${payload.updatedAt}`;
  const bubbleDraftCacheKey =
    activeChallenge && activeBubble && activeBubbleNeedsEscalation
      ? `${activeChallenge.id}::${activeChallenge.updatedAt}::${activeBubble.id}::${bubbleEscalationNote}::${draftEnvKey}`
      : '';
  const targetPreDraftKey =
    view === 'challenges' && !creatingNew && activeChallenge && !isActiveThreadLocked
      ? bubbleDraftCacheKey
      : '';
  const targetPreDraftNote = bubbleDraftCacheKey ? bubbleEscalationNote : '';

  const preparedBubbleDraft = bubbleDraftCacheKey ? preparedDrafts[bubbleDraftCacheKey] ?? null : null;
  const isBubbleDraftReady = Boolean(preparedBubbleDraft);
  const draftPrepSeconds = useElapsedSeconds(Boolean(preparingDraftKey));

  useEffect(() => {
    if (!activeChallenge || !targetPreDraftKey) {
      setPreparingDraftKey(null);
      return;
    }
    if (preparedDrafts[targetPreDraftKey]) {
      setPreparingDraftKey(null);
      return;
    }

    const requestSeq = ++draftPrepSeqRef.current;
    let cancelled = false;
    setPreparingDraftKey(targetPreDraftKey);

    const timer = window.setTimeout(async () => {
      const prepared = await prepareEscalationDraftLocally(
        payload.localLlmConfig,
        payload.profile,
        activeChallenge,
        targetPreDraftNote,
        targetPreDraftKey,
        { includeLiveLocations: true },
      );
      if (cancelled || draftPrepSeqRef.current !== requestSeq) {
        return;
      }
      setPreparedDrafts((prev) => ({
        ...prev,
        [targetPreDraftKey]: prepared,
      }));
      setPreparingDraftKey((current) => (current === targetPreDraftKey ? null : current));
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    activeChallenge,
    payload.localLlmConfig,
    payload.profile,
    preparedDrafts,
    targetPreDraftKey,
    targetPreDraftNote,
  ]);

  const allDailyTasks = payload.challenges
    .filter((ch) => !lockedThreadIds.includes(ch.id))
    .flatMap((ch) =>
      ch.tasks.filter((t) => t.dailyFocus).map((task) => ({ challenge: ch, task })),
    );

  return (
    <div className="min-h-screen flex flex-col text-[#0F172A]">
      {/* Top Bar Contract: Zone 1 Wordmark — Zone 2 Views — Zone 3 Corner Log Out icon */}
      <header className="sticky top-0 z-30 glass-header px-6 py-3.5">
        <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <ProfileAvatar
              avatarId={operatingMode === 'sensitive' ? 'compass' : 'breeze'}
              size="sm"
            />
            <span className="text-lg font-bold tracking-tight text-slate-900">
              Fresh Breath
            </span>
          </div>

          <nav aria-label="Workspace views" className="flex items-center gap-6 text-sm font-medium text-slate-700">
            <button
              type="button"
              onClick={() => navigateToView('challenges')}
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
              onClick={() => navigateToView('daily')}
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
              onClick={() => navigateToView('escalations')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                view === 'escalations'
                  ? 'text-teal-800 border-b-2 border-teal-700'
                  : 'hover:text-slate-900 border-b-2 border-transparent'
              }`}
            >
              Escalations
            </button>
            <button
              type="button"
              onClick={() => navigateToView('settings')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                view === 'settings'
                  ? 'text-teal-800 border-b-2 border-teal-700'
                  : 'hover:text-slate-900 border-b-2 border-transparent'
              }`}
            >
              Settings
            </button>
            <button
              type="button"
              onClick={() => navigateToView('guide')}
              className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
                view === 'guide'
                  ? 'text-teal-800 border-b-2 border-teal-700'
                  : 'hover:text-slate-900 border-b-2 border-transparent'
              }`}
            >
              Setup Guide
            </button>
          </nav>

          {/* Icon-only Manual Inference Trigger, Sensitive Mode Toggle & Log Out */}
          <div className="shrink-0 flex items-center gap-2">
            <button
              type="button"
              disabled={pendingQueue.length === 0 || inferringProfile}
              onClick={() => void handleRunManualInference()}
              aria-label="Infer the profile"
              title="Infer the profile"
              className={`inline-flex items-center justify-center p-2 rounded-lg border transition-colors ${
                pendingQueue.length > 0 && !inferringProfile
                  ? 'border-teal-700/75 bg-teal-50/85 text-teal-900 hover:bg-teal-100/85 cursor-pointer'
                  : 'border-white/70 bg-white/45 text-slate-400 cursor-not-allowed'
              }`}
            >
              {inferringProfile ? (
                <RefreshCw className="w-4 h-4 animate-spin text-teal-700" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (operatingMode === 'sensitive') {
                  setOperatingMode('normal');
                } else {
                  setShowSensitiveUnlockModal(true);
                }
              }}
              aria-pressed={operatingMode === 'sensitive'}
              aria-label={
                operatingMode === 'sensitive'
                  ? 'Security Sensitive Mode active — click to switch to Normal Mode'
                  : 'You are going to run on a security sensitive mode'
              }
              title={
                operatingMode === 'sensitive'
                  ? 'Security Sensitive Mode active — click to switch to Normal Mode'
                  : 'You are going to run on a security sensitive mode'
              }
              className={`inline-flex items-center justify-center p-2 rounded-lg border transition-colors cursor-pointer ${
                operatingMode === 'sensitive'
                  ? 'border-amber-600/80 bg-amber-100/85 text-amber-900 hover:bg-amber-200/80'
                  : 'border-white/75 bg-white/60 text-slate-700 hover:bg-white/85'
              }`}
            >
              {operatingMode === 'sensitive' ? (
                <ShieldCheck className="w-4 h-4 text-amber-800" aria-hidden="true" />
              ) : (
                <Shield className="w-4 h-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleLockWithFlush()}
              aria-label="Lock Vault & Log Out"
              title="Lock Vault & Log Out"
              className="inline-flex items-center justify-center p-2 text-slate-700 hover:text-slate-900 hover:bg-white/60 rounded-lg transition-colors shrink-0 cursor-pointer"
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
            {/* Encrypted Threads Stored as Part of Profile */}
            <div className="glass-panel rounded-2xl p-3 flex flex-col gap-1">
              <div className="px-2 py-1 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 truncate">
                  Fresh Breath of {ownerName} ({payload.challenges.length})
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {payload.challenges.some((c) => !lockedThreadIds.includes(c.id)) && (
                    <button
                      type="button"
                      onClick={() => {
                        setLockedThreadIds(payload.challenges.map((c) => c.id));
                        setThreadUnlockCode('');
                        setThreadUnlockError(null);
                      }}
                      className="text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Lock all
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      navigateToView('challenges');
                      setCreatingNew(true);
                      setConfirmDeleteThreadId(null);
                      setPathExtraInput('');
                      setPausedNotice(null);
                      setError(null);
                    }}
                    aria-label="Start new thread"
                    title="Start new thread"
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-lg border transition-colors cursor-pointer ${
                      view === 'challenges' && creatingNew
                        ? 'bg-teal-700 border-teal-700 text-white shadow-xs'
                        : 'bg-teal-50/85 border-teal-200/80 text-teal-800 hover:bg-teal-700 hover:border-teal-700 hover:text-white'
                    }`}
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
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
                      className={`rounded-xl transition-colors ${
                        selected ? 'bg-teal-50/80 border border-teal-200/70' : 'hover:bg-white/55'
                      }`}
                    >
                      <div className="flex items-start gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            navigateToView('challenges');
                            setCreatingNew(false);
                            setActiveChallengeId(ch.id);
                            setResolvedLockerOpen(false);
                            setLastHandoffModalRecord(null);
                            setThreadUnlockCode('');
                            setThreadUnlockError(null);
                            setConfirmDeleteThreadId(null);
                            setPathExtraInput('');
                            setPausedNotice(null);
                            setError(null);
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
                              ? `Authenticator code required · ${new Date(ch.updatedAt).toLocaleDateString()}`
                              : `${ch.kind === 'daily' ? 'Daily' : 'Project'} · ${
                                  ch.stage === 'discovering'
                                    ? `${ch.bubbles.filter((b) => b.resolved).length} bubbles`
                                    : ch.stage === 'choosing_path'
                                      ? 'Focused path'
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
                        <div className="mx-2 mb-2 px-2.5 py-2 rounded-lg bg-red-50/80 backdrop-blur-md border border-red-200/80 flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-red-900 font-medium">Delete thread?</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => setConfirmDeleteThreadId(null)}
                              className="px-2 py-0.5 text-slate-700 hover:text-slate-900 bg-white/80 border border-white/80 rounded cursor-pointer"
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
          </aside>

          {/* Main Workspace Area */}
          <section className="lg:col-span-9 flex flex-col gap-5">
            {inferenceNotice && (
              <div className="rounded-2xl bg-teal-50/80 backdrop-blur-md border border-teal-200/80 px-4 py-3 text-xs text-teal-950 flex items-start justify-between gap-3">
                <div>{inferenceNotice}</div>
                <button
                  type="button"
                  onClick={() => setInferenceNotice(null)}
                  className="font-semibold underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {error && (
              <div className="rounded-2xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-4 py-3 text-xs text-red-900 flex items-start justify-between gap-3">
                <div>{error}</div>
                <button
                  type="button"
                  onClick={() => navigateToView('settings')}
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
                className="rounded-2xl bg-teal-50/75 backdrop-blur-md border border-teal-200/80 px-4 py-3 text-xs text-teal-950 flex items-center justify-between gap-3 max-w-4xl"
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
                    onClick={() => navigateToView('challenges')}
                    className="text-xs font-semibold text-teal-800 hover:underline whitespace-nowrap cursor-pointer"
                  >
                    Return to Thread
                  </button>
                )}
              </div>
            )}

            {!anyThinking && backgroundReadyTitle && view !== 'challenges' && (
              <div className="rounded-2xl bg-teal-50/75 backdrop-blur-md border border-teal-200/80 px-4 py-3 text-xs text-teal-950 flex items-center justify-between gap-3 max-w-4xl">
                <span>
                  Thread updated: <span className="font-semibold">{backgroundReadyTitle}</span>
                </span>
                <button
                  type="button"
                  onClick={() => navigateToView('challenges')}
                  className="font-semibold text-teal-800 hover:underline whitespace-nowrap cursor-pointer"
                >
                  Open Thread
                </button>
              </div>
            )}

            {view === 'challenges' && creatingNew && (
              <div className="glass-panel rounded-2xl p-6 max-w-3xl">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3 pb-2 border-b border-white/60">
                  <div className="text-xs font-semibold text-slate-600 underline underline-offset-4">
                    Thread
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
                  What is your thinking today?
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
                        className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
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
                        className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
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
                      className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-3">
                    {payload.challenges.length > 0 && !thinking && (
                      <button
                        type="button"
                        onClick={() => setCreatingNew(false)}
                        className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                    {thinking && (
                      <button
                        type="button"
                        onClick={handlePauseLocalLlm}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-amber-950 bg-amber-50/90 hover:bg-amber-100 border border-amber-300/80 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Pause</span>
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={thinking}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <span className="tabular-nums">{thinking ? thinkingLabel : 'Reason it'}</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                  {pausedNotice && (
                    <div className="rounded-xl bg-amber-50/80 border border-amber-200/80 px-3.5 py-2 text-xs font-medium text-amber-950 flex items-center justify-between gap-2">
                      <span>{pausedNotice}</span>
                      <button
                        type="button"
                        onClick={() => setPausedNotice(null)}
                        aria-label="Dismiss paused notice"
                        className="p-0.5 text-amber-800 hover:text-amber-950 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </form>
              </div>
            )}

            {view === 'challenges' && !creatingNew && !activeChallenge && (
              <div className="glass-panel rounded-2xl p-8 max-w-3xl text-center flex flex-col items-center gap-3">
                <Lock className="w-6 h-6 text-teal-800" aria-hidden="true" />
                <h1 className="text-lg font-bold text-slate-900">
                  Fresh Breath of {ownerName}
                </h1>
                <p className="text-xs text-slate-600 max-w-md leading-relaxed">
                  Your saved threads are stored encrypted inside your profile vault on the left. Click any encrypted thread and enter your 6-digit Authenticator code to view what was discussed, or start a new thread.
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
              <div className="glass-panel rounded-2xl p-6 max-w-xl flex flex-col gap-4">
                <div className="flex items-start gap-3">
                  <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <h1 className="text-lg font-bold text-slate-900">
                      Authenticator Code Required to Open Stored Thread
                    </h1>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Stored threads stay encrypted until verified. Enter your 6-digit Authenticator code once to unlock your encrypted threads for this session—opening a fresh session (or locking threads manually) will ask for the code again next time.
                    </p>
                  </div>
                </div>

                {!totpEnabled || threadNeedsTotpSetup ? (
                  <div className="flex flex-col gap-3">
                    <div className="rounded-xl border border-amber-200/80 bg-amber-50/65 px-3.5 py-2.5 text-xs text-amber-950 leading-relaxed">
                      <span className="font-semibold">Authenticator Setup Needed: </span>
                      Bind your Authenticator app once below to unlock stored threads with 6-digit OTP verification.
                    </div>
                    <AuthenticatorEnrollmentPanel
                      token={token}
                      totpEnabled={totpEnabled}
                      onEnrolled={() => {
                        onTotpEnrolled();
                        setThreadNeedsTotpSetup(false);
                      }}
                    />
                  </div>
                ) : (
                  <form onSubmit={handleUnlockThread} className="flex flex-col gap-3">
                    <div>
                      <label htmlFor="thread-unlock-totp" className="block text-xs font-semibold text-slate-700 mb-1.5">
                        6-Digit Authenticator Code
                      </label>
                      <div className="relative">
                        <Smartphone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                        <input
                          id="thread-unlock-totp"
                          type="text"
                          required
                          autoFocus
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          maxLength={6}
                          value={threadUnlockCode}
                          onChange={(e) => setThreadUnlockCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="123456"
                          className="w-full rounded-xl glass-input pl-9 pr-3.5 py-2.5 text-sm font-mono tracking-widest"
                        />
                      </div>
                    </div>

                    {threadUnlockError && (
                      <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2 text-xs text-red-800">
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
                        disabled={unlockingThread || threadUnlockCode.length !== 6}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{unlockingThread ? 'Verifying OTP...' : 'Unlock & Open Thread'}</span>
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {view === 'challenges' && !creatingNew && activeChallenge && !isActiveThreadLocked && (
              <div className="flex flex-col gap-5 max-w-4xl">
                {/* Active Thread Header */}
                <div className="glass-panel rounded-2xl p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="text-xs font-medium text-slate-600 mb-1">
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
                      {(activeBubbleNeedsEscalation || activeChallenge.escalationHistory.length > 0) && (() => {
                        const headerSuggested = activeBubble?.capabilityAssessment?.suggestedProvider;
                        const headerHandoffLabel = headerSuggested
                          ? `Hand over to ${headerSuggested === 'claude' ? 'Claude' : 'Gemini'}`
                          : 'Hand over to Gemini / Claude';
                        return (
                          <button
                            type="button"
                            onClick={() =>
                              setEscalationModalState({
                                goalNote: activeBubbleNeedsEscalation ? bubbleEscalationNote : '',
                                preparedDraft: activeBubbleNeedsEscalation ? preparedBubbleDraft : null,
                                suggestedProvider: headerSuggested,
                                suggestedReason:
                                  activeBubble?.capabilityAssessment?.suggestedProviderReason,
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-amber-900 bg-amber-50/80 backdrop-blur-sm hover:bg-amber-100/85 border border-amber-200/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>{headerHandoffLabel}</span>
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        disabled={thinking}
                        onClick={handleProposePaths}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-teal-50/80 backdrop-blur-sm hover:bg-teal-100/85 border border-teal-200/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Explore Focused Path</span>
                      </button>
                      <button
                        type="button"
                        disabled={generatingEvents}
                        onClick={handleGenerateDailyFocusEvents}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-teal-50/80 backdrop-blur-sm hover:bg-teal-100/85 border border-teal-200/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>
                          {generatingEvents
                            ? `Building Events... (${formattedThinkingTime})`
                            : 'Daily Focus Events'}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={summarizingThread}
                        onClick={handleGenerateThreadSummary}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 glass-subpanel hover:bg-white/75 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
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
                        title="Lock thread behind Authenticator code"
                        className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-white/60 rounded-lg cursor-pointer"
                      >
                        <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Lock</span>
                      </button>
                    </div>
                  </div>

                  {anyThinking && (
                    <div className="mt-4 pt-3 border-t border-white/60 flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-900 tabular-nums">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" aria-hidden="true" />
                        <span>{thinkingLabel}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handlePauseLocalLlm}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-amber-50/90 hover:bg-amber-100 border border-amber-300/80 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Pause</span>
                      </button>
                    </div>
                  )}

                  {!anyThinking && pausedNotice && (
                    <div className="mt-4 rounded-xl bg-amber-50/80 border border-amber-200/80 px-3.5 py-2 text-xs font-medium text-amber-950 flex items-center justify-between gap-2">
                      <span>{pausedNotice}</span>
                      <button
                        type="button"
                        onClick={() => setPausedNotice(null)}
                        aria-label="Dismiss paused notice"
                        className="p-0.5 text-amber-800 hover:text-amber-950 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Latest Synthesized Insight (Only newest synthesis on main pane + View Last Handoff button) */}
                {activeChallenge.escalationHistory.length > 0 && (() => {
                  const latestEscalation =
                    activeChallenge.escalationHistory[activeChallenge.escalationHistory.length - 1];
                  return (
                    <div className="glass-panel border-amber-300/70 rounded-2xl p-4 text-xs flex flex-col gap-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 font-semibold text-amber-900">
                          <Sparkles className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                          <span>
                            Latest Synthesized Insight · {formatProviderDisplayName(latestEscalation.provider)}
                          </span>
                          <span className="font-normal text-slate-500">
                            · {new Date(latestEscalation.createdAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setLastHandoffModalRecord(latestEscalation)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-white/80 hover:bg-white border border-amber-200/80 rounded-lg transition-colors cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                          <span>View Last Handoff</span>
                        </button>
                      </div>
                      <div className="text-slate-700 leading-relaxed whitespace-pre-wrap">
                        {latestEscalation.consolidatedSummary || latestEscalation.responseText.slice(0, 320)}
                      </div>
                    </div>
                  );
                })()}

                {/* Resolved Context Locker (Collapsed by default so screen stays focused on Active Reasoning Bubble) */}
                {(() => {
                  const priorEscalations = activeChallenge.escalationHistory.slice(0, -1);
                  const lockerCount = resolvedBubbles.length + priorEscalations.length;
                  if (lockerCount === 0) return null;

                  return (
                    <div className="glass-subpanel rounded-2xl overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setResolvedLockerOpen((prev) => !prev)}
                        aria-expanded={resolvedLockerOpen}
                        className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-white/50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Lock className="w-3.5 h-3.5 text-teal-800 shrink-0" aria-hidden="true" />
                          <span className="font-semibold text-slate-800">
                            Resolved Context Locker ({lockerCount})
                          </span>
                          <span className="text-[11px] text-slate-500 truncate">
                            {resolvedBubbles.length} resolved bubble{resolvedBubbles.length === 1 ? '' : 's'}
                            {priorEscalations.length > 0
                              ? ` · ${priorEscalations.length} prior insight${priorEscalations.length === 1 ? '' : 's'}`
                              : ''}
                          </span>
                        </div>
                        <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-800 shrink-0">
                          <span>{resolvedLockerOpen ? 'Minimize' : 'Open Locker'}</span>
                          {resolvedLockerOpen ? (
                            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </div>
                      </button>

                      {resolvedLockerOpen && (
                        <div className="px-4 pb-4 pt-2 border-t border-white/60 flex flex-col gap-2.5">
                          {priorEscalations.map((esc, idx) => (
                            <div
                              key={esc.id}
                              className="rounded-xl bg-amber-50/60 border border-amber-200/75 px-3.5 py-2.5 text-xs flex flex-col gap-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-amber-900">
                                  Prior Insight #{idx + 1} · {formatProviderDisplayName(esc.provider)}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => setLastHandoffModalRecord(esc)}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-slate-700 bg-white/80 hover:bg-white border border-amber-200/80 rounded cursor-pointer"
                                >
                                  <Eye className="w-3 h-3 text-teal-700" aria-hidden="true" />
                                  <span>View Handoff</span>
                                </button>
                              </div>
                              <div className="text-slate-700 leading-relaxed">
                                {esc.consolidatedSummary || esc.responseText.slice(0, 260)}
                              </div>
                            </div>
                          ))}

                          {resolvedBubbles.map((b, idx) => {
                            const durationSec = b.resolvedDurationSeconds ?? b.thinkingDurationSeconds;
                            return (
                              <div
                                key={b.id}
                                className="rounded-xl bg-white/55 border border-white/75 px-3.5 py-2.5 text-xs flex flex-col gap-1"
                              >
                                <div className="flex items-center justify-between gap-2 text-slate-500">
                                  <span className="font-mono tabular-nums">
                                    Bubble {String(idx + 1).padStart(2, '0')} · Resolved
                                    {durationSec !== undefined ? ` (${formatElapsedDuration(durationSec)})` : ''}
                                  </span>
                                  <span>
                                    {b.source === 'consolidated' ? 'Consolidated locally' : 'Local Private LLM'}
                                  </span>
                                </div>
                                <div className="font-semibold text-slate-800">{b.question}</div>
                                <div className="text-teal-800 font-medium">
                                  Your answer: {b.answer}
                                  {b.chosenWorkaround ? ` · Workaround: ${b.chosenWorkaround}` : ''}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })()}

                {/* Active Reasoning Bubble Card */}
                {activeChallenge.stage === 'discovering' && activeBubble && (
                  <div className="glass-panel border-teal-700/35 rounded-2xl p-6 flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                      <span className="font-semibold text-teal-800">
                        {activeBubble.source === 'consolidated'
                          ? 'Consolidated Reasoning Bubble · Private Local LLM'
                          : 'Active Reasoning Bubble · Private Local LLM'}
                        {activeBubble.thinkingDurationSeconds !== undefined
                          ? ` (${formatElapsedDuration(activeBubble.thinkingDurationSeconds)})`
                          : ''}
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
                                className={`px-3.5 py-2 rounded-xl border text-xs transition-colors cursor-pointer ${
                                  selected
                                    ? 'border-teal-700/75 bg-teal-50/80 text-teal-950 font-semibold'
                                    : 'border-white/75 bg-white/55 text-slate-700 hover:bg-white/85'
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
                                className={`text-left px-3.5 py-2.5 rounded-xl border text-xs leading-relaxed transition-colors cursor-pointer ${
                                  selected
                                    ? 'border-teal-700/75 bg-teal-50/80 text-teal-950 font-medium'
                                    : 'border-white/75 bg-white/45 text-slate-700 hover:bg-white/75'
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
                        cap?.handoffPromptHint ||
                        cap?.reasoning ||
                        activeBubble.escalationReason ||
                        'Live external lookup or heavier cloud reasoning could strengthen this step.';
                      const suggestedProvider: OutboundProviderId =
                        cap?.suggestedProvider ??
                        (normalizedOutbound.activeProvider === 'claude' ? 'claude' : 'gemini');
                      const handoffTargetName = suggestedProvider === 'claude' ? 'Claude' : 'Gemini';

                      return (
                        <div
                          className={`rounded-xl border backdrop-blur-md p-3.5 flex flex-col gap-2.5 ${
                            needsEscalation
                              ? 'bg-amber-50/75 border-amber-200/80'
                              : 'bg-teal-50/65 border-teal-200/80'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex items-start gap-2 text-xs">
                              {needsEscalation ? (
                                <Zap className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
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
                                      ? `Smart Handoff Available — Hand over to ${handoffTargetName}`
                                      : 'Handled Locally — Private LLM'}
                                  </div>
                                  <p
                                    className={`mt-0.5 leading-relaxed ${
                                      needsEscalation ? 'text-amber-900' : 'text-teal-900'
                                    }`}
                                  >
                                    {summaryText}
                                  </p>
                                  {needsEscalation && (
                                    <div className="mt-1.5 text-[11px] font-medium text-amber-950 bg-white/70 border border-amber-200/80 rounded-lg px-2.5 py-1.5">
                                      <span className="font-semibold">
                                        {OUTBOUND_PROVIDER_CATALOG[suggestedProvider].name}:{' '}
                                      </span>
                                      {cap?.suggestedProviderReason ||
                                        (suggestedProvider === 'gemini'
                                          ? 'Real-time traffic, commute windows, nearby food, shopping offers, doctors, and live events (PII stripped).'
                                          : 'Heavy cloud compute & complex multi-variable analytical synthesis (PII stripped).')}
                                    </div>
                                  )}
                                </div>
                            </div>
                          </div>

                          {items.length > 0 && (
                            <div className="rounded-lg bg-white/65 border border-amber-200/75 p-3 flex flex-col gap-1.5">
                              <div className="text-[11px] font-semibold text-slate-800">
                                Specific items to verify or hand over (PII stripped via Man-in-the-Middle review):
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
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="text-[11px] font-medium">
                                {isBubbleDraftReady ? (
                                  <span className="inline-flex items-center gap-1 text-teal-800">
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                    <span>
                                      Zero-PII draft ready for Man-in-the-Middle + OTP review
                                      {preparedBubbleDraft?.durationSeconds !== undefined
                                        ? ` (${formatElapsedDuration(preparedBubbleDraft.durationSeconds)})`
                                        : ''}
                                    </span>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1.5 text-amber-900 tabular-nums">
                                    <RefreshCw className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
                                    <span>
                                      Preparing Zero-PII draft for review... ({formatElapsedDuration(draftPrepSeconds)})
                                    </span>
                                  </span>
                                )}
                              </div>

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
                                  className="px-3 py-1.5 text-xs font-semibold text-teal-900 bg-white/75 hover:bg-teal-50/90 border border-teal-300/80 rounded-md whitespace-nowrap cursor-pointer"
                                >
                                  Feed This Info Locally Instead
                                </button>
                                <button
                                  type="button"
                                  disabled={!isBubbleDraftReady}
                                  onClick={() => {
                                    if (!preparedBubbleDraft) return;
                                    setEscalationModalState({
                                      goalNote: bubbleEscalationNote,
                                      preparedDraft: preparedBubbleDraft,
                                      suggestedProvider,
                                      suggestedReason: cap?.suggestedProviderReason,
                                    });
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 disabled:opacity-50 disabled:cursor-not-allowed rounded-md whitespace-nowrap cursor-pointer"
                                >
                                  {isBubbleDraftReady ? (
                                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                  ) : (
                                    <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" aria-hidden="true" />
                                  )}
                                  <span>
                                    {isBubbleDraftReady
                                      ? `Hand over to ${handoffTargetName}`
                                      : `Preparing Zero-PII Draft... (${formatElapsedDuration(draftPrepSeconds)})`}
                                  </span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    <div className="flex flex-col gap-2.5 pt-2 border-t border-white/60">
                      <textarea
                        id="bubble-answer-input"
                        rows={3}
                        value={bubbleAnswer}
                        onChange={(e) => setBubbleAnswer(e.target.value)}
                        placeholder="Type your detailed answer or feed missing information directly inside this bubble..."
                        className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          disabled={thinking}
                          onClick={handleProposePaths}
                          className="text-xs font-medium text-teal-800 hover:underline disabled:opacity-50 cursor-pointer"
                        >
                          Path is clear — explore the focused path now
                        </button>
                        <div className="flex items-center gap-2">
                          {thinking && (
                            <button
                              type="button"
                              onClick={handlePauseLocalLlm}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 bg-amber-50/90 hover:bg-amber-100 border border-amber-300/80 rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Pause</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={thinking}
                            onClick={handleResolveBubbleAndThinkNext}
                            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                          >
                            <span className="tabular-nums">{thinking ? thinkingLabel : 'Resolve Bubble & Think Next'}</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Recovery trigger if a challenge was created while local LLM was offline */}
                {activeChallenge.stage === 'discovering' && !activeBubble && (
                  <div className="glass-panel rounded-2xl p-6 text-center flex flex-col items-center gap-3">
                    <div className="text-sm font-semibold text-slate-900">
                      Ready to start or continue bubble reasoning
                    </div>
                    <p className="text-xs text-slate-600 max-w-md">
                      Once your Local Private LLM is connected, click below to generate your next contextual bubble.
                    </p>
                    <div className="flex items-center gap-2">
                      {thinking && (
                        <button
                          type="button"
                          onClick={handlePauseLocalLlm}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 bg-amber-50/90 hover:bg-amber-100 border border-amber-300/80 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Pause</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={thinking}
                        onClick={handleTriggerFirstBubble}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        <span className="tabular-nums">{thinking ? thinkingLabel : 'Generate Reasoning Bubble'}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Interactive Focused Solution Path Exploration (Widen, Bigger Picture, Further Questions & Synthesis Check) */}
                {activeChallenge.stage === 'choosing_path' && (
                  <div className="flex flex-col gap-4">
                    <div className="glass-panel rounded-2xl px-5 py-4 flex items-center justify-between gap-4">
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">
                          Focused Solution Path · Bigger Picture &amp; Deep Dive
                        </h2>
                        <p className="text-xs text-slate-600">
                          Review the zoomed-out bigger picture, add extra requirements or questions below to widen the path, dig back into follow-up bubbles, or trigger external synthesis if needed.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          replaceChallenge({ ...activeChallenge, stage: 'discovering' })
                        }
                        className="text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        Back to Bubbles
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-4">
                      {activeChallenge.proposedPaths.slice(0, 1).map((path) => (
                        <div
                          key={path.id}
                          className="glass-panel rounded-2xl p-6 flex flex-col justify-between gap-4"
                        >
                          <div className="flex flex-col gap-3">
                            <div className="text-xs font-mono text-slate-600">
                              {path.timeline} · {path.effortLevel} effort
                              {path.refinementNotes?.length
                                ? ` · ${path.refinementNotes.length} extra input(s) woven in`
                                : ''}
                            </div>
                            <h3 className="text-base font-bold text-slate-900">{path.label}</h3>

                            {path.biggerPicture && (
                              <div className="rounded-xl bg-teal-50/65 border border-teal-200/80 p-3.5 text-xs text-teal-950 leading-relaxed">
                                <div className="font-bold text-teal-900 mb-1">
                                  Bigger Picture
                                </div>
                                <p>{path.biggerPicture}</p>
                              </div>
                            )}

                            <p className="text-sm text-slate-700 leading-relaxed">{path.summary}</p>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/60">
                              {path.tradeOffs.length > 0 && (
                                <div>
                                  <div className="text-[11px] font-semibold text-slate-700 mb-1.5">
                                    Key Considerations &amp; Dependencies
                                  </div>
                                  <ul className="text-xs text-slate-600 space-y-1.5 leading-relaxed">
                                    {path.tradeOffs.map((t, i) => (
                                      <li key={i}>· {t}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {path.workarounds.length > 0 && (
                                <div>
                                  <div className="text-[11px] font-semibold text-slate-700 mb-1.5">
                                    Built-In Workarounds
                                  </div>
                                  <ul className="text-xs text-slate-600 space-y-1.5 leading-relaxed">
                                    {path.workarounds.map((w, i) => (
                                      <li key={i}>· {w}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>

                            {path.openQuestions && path.openQuestions.length > 0 && (
                              <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-2">
                                <div className="text-[11px] font-semibold text-slate-800">
                                  Follow-Up Questions to Clarify Further (click to load into your input below)
                                </div>
                                <div className="flex flex-col gap-1.5">
                                  {path.openQuestions.map((q, idx) => (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() => {
                                        setPathExtraInput((prev) =>
                                          prev.trim() ? `${prev.trim()}\n${q}: ` : `${q}: `,
                                        );
                                        document.getElementById('path-extra-input')?.focus();
                                      }}
                                      className="text-left text-xs text-teal-900 hover:text-teal-950 bg-white/65 hover:bg-white border border-white/80 rounded-lg px-3 py-2 transition-colors cursor-pointer"
                                    >
                                      · {q}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            )}

                            {path.needsExternalSynthesis && (
                              <div className="rounded-xl bg-amber-50/80 border border-amber-200/85 p-3.5 flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-start gap-2 text-xs text-amber-950 max-w-xl">
                                  <Zap className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
                                  <div>
                                    <div className="font-semibold">
                                      Synthesis Recommended · {path.suggestedProvider === 'claude' ? "Anthropic's Claude" : "Google's Gemini"}
                                    </div>
                                    <p className="text-amber-900 mt-0.5 leading-relaxed">
                                      {path.synthesisRecommendation ||
                                        'Your added requirements need live lookup or deep cloud analytical synthesis before finalizing. Synthesize with Zero-PII review and bring the result back here.'}
                                    </p>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEscalationModalState({
                                      goalNote: `Focused Path (${path.label}): ${path.synthesisRecommendation || path.biggerPicture || path.summary}${
                                        pathExtraInput.trim() ? `\nExtra input: ${pathExtraInput.trim()}` : ''
                                      }`,
                                      suggestedProvider: path.suggestedProvider,
                                      suggestedReason: path.synthesisRecommendation,
                                    })
                                  }
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-lg cursor-pointer whitespace-nowrap"
                                >
                                  <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>
                                    Synthesize via {path.suggestedProvider === 'claude' ? 'Claude' : 'Gemini'}
                                  </span>
                                </button>
                              </div>
                            )}

                            {path.refinementNotes && path.refinementNotes.length > 0 && (
                              <div className="text-[11px] text-slate-500 flex flex-col gap-1 pt-1">
                                <span className="font-semibold text-slate-700">Extra Inputs Added to This Path:</span>
                                {path.refinementNotes.map((note, idx) => (
                                  <div key={idx} className="text-slate-600">
                                    · {note.input}
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Interactive Extra Inputs & Drill-Down Box */}
                            <div className="pt-3 border-t border-white/60 flex flex-col gap-2.5">
                              <label htmlFor="path-extra-input" className="text-xs font-semibold text-slate-800">
                                Add Extra Inputs, Requirements, or Ask to Dig Deeper
                              </label>
                              <textarea
                                id="path-extra-input"
                                rows={3}
                                value={pathExtraInput}
                                onChange={(e) => setPathExtraInput(e.target.value)}
                                placeholder="Add new constraints, extra requirements, or ask the Private LLM to zoom out / dig deeper on a specific part..."
                                className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
                              />
                              <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={thinking || !pathExtraInput.trim()}
                                    onClick={() => void handleExpandFocusedPath()}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50/90 hover:bg-teal-100 disabled:opacity-50 border border-teal-200/80 rounded-lg cursor-pointer whitespace-nowrap"
                                  >
                                    <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Widen Path &amp; Bigger Picture</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={thinking}
                                    onClick={() => void handleDigDeeperBubbleFromPath()}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 glass-subpanel hover:bg-white/85 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                                  >
                                    <Sparkles className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                                    <span>Dig Deeper with Follow-Up Bubble</span>
                                  </button>
                                  {thinking && (
                                    <button
                                      type="button"
                                      onClick={handlePauseLocalLlm}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 bg-amber-50/90 hover:bg-amber-100 border border-amber-300/80 rounded-lg cursor-pointer whitespace-nowrap"
                                    >
                                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Pause</span>
                                    </button>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  disabled={thinking}
                                  onClick={() => void handleSelectPathAndBuildTasks(path)}
                                  className="px-4 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                                >
                                  <span className="tabular-nums">
                                    {thinking ? thinkingLabel : 'Select Path & Build How-To Tasks'}
                                  </span>
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actionable Task & "How Each Task Can Be Done" Blueprint */}
                {activeChallenge.stage === 'blueprint' && (
                  <div className="glass-panel rounded-2xl p-6 flex flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-lg font-bold text-slate-900">
                          Execution Blueprint · How Each Task Can Be Done
                        </h2>
                        <p className="text-xs text-slate-600">
                          Modify any step, toggle Daily Focus stars, or export as Markdown.
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            replaceChallenge({ ...activeChallenge, stage: 'choosing_path' })
                          }
                          className="text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer"
                        >
                          Review Path
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportChallengeMarkdown(activeChallenge)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 glass-subpanel hover:bg-white/75 rounded-lg cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Export Markdown</span>
                        </button>
                      </div>
                    </div>

                    <div className="divide-y divide-white/60 glass-subpanel rounded-2xl">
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
                              <div className="glass-subpanel rounded-xl p-3.5 flex flex-col gap-2.5">
                                <input
                                  type="text"
                                  value={editTaskTitle}
                                  onChange={(e) => setEditTaskTitle(e.target.value)}
                                  className="w-full rounded-lg glass-input px-3 py-1.5 text-xs font-semibold"
                                />
                                <textarea
                                  rows={4}
                                  value={editTaskStepsText}
                                  onChange={(e) => setEditTaskStepsText(e.target.value)}
                                  placeholder="One how-to step per line..."
                                  className="w-full rounded-lg glass-input px-3 py-2 text-xs"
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
                              <div className="ml-6 pl-3 border-l border-white/70 flex flex-col gap-2">
                                <ol className="list-decimal list-inside text-xs text-slate-700 space-y-1.5 leading-relaxed">
                                  {task.howToSteps.map((stepText, sIdx) => (
                                    <li key={sIdx}>{stepText}</li>
                                  ))}
                                </ol>
                                {task.workaroundNote && (
                                  <div className="text-xs text-amber-900 bg-amber-50/75 backdrop-blur-sm rounded-lg px-3 py-2">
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
                          className="sm:col-span-5 rounded-xl glass-input px-3 py-2 text-xs"
                        />
                        <input
                          type="text"
                          value={customTaskHowTo}
                          onChange={(e) => setCustomTaskHowTo(e.target.value)}
                          placeholder="How to do it (step summary)"
                          className="sm:col-span-5 rounded-xl glass-input px-3 py-2 text-xs"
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

                {/* Thread-to-Daily-Focus Events Card (What to Take Care Of, Do's, Don'ts, How-To) */}
                <div
                  id="daily-focus-events-section"
                  className="glass-panel rounded-2xl p-6 flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <CalendarCheck className="w-4 h-4 text-teal-800" aria-hidden="true" />
                        <span>Daily Focus Events · Take Care, Do&apos;s, Don&apos;ts &amp; How-To</span>
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Generate structured action events from this thread and click Go to Daily Focus to move them straight into your Daily Focus checklist.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeChallenge.tasks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => void handleSendAllToDailyFocus(activeChallenge)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50/80 backdrop-blur-sm hover:bg-teal-100/85 border border-teal-200/80 rounded-lg cursor-pointer"
                        >
                          <span>Send All &amp; Go to Daily Focus</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={generatingEvents}
                        onClick={handleGenerateDailyFocusEvents}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${generatingEvents ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                        <span>
                          {generatingEvents
                            ? `Private LLM thinking... (${formattedThinkingTime})`
                            : activeChallenge.tasks.length > 0
                              ? 'Regenerate Focus Events'
                              : 'Generate Daily Focus Events'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {eventsNotice && (
                    <div className="rounded-xl glass-subpanel px-3.5 py-2.5 text-xs text-slate-700">
                      {eventsNotice}
                    </div>
                  )}

                  {activeChallenge.tasks.length > 0 ? (
                    <div className="flex flex-col gap-3">
                      {activeChallenge.tasks.map((ev, idx) => (
                        <div
                          key={ev.id}
                          className="rounded-2xl glass-subpanel p-4 flex flex-col gap-3 text-xs"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="font-bold text-sm text-slate-900">
                                <span className="font-mono text-slate-500 mr-1.5">
                                  {String(idx + 1).padStart(2, '0')}.
                                </span>
                                {ev.title}
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5 font-mono tabular-nums">
                                {ev.eventWhen ? `${ev.eventWhen} · ` : ''}
                                {ev.phase} · {ev.estimatedTime} · {ev.priority} priority
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleToggleTaskDailyFocus(activeChallenge, ev.id)}
                                className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                                  ev.dailyFocus
                                    ? 'border-amber-300/80 bg-amber-50/80 text-amber-900'
                                    : 'border-white/75 bg-white/55 text-slate-700 hover:bg-white/85'
                                }`}
                              >
                                {ev.dailyFocus ? 'Pinned in Daily Focus' : 'Pin'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleGoToDailyFocusForTask(activeChallenge, ev.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                              >
                                <span>Go to Daily Focus</span>
                                <ArrowRight className="w-3 h-3" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {ev.takeCareOf && ev.takeCareOf.length > 0 && (
                            <div className="rounded-xl bg-white/55 border border-white/75 p-3">
                              <div className="font-semibold text-slate-800 mb-1">
                                What You Need to Take Care Of
                              </div>
                              <ul className="list-disc list-inside text-slate-700 space-y-1 leading-relaxed">
                                {ev.takeCareOf.map((item, i) => (
                                  <li key={i}>{item}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {((ev.dos && ev.dos.length > 0) || (ev.donts && ev.donts.length > 0)) && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              {ev.dos && ev.dos.length > 0 && (
                                <div className="rounded-xl bg-teal-50/65 border border-teal-200/75 p-3">
                                  <div className="font-semibold text-teal-950 mb-1">Do&apos;s</div>
                                  <ul className="list-disc list-inside text-teal-900 space-y-1 leading-relaxed">
                                    {ev.dos.map((d, i) => (
                                      <li key={i}>{d}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                              {ev.donts && ev.donts.length > 0 && (
                                <div className="rounded-xl bg-red-50/65 border border-red-200/75 p-3">
                                  <div className="font-semibold text-red-950 mb-1">Don&apos;ts</div>
                                  <ul className="list-disc list-inside text-red-900 space-y-1 leading-relaxed">
                                    {ev.donts.map((d, i) => (
                                      <li key={i}>{d}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}
                            </div>
                          )}

                          {ev.howToSteps.length > 0 && (
                            <div className="rounded-xl bg-white/55 border border-white/75 p-3">
                              <div className="font-semibold text-slate-800 mb-1">
                                How This Can Be Done
                              </div>
                              <ol className="list-decimal list-inside text-slate-700 space-y-1 leading-relaxed">
                                {ev.howToSteps.map((stepText, sIdx) => (
                                  <li key={sIdx}>{stepText}</li>
                                ))}
                              </ol>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-white/75 bg-white/35 px-4 py-5 text-center text-xs text-slate-600">
                      Click <span className="font-semibold text-slate-800">Generate Daily Focus Events</span> to turn this thread into actionable events with what to take care of, Do&apos;s, Don&apos;ts, and how-to steps.
                    </div>
                  )}
                </div>

                {/* Bottom Thread Summary — What We Discussed & Agreed Upon */}
                <div
                  id="thread-summary-section"
                  className="glass-panel rounded-2xl p-6 flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <FileText className="w-4 h-4 text-teal-800" aria-hidden="true" />
                        <span>Thread Summary · What We Discussed &amp; Agreed</span>
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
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
                          className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 glass-subpanel hover:bg-white/75 rounded-lg cursor-pointer"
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
                    <div className="rounded-xl glass-subpanel px-3.5 py-2.5 text-xs text-slate-700">
                      {summaryNotice}
                    </div>
                  )}

                  {activeChallenge.threadSummary ? (
                    <div className="flex flex-col gap-4">
                      <div className="rounded-xl bg-teal-50/70 backdrop-blur-md border border-teal-200/80 p-4">
                        <div className="text-xs font-semibold text-teal-900 mb-1">
                          Summary We Agreed Upon
                        </div>
                        <p className="text-sm text-slate-800 leading-relaxed">
                          {activeChallenge.threadSummary.overallAgreement}
                        </p>
                      </div>

                      <div className="divide-y divide-white/60 glass-subpanel rounded-2xl">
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

                      <div className="text-[11px] font-mono text-slate-500">
                        Generated via{' '}
                        {activeChallenge.threadSummary.generatedBy === 'local-llm'
                          ? 'Local Private LLM'
                          : 'Thread Record'}{' '}
                        · {new Date(activeChallenge.threadSummary.updatedAt).toLocaleString()}
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-white/75 bg-white/35 px-4 py-5 text-center text-xs text-slate-600">
                      Click <span className="font-semibold text-slate-800">Thread Summary</span> to generate a complete item-by-item summary of everything discussed and agreed upon in this thread.
                    </div>
                  )}
                </div>
              </div>
            )}

            {view === 'daily' && (
              <div className="glass-panel rounded-2xl p-6 max-w-4xl flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-bold text-slate-900">Daily Focus Checklist</h1>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Actionable events sent from your threads—complete with what to take care of, Do&apos;s, Don&apos;ts, and step-by-step how-to guides.
                    </p>
                  </div>
                  {!payload.googleSyncConfig?.enabled && (
                    <button
                      type="button"
                      onClick={() => navigateToView('settings')}
                      className="text-xs font-medium text-teal-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Enable Google Sync in Settings
                    </button>
                  )}
                </div>

                {/* Google Sync Prompt at the top of Daily Focus when Google Sync is enabled */}
                {payload.googleSyncConfig?.enabled && (
                  <div className="rounded-2xl glass-subpanel p-4 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900">
                          Do you want to sync with Google Tasks?
                        </div>
                        <div className="text-xs text-slate-600 mt-0.5">
                          {googleAccessToken ? (
                            <>
                              Connected{googleUser?.email ? ` as ${googleUser.email}` : ''} · List:{' '}
                              <span className="font-medium text-slate-800">
                                {payload.googleSyncConfig.taskListTitle || 'My Tasks'}
                              </span>
                              {payload.googleSyncConfig.lastSyncedAt && (
                                <span className="font-mono tabular-nums">
                                  {' '}
                                  · Last synced {new Date(payload.googleSyncConfig.lastSyncedAt).toLocaleTimeString()}
                                </span>
                              )}
                            </>
                          ) : (
                            <span>
                              Sign in with your Google account to review and sync sanitized Daily Focus titles with Google Tasks.
                              {!effectiveCustomGoogleClientId && (
                                <button
                                  type="button"
                                  onClick={() => navigateToView('settings')}
                                  className="ml-1.5 text-teal-800 font-semibold hover:underline cursor-pointer"
                                >
                                  Using default OAuth client — set your own in Settings →
                                </button>
                              )}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {googleAuthChecking ? (
                          <div className="h-9 w-40 rounded-lg bg-white/60 animate-pulse" />
                        ) : !googleAccessToken ? (
                          <GoogleSignInButton
                            onClick={() => void handleConnectGoogleAccount()}
                            disabled={googleSigningIn}
                            label={googleSigningIn ? 'Connecting Google...' : 'Sign in with Google'}
                          />
                        ) : (
                          <button
                            type="button"
                            disabled={preparingGoogleSync}
                            onClick={() => void handlePrepareGoogleTasksSync()}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-55 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${preparingGoogleSync ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                            <span>
                              {preparingGoogleSync ? 'Checking Google Tasks...' : 'Sync with Google Tasks'}
                            </span>
                          </button>
                        )}
                      </div>
                    </div>

                    {googleSyncNotice && (
                      <div className="text-xs font-medium text-teal-900 bg-teal-50/75 border border-teal-200/80 rounded-lg px-3 py-2">
                        {googleSyncNotice}
                      </div>
                    )}
                    {(googleSyncError || googleAuthError) && !googleDomainIssue && (
                      <div className="text-xs font-medium text-red-800 bg-red-50/80 border border-red-200/80 rounded-lg px-3 py-2">
                        {googleSyncError || googleAuthError}
                      </div>
                    )}
                    {googleDomainIssue && (
                      <div className="rounded-xl bg-amber-50/80 border border-amber-200/90 p-3.5 flex flex-col gap-2.5 text-xs text-amber-950">
                        <div className="font-semibold">
                          Authorize {googleDomainIssue.origin} for Google Sync
                        </div>
                        <p className="leading-relaxed text-amber-900">
                          Add <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded">{googleDomainIssue.hostname}</code> to Firebase Authentication Authorized Domains and <code className="font-mono bg-white/80 px-1.5 py-0.5 rounded">{googleDomainIssue.origin}</code> under Authorized JavaScript origins on your Google OAuth Client.
                        </p>
                        {googleAuthError && (
                          <div className="text-[11px] font-medium text-red-800">{googleAuthError}</div>
                        )}
                        <div className="flex flex-wrap items-center gap-2">
                          {googleDomainIssue.canRetryDirectGis && (
                            <button
                              type="button"
                              disabled={googleSigningIn}
                              onClick={() => void handleConnectGoogleDirectFallback()}
                              className="px-3 py-1.5 font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-55 rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              {googleSigningIn ? 'Connecting...' : 'Try Direct Google Sign-In'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(googleDomainIssue.origin);
                                setCopiedDomainName(true);
                                setTimeout(() => setCopiedDomainName(false), 1800);
                              } catch {
                                // Ignore clipboard failure
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-slate-800 bg-white/85 hover:bg-white border border-amber-300/80 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            {copiedDomainName ? <Check className="w-3 h-3 text-teal-700" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedDomainName ? 'Copied Origin' : `Copy ${googleDomainIssue.origin}`}</span>
                          </button>
                          <a
                            href={`https://console.firebase.google.com/project/${googleDomainIssue.projectId}/authentication/settings`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-teal-900 bg-white/85 hover:bg-white border border-amber-300/80 rounded-lg whitespace-nowrap"
                          >
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            <span>Firebase Authorized Domains</span>
                          </a>
                          <a
                            href={
                              googleDomainIssue.oAuthClientId
                                ? `https://console.cloud.google.com/apis/credentials/oauthclient/${googleDomainIssue.oAuthClientId}?project=${googleDomainIssue.projectId}`
                                : `https://console.cloud.google.com/apis/credentials?project=${googleDomainIssue.projectId}`
                            }
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-3 py-1.5 font-medium text-slate-700 bg-white/85 hover:bg-white border border-amber-300/80 rounded-lg whitespace-nowrap"
                          >
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            <span>Google OAuth Client Origins</span>
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Quick Daily Focus To-Do Input */}
                <form onSubmit={handleAddQuickDailyTodo} className="flex flex-wrap items-center gap-2">
                  <label htmlFor="quick-daily-todo" className="sr-only">
                    Add a Daily Focus to-do
                  </label>
                  <input
                    id="quick-daily-todo"
                    type="text"
                    value={quickDailyTodoTitle}
                    onChange={(e) => setQuickDailyTodoTitle(e.target.value)}
                    placeholder="Add a Daily Focus to-do directly..."
                    className="flex-1 min-w-[220px] rounded-xl glass-input px-3.5 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={!quickDailyTodoTitle.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-teal-900 bg-teal-50/85 hover:bg-teal-100/90 border border-teal-200/80 disabled:opacity-45 rounded-xl cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Add To-Do</span>
                  </button>
                </form>

                {allDailyTasks.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-600">
                    No events pinned to Daily Focus yet. Add a to-do above, sync from Google Tasks, or open a thread and send Daily Focus events here.
                  </div>
                ) : (
                  <div className="divide-y divide-white/60 glass-subpanel rounded-2xl">
                    {allDailyTasks.map(({ challenge, task }) => {
                      const expanded = expandedTaskIds.includes(task.id);
                      const formatEventBrief = () =>
                        [
                          `EVENT: ${task.title}`,
                          `Thread: ${challenge.title}${task.eventWhen ? ` · ${task.eventWhen}` : ''} · ${task.estimatedTime}`,
                          ...(task.takeCareOf && task.takeCareOf.length > 0
                            ? ['', 'Take Care Of:', ...task.takeCareOf.map((x) => `- ${x}`)]
                            : []),
                          ...(task.dos && task.dos.length > 0
                            ? ['', "Do's:", ...task.dos.map((x) => `- ${x}`)]
                            : []),
                          ...(task.donts && task.donts.length > 0
                            ? ['', "Don'ts:", ...task.donts.map((x) => `- ${x}`)]
                            : []),
                          ...(task.howToSteps.length > 0
                            ? ['', 'How This Can Be Done:', ...task.howToSteps.map((s, i) => `${i + 1}. ${s}`)]
                            : []),
                        ].join('\n');

                      return (
                        <div key={task.id} className="p-4 flex flex-col gap-3">
                          <div className="flex flex-wrap items-start justify-between gap-3">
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
                                <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                                  {challenge.title}
                                  {task.eventWhen ? ` · ${task.eventWhen}` : ''} · {task.estimatedTime} · {task.priority}
                                  {task.googleTaskId ? ' · Google Tasks synced' : ''}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(formatEventBrief());
                                    setCopiedEventId(task.id);
                                    setTimeout(() => setCopiedEventId(null), 1800);
                                  } catch {
                                    // Ignore clipboard block
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md cursor-pointer"
                              >
                                {copiedEventId === task.id ? (
                                  <>
                                    <Check className="w-3 h-3 text-teal-700" aria-hidden="true" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" aria-hidden="true" />
                                    <span>Copy Event</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleTaskDailyFocus(challenge, task.id)}
                                className="px-2 py-1 text-xs text-slate-500 hover:text-red-700 cursor-pointer"
                              >
                                Unpin
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleExpandTask(task.id)}
                                className="text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                              >
                                {expanded ? 'Hide details' : 'Show Take Care, Do’s & How-To'}
                              </button>
                            </div>
                          </div>

                          {expanded && (
                            <div className="ml-6 flex flex-col gap-2.5 text-xs">
                              {task.takeCareOf && task.takeCareOf.length > 0 && (
                                <div className="rounded-xl bg-white/55 border border-white/75 p-3">
                                  <div className="font-semibold text-slate-800 mb-1">
                                    What You Need to Take Care Of
                                  </div>
                                  <ul className="list-disc list-inside text-slate-700 space-y-1">
                                    {task.takeCareOf.map((item, idx) => (
                                      <li key={idx}>{item}</li>
                                    ))}
                                  </ul>
                                </div>
                              )}

                              {((task.dos && task.dos.length > 0) || (task.donts && task.donts.length > 0)) && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  {task.dos && task.dos.length > 0 && (
                                    <div className="rounded-xl bg-teal-50/65 border border-teal-200/75 p-3">
                                      <div className="font-semibold text-teal-950 mb-1">Do&apos;s</div>
                                      <ul className="list-disc list-inside text-teal-900 space-y-1">
                                        {task.dos.map((d, idx) => (
                                          <li key={idx}>{d}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                  {task.donts && task.donts.length > 0 && (
                                    <div className="rounded-xl bg-red-50/65 border border-red-200/75 p-3">
                                      <div className="font-semibold text-red-950 mb-1">Don&apos;ts</div>
                                      <ul className="list-disc list-inside text-red-900 space-y-1">
                                        {task.donts.map((d, idx) => (
                                          <li key={idx}>{d}</li>
                                        ))}
                                      </ul>
                                    </div>
                                  )}
                                </div>
                              )}

                              {task.howToSteps.length > 0 && (
                                <div className="rounded-xl bg-white/55 border border-white/75 p-3">
                                  <div className="font-semibold text-slate-800 mb-1">
                                    How This Can Be Done
                                  </div>
                                  <ol className="list-decimal list-inside text-slate-700 space-y-1">
                                    {task.howToSteps.map((s, idx) => (
                                      <li key={idx}>{s}</li>
                                    ))}
                                  </ol>
                                </div>
                              )}

                              {task.workaroundNote && (
                                <div className="text-amber-900 bg-amber-50/75 backdrop-blur-sm rounded-lg px-3 py-2">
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
                )}
              </div>
            )}

            {view === 'escalations' && (() => {
              const allAuditEntries = payload.challenges
                .flatMap((ch) =>
                  ch.escalationHistory.map((esc) => ({
                    challengeId: ch.id,
                    challengeTitle: ch.title,
                    record: esc,
                  })),
                )
                .sort(
                  (a, b) =>
                    new Date(b.record.createdAt).getTime() - new Date(a.record.createdAt).getTime(),
                );

              const totalInputTokens = allAuditEntries.reduce(
                (sum, item) => sum + (item.record.inputTokens ?? 0),
                0,
              );
              const totalOutputTokens = allAuditEntries.reduce(
                (sum, item) => sum + (item.record.outputTokens ?? 0),
                0,
              );
              const totalAllTokens = allAuditEntries.reduce(
                (sum, item) =>
                  sum +
                  (item.record.totalTokens ??
                    (item.record.inputTokens ?? 0) + (item.record.outputTokens ?? 0)),
                0,
              );

              if (!escalationsAuditUnlocked) {
                return (
                  <div className="glass-panel rounded-2xl p-6 max-w-xl flex flex-col gap-4">
                    <div className="flex items-start gap-3">
                      <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <h1 className="text-lg font-bold text-slate-900">
                          Authenticator Code Required for Escalations Audit
                        </h1>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          This audit report contains exact outbound Zero-PII prompts, provider responses, timestamps, latency, and token metrics across your vault. Unlocking grants one-time view access for this visit only—leaving the Escalations tab immediately re-locks it, and every outbound handoff still requires its own fresh 6-digit OTP verification.
                        </p>
                      </div>
                    </div>

                    {!totpEnabled || escalationsNeedsTotpSetup ? (
                      <div className="flex flex-col gap-3">
                        <div className="rounded-xl border border-amber-200/80 bg-amber-50/65 px-3.5 py-2.5 text-xs text-amber-950 leading-relaxed">
                          <span className="font-semibold">Authenticator Setup Needed: </span>
                          Bind your Authenticator app once below to unlock Escalations audit records with 6-digit OTP verification.
                        </div>
                        <AuthenticatorEnrollmentPanel
                          token={token}
                          totpEnabled={totpEnabled}
                          onEnrolled={() => {
                            onTotpEnrolled();
                            setEscalationsNeedsTotpSetup(false);
                          }}
                        />
                      </div>
                    ) : (
                      <form onSubmit={handleUnlockEscalationsAudit} className="flex flex-col gap-3">
                        <div>
                          <label
                            htmlFor="escalations-unlock-totp"
                            className="block text-xs font-semibold text-slate-700 mb-1.5"
                          >
                            6-Digit Authenticator Code
                          </label>
                          <div className="relative">
                            <Smartphone
                              className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                              aria-hidden="true"
                            />
                            <input
                              id="escalations-unlock-totp"
                              type="text"
                              required
                              autoFocus
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              value={escalationsTotpCode}
                              onChange={(e) =>
                                setEscalationsTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                              }
                              placeholder="123456"
                              className="w-full rounded-xl glass-input pl-9 pr-3.5 py-2.5 text-sm font-mono tracking-widest"
                            />
                          </div>
                        </div>

                        {escalationsUnlockError && (
                          <div className="rounded-xl bg-red-50/75 backdrop-blur-md border border-red-200/80 px-3.5 py-2 text-xs text-red-800">
                            {escalationsUnlockError}
                          </div>
                        )}

                        <div className="flex items-center justify-end gap-2.5">
                          <button
                            type="submit"
                            disabled={verifyingEscalations || escalationsTotpCode.length !== 6}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                          >
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {verifyingEscalations ? 'Verifying OTP...' : 'Unlock Escalations Audit'}
                            </span>
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              }

              return (
                <div className="flex flex-col gap-5 max-w-4xl">
                  <div className="glass-panel rounded-2xl p-6 flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-teal-800 mb-1">
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>One-time OTP visit unlocked · Auto-locks when leaving this tab</span>
                      </div>
                      <h1 className="text-xl font-bold text-slate-900">
                        Outbound Escalations Audit Report
                      </h1>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        Every approved Zero-PII cloud handoff across your encrypted vault, including provider, model, exact timestamps, latency, token usage, and full prompt/response transcripts.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEscalationsAuditUnlocked(false);
                        setEscalationsTotpCode('');
                        setExpandedAuditIds([]);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 glass-subpanel hover:bg-white/80 rounded-lg cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Lock Escalations</span>
                    </button>
                  </div>

                  {/* Summary Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="glass-subpanel rounded-2xl px-4 py-3">
                      <div className="text-[11px] font-medium text-slate-500">Outbound Handoffs</div>
                      <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                        {allAuditEntries.length}
                      </div>
                    </div>
                    <div className="glass-subpanel rounded-2xl px-4 py-3">
                      <div className="text-[11px] font-medium text-slate-500">Input Tokens Sent</div>
                      <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                        {totalInputTokens.toLocaleString()}
                      </div>
                    </div>
                    <div className="glass-subpanel rounded-2xl px-4 py-3">
                      <div className="text-[11px] font-medium text-slate-500">Output Tokens Recv</div>
                      <div className="text-lg font-bold text-slate-900 tabular-nums mt-0.5">
                        {totalOutputTokens.toLocaleString()}
                      </div>
                    </div>
                    <div className="glass-subpanel rounded-2xl px-4 py-3">
                      <div className="text-[11px] font-medium text-slate-500">Total Cloud Tokens</div>
                      <div className="text-lg font-bold text-teal-900 tabular-nums mt-0.5">
                        {totalAllTokens.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  {allAuditEntries.length === 0 ? (
                    <div className="glass-panel rounded-2xl p-8 text-center text-xs text-slate-500">
                      No outbound cloud handoffs have been approved yet. When you approve a Zero-PII handoff to Gemini or Claude, its timestamp, latency, token usage, and exact transcript will appear here.
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {allAuditEntries.map(({ challengeTitle, record }) => {
                        const isExpanded = expandedAuditIds.includes(record.id);
                        const hasTokenTelemetry =
                          record.inputTokens !== undefined ||
                          record.outputTokens !== undefined ||
                          record.totalTokens !== undefined;
                        return (
                          <div
                            key={record.id}
                            className="glass-panel rounded-2xl p-4 flex flex-col gap-3 text-xs"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="flex flex-col gap-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-bold text-slate-900">
                                    {formatProviderDisplayName(record.provider)}
                                  </span>
                                  {record.model && (
                                    <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-white/75 border border-white/80 text-slate-700">
                                      {record.model}
                                    </span>
                                  )}
                                  <span className="text-[11px] text-slate-500">
                                    · Thread: <span className="font-medium text-slate-700">{challengeTitle}</span>
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 tabular-nums">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-slate-400" aria-hidden="true" />
                                    {new Date(record.createdAt).toLocaleString()}
                                  </span>
                                  <span>
                                    Duration:{' '}
                                    <span className="font-semibold text-slate-800">
                                      {record.latencyMs !== undefined
                                        ? `${(record.latencyMs / 1000).toFixed(2)}s (${record.latencyMs} ms)`
                                        : 'Not recorded'}
                                    </span>
                                  </span>
                                  <span>
                                    Tokens:{' '}
                                    <span className="font-semibold text-slate-800">
                                      {hasTokenTelemetry
                                        ? `${record.inputTokens ?? 0} in · ${record.outputTokens ?? 0} out · ${
                                            record.totalTokens ??
                                            (record.inputTokens ?? 0) + (record.outputTokens ?? 0)
                                          } total${record.tokensEstimated ? ' (est.)' : ''}`
                                        : 'Not recorded'}
                                    </span>
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedAuditIds((prev) =>
                                    prev.includes(record.id)
                                      ? prev.filter((id) => id !== record.id)
                                      : [...prev, record.id],
                                  )
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-slate-800 glass-subpanel hover:bg-white/80 rounded-lg cursor-pointer shrink-0"
                              >
                                <Eye className="w-3.5 h-3.5 text-teal-700" aria-hidden="true" />
                                <span>{isExpanded ? 'Hide Transcript' : 'View Exact Prompt & Response'}</span>
                              </button>
                            </div>

                            {isExpanded && (
                              <div className="pt-2 border-t border-white/60 flex flex-col gap-3">
                                <div>
                                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                                    Exact Zero-PII Prompt Sent
                                  </div>
                                  <pre className="rounded-xl bg-white/75 border border-white/85 p-3 text-xs font-mono text-slate-900 whitespace-pre-wrap break-words leading-relaxed max-h-56 overflow-y-auto">
                                    {record.literalPrompt}
                                  </pre>
                                </div>
                                <div>
                                  <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                                    Exact Provider Response Received
                                  </div>
                                  <pre className="rounded-xl bg-white/75 border border-white/85 p-3 text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed max-h-64 overflow-y-auto font-sans">
                                    {record.responseText}
                                  </pre>
                                </div>
                                {record.groundingLinks && record.groundingLinks.length > 0 && (
                                  <div className="flex flex-col gap-1">
                                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                      Live Grounding Sources
                                    </div>
                                    <div className="flex flex-wrap gap-2">
                                      {record.groundingLinks.map((link, idx) => (
                                        <a
                                          key={idx}
                                          href={link.uri}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 hover:underline bg-white/70 border border-white/80 rounded-md px-2 py-1"
                                        >
                                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                          <span className="truncate max-w-xs">{link.title || link.uri}</span>
                                        </a>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

            {view === 'settings' && (() => {
              const customBySection = new Map<string, typeof payload.profile.customFacts>();
              for (const fact of payload.profile.customFacts) {
                const secKey = (fact.section?.trim() || 'Additional Personal Facts').toLowerCase();
                const list = customBySection.get(secKey) ?? [];
                list.push(fact);
                customBySection.set(secKey, list);
              }
              const consumedCustomKeys = new Set<string>();

              const formattedProfileText = [
                `FRESH BREATH — STANDARD PROFILE (${username})`,
                `Last Manual Upgrade: ${new Date(payload.profile.updatedAt).toLocaleString()}`,
                '------------------------------------------------------------',
                ...PROFILE_SECTIONS.flatMap((section) => {
                  const secQuestions = PROFILE_QUESTIONS.filter((q) => q.section === section.id);
                  const matchingCustom = customBySection.get(section.title.toLowerCase()) ?? [];
                  if (matchingCustom.length > 0) {
                    consumedCustomKeys.add(section.title.toLowerCase());
                  }
                  return [
                    '',
                    `${section.indexLabel}. ${section.title.toUpperCase()}`,
                    ...secQuestions.map((q) => {
                      const skipped = payload.profile.skippedIds.includes(q.id);
                      const val = formatAnswerValue(payload.profile.answers[q.id]);
                      const display = skipped ? '[Skipped]' : val || '[Not provided]';
                      return `Q${String(q.number).padStart(2, '0')}. ${q.prompt}\n    -> ${display}`;
                    }),
                    ...matchingCustom.map(
                      (f) => `- ${f.label}: ${f.value} (${f.privacyPolicy})`,
                    ),
                  ];
                }),
                ...(() => {
                  const lines: string[] = [];
                  for (const [secKey, facts] of customBySection.entries()) {
                    if (consumedCustomKeys.has(secKey)) continue;
                    const displayTitle = (facts[0]?.section?.trim() || 'Additional Personal Facts').toUpperCase();
                    lines.push('', displayTitle);
                    for (const f of facts) {
                      lines.push(`- ${f.label}: ${f.value} (${f.privacyPolicy})`);
                    }
                  }
                  return lines;
                })(),
              ].join('\n');

              return (
              <div className="flex flex-col gap-5 max-w-3xl">
                {/* Settings > Profile & Encrypted Vault */}
                <div className="glass-panel rounded-2xl p-6 flex flex-col gap-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h1 className="text-xl font-bold text-slate-900">
                        Profile & Encrypted Vault
                      </h1>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        Account <span className="font-mono text-slate-700">{username}</span> ·{' '}
                        {Object.keys(payload.profile.answers).length} Standard Profile answers ·{' '}
                        {payload.profile.customFacts.length} custom facts ·{' '}
                        {payload.challenges.length} thread(s) encrypted on disk.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleDownloadEncryptedVault}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 glass-subpanel hover:bg-white/80 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Backup Encrypted Vault (.fbvault)</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowProfileUpdateModal(true)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50/80 backdrop-blur-sm hover:bg-teal-100/85 border border-teal-200/80 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        <UserCog className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Upgrade Standard Profile</span>
                      </button>
                    </div>
                  </div>

                  {/* One-Liner Authenticator App Status */}
                  <div className="pt-4 border-t border-white/60 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-xs">
                        <Smartphone className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                        <span className="font-semibold text-slate-900">Authenticator App:</span>
                        <span
                          className={`font-semibold ${
                            totpEnabled ? 'text-teal-800' : 'text-amber-800'
                          }`}
                        >
                          {totpEnabled ? 'Paired' : 'Not paired'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowAuthenticatorSetupInSettings((prev) => !prev)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 glass-subpanel hover:bg-white/80 rounded-lg cursor-pointer"
                      >
                        {showAuthenticatorSetupInSettings
                          ? 'Hide'
                          : totpEnabled
                            ? 'Re-pair'
                            : 'Pair Authenticator'}
                      </button>
                    </div>

                    {showAuthenticatorSetupInSettings && (
                      <AuthenticatorEnrollmentPanel
                        token={token}
                        totpEnabled={totpEnabled}
                        onEnrolled={onTotpEnrolled}
                      />
                    )}
                  </div>

                  {/* OTP-Protected Standard Profile & Inferred Profile (Max 5 Weekly Encrypted Snapshots) */}
                  <div className="pt-4 border-t border-white/60 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-slate-900">
                          Standard Profile &amp; Inferred Profile
                        </h2>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                          Standard Profile grows only from intentional manual upgrades. Inferred Profile saves up to 5 encrypted weekly snapshots (~1 month) so you can roll back any one-time activity.
                        </p>
                      </div>

                      {!profileViewUnlocked && !profileViewPromptOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setProfileViewPromptOpen(true);
                            setViewError(null);
                            setViewTotpCode('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 glass-subpanel hover:bg-white/80 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Open Profiles &amp; Snapshots</span>
                        </button>
                      )}

                      {profileViewUnlocked && (
                        <button
                          type="button"
                          onClick={() => {
                            setProfileViewUnlocked(false);
                            setProfileViewPromptOpen(false);
                            setPendingCopy2Action(null);
                            setCopy2Notice(null);
                            setViewTotpCode('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Lock Profiles</span>
                        </button>
                      )}
                    </div>

                    {profileViewPromptOpen && !profileViewUnlocked && (
                      !totpEnabled || viewNeedsTotpSetup ? (
                        <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-3">
                          <div className="text-xs text-amber-950 font-medium">
                            Pair your Authenticator app first to unlock Standard Profile &amp; Inferred Profile.
                          </div>
                          <AuthenticatorEnrollmentPanel
                            token={token}
                            totpEnabled={totpEnabled}
                            onEnrolled={() => {
                              onTotpEnrolled();
                              setViewNeedsTotpSetup(false);
                            }}
                          />
                        </div>
                      ) : (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (viewTotpCode.trim().length !== 6) {
                              setViewError('Enter your 6-digit Authenticator OTP.');
                              return;
                            }
                            setViewError(null);
                            setVerifyingView(true);
                            try {
                              await verifyTotpOnServer(token, viewTotpCode.trim());
                              setProfileViewUnlocked(true);
                              setProfileViewPromptOpen(false);
                              setViewTotpCode('');
                            } catch (err) {
                              if (err instanceof SensitiveUnlockError && err.needsTotpSetup) {
                                setViewNeedsTotpSetup(true);
                              }
                              setViewError(
                                err instanceof Error ? err.message : 'Invalid 6-digit Authenticator code.',
                              );
                            } finally {
                              setVerifyingView(false);
                            }
                          }}
                          className="rounded-xl glass-subpanel p-4 flex flex-col gap-3"
                        >
                          <label
                            htmlFor="view-profile-totp"
                            className="text-xs font-semibold text-slate-800"
                          >
                            Requires 6-digit Authenticator OTP to inspect profiles and snapshots
                          </label>
                          <div className="relative">
                            <Smartphone className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                            <input
                              id="view-profile-totp"
                              type="text"
                              required
                              autoFocus
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              value={viewTotpCode}
                              onChange={(e) => setViewTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="123456"
                              className="w-full rounded-xl glass-input pl-9 pr-3.5 py-2 text-sm font-mono tracking-widest"
                            />
                          </div>

                          {viewError && (
                            <div className="text-xs font-medium text-red-700">{viewError}</div>
                          )}

                          <div className="flex items-center justify-end gap-2.5">
                            <button
                              type="button"
                              disabled={verifyingView}
                              onClick={() => {
                                setProfileViewPromptOpen(false);
                                setViewTotpCode('');
                                setViewError(null);
                              }}
                              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={verifyingView || viewTotpCode.length !== 6}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
                            >
                              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{verifyingView ? 'Verifying OTP...' : 'Unlock Profiles'}</span>
                            </button>
                          </div>
                        </form>
                      )
                    )}

                    {profileViewUnlocked && (
                      <div className="flex flex-col gap-3">
                        {/* Separate Portable Profile Export File (.fbprofile.json) */}
                        <div className="rounded-xl glass-subpanel px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
                          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={exportIncludeCopy2}
                              onChange={(e) => setExportIncludeCopy2(e.target.checked)}
                              className="rounded border-slate-300 text-teal-700"
                            />
                            <span>
                              Include Inferred Profile &amp; weekly snapshots in portable <code className="font-mono">.fbprofile.json</code> file
                            </span>
                          </label>
                          <button
                            type="button"
                            onClick={handleDownloadPortableBackup}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-teal-900 bg-teal-50/85 border border-teal-200/80 hover:bg-teal-100/85 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Export Portable Profile (.fbprofile.json)</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/70 pb-2">
                          <div className="flex items-center gap-1.5 p-1 glass-subpanel rounded-xl">
                            <button
                              type="button"
                              onClick={() => setProfileViewTab('copy1')}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                                profileViewTab === 'copy1'
                                  ? 'bg-white/95 text-slate-900 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Standard Profile
                            </button>
                            <button
                              type="button"
                              onClick={() => setProfileViewTab('copy2')}
                              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                                profileViewTab === 'copy2'
                                  ? 'bg-white/95 text-slate-900 shadow-xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              Inferred Profile ({currentInferredProfile.facts.length}) · Snapshots ({currentWeeklyVersions.length}/5)
                            </button>
                          </div>

                          {profileViewTab === 'copy1' && (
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
                                  <span>Copied Standard Profile</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Copy Standard Profile</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        {profileViewTab === 'copy1' && (
                          <pre className="rounded-xl glass-code text-slate-100 p-4 text-xs leading-relaxed font-mono overflow-x-auto max-h-[380px] whitespace-pre-wrap break-words">
                            {formattedProfileText}
                          </pre>
                        )}

                        {profileViewTab === 'copy2' && (
                          <div className="flex flex-col gap-4">
                            {copy2Notice && (
                              <div className="rounded-xl border border-teal-200/80 bg-teal-50/75 px-3.5 py-2.5 text-xs text-teal-950 font-medium">
                                {copy2Notice}
                              </div>
                            )}

                            {/* Ignore Recent Learning / Rollback Inferred Profile Controls */}
                            <div className="rounded-xl border border-amber-200/80 bg-amber-50/65 p-3.5 flex flex-col gap-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div>
                                  <div className="text-xs font-bold text-amber-950">
                                    Roll Back Inferred Profile
                                  </div>
                                  <p className="text-[11px] text-amber-900 mt-0.5">
                                    Discard recent one-time activity inferred this week or month. Your Standard Profile is never touched.
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={currentInferredProfile.facts.length === 0 && currentWeeklyVersions.length === 0}
                                    onClick={() => setPendingCopy2Action('ignore-week')}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-amber-950 bg-white/80 hover:bg-white border border-amber-300/80 disabled:opacity-45 rounded-lg cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Ignore Last Week</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={currentInferredProfile.facts.length === 0 && currentWeeklyVersions.length === 0}
                                    onClick={() => setPendingCopy2Action('ignore-month')}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-900 bg-white/80 hover:bg-white border border-red-300/80 disabled:opacity-45 rounded-lg cursor-pointer"
                                  >
                                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                                    <span>Ignore Last Month</span>
                                  </button>
                                </div>
                              </div>

                              {(pendingCopy2Action === 'ignore-week' ||
                                pendingCopy2Action === 'ignore-month') && (
                                <div className="rounded-lg bg-white/85 border border-amber-300/80 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                                  <span className="font-medium text-slate-900">
                                    Roll back Inferred Profile by discarding items learned in the{' '}
                                    {pendingCopy2Action === 'ignore-week' ? 'last week' : 'last month'}?
                                  </span>
                                  <div className="flex items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => setPendingCopy2Action(null)}
                                      className="px-2.5 py-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleIgnoreRecentWindow(
                                          pendingCopy2Action === 'ignore-week' ? 7 : 30,
                                        )
                                      }
                                      className="px-3 py-1 font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md cursor-pointer"
                                    >
                                      Confirm Rollback
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            {/* Active Inferred Profile Facts */}
                            <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-2">
                              <div className="text-xs font-bold text-slate-900">
                                Active Inferred Profile ({currentInferredProfile.facts.length} items)
                              </div>
                              {currentInferredProfile.facts.length === 0 ? (
                                <div className="text-xs text-slate-500 py-2">
                                  No items in your Inferred Profile yet. Click the <span className="font-semibold">Infer the profile</span> icon on the top bar when items are queued.
                                </div>
                              ) : (
                                <div className="divide-y divide-white/60 max-h-60 overflow-y-auto">
                                  {currentInferredProfile.facts.map((fact) => (
                                    <div
                                      key={fact.id}
                                      className="py-2 flex items-start justify-between gap-3 text-xs"
                                    >
                                      <div className="min-w-0">
                                        <div className="font-semibold text-slate-900">
                                          [{fact.section}] {fact.label}
                                        </div>
                                        <div className="text-slate-700 mt-0.5 leading-relaxed">
                                          {fact.value}
                                        </div>
                                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                                          Inferred Profile · {fact.weekKey} · {fact.confidence} confidence · {fact.sourceSummary}
                                        </div>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteSingleInferred(fact.id)}
                                        aria-label={`Delete inferred ${fact.label}`}
                                        className="p-1.5 text-slate-400 hover:text-red-700 rounded-md shrink-0 cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Monthly Encrypted Weekly Snapshots (Max 5) */}
                            <div className="rounded-xl glass-subpanel p-3.5 flex flex-col gap-2">
                              <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                                <History className="w-3.5 h-3.5 text-teal-800" aria-hidden="true" />
                                <span>Inferred Profile Encrypted Weekly Snapshots (Max 5 · ~1 Month)</span>
                              </div>
                              {currentWeeklyVersions.length === 0 ? (
                                <div className="text-xs text-slate-500 py-1">
                                  Encrypted weekly snapshots appear each week when you run Infer Profile (capped at 5 snapshots for a rolling month).
                                </div>
                              ) : (
                                <div className="divide-y divide-white/60">
                                  {currentWeeklyVersions.slice(0, 5).map((ver) => {
                                    const confirmingThis = pendingCopy2Action === `revert:${ver.weekKey}`;
                                    return (
                                      <div
                                        key={ver.weekKey}
                                        className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                                      >
                                        <div>
                                          <div className="font-semibold text-slate-900">
                                            Inferred Profile · {ver.weekLabel}
                                          </div>
                                          <div className="text-[11px] text-slate-500">
                                            {ver.snapshotFacts.length} item(s) · {ver.itemsLearnedCount} learned in this week · encrypted on disk
                                          </div>
                                        </div>

                                        {confirmingThis ? (
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setPendingCopy2Action(null)}
                                              className="px-2 py-1 text-slate-600 hover:text-slate-900 cursor-pointer"
                                            >
                                              Cancel
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => void handleRevertToWeek(ver.weekKey)}
                                              className="px-2.5 py-1 font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-md cursor-pointer"
                                            >
                                              Confirm Switch
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setPendingCopy2Action(`revert:${ver.weekKey}`)
                                            }
                                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-teal-900 bg-teal-50/80 border border-teal-200/80 hover:bg-teal-100/85 rounded-lg cursor-pointer"
                                          >
                                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                            <span>Use This Snapshot</span>
                                          </button>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Authenticator-Protected Delete Profile & Vault */}
                  <div className="pt-4 border-t border-white/60 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-red-900">
                          Delete Profile & Vault
                        </h2>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Permanently erase all captured profile answers, threads, bubbles, and your encrypted vault file. Requires your 6-digit Authenticator code.
                        </p>
                      </div>
                      {!confirmDeleteOpen && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDeleteOpen(true);
                            setDeleteError(null);
                            setDeleteTotpCode('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-800 bg-red-50/80 backdrop-blur-sm hover:bg-red-100/85 border border-red-200/80 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Delete Profile</span>
                        </button>
                      )}
                    </div>

                    {confirmDeleteOpen && (
                      !totpEnabled || deleteNeedsTotpSetup ? (
                        <div className="rounded-xl border border-red-200/80 bg-red-50/70 backdrop-blur-md p-4 flex flex-col gap-3">
                          <div className="text-xs font-semibold text-red-950">
                            Bind your Authenticator app first to confirm permanent deletion with a 6-digit OTP.
                          </div>
                          <AuthenticatorEnrollmentPanel
                            token={token}
                            totpEnabled={totpEnabled}
                            onEnrolled={() => {
                              onTotpEnrolled();
                              setDeleteNeedsTotpSetup(false);
                            }}
                          />
                        </div>
                      ) : (
                        <form
                          onSubmit={async (e) => {
                            e.preventDefault();
                            if (deleteTotpCode.trim().length !== 6) {
                              setDeleteError('Enter your 6-digit Authenticator code to confirm deletion.');
                              return;
                            }
                            setDeleteError(null);
                            setDeletingVault(true);
                            try {
                              await onDeleteVault(deleteTotpCode.trim());
                            } catch (err) {
                              if (err instanceof SensitiveUnlockError && err.needsTotpSetup) {
                                setDeleteNeedsTotpSetup(true);
                              }
                              setDeleteError(
                                err instanceof Error ? err.message : 'Authenticator verification failed.',
                              );
                            } finally {
                              setDeletingVault(false);
                            }
                          }}
                          className="rounded-xl border border-red-200/80 bg-red-50/70 backdrop-blur-md p-4 flex flex-col gap-3"
                        >
                          <label
                            htmlFor="delete-totp-confirm"
                            className="text-xs font-semibold text-red-950"
                          >
                            Enter your 6-digit Authenticator code to permanently delete your profile and vault
                          </label>
                          <div className="relative">
                            <Smartphone className="w-3.5 h-3.5 text-red-500 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                            <input
                              id="delete-totp-confirm"
                              type="text"
                              required
                              autoFocus
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={6}
                              value={deleteTotpCode}
                              onChange={(e) => setDeleteTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="123456"
                              className="w-full rounded-xl glass-input border-red-200/80 pl-9 pr-3.5 py-2 text-sm font-mono tracking-widest focus:border-red-600"
                            />
                          </div>

                          {deleteError && (
                            <div className="text-xs font-medium text-red-800">{deleteError}</div>
                          )}

                          <div className="flex items-center justify-end gap-2.5">
                            <button
                              type="button"
                              disabled={deletingVault}
                              onClick={() => {
                                setConfirmDeleteOpen(false);
                                setDeleteTotpCode('');
                                setDeleteError(null);
                              }}
                              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={deletingVault || deleteTotpCode.length !== 6}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {deletingVault ? 'Deleting Vault...' : 'Confirm Permanent Delete'}
                              </span>
                            </button>
                          </div>
                        </form>
                      )
                    )}
                  </div>
                </div>

                {/* Private Local LLM & Outbound Endpoint Settings */}
                <form
                  onSubmit={handleSaveSettings}
                  className="glass-panel rounded-2xl p-6 flex flex-col gap-5"
                >
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      Private Local LLM & Outbound Endpoint Settings
                    </h2>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Your Local Private LLM is always the first point of contact for bubbles, Profile Update parsing, and consolidation. Start Ollama locally with{' '}
                      <code className="font-mono bg-white/70 px-1.5 py-0.5 rounded text-slate-800">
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
                        className="w-full rounded-xl glass-input px-3 py-2 text-sm"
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
                        className="w-full rounded-xl glass-input px-3 py-2 text-sm font-mono"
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
                        className="w-full rounded-xl glass-input px-3 py-2 text-sm font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={testingConn}
                      onClick={handleTestConnection}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50/80 backdrop-blur-sm hover:bg-teal-100/85 border border-teal-200/80 rounded-lg cursor-pointer"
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
                          className={`px-2.5 py-1 rounded-lg border text-xs font-mono cursor-pointer ${
                            llmDraft.model === m
                              ? 'border-teal-700/75 bg-teal-50/80 text-teal-950'
                              : 'border-white/75 bg-white/55 text-slate-700 hover:bg-white/80'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="pt-4 border-t border-white/60 flex flex-col gap-4">
                    <div>
                      <h3 className="text-sm font-bold text-slate-900">
                        Secondary Outbound Providers
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                        Google&apos;s Gemini and Anthropic&apos;s Claude (Fable). Configure direct or proxy URLs so your application can connect through each adapter, and run live connection tests below with formatted output.
                      </p>
                    </div>

                    <div className="flex flex-col gap-4">
                      {OUTBOUND_PROVIDER_ORDER.map((providerId) => {
                        const meta = OUTBOUND_PROVIDER_CATALOG[providerId];
                        const cfg = outboundDraft[providerId];
                        const isDefault = outboundDraft.activeProvider === providerId;
                        const testResult = adapterTestResults[providerId];
                        const isTesting = testingAdapterId === providerId;

                        const categoryAccent =
                          providerId === 'gemini'
                            ? 'border-teal-300/80 bg-teal-50/60 text-teal-950'
                            : 'border-indigo-300/80 bg-indigo-50/60 text-indigo-950';

                        const ProviderIcon = providerId === 'gemini' ? Zap : Brain;

                        return (
                          <div
                            key={providerId}
                            className={`rounded-2xl glass-subpanel p-4 flex flex-col gap-3 border transition-colors ${
                              isDefault ? 'border-teal-700/60 bg-white/65' : 'border-white/75'
                            }`}
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="flex flex-col gap-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center gap-1.5 text-sm font-bold text-slate-900">
                                    <ProviderIcon className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                                    <span>{meta.name}</span>
                                  </span>
                                  <span
                                    className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${categoryAccent}`}
                                  >
                                    {meta.category}
                                  </span>
                                  <span className="text-[11px] font-medium text-slate-600">
                                    · {meta.badge}
                                  </span>
                                </div>
                                <div className="text-[11px] font-mono text-slate-500">
                                  Adapter: {meta.adapterLabel}
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-3 shrink-0">
                                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 cursor-pointer select-none">
                                  <input
                                    type="checkbox"
                                    checked={cfg.enabled}
                                    onChange={(e) =>
                                      updateOutboundProviderDraft(providerId, {
                                        enabled: e.target.checked,
                                      })
                                    }
                                    className="rounded border-slate-300 text-teal-700"
                                  />
                                  <span>Enabled</span>
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOutboundDraft((prev) => ({
                                      ...prev,
                                      activeProvider: providerId,
                                    }));
                                    setSettingsSavedNotice(null);
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                                    isDefault
                                      ? 'border-teal-700 bg-teal-700 text-white'
                                      : 'border-white/80 bg-white/70 text-slate-700 hover:bg-white'
                                  }`}
                                >
                                  {isDefault ? 'Default Outbound' : 'Set as Default'}
                                </button>
                              </div>
                            </div>

                            <div className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${categoryAccent}`}>
                              {meta.suggestion}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                              <div>
                                <label
                                  htmlFor={`outbound-url-${providerId}`}
                                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                                >
                                  {providerId === 'gemini'
                                    ? 'Proxy / Cyber Gateway URL (optional)'
                                    : 'Anthropic / Cyber Proxy URL'}
                                </label>
                                <input
                                  id={`outbound-url-${providerId}`}
                                  type="text"
                                  value={cfg.endpointUrl}
                                  onChange={(e) =>
                                    updateOutboundProviderDraft(providerId, {
                                      endpointUrl: e.target.value,
                                    })
                                  }
                                  placeholder={meta.endpointPlaceholder}
                                  className="w-full rounded-xl glass-input px-3 py-2 text-xs font-mono"
                                />
                              </div>

                              <div>
                                <label
                                  htmlFor={`outbound-model-${providerId}`}
                                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                                >
                                  Model Name
                                </label>
                                <input
                                  id={`outbound-model-${providerId}`}
                                  type="text"
                                  value={cfg.model}
                                  onChange={(e) =>
                                    updateOutboundProviderDraft(providerId, {
                                      model: e.target.value,
                                    })
                                  }
                                  placeholder={meta.defaultModel}
                                  className="w-full rounded-xl glass-input px-3 py-2 text-xs font-mono"
                                />
                              </div>
                            </div>

                            <div className="flex flex-col gap-1.5">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] text-slate-500 mr-1">Models:</span>
                                {meta.recommendedModels.map((presetModel) => (
                                  <button
                                    key={presetModel}
                                    type="button"
                                    onClick={() =>
                                      updateOutboundProviderDraft(providerId, {
                                        model: presetModel,
                                      })
                                    }
                                    className={`px-2 py-0.5 rounded-md border text-[11px] font-mono cursor-pointer ${
                                      cfg.model === presetModel
                                        ? 'border-teal-700/75 bg-teal-50/85 text-teal-950 font-semibold'
                                        : 'border-white/75 bg-white/55 text-slate-600 hover:bg-white/85'
                                    }`}
                                  >
                                    {presetModel}
                                  </button>
                                ))}
                              </div>
                              <p className="text-[11px] text-slate-500">{meta.modelHint}</p>
                            </div>

                            {providerId === 'gemini' && (
                              <label className="inline-flex items-center gap-2 text-xs text-slate-800 cursor-pointer select-none">
                                <input
                                  type="checkbox"
                                  checked={cfg.useSearchGrounding !== false}
                                  onChange={(e) =>
                                    updateOutboundProviderDraft('gemini', {
                                      useSearchGrounding: e.target.checked,
                                    })
                                  }
                                  className="rounded border-slate-300 text-teal-700"
                                />
                                <span>
                                  Enable live Google Search grounding for real-time schedules, rules, and solutions
                                </span>
                              </label>
                            )}

                            {meta.supportsTransientSessionKey && (
                              <div>
                                <label
                                  htmlFor={`outbound-key-${providerId}`}
                                  className="block text-[11px] font-semibold text-slate-700 mb-1"
                                >
                                  {meta.sessionKeyLabel}
                                </label>
                                <input
                                  id={`outbound-key-${providerId}`}
                                  type="password"
                                  autoComplete="off"
                                  value={sessionProviderKeys[providerId] ?? ''}
                                  onChange={(e) =>
                                    setSessionProviderKeys((prev) => ({
                                      ...prev,
                                      [providerId]: e.target.value,
                                    }))
                                  }
                                  placeholder={`Optional memory-only key for testing ${meta.name}`}
                                  className="w-full rounded-xl glass-input px-3 py-2 text-xs font-mono"
                                />
                              </div>
                            )}

                            <div className="flex flex-col gap-2.5 pt-1">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <button
                                  type="button"
                                  disabled={isTesting}
                                  onClick={() => void handleTestOutboundAdapter(providerId)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-900 bg-white/80 hover:bg-white border border-white/90 rounded-lg cursor-pointer"
                                >
                                  <RefreshCw
                                    className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`}
                                    aria-hidden="true"
                                  />
                                  <span>
                                    {isTesting
                                      ? `Testing ${meta.name} Adapter...`
                                      : `Test ${meta.name} Adapter`}
                                  </span>
                                </button>
                                <span className="text-[11px] font-mono text-slate-500">
                                  Route:{' '}
                                  {cfg.endpointUrl.trim() ||
                                    (providerId === 'gemini'
                                      ? 'Native @google/genai SDK'
                                      : meta.defaultEndpointUrl)}
                                </span>
                              </div>

                              {testResult && (
                                <div
                                  className={`rounded-xl border p-3.5 flex flex-col gap-2.5 ${
                                    testResult.ok
                                      ? 'border-teal-300/80 bg-teal-50/70 text-teal-950'
                                      : 'border-red-300/80 bg-red-50/75 text-red-950'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="inline-flex items-center gap-1.5 text-xs font-bold">
                                      {testResult.ok ? (
                                        <CheckCircle2 className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />
                                      ) : (
                                        <AlertTriangle className="w-4 h-4 text-red-700 shrink-0" aria-hidden="true" />
                                      )}
                                      <span>
                                        {testResult.ok ? 'Adapter Connected & Verified' : 'Adapter Test Failed'}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono opacity-80">
                                      <span>Model: {testResult.model}</span>
                                      <span>·</span>
                                      <span>{testResult.latencyMs}ms</span>
                                    </div>
                                  </div>

                                  <div className="text-xs leading-relaxed">
                                    {testResult.message}
                                  </div>

                                  <div className="text-[11px] font-mono text-slate-600 break-all">
                                    Proxy / Target Route: {testResult.targetRoute || 'Default adapter route'}
                                  </div>

                                  {testResult.sampleOutput && (
                                    <div className="flex flex-col gap-1">
                                      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                                        Formatted Adapter Output
                                      </div>
                                      <pre className="rounded-lg bg-white/80 border border-white/90 px-3 py-2.5 text-xs font-mono text-slate-900 whitespace-pre-wrap break-words leading-relaxed max-h-48 overflow-y-auto">
                                        {testResult.sampleOutput}
                                      </pre>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {settingsSavedNotice ? (
                      <span className="text-xs font-medium text-teal-800">
                        {settingsSavedNotice}
                      </span>
                    ) : (
                      <span />
                    )}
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

                {/* Settings > Google Sync (Phase 1 Connection & Phase 2 Google Tasks Target) */}
                <div className="glass-panel rounded-2xl p-6 flex flex-col gap-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">
                        Google Sync (Google Tasks)
                      </h2>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        Connect your Google account so Daily Focus can prompt to push sanitized to-do titles and pull Google Tasks back into your encrypted vault—always after your explicit review.
                      </p>
                    </div>

                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none whitespace-nowrap shrink-0">
                      <input
                        type="checkbox"
                        checked={Boolean(payload.googleSyncConfig?.enabled)}
                        onChange={(e) => void handleToggleGoogleSyncEnabled(e.target.checked)}
                        className="rounded border-slate-300 text-teal-700"
                      />
                      <span>Enable Google Sync</span>
                    </label>
                  </div>

                  {/* Clean unboxed connection status */}
                  <div className="text-xs text-slate-600 flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {googleAccessToken
                        ? `Connected${googleUser?.email ? ` (${googleUser.email})` : ''}`
                        : googleUser?.email || payload.googleSyncConfig?.connectedEmail
                          ? `Session locked on reload (${googleUser?.email || payload.googleSyncConfig?.connectedEmail})`
                          : 'Not connected'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Daily Focus Prompt:{' '}
                      {payload.googleSyncConfig?.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                    {payload.googleSyncConfig?.taskListTitle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Target List: {payload.googleSyncConfig.taskListTitle}</span>
                      </>
                    )}
                  </div>

                  {googleAuthChecking ? (
                    <div className="h-12 rounded-xl glass-subpanel animate-pulse" />
                  ) : !googleAccessToken ? (
                    <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-4">
                        <div className="text-xs text-slate-700 leading-relaxed max-w-md">
                          Sign into Google to sync your Google Tasks lists. Before clicking, make sure your browser (Chrome profile) is signed into the <span className="font-semibold text-slate-900">same Google account</span> you added in Google Cloud Console. Access permission stays strictly in browser memory.
                        </div>
                        <GoogleSignInButton
                          onClick={() => void handleConnectGoogleAccount()}
                          disabled={googleSigningIn}
                          label={googleSigningIn ? 'Connecting Google...' : 'Sign in with Google'}
                        />
                      </div>
                      <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 pt-2 border-t border-white/60">
                        <span>
                          Active OAuth Client:{' '}
                          <span className="font-mono font-semibold text-slate-800">
                            {effectiveCustomGoogleClientId
                              ? `Custom (${effectiveCustomGoogleClientId.slice(0, 18)}…)`
                              : `Default (${defaultGoogleClientId.slice(0, 18)}…)`}
                          </span>
                        </span>
                        {!effectiveCustomGoogleClientId && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-900">
                              Paste your Google Cloud Web Client ID below before signing in
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>
                          Origin to add in Client:{' '}
                          <code className="font-mono font-semibold text-slate-800">
                            {currentBrowserOrigin}
                          </code>
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(currentBrowserOrigin);
                              setCopiedDomainName(true);
                              setTimeout(() => setCopiedDomainName(false), 1800);
                            } catch {
                              // Ignore clipboard failure
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-white/80 hover:bg-white border border-slate-200/80 rounded cursor-pointer whitespace-nowrap"
                        >
                          {copiedDomainName ? (
                            <Check className="w-3 h-3 text-teal-700" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{copiedDomainName ? 'Copied' : 'Copy Origin'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="rounded-xl glass-subpanel p-4 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-col gap-1 min-w-0">
                          <label
                            htmlFor="google-task-list-select"
                            className="text-xs font-semibold text-slate-800"
                          >
                            Target Google Tasks List
                          </label>
                          {loadingGoogleLists ? (
                            <div className="h-9 w-64 rounded-lg bg-white/70 animate-pulse" />
                          ) : (
                            <select
                              id="google-task-list-select"
                              value={payload.googleSyncConfig?.taskListId || googleTaskLists[0]?.id || '@default'}
                              onChange={(e) => void handleSelectGoogleTaskList(e.target.value)}
                              className="rounded-xl glass-input px-3 py-2 text-xs min-w-[240px]"
                            >
                              {googleTaskLists.length === 0 ? (
                                <option value="@default">My Tasks (Default)</option>
                              ) : (
                                googleTaskLists.map((list) => (
                                  <option key={list.id} value={list.id}>
                                    {list.title}
                                  </option>
                                ))
                              )}
                            </select>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={loadingGoogleLists}
                            onClick={() => void loadGoogleTaskListsWithToken(googleAccessToken)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 glass-subpanel hover:bg-white/85 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${loadingGoogleLists ? 'animate-spin' : ''}`}
                              aria-hidden="true"
                            />
                            <span>Refresh Lists</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => navigateToView('daily')}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-teal-50/85 hover:bg-teal-100/90 border border-teal-200/80 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Open Daily Focus</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDisconnectGoogleAccount()}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-800 bg-red-50/75 hover:bg-red-100/85 border border-red-200/80 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Disconnect</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {googleSyncNotice && (
                    <div className="rounded-xl bg-teal-50/75 border border-teal-200/80 px-3.5 py-2 text-xs font-medium text-teal-950">
                      {googleSyncNotice}
                    </div>
                  )}

                  {googleAuthError && !googleDomainIssue && (
                    <div className="rounded-xl bg-red-50/80 border border-red-200/80 px-3.5 py-2.5 text-xs font-medium text-red-800 flex flex-wrap items-center justify-between gap-2">
                      <span>{googleAuthError}</span>
                      {(googleAuthError.includes('origin_mismatch') ||
                        googleAuthError.includes('Authorized JavaScript origins')) && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(currentBrowserOrigin);
                              setCopiedDomainName(true);
                              setTimeout(() => setCopiedDomainName(false), 1800);
                            } catch {
                              // Ignore clipboard failure
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-white/90 hover:bg-white border border-red-200 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          {copiedDomainName ? (
                            <Check className="w-3 h-3 text-teal-700" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>
                            {copiedDomainName
                              ? 'Copied Origin'
                              : `Copy ${currentBrowserOrigin}`}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {googleDomainIssue && (
                    <div className="rounded-xl bg-amber-50/80 border border-amber-200/90 p-4 flex flex-col gap-3 text-xs text-amber-950">
                      <div className="font-semibold text-sm">
                        Authorize {googleDomainIssue.origin} for Google Sync
                      </div>
                      <p className="leading-relaxed text-amber-900">
                        You are running Fresh Breath from <code className="font-mono bg-white/85 px-1.5 py-0.5 rounded">{googleDomainIssue.origin}</code>. Cloud-provisioned sign-in only trusts the AI Studio preview URL automatically until you add your local origin to project <code className="font-mono bg-white/85 px-1.5 py-0.5 rounded">{googleDomainIssue.projectId}</code>:
                      </p>
                      <ol className="list-decimal list-inside space-y-1 text-amber-900 leading-relaxed">
                        <li>
                          Open <span className="font-semibold">Firebase Authorized Domains</span> (ensure Authentication is enabled with Google Sign-In and <code className="font-mono bg-white/85 px-1 rounded">{googleDomainIssue.hostname}</code> is listed).
                        </li>
                        <li>
                          Open <span className="font-semibold">Google OAuth Client Origins</span> and add <code className="font-mono bg-white/85 px-1 rounded">{googleDomainIssue.origin}</code> under <span className="font-semibold">Authorized JavaScript origins</span>.
                        </li>
                        <li>
                          If your Google Auth Audience is set to Testing, verify your Google account email is listed under <span className="font-semibold">Test users</span>.
                        </li>
                      </ol>
                      {googleAuthError && (
                        <div className="text-[11px] font-medium text-red-800">{googleAuthError}</div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        {googleDomainIssue.canRetryDirectGis && (
                          <button
                            type="button"
                            disabled={googleSigningIn}
                            onClick={() => void handleConnectGoogleDirectFallback()}
                            className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-55 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            {googleSigningIn ? 'Connecting...' : 'Try Direct Google Sign-In'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(googleDomainIssue.origin);
                              setCopiedDomainName(true);
                              setTimeout(() => setCopiedDomainName(false), 1800);
                            } catch {
                              // Ignore clipboard failure
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white/85 hover:bg-white border border-amber-300/80 rounded-lg cursor-pointer whitespace-nowrap"
                        >
                          {copiedDomainName ? <Check className="w-3.5 h-3.5 text-teal-700" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedDomainName ? 'Copied Origin' : `Copy ${googleDomainIssue.origin}`}</span>
                        </button>
                        <a
                          href={`https://console.firebase.google.com/project/${googleDomainIssue.projectId}/authentication/settings`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-900 bg-white/85 hover:bg-white border border-amber-300/80 rounded-lg whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Firebase Authorized Domains</span>
                        </a>
                        <a
                          href={
                            googleDomainIssue.oAuthClientId
                              ? `https://console.cloud.google.com/apis/credentials/oauthclient/${googleDomainIssue.oAuthClientId}?project=${googleDomainIssue.projectId}`
                              : `https://console.cloud.google.com/apis/credentials?project=${googleDomainIssue.projectId}`
                          }
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white/85 hover:bg-white border border-amber-300/80 rounded-lg whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Google OAuth Client Origins</span>
                        </a>
                        <a
                          href={`https://console.cloud.google.com/auth/audience?project=${googleDomainIssue.projectId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white/85 hover:bg-white border border-amber-300/80 rounded-lg whitespace-nowrap"
                        >
                          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>OAuth Test Users</span>
                        </a>
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-white/60 flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-slate-700">
                        <span className="font-semibold text-slate-900">
                          Google Cloud Console Setup (Zero Cost · No App-Side Setup Needed)
                        </span>
                        {payload.googleSyncConfig?.customOAuthClientId && (
                          <span className="font-mono text-[11px] text-teal-800 ml-2">
                            · Client ID saved
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowSelfHostedGoogleSetup((prev) => !prev)}
                        className="px-3 py-1.5 text-xs font-medium text-slate-700 glass-subpanel hover:bg-white/85 rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        {showSelfHostedGoogleSetup ? 'Hide Setup Guide' : 'Show Google Cloud Setup'}
                      </button>
                    </div>

                    {showSelfHostedGoogleSetup && (
                      <form
                        onSubmit={handleSaveCustomGoogleClientId}
                        className="rounded-xl glass-subpanel p-4 flex flex-col gap-3.5 text-xs"
                      >
                        <p className="text-slate-700 leading-relaxed">
                          <span className="font-semibold text-slate-900">
                            Nothing needs to be changed in the Fresh Breath app or server.
                          </span>{' '}
                          All setup is done once in your Google Cloud Console, then you paste your Client ID below:
                        </p>

                        <div className="rounded-lg bg-amber-50/75 border border-amber-200/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                          <div className="leading-relaxed">
                            <span className="font-semibold">Exact localhost &amp; port for OAuth Client:</span>{' '}
                            <code className="font-mono font-bold bg-white/90 px-1.5 py-0.5 rounded">
                              http://localhost:8001
                            </code>
                            {currentBrowserOrigin !== 'http://localhost:8001' && (
                              <>
                                {' '}
                                and{' '}
                                <code className="font-mono font-bold bg-white/90 px-1.5 py-0.5 rounded">
                                  {currentBrowserOrigin}
                                </code>
                              </>
                            )}{' '}
                            <span className="text-amber-900">
                              (must include port <code className="font-mono">:8001</code> — do not add a trailing <code className="font-mono">/</code>)
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText('http://localhost:8001');
                                setCopiedDomainName(true);
                                setTimeout(() => setCopiedDomainName(false), 1800);
                              } catch {
                                // Ignore clipboard failure
                              }
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-slate-800 bg-white/90 hover:bg-white border border-amber-300/80 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            {copiedDomainName ? (
                              <Check className="w-3 h-3 text-teal-700" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedDomainName ? 'Copied' : 'Copy http://localhost:8001'}</span>
                          </button>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <div className="font-semibold text-slate-900">
                            1. In Google Cloud Console (one-time setup):
                          </div>
                          <ol className="list-decimal list-inside space-y-1 text-slate-700 leading-relaxed pl-1">
                            <li>
                              Open{' '}
                              <a
                                href="https://console.cloud.google.com/auth/overview"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-teal-800 font-semibold hover:underline"
                              >
                                Google Auth Platform → Overview
                              </a>{' '}
                              and finish Project configuration (<span className="font-semibold">App name</span>, <span className="font-semibold">User support email</span>, <span className="font-semibold">Audience: External</span>, <span className="font-semibold">Contact email</span>).
                            </li>
                            <li>
                              Enable the{' '}
                              <a
                                href="https://console.cloud.google.com/apis/library/tasks.googleapis.com"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-teal-800 font-semibold hover:underline"
                              >
                                Google Tasks API
                              </a>
                              .
                            </li>
                            <li>
                              Open{' '}
                              <a
                                href="https://console.cloud.google.com/auth/audience"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-teal-800 font-semibold hover:underline"
                              >
                                Audience → Test users
                              </a>{' '}
                              and add every Gmail account you will use on laptop and mobile.
                            </li>
                            <li>
                              Open{' '}
                              <a
                                href="https://console.cloud.google.com/auth/clients/create"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-teal-800 font-semibold hover:underline"
                              >
                                Clients → Create client
                              </a>{' '}
                              → select <span className="font-semibold">Web application</span> → under{' '}
                              <span className="font-semibold">Authorized JavaScript origins</span> add{' '}
                              <code className="font-mono bg-white/80 px-1 py-0.5 rounded">
                                http://localhost:8001
                              </code>{' '}
                              {currentBrowserOrigin !== 'http://localhost:8001' && (
                                <>
                                  (and{' '}
                                  <code className="font-mono bg-white/80 px-1 py-0.5 rounded">
                                    {currentBrowserOrigin}
                                  </code>
                                  ){' '}
                                </>
                              )}
                              with <span className="font-semibold">no trailing slash</span>, then copy the generated Client ID (<span className="font-mono">.apps.googleusercontent.com</span>).
                            </li>
                          </ol>
                        </div>

                        <div className="flex flex-col gap-1">
                          <div className="font-semibold text-slate-900">
                            2. In your Browser (every time you open Fresh Breath):
                          </div>
                          <p className="text-slate-700 leading-relaxed pl-1">
                            When launching Chrome or your browser, ensure you are{' '}
                            <span className="font-semibold text-slate-900">
                              logged into the browser with the same Google account
                            </span>{' '}
                            added under <span className="font-semibold">Audience → Test users</span>.
                          </p>
                        </div>

                        <div className="flex flex-col gap-1">
                          <div className="font-semibold text-slate-900">
                            3. Paste your Client ID &amp; Save (only thing needed here):
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <label htmlFor="custom-google-client-id" className="sr-only">
                            Custom Google Web OAuth Client ID
                          </label>
                          <input
                            id="custom-google-client-id"
                            type="text"
                            value={customGoogleClientIdDraft}
                            onChange={(e) => setCustomGoogleClientIdDraft(e.target.value)}
                            placeholder="1234567890-xxxxxxxx.apps.googleusercontent.com"
                            className="flex-1 min-w-[240px] rounded-xl glass-input px-3 py-2 text-xs font-mono"
                          />
                          <button
                            type="submit"
                            disabled={savingVault}
                            className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-55 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            {savingVault ? 'Saving...' : 'Save Client ID'}
                          </button>
                          {customGoogleClientIdDraft && (
                            <button
                              type="button"
                              onClick={() => {
                                setCustomGoogleClientIdDraft('');
                                void onUpdatePayload((prev) => ({
                                  ...prev,
                                  googleSyncConfig: {
                                    enabled: prev.googleSyncConfig?.enabled ?? true,
                                    ...prev.googleSyncConfig,
                                    customOAuthClientId: undefined,
                                  },
                                  updatedAt: new Date().toISOString(),
                                }));
                              }}
                              className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </form>
                    )}
                  </div>

                  <div className="rounded-xl bg-white/55 border border-white/75 p-3.5 text-xs text-slate-700 leading-relaxed">
                    <span className="font-semibold text-slate-900">Encryption &amp; Middleman Protection Note: </span>
                    All Google Tasks sync requests run over HTTPS directly from your browser so network middlemen cannot inspect them. Because the Google Tasks app cannot decrypt custom AES-256-GCM files natively, Fresh Breath sends only sanitized task titles and checkboxes (never your private how-to steps, Do&apos;s/Don&apos;ts, or vault answers), while storing everything imported back inside your encrypted Fresh Breath vault.
                  </div>
                </div>
              </div>
              );
            })()}

            {view === 'guide' && (
              <SetupGuideContent
                compact
                onNavigateToView={(nextView) => navigateToView(nextView)}
              />
            )}
          </section>
        </div>
      </main>

      {/* Corner "Profile Update" Modal */}
      {showProfileUpdateModal && (
        <ProfileUpdateModal
          token={token}
          totpEnabled={totpEnabled}
          onTotpEnrolled={onTotpEnrolled}
          profile={payload.profile}
          localLlmConfig={payload.localLlmConfig}
          saving={savingVault}
          onClose={() => setShowProfileUpdateModal(false)}
          onApplyUpgrade={handleApplyProfileUpgrade}
        />
      )}

      {/* Transparent Outbound Escalation Gate Modal */}
      {escalationModalState !== null && activeChallenge && (
        <EscalationGateModal
          token={token}
          totpEnabled={totpEnabled}
          onTotpEnrolled={onTotpEnrolled}
          challenge={activeChallenge}
          profile={payload.profile}
          inferredProfile={currentInferredProfile}
          localLlmConfig={payload.localLlmConfig}
          outboundProviders={normalizedOutbound}
          sessionProviderKeys={sessionProviderKeys}
          initialGoalNote={escalationModalState.goalNote}
          initialPreparedDraft={escalationModalState.preparedDraft ?? null}
          initialSuggestedProvider={escalationModalState.suggestedProvider}
          initialSuggestedReason={escalationModalState.suggestedReason}
          onClose={() => setEscalationModalState(null)}
          onConsolidate={handleConsolidateEscalation}
        />
      )}

      {/* View Last Handoff Popup Modal */}
      {lastHandoffModalRecord && (
        <div
          className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="last-handoff-modal-title"
        >
          <div className="glass-modal rounded-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-white/60 flex items-center justify-between gap-4">
              <div>
                <h2 id="last-handoff-modal-title" className="text-base font-bold text-slate-900">
                  Handoff Transcript · {formatProviderDisplayName(lastHandoffModalRecord.provider)}
                </h2>
                <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-2">
                  <span>{new Date(lastHandoffModalRecord.createdAt).toLocaleString()}</span>
                  {lastHandoffModalRecord.model && (
                    <span className="font-mono">· {lastHandoffModalRecord.model}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLastHandoffModalRecord(null)}
                aria-label="Close handoff transcript"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white/60 cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex flex-col gap-4 text-xs">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                  Exact Zero-PII Prompt Sent
                </div>
                <pre className="rounded-xl glass-code p-3.5 text-xs font-mono text-slate-900 whitespace-pre-wrap break-words leading-relaxed">
                  {lastHandoffModalRecord.literalPrompt}
                </pre>
              </div>

              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                  Exact Response Received
                </div>
                <div className="rounded-xl bg-white/75 border border-white/85 p-3.5 text-xs text-slate-800 whitespace-pre-wrap break-words leading-relaxed">
                  {lastHandoffModalRecord.responseText}
                </div>
              </div>

              {lastHandoffModalRecord.groundingLinks &&
                lastHandoffModalRecord.groundingLinks.length > 0 && (
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-600 mb-1.5">
                      Live Sources Referenced
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {lastHandoffModalRecord.groundingLinks.map((link, idx) => (
                        <a
                          key={idx}
                          href={link.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 hover:underline bg-white/70 border border-white/80 rounded-md px-2.5 py-1"
                        >
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          <span className="truncate max-w-sm">{link.title || link.uri}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
            </div>

            <div className="px-6 py-3.5 border-t border-white/60 flex justify-end">
              <button
                type="button"
                onClick={() => setLastHandoffModalRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Google Tasks Sync Confirmation Modal */}
      {googleSyncPlan && (
        <GoogleTasksSyncModal
          plan={googleSyncPlan}
          syncing={executingGoogleSync}
          error={googleSyncError}
          onCancel={() => {
            setGoogleSyncPlan(null);
            setGoogleSyncError(null);
          }}
          onConfirm={handleConfirmGoogleTasksSync}
        />
      )}

      {/* Authenticator Sensitive Mode Unlock Modal */}
      {showSensitiveUnlockModal && (
        <SensitiveModeUnlockModal
          token={token}
          totpEnabled={totpEnabled}
          onTotpEnrolled={onTotpEnrolled}
          onUnlocked={() => {
            setOperatingMode('sensitive');
            setShowSensitiveUnlockModal(false);
          }}
          onClose={() => setShowSensitiveUnlockModal(false)}
        />
      )}
    </div>
  );
};
