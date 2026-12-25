import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Brain,
  CalendarCheck,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Gift,
  GitBranch,
  History,
  Hourglass,
  Info,
  Layers,
  Lock,
  LogOut,
  Navigation,
  PartyPopper,
  Pause,
  Pill,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Square,
  Star,
  Ticket,
  Trash2,
  UserCog,
  Utensils,
  X,
  Zap,
} from 'lucide-react';
import type {
  AppRunMode,
  AppThemeId,
  PayloadUpdater,
} from '../App';
import { PROFILE_QUESTIONS, PROFILE_SECTIONS } from '../data/profileQuestions';
import {
  getLifeProjectTemplate,
  LIFE_PROJECT_TEMPLATES,
} from '../data/threadTemplates';
import { CommuteNarrativeBuilder } from './builders/CommuteNarrativeBuilder';
import { LifeProjectNarrativeBuilder } from './builders/LifeProjectNarrativeBuilder';
import { PrivateCoachView } from './PrivateCoachView';
import {
  looksLikeTripsDashboard,
  PublicResponseCard,
} from './PublicResponseCard';
import { QuickAnswerCard } from './QuickAnswerCard';
import { PromptTemplatesSettingsPanel } from './PromptTemplatesSettingsPanel';
import { ThreadsArchiveSettingsCard } from './ThreadsArchiveSettingsCard';
import { TRIPS_BLUEPRINT_REDRAW_SUFFIX } from '../data/lifeProjectBuilders';
import {
  buildZeroPiiExploreRefreshPrompt,
  buildZeroPiiStayAnchorPrompt,
  detectAffectedPlanScope,
  extractExploreSectionOnly,
  extractPlanSectionsOnly,
  formatPlanScopeLabel,
  getOrderedItinerarySnapshots,
  parseStayAnchorInsight,
  spliceExploreSection,
  spliceStayAnchoredPlans,
  spliceTargetedPlanUpdate,
  TargetPlanScope,
} from '../utils/tripsPlanPatch';
import {
  parseTripsBlueprint,
  type SelectedStayAnchorPayload,
  type TripExploreItem,
} from './TripsResponseDashboard';
import {
  exportTripPlanZip,
  mapQuickAnswerRecords,
} from '../utils/exportTripZip';
import {
  ActionTask,
  AdapterTestResult,
  ChallengeItem,
  ChallengeKind,
  EncryptedVaultPayload,
  EscalationRecord,
  LifeProjectTemplateId,
  LocalLlmConfig,
  OutboundProviderEndpointConfig,
  OutboundProviderId,
  OutboundProvidersConfig,
  PreparedEscalationDraft,
} from '../types/planner';
import {
  AppOperatingMode,
  PendingInferencePrompt,
  ProfileDraftState,
} from '../types/profile';
import {
  clearPendingInferenceBlob,
  escalateToSuperiorThought,
  fetchPendingInferenceBlob,
  reanchorTripStayBackground,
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
  consolidateSuperiorResponseLocally,
  generateDailyFocusEventsFromThread,
  generateNextReasoningBubble,
  generateThreadSummaryLocally,
  inferKnowledgeFromPendingPrompts,
  judgeEscalationResponsePrivately,
  LocalLlmPausedError,
  ProfileRuntimeContext,
  testLocalLlmConnection,
} from '../utils/localLlm';
import { getRecommendedProviderForScenario } from '../utils/providerRouting';
import {
  formatProviderDisplayName,
  normalizeOutboundProviders,
  OUTBOUND_PROVIDER_CATALOG,
  OUTBOUND_PROVIDER_ORDER,
} from '../utils/outboundProviders';
import { detectPrivateProfileLeaks, formatAnswerValue } from '../utils/profileContext';
import { formatElapsedDuration, useElapsedSeconds } from '../utils/useElapsedTimer';
import {
  decryptPendingQueueWithMasterKey,
  encryptPendingQueueWithMasterKey,
  WrappedPendingQueueBlob,
  WrappedVaultBlob,
} from '../utils/vaultCrypto';
import { AppliedSolutionRenderer, VoiceOutButton } from './AppliedSolutionRenderer';
import { EscalationGateModal } from './EscalationGateModal';
import { appendQuickReadFormat } from '../data/quickReadFormat';
import { ProfileUpdateModal } from './ProfileUpdateModal';
import { AuthenticatorEnrollmentPanel } from './SensitiveModeUnlockModal';

interface PlannerWorkspaceProps {
  token: string;
  username: string;
  masterKey: CryptoKey;
  totpEnabled: boolean;
  appMode: AppRunMode;
  appTheme: AppThemeId;
  onChangeAppTheme: (theme: AppThemeId) => void;
  payload: EncryptedVaultPayload;
  vaultBlob: WrappedVaultBlob;
  savingVault: boolean;
  onTotpEnrolled: () => void;
  onUpdatePayload: (next: PayloadUpdater) => Promise<void>;
  onLockVault: () => void;
  onDeleteVault: (code: string) => Promise<void>;
}

type WorkspaceView = 'challenges' | 'daily' | 'coach' | 'settings';

const PENDING_INFER_ALERT_DAYS = 8;

function formatPendingSourceLabel(source: PendingInferencePrompt['source']): string {
  switch (source) {
    case 'thread_goal':
      return 'New goal';
    case 'bubble_answer':
      return 'Thread answer';
    case 'path_selection':
      return 'Chosen path';
    case 'manual_profile_update':
      return 'Profile upgrade';
    default:
      return 'Update';
  }
}

function summarizePendingPrompt(item: PendingInferencePrompt, maxLen = 72): string {
  const raw = item.promptText
    .replace(/\s+/g, ' ')
    .replace(/^(Goal|Context|User manually upgraded Standard Profile with):\s*/i, '')
    .trim();
  const base = raw || item.threadTitle || formatPendingSourceLabel(item.source);
  return base.length > maxLen ? `${base.slice(0, maxLen - 1).trimEnd()}…` : base;
}

function getThreadGroupMeta(
  templateId?: LifeProjectTemplateId,
  kind?: ChallengeItem['kind'],
) {
  if (kind === 'daily') {
    return {
      Icon: CheckSquare,
      label: 'To-Do',
      toneClass: 'bg-blue-50/85 border-blue-200/80 text-blue-800',
    };
  }
  switch (templateId) {
    case 'commute':
      return {
        Icon: Navigation,
        label: 'Personal Commute',
        toneClass: 'bg-sky-50/85 border-sky-200/80 text-sky-800',
      };
    case 'shopping':
      return {
        Icon: ShoppingBag,
        label: "Buyer's Choice",
        toneClass: 'bg-indigo-50/85 border-indigo-200/80 text-indigo-800',
      };
    case 'trips':
      return {
        Icon: Compass,
        label: 'Trips',
        toneClass: 'bg-cyan-50/85 border-cyan-200/80 text-cyan-800',
      };
    case 'party':
      return {
        Icon: PartyPopper,
        label: 'Party',
        toneClass: 'bg-rose-50/85 border-rose-200/80 text-rose-800',
      };
    case 'outing':
      return {
        Icon: Ticket,
        label: 'Outing & Mall',
        toneClass: 'bg-violet-50/85 border-violet-200/80 text-violet-800',
      };
    case 'gifts':
      return {
        Icon: Gift,
        label: 'Gifts',
        toneClass: 'bg-amber-50/85 border-amber-200/80 text-amber-800',
      };
    case 'medicines':
      return {
        Icon: Pill,
        label: 'Medical Help',
        toneClass: 'bg-emerald-50/85 border-emerald-200/80 text-emerald-800',
      };
    case 'grocery':
      return {
        Icon: ShoppingCart,
        label: 'Grocery',
        toneClass: 'bg-green-50/85 border-green-200/80 text-green-800',
      };
    case 'diet':
      return {
        Icon: Utensils,
        label: 'Diet & Meals',
        toneClass: 'bg-teal-50/85 border-teal-200/80 text-teal-800',
      };
    default:
      return {
        Icon: Layers,
        label: 'Custom Project',
        toneClass: 'bg-slate-100/85 border-slate-200/80 text-slate-700',
      };
  }
}

function formatInboxDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  if (date.getFullYear() === now.getFullYear()) {
    return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatInboxCreatedFull(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function summarizeEscalationPreview(promptText: string, maxLen = 96): string {
  const cleaned = promptText.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1).trimEnd()}…` : cleaned;
}

export const PlannerWorkspace: React.FC<PlannerWorkspaceProps> = ({
  token,
  username,
  masterKey,
  totpEnabled,
  appMode,
  appTheme,
  onChangeAppTheme,
  payload,
  vaultBlob,
  savingVault,
  onTotpEnrolled,
  onUpdatePayload,
  onLockVault,
  onDeleteVault,
}) => {
  const isTestMode = appMode === 'test';
  const [view, setView] = useState<WorkspaceView>('challenges');
  // Only Dev and Test modes exist — automatic inference / Prod mode has been removed.
  const operatingMode: AppOperatingMode = 'normal';
  const [judgingRecordId, setJudgingRecordId] = useState<string | null>(null);
  const judgeAbortRef = useRef<AbortController | null>(null);
  const [showEscalationsModal, setShowEscalationsModal] = useState(false);
  const [escalationsTab, setEscalationsTab] = useState<'gemini' | 'claude'>('gemini');
  const [showThreadsModal, setShowThreadsModal] = useState(false);

  const handleCloseEscalationsModal = () => {
    setShowEscalationsModal(false);
    setEscalationsAuditUnlocked(false);
    setEscalationsTotpCode('');
    setEscalationsUnlockError(null);
    setExpandedAuditIds([]);
  };

  // Manual Inference Pipeline: RAM cache + AES-256-GCM pre-encrypted offload buffer
  const [pendingQueue, setPendingQueue] = useState<PendingInferencePrompt[]>([]);
  const pendingQueueRef = useRef<PendingInferencePrompt[]>([]);
  const preEncryptedPendingRef = useRef<WrappedPendingQueueBlob | null>(null);
  const [inferringProfile, setInferringProfile] = useState(false);
  const [inferenceNotice, setInferenceNotice] = useState<string | null>(null);

  // Authenticator protection disabled: all saved threads open directly in both Dev Mode and Test Mode
  const [lockedThreadIds, setLockedThreadIds] = useState<string[]>([]);
  // Always open on creating a new thread (separate from viewing existing/resolved threads)
  const [activeChallengeId, setActiveChallengeId] = useState<string | null>(null);
  const [expandedPromptThreadId, setExpandedPromptThreadId] = useState<string | null>(null);
  const [moreClarityOpen, setMoreClarityOpen] = useState(false);
  const [moreClarityMode, setMoreClarityMode] = useState<'qa' | 'redraw'>('qa');
  const [moreClarityNote, setMoreClarityNote] = useState('');
  const [refreshPlanScope, setRefreshPlanScope] = useState<'auto' | TargetPlanScope>('auto');
  const [showOlderPlans, setShowOlderPlans] = useState(false);
  const [selectedShoppingRecordId, setSelectedShoppingRecordId] = useState<string | null>(null);
  const [activeProviderTab, setActiveProviderTab] = useState<'gemini' | 'claude' | null>(null);
  const [selectedPlanRecordByProvider, setSelectedPlanRecordByProvider] = useState<{
    gemini?: string;
    claude?: string;
  }>({});
  const [downloadingBoth, setDownloadingBoth] = useState(false);
  const [downloadedBothOk, setDownloadedBothOk] = useState(false);
  const lastAutoSelectedPlanIdRef = useRef<string | null>(null);
  const [reanchoringStay, setReanchoringStay] = useState<{
    recordId: string;
    stayId: string;
    stayName: string;
  } | null>(null);
  const [reanchorError, setReanchorError] = useState<string | null>(null);
  const reanchoringSeconds = useElapsedSeconds(reanchoringStay !== null);
  const reanchorAbortRef = useRef<AbortController | null>(null);
  const [refreshingExploreRecordId, setRefreshingExploreRecordId] = useState<string | null>(null);
  const [refreshExploreError, setRefreshExploreError] = useState<string | null>(null);
  const refreshExploreAbortRef = useRef<AbortController | null>(null);
  const [directEscalating, setDirectEscalating] = useState<{
    targetThreadId: string;
    label: string;
    providerLabel: string;
  } | null>(null);
  const directEscalationSeconds = useElapsedSeconds(directEscalating !== null);
  const formattedDirectEscalationTime = formatElapsedDuration(directEscalationSeconds);
  const directEscalationAbortRef = useRef<AbortController | null>(null);
  const moreClarityRef = useRef<HTMLDivElement | null>(null);
  const pendingEscalationMetaRef = useRef<{
    recordKind?: 'main' | 'qa' | 'redraw' | 'stay_anchor' | 'explore_refresh';
    questionNote?: string;
    targetPlanScope?: TargetPlanScope;
    basePlanResponseText?: string;
    basePlanRecordId?: string;
    stayAnchorPayload?: SelectedStayAnchorPayload;
  } | null>(null);
  const [creatingNew, setCreatingNew] = useState(true);
  const [intakeStage, setIntakeStage] = useState<'pick' | 'compose'>('pick');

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
  const [newTemplateId, setNewTemplateId] = useState<LifeProjectTemplateId>('custom');
  const [commuteBuilderReady, setCommuteBuilderReady] = useState(false);
  const [assignedProviderOverride, setAssignedProviderOverride] = useState<
    OutboundProviderId | null
  >(null);

  const handleCommuteBuilderSync = useCallback(
    ({ title, prompt, isReady }: { title: string; prompt: string; isReady: boolean }) => {
      setNewTitle(title);
      setNewContext(prompt);
      setCommuteBuilderReady(isReady);
    },
    [],
  );

  // Active bubble inputs & Reiterate & Dig Deeper
  const [bubbleAnswer, setBubbleAnswer] = useState('');
  const [chosenWorkaround, setChosenWorkaround] = useState('');
  const [pausedNotice, setPausedNotice] = useState<string | null>(null);
  const localLlmAbortRef = useRef<AbortController | null>(null);
  const [consolidatingThread, setConsolidatingThread] = useState<{
    threadId: string;
    threadTitle: string;
    providerLabel: string;
    isTestInjection: boolean;
  } | null>(null);

  // Task expansion, task info tips & inline editing
  const [expandedTaskIds, setExpandedTaskIds] = useState<string[]>([]);
  const [openTipTaskIds, setOpenTipTaskIds] = useState<string[]>([]);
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

  // Modals, Resolved Context Locker & OTP-Locked Escalations Audit
  const [showProfileUpdateModal, setShowProfileUpdateModal] = useState(false);
  const [resolvedLockerOpen, setResolvedLockerOpen] = useState(false);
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
    recordKind?: 'main' | 'qa' | 'redraw' | 'stay_anchor' | 'explore_refresh';
    questionNote?: string;
    lockTargetProvider?: boolean;
    lockExactPrompt?: boolean;
  } | null>(null);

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
  const [detectedOllamaModels, setDetectedOllamaModels] = useState<string[]>([]);
  const [openSettingsSections, setOpenSettingsSections] = useState<{
    profile: boolean;
    localLlm: boolean;
    outbound: boolean;
  }>({
    profile: false,
    localLlm: true,
    outbound: true,
  });
  const [themeSettingsOpen, setThemeSettingsOpen] = useState(false);
  const [outboundSettingsOpen, setOutboundSettingsOpen] = useState(false);
  const [showLocalLlmInfo, setShowLocalLlmInfo] = useState(false);
  const [outboundInfoOpen, setOutboundInfoOpen] = useState<
    Partial<Record<OutboundProviderId, boolean>>
  >({});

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
  const isConsolidatingAny = consolidatingThread !== null;
  const consolidationSeconds = useElapsedSeconds(isConsolidatingAny);
  const formattedConsolidationTime = formatElapsedDuration(consolidationSeconds);
  const anyThinking =
    thinking || summarizingThread || generatingEvents || isConsolidatingAny || directEscalating !== null;
  const thinkingSeconds = useElapsedSeconds(thinking || summarizingThread || generatingEvents);
  const formattedThinkingTime = formatElapsedDuration(
    directEscalating && !(thinking || summarizingThread || generatingEvents)
      ? directEscalationSeconds
      : isConsolidatingAny && !(thinking || summarizingThread || generatingEvents)
        ? consolidationSeconds
        : thinkingSeconds,
  );
  const thinkingLabel =
    directEscalating && !(thinking || summarizingThread || generatingEvents)
      ? `Running ${directEscalating.providerLabel}... (${formattedDirectEscalationTime})`
      : isConsolidatingAny && !(thinking || summarizingThread || generatingEvents)
        ? `Embedding ${consolidatingThread.providerLabel} guidance... (${formattedConsolidationTime})`
        : `Private LLM thinking... (${formattedThinkingTime})`;
  const [error, setError] = useState<string | null>(null);

  const [quickDailyTodoTitle, setQuickDailyTodoTitle] = useState('');

  const currentInferredProfile = EMPTY_INFERRED_PROFILE();
  const currentWeeklyVersions = payload.inferredWeeklyVersions ?? [];
  const currentCoachNotes = payload.privateCoachNotes ?? [];
  const profileRuntimeContext: ProfileRuntimeContext = {
    mode: operatingMode,
    inferredProfile: undefined,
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


  // Load any previously offloaded encrypted pending inference prompts on login (NO auto-inference!)
  useEffect(() => {
    if (token === 'test-sandbox') return;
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
    _entry: Omit<PendingInferencePrompt, 'id' | 'createdAt'>,
    _options: { persistEncryptedNow?: boolean } = {},
  ) => {
    // Auto-inferencing has been removed in favor of manual Private Coach updates.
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
    setPausedNotice(null);
    setEscalationsAuditUnlocked(false);
    setEscalationsTotpCode('');
    setEscalationsUnlockError(null);
    setExpandedAuditIds([]);
    onLockVault();
  };

  const activeChallenge =
    payload.challenges.find((c) => c.id === activeChallengeId) ?? null;

  // Auto-select the provider tab matching the latest plan (e.g., auto-choose Claude when generated with Anthropic)
  useEffect(() => {
    if (!activeChallenge) {
      lastAutoSelectedPlanIdRef.current = null;
      setActiveProviderTab(null);
      return;
    }
    const latestPlan = activeChallenge.escalationHistory.find(
      (r) =>
        r.recordKind !== 'qa' &&
        r.recordKind !== 'stay_anchor' &&
        r.recordKind !== 'explore_refresh',
    );
    if (!latestPlan) {
      lastAutoSelectedPlanIdRef.current = null;
      setActiveProviderTab(null);
      return;
    }
    if (lastAutoSelectedPlanIdRef.current !== latestPlan.id) {
      lastAutoSelectedPlanIdRef.current = latestPlan.id;
      const prov: 'gemini' | 'claude' =
        latestPlan.provider === 'claude' ? 'claude' : 'gemini';
      setActiveProviderTab(prov);
      setSelectedPlanRecordByProvider((prev) => ({
        ...prev,
        [prov]: latestPlan.id,
      }));
    }
  }, [activeChallenge]);
  const isActiveThreadLocked = false;
  const isThreadLive = activeChallenge ? activeChallenge.isLive !== false : true;
  const nonLiveThreadIds = new Set(
    payload.challenges.filter((c) => c.isLive === false).map((c) => c.id),
  );
  const inferablePendingQueue = pendingQueue.filter(
    (item) => !item.threadId || !nonLiveThreadIds.has(item.threadId),
  );
  const heldPendingCount = pendingQueue.length - inferablePendingQueue.length;
  const oldestPendingMs = inferablePendingQueue.reduce<number | null>((oldest, item) => {
    const ms = Date.parse(item.createdAt);
    if (!Number.isFinite(ms)) return oldest;
    return oldest === null ? ms : Math.min(oldest, ms);
  }, null);
  const oldestPendingDays =
    oldestPendingMs !== null
      ? Math.max(0, Math.floor((Date.now() - oldestPendingMs) / (24 * 60 * 60 * 1000)))
      : 0;
  const isPendingAlertDue = false;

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
    if (directEscalationAbortRef.current) {
      directEscalationAbortRef.current.abort();
      directEscalationAbortRef.current = null;
    }
    setThinking(false);
    setSummarizingThread(false);
    setGeneratingEvents(false);
    setConsolidatingThread(null);
    setDirectEscalating(null);
    setPausedNotice(
      'Request paused. Your draft input is preserved—add or edit details and retry whenever ready.',
    );
  };

  const handleCreateChallenge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContext.trim()) return;
    setError(null);
    const controller = startLocalLlmAbortable();
    setThinking(true);

    const now = new Date().toISOString();
    const selectedTemplate =
      newKind === 'project' ? getLifeProjectTemplate(newTemplateId) : undefined;
    const draftChallenge: ChallengeItem = {
      id: `ch-${Date.now()}`,
      title: newTitle.trim(),
      initialContext: newContext.trim(),
      kind: newKind,
      stage: 'discovering',
      isLive: true,
      templateId: newKind === 'project' ? newTemplateId : undefined,
      templateLabel: selectedTemplate && selectedTemplate.id !== 'custom' ? selectedTemplate.label : undefined,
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
      setIntakeStage('pick');
      setResolvedLockerOpen(false);
      setNewTitle('');
      setNewContext('');
      setNewTemplateId('custom');
      setBubbleAnswer('');
      setChosenWorkaround('');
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

  const buildPreparedDraftForPrompt = (promptText: string, cachePrefix: string): PreparedEscalationDraft => {
    const leaks = detectPrivateProfileLeaks(promptText, payload.profile, currentInferredProfile);
    return {
      cacheKey: `${cachePrefix}-${Date.now()}`,
      whyEscalate:
        'Direct Man-in-the-Middle review from your template. The Public LLM only sees what you approve here; your Private LLM will synthesize the response privately after it returns.',
      sanitizedPrompt: promptText,
      redactedFields: leaks.map((l) => l.fieldLabel),
      includeLiveLocations: true,
    };
  };

  const handleEscalateFromBuilder = async () => {
    if (!newTitle.trim() || !newContext.trim() || !commuteBuilderReady) return;
    setError(null);
    setPausedNotice(null);

    const now = new Date().toISOString();
    const selectedTemplate =
      newKind === 'project' ? getLifeProjectTemplate(newTemplateId) : undefined;
    const promptSnapshot = newContext.trim();
    const draftChallenge: ChallengeItem = {
      id: `ch-${Date.now()}`,
      title: newTitle.trim(),
      initialContext: promptSnapshot,
      kind: newKind,
      stage: 'discovering',
      isLive: true,
      templateId: newKind === 'project' ? newTemplateId : undefined,
      templateLabel:
        selectedTemplate && selectedTemplate.id !== 'custom' ? selectedTemplate.label : undefined,
      bubbles: [],
      escalationHistory: [],
      proposedPaths: [],
      tasks: [],
      createdAt: now,
      updatedAt: now,
    };

    const preparedDraft = buildPreparedDraftForPrompt(promptSnapshot, 'direct-builder');

    await replaceChallenge(draftChallenge);
    await enqueuePendingPrompt({
      source: 'thread_goal',
      threadId: draftChallenge.id,
      threadTitle: draftChallenge.title,
      promptText: `Goal: ${draftChallenge.title}\nContext: ${draftChallenge.initialContext}`,
    });

    setActiveChallengeId(draftChallenge.id);
    setCreatingNew(false);
    setIntakeStage('pick');
    setResolvedLockerOpen(false);
    setNewTitle('');
    setNewContext('');
    setNewTemplateId('custom');
    setCommuteBuilderReady(false);
    setBubbleAnswer('');
    setChosenWorkaround('');
    const routeDecision = getRecommendedProviderForScenario(
      newKind === 'project' ? newTemplateId : undefined,
    );
    const chosenProvider =
      newKind === 'project' && assignedProviderOverride
        ? assignedProviderOverride
        : routeDecision.provider;
    setAssignedProviderOverride(null);
    if (isTestMode) {
      setEscalationModalState({
        goalNote: draftChallenge.title,
        preparedDraft,
        suggestedProvider: chosenProvider,
        suggestedReason:
          chosenProvider !== routeDecision.provider
            ? `Manually assigned to ${formatProviderDisplayName(chosenProvider)}. ${preparedDraft.whyEscalate}`
            : `${routeDecision.reason}. ${preparedDraft.whyEscalate}`,
      });
    } else {
      void runDirectBackgroundEscalation({
        targetThreadId: draftChallenge.id,
        exactPrompt: promptSnapshot,
        provider: chosenProvider,
        label: draftChallenge.title,
        recordKind: 'main',
      });
    }
  };

  const handleSelectLifeTemplate = (templateId: LifeProjectTemplateId, _forceFill = false) => {
    setNewKind('project');
    setNewTemplateId(templateId);
    const tmpl = getLifeProjectTemplate(templateId);
    if (!tmpl) return;

    setCommuteBuilderReady(false);
    setAssignedProviderOverride(null);
    setNewTitle(tmpl.suggestedTitle);
    setNewContext('');
  };

  const handleResolveBubbleAndThinkNext = async () => {
    if (!activeChallenge) return;
    if (activeChallenge.isLive === false) {
      setError('Live is OFF for this thread. Toggle Live back ON to reiterate or dig deeper.');
      return;
    }
    const activeBubble = activeChallenge.bubbles.find((b) => !b.resolved);
    if (!activeBubble) return;
    if (!bubbleAnswer.trim() && !chosenWorkaround.trim()) {
      setError('Enter your answer or pick one of the options inside the bubble.');
      return;
    }

    const resolvedBeforeCount = activeChallenge.bubbles.filter((b) => b.resolved).length;
    const isCompletingFinalRound = resolvedBeforeCount >= 1;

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
      if (isCompletingFinalRound) {
        await replaceChallenge({
          ...interimChallenge,
          stage: 'blueprint',
          bubbles: makeResolvedBubbles(activeBubble.thinkingDurationSeconds),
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
        return;
      }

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
        stage: 'discovering',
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
    if (activeChallenge.isLive === false) {
      setError('Live is OFF for this thread. Toggle Live back ON to continue iterating.');
      return;
    }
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
        stage: 'discovering',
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

  // Dev Mode direct background escalation (no MITM/OTP popup; always logged in Escalations Audit Log)
  const runDirectBackgroundEscalation = async (params: {
    targetThreadId: string;
    exactPrompt: string;
    provider: OutboundProviderId;
    label: string;
    recordKind?: 'main' | 'qa' | 'redraw';
    questionNote?: string;
    targetPlanScope?: TargetPlanScope;
    basePlanResponseText?: string;
  }) => {
    if (params.provider === 'claude' && !normalizedOutbound.claude.enabled) {
      setError("Anthropic's Claude is disabled in Settings. Enable Claude in Settings to run this request.");
      return;
    }
    const chosenProvider: OutboundProviderId =
      params.provider === 'claude' ? 'claude' : 'gemini';
    const providerLabel = formatProviderDisplayName(chosenProvider);
    const providerCfg = normalizedOutbound[chosenProvider];

    if (directEscalationAbortRef.current) {
      directEscalationAbortRef.current.abort();
    }
    const controller = new AbortController();
    directEscalationAbortRef.current = controller;

    setError(null);
    setPausedNotice(null);
    setDirectEscalating({
      targetThreadId: params.targetThreadId,
      label: params.label,
      providerLabel,
    });

    try {
      const result = await escalateToSuperiorThought(
        token,
        {
          provider: chosenProvider,
          directSend: true,
          exactPrompt: params.exactPrompt,
          providerConfig: providerCfg,
          apiKey:
            chosenProvider === 'gemini'
              ? undefined
              : sessionProviderKeys[chosenProvider]?.trim() || undefined,
        },
        controller.signal,
      );

      const finalResponseText =
        params.recordKind === 'redraw' &&
        params.targetPlanScope &&
        params.targetPlanScope !== 'both' &&
        params.basePlanResponseText
          ? spliceTargetedPlanUpdate(
              params.basePlanResponseText,
              result.text,
              params.targetPlanScope,
            )
          : result.text;

      const auditRecord: EscalationRecord = {
        id: `esc-${Date.now()}`,
        provider: result.provider,
        model: result.model,
        adapter: result.adapter,
        literalPrompt: params.exactPrompt,
        responseText: finalResponseText,
        groundingLinks: result.groundingLinks,
        latencyMs: result.latencyMs,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        totalTokens: result.totalTokens,
        tokensEstimated: result.tokensEstimated,
        ...(params.recordKind ? { recordKind: params.recordKind } : {}),
        ...(params.questionNote ? { questionNote: params.questionNote } : {}),
        createdAt: new Date().toISOString(),
      };

      await onUpdatePayload((prev) => ({
        ...prev,
        challenges: prev.challenges.map((c) => {
          if (c.id !== params.targetThreadId) return c;
          return {
            ...c,
            stage: 'discovering',
            escalationHistory: [auditRecord, ...c.escalationHistory],
            updatedAt: new Date().toISOString(),
          };
        }),
        updatedAt: new Date().toISOString(),
      }));

      setBackgroundReadyTitle(
        params.recordKind === 'qa'
          ? `${providerLabel} quick answer added below your plan`
          : params.recordKind === 'redraw'
            ? params.targetPlanScope && params.targetPlanScope !== 'both'
              ? `${providerLabel} refreshed ${formatPlanScopeLabel(params.targetPlanScope)}`
              : `${providerLabel} refreshed your plan`
            : `${providerLabel} response ready (logged in Escalations)`,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(
        err instanceof Error
          ? err.message
          : `Could not reach ${providerLabel}. Please try again.`,
      );
    } finally {
      if (directEscalationAbortRef.current === controller) {
        directEscalationAbortRef.current = null;
      }
      setDirectEscalating((prev) =>
        prev?.targetThreadId === params.targetThreadId ? null : prev,
      );
    }
  };

  const handleConsolidateEscalation = async (record: EscalationRecord) => {
    const targetChallenge = activeChallenge;
    if (!targetChallenge || targetChallenge.isLive === false) return;

    const targetId = targetChallenge.id;
    const providerLabel = formatProviderDisplayName(record.provider);

    setError(null);
    setPausedNotice(null);

    const pendingMeta = pendingEscalationMetaRef.current;
    pendingEscalationMetaRef.current = null;

    // Special path: Test Mode copy-paste stay-anchor rebuild — log in Escalations Audit Log AND append permanent snapshot under targetRecord
    if (
      pendingMeta?.recordKind === 'stay_anchor' &&
      pendingMeta.basePlanRecordId &&
      pendingMeta.stayAnchorPayload
    ) {
      const stay = pendingMeta.stayAnchorPayload;
      const baseRecId = pendingMeta.basePlanRecordId;
      const plansOnly = extractPlanSectionsOnly(record.responseText);
      const insight = parseStayAnchorInsight(record.responseText);
      const auditRecord: EscalationRecord = {
        ...record,
        recordKind: 'stay_anchor',
        questionNote: `Stay Anchor · ${stay.name}`,
      };
      const updatedAt = new Date().toISOString();

      await onUpdatePayload((prev) => ({
        ...prev,
        challenges: prev.challenges.map((c) => {
          if (c.id !== targetId) return c;
          return {
            ...c,
            escalationHistory: [
              auditRecord,
              ...c.escalationHistory.map((r) => {
                if (r.id !== baseRecId) return r;
                const existingSnapshots = getOrderedItinerarySnapshots(r);
                const maxSnapshotNumber = existingSnapshots.reduce(
                  (max, snap) => Math.max(max, snap.snapshotNumber),
                  1,
                );
                const newSnapshot = {
                  snapshotId: `snap-${Date.now()}-${stay.stayId}`,
                  snapshotNumber: maxSnapshotNumber + 1,
                  stayId: stay.stayId,
                  stayName: stay.name,
                  stayArea: stay.area || undefined,
                  stayPrice: stay.price || undefined,
                  stayTierLabel: stay.tierLabel || undefined,
                  planSectionsText: plansOnly || record.responseText,
                  insight,
                  escalationRecordId: auditRecord.id,
                  updatedAt,
                };
                return {
                  ...r,
                  preferredStayId: stay.stayId,
                  activeSnapshotId: newSnapshot.snapshotId,
                  itinerarySnapshots: [...existingSnapshots, newSnapshot],
                  stayAnchoredPlans: {
                    ...(r.stayAnchoredPlans || {}),
                    [stay.stayId]: newSnapshot,
                  },
                };
              }),
            ],
            updatedAt,
          };
        }),
        updatedAt,
      }));

      setReanchorError(null);
      setBackgroundReadyTitle(`Itinerary tailored to ${stay.name} (saved as new snapshot)`);
      return;
    }

    // Special path: Test Mode copy-paste Explore refresh — splice ONLY === EXPLORE === without altering Tabs 1, 2, or saved snapshots
    if (
      pendingMeta?.recordKind === 'explore_refresh' &&
      pendingMeta.basePlanRecordId
    ) {
      const baseRecId = pendingMeta.basePlanRecordId;
      const newExploreBlock = extractExploreSectionOnly(record.responseText);
      if (!newExploreBlock) {
        setRefreshExploreError(
          'Response did not include a === EXPLORE === section. Existing highlights kept.',
        );
        return;
      }
      const auditRecord: EscalationRecord = {
        ...record,
        recordKind: 'explore_refresh',
        questionNote: pendingMeta.questionNote || 'Explore Links & Contacts',
      };
      const updatedAt = new Date().toISOString();

      await onUpdatePayload((prev) => ({
        ...prev,
        challenges: prev.challenges.map((c) => {
          if (c.id !== targetId) return c;
          return {
            ...c,
            escalationHistory: [
              auditRecord,
              ...c.escalationHistory.map((r) => {
                if (r.id !== baseRecId) return r;
                return {
                  ...r,
                  responseText: spliceExploreSection(r.responseText, record.responseText),
                };
              }),
            ],
            updatedAt,
          };
        }),
        updatedAt,
      }));

      setRefreshExploreError(null);
      setBackgroundReadyTitle('What to Explore updated with links and contact numbers');
      return;
    }

    const finalResponseText =
      pendingMeta?.recordKind === 'redraw' &&
      pendingMeta.targetPlanScope &&
      pendingMeta.targetPlanScope !== 'both' &&
      pendingMeta.basePlanResponseText
        ? spliceTargetedPlanUpdate(
            pendingMeta.basePlanResponseText,
            record.responseText,
            pendingMeta.targetPlanScope,
          )
        : record.responseText;

    const enrichedRecord: EscalationRecord = {
      ...record,
      responseText: finalResponseText,
      ...(pendingMeta?.recordKind ? { recordKind: pendingMeta.recordKind } : {}),
      ...(pendingMeta?.questionNote ? { questionNote: pendingMeta.questionNote } : {}),
    };

    // Save the public LLM response IMMEDIATELY with zero automatic Private LLM wait.
    await onUpdatePayload((prev) => ({
      ...prev,
      challenges: prev.challenges.map((c) => {
        if (c.id !== targetId) return c;
        return {
          ...c,
          stage: 'discovering',
          escalationHistory: [enrichedRecord, ...c.escalationHistory],
          updatedAt: new Date().toISOString(),
        };
      }),
      updatedAt: new Date().toISOString(),
    }));

    setBackgroundReadyTitle(
      enrichedRecord.recordKind === 'qa'
        ? `${providerLabel} quick answer added below your plan`
        : enrichedRecord.recordKind === 'redraw'
          ? pendingMeta?.targetPlanScope && pendingMeta.targetPlanScope !== 'both'
            ? `${providerLabel} refreshed ${formatPlanScopeLabel(pendingMeta.targetPlanScope)}`
            : `${providerLabel} refreshed your plan in the same layout`
          : `${providerLabel} response saved — ready on screen`,
    );
  };

  const handleResetPreferredStay = async (recordId: string) => {
    const targetChallenge = activeChallenge;
    if (!targetChallenge) return;
    const targetId = targetChallenge.id;
    setReanchorError(null);
    await onUpdatePayload((prev) => ({
      ...prev,
      challenges: prev.challenges.map((c) => {
        if (c.id !== targetId) return c;
        return {
          ...c,
          escalationHistory: c.escalationHistory.map((r) =>
            r.id === recordId
              ? { ...r, preferredStayId: undefined, activeSnapshotId: undefined }
              : r,
          ),
          updatedAt: new Date().toISOString(),
        };
      }),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleSelectSnapshot = async (
    recordId: string,
    snapshotId: string | undefined,
  ) => {
    const targetChallenge = activeChallenge;
    if (!targetChallenge) return;
    const targetId = targetChallenge.id;
    setReanchorError(null);
    await onUpdatePayload((prev) => ({
      ...prev,
      challenges: prev.challenges.map((c) => {
        if (c.id !== targetId) return c;
        return {
          ...c,
          escalationHistory: c.escalationHistory.map((r) => {
            if (r.id !== recordId) return r;
            if (!snapshotId) {
              return { ...r, preferredStayId: undefined, activeSnapshotId: undefined };
            }
            const snapshots = getOrderedItinerarySnapshots(r);
            const matched = snapshots.find((s) => s.snapshotId === snapshotId);
            if (!matched) return r;
            return {
              ...r,
              preferredStayId: matched.stayId,
              activeSnapshotId: matched.snapshotId,
            };
          }),
          updatedAt: new Date().toISOString(),
        };
      }),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleSelectPreferredStay = async (
    recordId: string,
    stay: SelectedStayAnchorPayload,
    forceRebuild = false,
  ) => {
    const targetChallenge = activeChallenge;
    if (!targetChallenge) return;
    const baseRecord = targetChallenge.escalationHistory.find((r) => r.id === recordId);
    if (!baseRecord) return;
    const targetId = targetChallenge.id;

    setReanchorError(null);

    // 1. If already built & saved as a snapshot for this stay (and not force-rebuilding), jump to its newest snapshot!
    const existingSnapshots = getOrderedItinerarySnapshots(baseRecord);
    const latestMatchForStay = [...existingSnapshots]
      .reverse()
      .find((snap) => snap.stayId === stay.stayId);
    if (!forceRebuild && (latestMatchForStay || baseRecord.stayAnchoredPlans?.[stay.stayId])) {
      await onUpdatePayload((prev) => ({
        ...prev,
        challenges: prev.challenges.map((c) => {
          if (c.id !== targetId) return c;
          return {
            ...c,
            escalationHistory: c.escalationHistory.map((r) =>
              r.id === recordId
                ? {
                    ...r,
                    preferredStayId: stay.stayId,
                    activeSnapshotId: latestMatchForStay?.snapshotId,
                  }
                : r,
            ),
            updatedAt: new Date().toISOString(),
          };
        }),
        updatedAt: new Date().toISOString(),
      }));
      return;
    }

    const plansOnlyText = extractPlanSectionsOnly(baseRecord.responseText);
    if (!plansOnlyText) {
      setReanchorError('No structured itinerary plans were found to re-anchor around this stay.');
      return;
    }

    const destinationHint = targetChallenge.title
      .replace(/^trip\s*[:·-]\s*/i, '')
      .trim();
    const dateHintMatch = baseRecord.literalPrompt?.match(
      /starting\s+([^.\n]{4,55})/i,
    );
    const tripWindow = dateHintMatch?.[1]?.trim();

    // 2. Test Mode: open Copy-Paste Escalation Gate with the exact Zero-PII stay-anchor prompt
    if (isTestMode) {
      const literalPrompt = buildZeroPiiStayAnchorPrompt({
        destination: destinationHint,
        tripWindow,
        stayName: stay.name,
        stayArea: stay.area || undefined,
        stayTierLabel: stay.tierLabel || undefined,
        stayPrice: stay.price || undefined,
        stayPerks: stay.perks,
        stayCommuteNote: stay.commuteNote,
        plansOnlyText,
      });
      const preparedDraft = buildPreparedDraftForPrompt(literalPrompt, 'direct-retry');
      pendingEscalationMetaRef.current = {
        recordKind: 'stay_anchor',
        questionNote: `Stay Anchor · ${stay.name}`,
        basePlanRecordId: recordId,
        stayAnchorPayload: stay,
      };
      setEscalationModalState({
        goalNote: `${targetChallenge.title} · Tailor to ${stay.name}`,
        preparedDraft,
        suggestedProvider:
          baseRecord.provider === 'gemini' || baseRecord.provider === 'claude'
            ? baseRecord.provider
            : 'gemini',
        suggestedReason: `Zero-PII stay-anchor rebuild for ${stay.name} — paste response to update Itinerary & Timeline and log in Escalations.`,
        recordKind: 'stay_anchor',
        questionNote: `Stay Anchor · ${stay.name}`,
      });
      return;
    }

    // 3. Dev Mode: run Zero-PII stay-anchor rebuild silently in the background (no OTP/MITM popup)
    // and ALWAYS log the prompt + response inside Escalations (the Audit Log).
    const chosenProvider: OutboundProviderId =
      baseRecord.provider === 'claude' && normalizedOutbound.claude.enabled
        ? 'claude'
        : 'gemini';
    const providerCfg = normalizedOutbound[chosenProvider];

    if (reanchorAbortRef.current) {
      reanchorAbortRef.current.abort();
    }
    const controller = new AbortController();
    reanchorAbortRef.current = controller;
    setReanchoringStay({ recordId, stayId: stay.stayId, stayName: stay.name });

    try {
      const result = await reanchorTripStayBackground(
        token,
        {
          provider: chosenProvider,
          providerConfig: providerCfg,
          apiKey:
            chosenProvider === 'gemini'
              ? undefined
              : sessionProviderKeys[chosenProvider]?.trim() || undefined,
          destination: destinationHint,
          tripWindow,
          stay: {
            name: stay.name,
            area: stay.area || undefined,
            tierLabel: stay.tierLabel || undefined,
            price: stay.price || undefined,
            perks: stay.perks,
            commuteNote: stay.commuteNote,
          },
          plansText: plansOnlyText,
        },
        controller.signal,
      );

      const rebuiltPlansOnly = extractPlanSectionsOnly(result.text);
      if (!rebuiltPlansOnly) {
        throw new Error('Response did not include updated === PLAN: === stops. Standard itinerary kept.');
      }

      const insight = parseStayAnchorInsight(result.text);
      const updatedAt = new Date().toISOString();
      const auditRecord: EscalationRecord = {
        id: `esc-stay-${Date.now()}`,
        provider: result.provider,
        model: result.model,
        adapter: result.adapter,
        literalPrompt: result.literalPrompt,
        responseText: result.text,
        groundingLinks: result.groundingLinks,
        latencyMs: result.latencyMs,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        totalTokens: result.totalTokens,
        tokensEstimated: result.tokensEstimated,
        recordKind: 'stay_anchor',
        questionNote: `Stay Anchor · ${stay.name}`,
        createdAt: updatedAt,
      };

      await onUpdatePayload((prev) => ({
        ...prev,
        challenges: prev.challenges.map((c) => {
          if (c.id !== targetId) return c;
          return {
            ...c,
            escalationHistory: [
              auditRecord,
              ...c.escalationHistory.map((r) => {
                if (r.id !== recordId) return r;
                const currentSnapshots = getOrderedItinerarySnapshots(r);
                const maxSnapshotNumber = currentSnapshots.reduce(
                  (max, snap) => Math.max(max, snap.snapshotNumber),
                  1,
                );
                const newSnapshot = {
                  snapshotId: `snap-${Date.now()}-${stay.stayId}`,
                  snapshotNumber: maxSnapshotNumber + 1,
                  stayId: stay.stayId,
                  stayName: stay.name,
                  stayArea: stay.area || undefined,
                  stayPrice: stay.price || undefined,
                  stayTierLabel: stay.tierLabel || undefined,
                  planSectionsText: rebuiltPlansOnly,
                  insight,
                  escalationRecordId: auditRecord.id,
                  updatedAt,
                };
                return {
                  ...r,
                  preferredStayId: stay.stayId,
                  activeSnapshotId: newSnapshot.snapshotId,
                  itinerarySnapshots: [...currentSnapshots, newSnapshot],
                  stayAnchoredPlans: {
                    ...(r.stayAnchoredPlans || {}),
                    [stay.stayId]: newSnapshot,
                  },
                };
              }),
            ],
            updatedAt,
          };
        }),
        updatedAt,
      }));

      setBackgroundReadyTitle(`Itinerary tailored to ${stay.name} (saved as new snapshot)`);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setReanchorError(
        err instanceof Error
          ? err.message
          : 'Could not optimize itinerary for the selected stay. Standard plan kept.',
      );
    } finally {
      if (reanchorAbortRef.current === controller) {
        reanchorAbortRef.current = null;
      }
      setReanchoringStay((prev) => (prev?.stayId === stay.stayId ? null : prev));
    }
  };

  const handleRefreshExplore = async (
    recordId: string,
    items: TripExploreItem[],
    destination: string,
  ) => {
    const targetChallenge = activeChallenge;
    if (!targetChallenge) return;
    const baseRecord = targetChallenge.escalationHistory.find((r) => r.id === recordId);
    if (!baseRecord) return;
    const targetId = targetChallenge.id;

    setRefreshExploreError(null);

    const destinationHint =
      destination.trim() ||
      targetChallenge.title.replace(/^trip\s*[:·-]\s*/i, '').trim() ||
      'Trip destination';
    const literalPrompt = buildZeroPiiExploreRefreshPrompt({
      destination: destinationHint,
      items: items.map((item) => ({
        title: item.title,
        location: item.location || undefined,
        category: item.category || undefined,
        why: item.why || undefined,
        cost: item.cost || undefined,
      })),
    });

    if (isTestMode) {
      const preparedDraft = buildPreparedDraftForPrompt(literalPrompt, 'direct-retry');
      pendingEscalationMetaRef.current = {
        recordKind: 'explore_refresh',
        questionNote: `Explore Links & Contacts · ${destinationHint}`,
        basePlanRecordId: recordId,
        basePlanResponseText: baseRecord.responseText,
      };
      setEscalationModalState({
        goalNote: `${targetChallenge.title} · Refresh Explore Links & Contacts`,
        preparedDraft,
        suggestedProvider:
          baseRecord.provider === 'gemini' || baseRecord.provider === 'claude'
            ? baseRecord.provider
            : 'gemini',
        suggestedReason:
          'Zero-PII refresh to add official HTTPS links and public phone/WhatsApp contacts to What to Explore without altering Tabs 1 or 2.',
        recordKind: 'explore_refresh',
        questionNote: `Explore Links & Contacts · ${destinationHint}`,
      });
      return;
    }

    const chosenProvider: OutboundProviderId =
      baseRecord.provider === 'claude' && normalizedOutbound.claude.enabled
        ? 'claude'
        : 'gemini';
    const providerCfg = normalizedOutbound[chosenProvider];

    if (refreshExploreAbortRef.current) {
      refreshExploreAbortRef.current.abort();
    }
    const controller = new AbortController();
    refreshExploreAbortRef.current = controller;
    setRefreshingExploreRecordId(recordId);

    try {
      const result = await escalateToSuperiorThought(
        token,
        {
          provider: chosenProvider,
          directSend: true,
          exactPrompt: literalPrompt,
          providerConfig: providerCfg,
          apiKey:
            chosenProvider === 'gemini'
              ? undefined
              : sessionProviderKeys[chosenProvider]?.trim() || undefined,
        },
        controller.signal,
      );

      const newExploreBlock = extractExploreSectionOnly(result.text);
      if (!newExploreBlock) {
        throw new Error(
          'Response did not include a === EXPLORE === section. Existing highlights kept.',
        );
      }

      const updatedAt = new Date().toISOString();
      const auditRecord: EscalationRecord = {
        id: `esc-explore-${Date.now()}`,
        provider: result.provider,
        model: result.model,
        adapter: result.adapter,
        literalPrompt,
        responseText: result.text,
        groundingLinks: result.groundingLinks,
        latencyMs: result.latencyMs,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        totalTokens: result.totalTokens,
        tokensEstimated: result.tokensEstimated,
        recordKind: 'explore_refresh',
        questionNote: `Explore Links & Contacts · ${destinationHint}`,
        createdAt: updatedAt,
      };

      await onUpdatePayload((prev) => ({
        ...prev,
        challenges: prev.challenges.map((c) => {
          if (c.id !== targetId) return c;
          return {
            ...c,
            escalationHistory: [
              auditRecord,
              ...c.escalationHistory.map((r) => {
                if (r.id !== recordId) return r;
                return {
                  ...r,
                  responseText: spliceExploreSection(r.responseText, result.text),
                };
              }),
            ],
            updatedAt,
          };
        }),
        updatedAt,
      }));

      setBackgroundReadyTitle('What to Explore updated with verified links and contacts');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setRefreshExploreError(
        err instanceof Error
          ? err.message
          : 'Could not refresh What to Explore links and contacts. Existing items kept.',
      );
    } finally {
      if (refreshExploreAbortRef.current === controller) {
        refreshExploreAbortRef.current = null;
      }
      setRefreshingExploreRecordId((prev) => (prev === recordId ? null : prev));
    }
  };

  const handleDeleteEscalationRecord = async (recordId: string) => {
    const targetChallenge = activeChallenge;
    if (!targetChallenge || targetChallenge.isLive === false) return;
    const targetId = targetChallenge.id;
    await onUpdatePayload((prev) => ({
      ...prev,
      challenges: prev.challenges.map((c) => {
        if (c.id !== targetId) return c;
        return {
          ...c,
          escalationHistory: c.escalationHistory.filter((r) => r.id !== recordId),
          updatedAt: new Date().toISOString(),
        };
      }),
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleAskPrivateLlmOnRecord = async (recordId: string, question: string) => {
    const targetChallenge = activeChallenge;
    if (!targetChallenge || targetChallenge.isLive === false) return;
    const targetRecord = targetChallenge.escalationHistory.find((r) => r.id === recordId);
    if (!targetRecord) return;

    setError(null);
    const controller = new AbortController();
    judgeAbortRef.current = controller;
    setJudgingRecordId(recordId);

    try {
      const result = await judgeEscalationResponsePrivately(
        payload.localLlmConfig,
        payload.profile,
        currentCoachNotes,
        targetChallenge,
        targetRecord,
        question,
        { signal: controller.signal },
      );

      await onUpdatePayload((prev) => ({
        ...prev,
        challenges: prev.challenges.map((c) => {
          if (c.id !== targetChallenge.id) return c;
          return {
            ...c,
            escalationHistory: c.escalationHistory.map((rec) =>
              rec.id === recordId
                ? {
                    ...rec,
                    privateJudgment: result.judgment,
                    privateJudgmentQuestion: question.trim() || 'How can this be tailored to me?',
                    privateJudgmentAt: new Date().toISOString(),
                    privateJudgmentDurationSeconds: result.durationSeconds,
                  }
                : rec,
            ),
            updatedAt: new Date().toISOString(),
          };
        }),
        updatedAt: new Date().toISOString(),
      }));
    } catch (err) {
      if (err instanceof LocalLlmPausedError) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Could not reach your Local Private LLM for second-level judgment.',
      );
    } finally {
      if (judgeAbortRef.current === controller) {
        judgeAbortRef.current = null;
      }
      setJudgingRecordId((prev) => (prev === recordId ? null : prev));
    }
  };

  const handleSavePrivateCoachNotes = async (nextNotes: typeof currentCoachNotes) => {
    await onUpdatePayload((prev) => ({
      ...prev,
      privateCoachNotes: nextNotes,
      updatedAt: new Date().toISOString(),
    }));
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
    if (!activeChallenge || activeChallenge.isLive === false || !customTaskTitle.trim()) return;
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

  const effectiveOllamaBaseUrl = llmDraft.baseUrl?.trim() || 'http://localhost:11434';
  const effectiveOllamaPort = (() => {
    try {
      const parsed = new URL(effectiveOllamaBaseUrl);
      return parsed.port || (parsed.protocol === 'https:' ? '443' : '11434');
    } catch {
      return '11434';
    }
  })();

  useEffect(() => {
    if (view !== 'settings') return;
    let cancelled = false;
    void (async () => {
      const res = await testLocalLlmConnection({
        providerType: 'ollama',
        baseUrl: effectiveOllamaBaseUrl,
        model: llmDraft.model,
      });
      if (cancelled) return;
      if (res.ok && res.models.length > 0) {
        setDetectedOllamaModels(res.models);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [view, effectiveOllamaBaseUrl, llmDraft.model]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsSavedNotice(null);
    const normalizedLocalConfig: LocalLlmConfig = {
      providerType: 'ollama',
      baseUrl: effectiveOllamaBaseUrl,
      model: llmDraft.model.trim() || 'llama3.2',
    };
    setLlmDraft(normalizedLocalConfig);
    await onUpdatePayload((prev) => ({
      ...prev,
      localLlmConfig: normalizedLocalConfig,
      outboundProviders: outboundDraft,
      updatedAt: new Date().toISOString(),
    }));
    setSettingsSavedNotice('Settings encrypted & saved to your vault.');
  };

  const handleTestConnection = async () => {
    setTestingConn(true);
    const normalizedLocalConfig: LocalLlmConfig = {
      providerType: 'ollama',
      baseUrl: effectiveOllamaBaseUrl,
      model: llmDraft.model,
    };
    const res = await testLocalLlmConnection(normalizedLocalConfig);
    setConnectionStatus(res);
    if (res.models.length > 0) {
      setDetectedOllamaModels(res.models);
    }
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
    if (
      inferablePendingQueue.length === 0 ||
      inferringProfile ||
      (view === 'challenges' && !creatingNew && activeChallenge && activeChallenge.isLive === false)
    ) {
      return;
    }
    setError(null);
    setInferenceNotice(null);
    setInferringProfile(true);
    try {
      const result = await inferKnowledgeFromPendingPrompts(
        payload.localLlmConfig,
        payload.profile,
        currentInferredProfile,
        inferablePendingQueue,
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
      // Keep any held prompts belonging to threads whose Live toggle is currently OFF
      const processedIds = new Set(inferablePendingQueue.map((item) => item.id));
      const remainingQueue = pendingQueueRef.current.filter((item) => !processedIds.has(item.id));
      pendingQueueRef.current = remainingQueue;
      setPendingQueue(remainingQueue);
      if (remainingQueue.length > 0) {
        const encryptedBlob = await encryptPendingQueueWithMasterKey(masterKey, remainingQueue);
        preEncryptedPendingRef.current = encryptedBlob;
        await savePendingInferenceBlob(token, encryptedBlob);
      } else {
        preEncryptedPendingRef.current = null;
        await clearPendingInferenceBlob(token);
      }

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

  const handleDiscardPendingInference = async () => {
    if (inferablePendingQueue.length === 0 || inferringProfile) return;
    setError(null);
    setInferenceNotice(null);
    const discardedIds = new Set(inferablePendingQueue.map((item) => item.id));
    const remainingQueue = pendingQueueRef.current.filter((item) => !discardedIds.has(item.id));
    pendingQueueRef.current = remainingQueue;
    setPendingQueue(remainingQueue);
    try {
      if (remainingQueue.length > 0) {
        const encryptedBlob = await encryptPendingQueueWithMasterKey(masterKey, remainingQueue);
        preEncryptedPendingRef.current = encryptedBlob;
        await savePendingInferenceBlob(token, encryptedBlob);
      } else {
        preEncryptedPendingRef.current = null;
        await clearPendingInferenceBlob(token);
      }
      setInferenceNotice(
        `Discarded ${discardedIds.size} pending profile update(s). Your Standard and Inferred Profiles were unchanged.`,
      );
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Cleared pending updates locally, but failed to update the encrypted queue.',
      );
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
    setThreadUnlockError(null);
    setLockedThreadIds([]);
    setThreadUnlockCode('');
  };

  const handleToggleThreadLive = async () => {
    if (!activeChallenge) return;
    const nextIsLive = activeChallenge.isLive === false;
    if (!nextIsLive && localLlmAbortRef.current) {
      localLlmAbortRef.current.abort();
      localLlmAbortRef.current = null;
      setThinking(false);
      setSummarizingThread(false);
      setGeneratingEvents(false);
    }
    setPausedNotice(null);
    setError(null);
    if (!nextIsLive) {
      setEditingTaskId(null);
    }
    await replaceChallenge({
      ...activeChallenge,
      isLive: nextIsLive,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleUnlockEscalationsAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEscalationsUnlockError(null);
    setEscalationsAuditUnlocked(true);
    setEscalationsTotpCode('');
  };

  const handleGenerateThreadSummary = async () => {
    if (!activeChallenge) return;
    if (activeChallenge.isLive === false) {
      setSummaryNotice('Live is OFF for this thread. Toggle Live back ON to refresh the summary.');
      return;
    }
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
    if (activeChallenge.isLive === false) {
      setEventsNotice('Live is OFF for this thread. Toggle Live back ON to generate or regenerate Daily Focus Events.');
      return;
    }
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

  const toggleTaskTip = (taskId: string) => {
    setOpenTipTaskIds((prev) =>
      prev.includes(taskId) ? prev.filter((id) => id !== taskId) : [...prev, taskId],
    );
  };

  const activeBubble = activeChallenge?.bubbles.find((b) => !b.resolved) ?? null;
  const resolvedBubbles = activeChallenge?.bubbles.filter((b) => b.resolved) ?? [];

  const allDailyTasks =
    activeChallenge && !lockedThreadIds.includes(activeChallenge.id)
      ? activeChallenge.tasks
          .filter((t) => t.dailyFocus)
          .map((task) => ({ challenge: activeChallenge, task }))
      : [];

  return (
    <div className="min-h-screen flex flex-col text-[var(--fb-text)]">
      {/* Embedded Top-Right Corner Icons (no flat menu bar) */}
      <div className="fixed top-4 right-4 z-30 flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            if (view === 'settings') {
              navigateToView('challenges');
              if (!activeChallengeId) {
                setCreatingNew(true);
                setIntakeStage('pick');
              }
            } else {
              navigateToView('settings');
            }
          }}
          aria-label="Settings"
          aria-pressed={view === 'settings'}
          title={view === 'settings' ? 'Back to workspace' : 'Settings'}
          className={`inline-flex items-center justify-center p-2 rounded-full border backdrop-blur-md transition-colors shrink-0 cursor-pointer ${
            view === 'settings'
              ? 'border-teal-700/70 bg-teal-50/90 text-teal-900 shadow-sm'
              : 'border-white/60 bg-white/45 text-slate-700 hover:text-slate-950 hover:bg-white/80'
          }`}
        >
          <Settings className="w-4 h-4" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => void handleLockWithFlush()}
          aria-label="Lock Vault & Log Out"
          title="Lock Vault & Log Out"
          className="inline-flex items-center justify-center p-2 rounded-full border border-white/60 bg-white/45 backdrop-blur-md text-slate-700 hover:text-slate-950 hover:bg-white/80 transition-colors shrink-0 cursor-pointer"
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>

      <main
        className={`flex-1 w-full mx-auto pt-12 sm:pt-14 pb-24 ${
          view === 'challenges' &&
          !creatingNew &&
          activeChallenge &&
          activeChallenge.kind === 'project' &&
          activeChallenge.escalationHistory.length > 0
            ? 'max-w-[1480px] px-3 sm:px-5'
            : 'max-w-5xl px-4 sm:px-6'
        }`}
      >
        <div className="flex flex-col gap-6 items-center w-full">
          {/* Main Workspace Area */}
          <section className="w-full flex flex-col gap-5 items-center">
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
                  {isConsolidatingAny ? (
                    <Hourglass className="w-3.5 h-3.5 text-amber-700 animate-spin shrink-0" aria-hidden="true" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5 text-teal-700 animate-spin shrink-0" aria-hidden="true" />
                  )}
                  <span className="font-medium">
                    {isConsolidatingAny ? (
                      <>
                        Embedding {consolidatingThread.providerLabel} guidance in background RAM for{' '}
                        <span className="font-semibold">{consolidatingThread.threadTitle}</span>{' '}
                        <span className="font-mono tabular-nums font-semibold">
                          ({formattedConsolidationTime})
                        </span>
                      </>
                    ) : (
                      <>
                        Private LLM is thinking...{' '}
                        <span className="font-mono tabular-nums font-semibold">({formattedThinkingTime})</span>
                      </>
                    )}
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
              <div className="w-full max-w-4xl flex flex-col gap-6">
                {intakeStage === 'pick' ? (
                  <div className="flex flex-col items-center text-center gap-6 py-4 sm:py-6">
                    <div className="flex flex-col items-center gap-3">
                      <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance">
                        What are we thinking through today?
                      </h1>
                      <div
                        role="group"
                        aria-label="Thread Type"
                        className="inline-flex items-center gap-1 p-1 rounded-xl glass-panel mt-1"
                      >
                        <button
                          type="button"
                          aria-pressed={newKind === 'project'}
                          onClick={() => setNewKind('project')}
                          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                            newKind === 'project'
                              ? 'bg-teal-700 text-white shadow-xs'
                              : 'text-slate-700 hover:text-slate-950'
                          }`}
                        >
                          Life / Project
                        </button>
                        <button
                          type="button"
                          aria-pressed={newKind === 'daily'}
                          onClick={() => setNewKind('daily')}
                          className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                            newKind === 'daily'
                              ? 'bg-teal-700 text-white shadow-xs'
                              : 'text-slate-700 hover:text-slate-950'
                          }`}
                        >
                          To-Do
                        </button>
                      </div>
                    </div>

                    {newKind === 'project' ? (
                      <div className="w-full flex flex-col gap-3.5 text-left">
                        <div className="fb-marquee-viewport py-2">
                          <div className="fb-marquee-track-left">
                            {[...LIFE_PROJECT_TEMPLATES.slice(0, 5), ...LIFE_PROJECT_TEMPLATES.slice(0, 5)].map(
                              (tmpl, idx) => {
                                const { Icon: TemplateIcon, toneClass } = getThreadGroupMeta(tmpl.id);
                                return (
                                  <button
                                    key={`r1-${tmpl.id}-${idx}`}
                                    type="button"
                                    onClick={() => {
                                      handleSelectLifeTemplate(tmpl.id, true);
                                      setIntakeStage('compose');
                                    }}
                                    className="fb-card-float w-56 shrink-0 text-left rounded-2xl glass-panel hover:bg-white/90 hover:border-teal-600/60 p-4 transition-all hover:-translate-y-1 cursor-pointer flex flex-col gap-2"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${toneClass}`}
                                      >
                                        <TemplateIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                      </span>
                                      <span className="text-sm font-bold text-slate-900 truncate">
                                        {tmpl.label}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                                      {tmpl.description}
                                    </p>
                                  </button>
                                );
                              },
                            )}
                          </div>
                        </div>

                        <div className="fb-marquee-viewport py-2">
                          <div className="fb-marquee-track-right">
                            {[...LIFE_PROJECT_TEMPLATES.slice(5), ...LIFE_PROJECT_TEMPLATES.slice(5)].map(
                              (tmpl, idx) => {
                                const { Icon: TemplateIcon, toneClass } = getThreadGroupMeta(tmpl.id);
                                return (
                                  <button
                                    key={`r2-${tmpl.id}-${idx}`}
                                    type="button"
                                    onClick={() => {
                                      handleSelectLifeTemplate(tmpl.id, true);
                                      setIntakeStage('compose');
                                    }}
                                    className="fb-card-float w-56 shrink-0 text-left rounded-2xl glass-panel hover:bg-white/90 hover:border-teal-600/60 p-4 transition-all hover:-translate-y-1 cursor-pointer flex flex-col gap-2"
                                  >
                                    <div className="flex items-center gap-2">
                                      <span
                                        className={`w-6 h-6 rounded-md border flex items-center justify-center shrink-0 ${toneClass}`}
                                      >
                                        <TemplateIcon className="w-3.5 h-3.5" aria-hidden="true" />
                                      </span>
                                      <span className="text-sm font-bold text-slate-900 truncate">
                                        {tmpl.label}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                                      {tmpl.description}
                                    </p>
                                  </button>
                                );
                              },
                            )}
                          </div>
                        </div>
                        <p className="text-center text-xs text-slate-500 pt-1">
                          Hover to pause · Click any template to start
                        </p>
                      </div>
                    ) : (
                      <div className="w-full max-w-md pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            setNewKind('daily');
                            setNewTemplateId('custom');
                            setNewTitle('');
                            setNewContext('');
                            setIntakeStage('compose');
                          }}
                          className="w-full rounded-2xl glass-panel hover:bg-white/90 hover:border-teal-600/60 p-6 text-left transition-all hover:-translate-y-0.5 cursor-pointer flex flex-col gap-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-base font-bold text-slate-900">
                              <CheckSquare className="w-5 h-5 text-teal-800" aria-hidden="true" />
                              <span>Standard To-Do</span>
                            </span>
                            <ArrowRight className="w-4 h-4 text-teal-800" aria-hidden="true" />
                          </div>
                          <p className="text-xs text-slate-600 leading-relaxed">
                            Start a focused task thread and turn it cleanly into Daily Focus events.
                          </p>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className={`glass-panel rounded-2xl p-6 w-full mx-auto relative overflow-hidden ${
                      newKind === 'project' ? 'max-w-4xl' : 'max-w-3xl'
                    }`}
                  >
                    {thinking && <div aria-hidden="true" className="fan-card-sweep" />}
                    <div className="relative z-10 flex flex-col gap-4">
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/60">
                        <button
                          type="button"
                          disabled={thinking}
                          onClick={() => setIntakeStage('pick')}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                        >
                          <span>← Change template</span>
                        </button>
                        <span className="text-xs font-semibold text-slate-700">
                          {newKind === 'daily'
                            ? 'Standard To-Do'
                            : `Life / Project · ${getLifeProjectTemplate(newTemplateId)?.label || 'Custom Project'}`}
                        </span>
                      </div>

                      {newKind === 'project' && (() => {
                        const routed = getRecommendedProviderForScenario(newTemplateId);
                        const activeProvider: OutboundProviderId =
                          assignedProviderOverride ?? routed.provider;
                        const isClaude = activeProvider === 'claude';
                        const activeLabel = isClaude ? 'Claude' : 'Gemini';
                        const nextLabel = isClaude ? 'Gemini' : 'Claude';
                        return (
                          <div className="flex items-center justify-end">
                            <button
                              type="button"
                              disabled={thinking}
                              title={`Click to switch to ${nextLabel}`}
                              aria-label={`Assigned to ${activeLabel}. Click to switch to ${nextLabel}.`}
                              onClick={() =>
                                setAssignedProviderOverride(isClaude ? 'gemini' : 'claude')
                              }
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-50 ${
                                isClaude
                                  ? 'bg-indigo-50/95 border-indigo-200 text-indigo-900 hover:bg-indigo-100/90'
                                  : 'bg-teal-50/95 border-teal-200 text-teal-900 hover:bg-teal-100/90'
                              }`}
                            >
                              {isClaude ? (
                                <Brain className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                              <span>Assigned: {activeLabel}</span>
                              <span className="text-[10px] font-medium opacity-70">
                                · switch to {nextLabel}
                              </span>
                            </button>
                          </div>
                        );
                      })()}

                      <form onSubmit={handleCreateChallenge} className="flex flex-col gap-4">
                        {newKind === 'project' ? (
                          <div className="relative rounded-2xl overflow-hidden">
                            {newTemplateId === 'commute' ? (
                              <CommuteNarrativeBuilder
                                disabled={thinking}
                                activePromptVersion={payload.activePromptVersions?.commute}
                                onSync={handleCommuteBuilderSync}
                              />
                            ) : (
                              <LifeProjectNarrativeBuilder
                                key={newTemplateId}
                                templateId={newTemplateId}
                                disabled={thinking}
                                activePromptVersion={payload.activePromptVersions?.[newTemplateId]}
                                onSync={handleCommuteBuilderSync}
                              />
                            )}
                            {thinking && <div aria-hidden="true" className="fan-box-sweep" />}
                          </div>
                        ) : (
                          <>
                            <div>
                              <label htmlFor="ch-title" className="block text-xs font-semibold text-slate-700 mb-1.5">
                                Goal or Thread Title
                              </label>
                              <input
                                id="ch-title"
                                type="text"
                                required
                                autoFocus
                                readOnly={thinking}
                                value={newTitle}
                                onChange={(e) => setNewTitle(e.target.value)}
                                placeholder="e.g., Today’s Errands, Bank Follow-Up & Refill Schedule"
                                className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm"
                              />
                            </div>

                            <div>
                              <label htmlFor="ch-context" className="block text-xs font-semibold text-slate-700 mb-1.5">
                                Describe your situation in detail
                              </label>
                              <div className="relative rounded-xl overflow-hidden">
                                <textarea
                                  id="ch-context"
                                  rows={5}
                                  required
                                  readOnly={thinking}
                                  value={newContext}
                                  onChange={(e) => setNewContext(e.target.value)}
                                  placeholder="Explain the tasks you want sequenced, deadlines, or personal constraints to work around..."
                                  className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm block"
                                />
                                {thinking && <div aria-hidden="true" className="fan-box-sweep" />}
                              </div>
                            </div>
                          </>
                        )}

                        <div className="flex flex-wrap items-center justify-end gap-2.5">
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
                          {newKind === 'project' ? (
                            <button
                              type="button"
                              disabled={thinking || !commuteBuilderReady}
                              onClick={() => void handleEscalateFromBuilder()}
                              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                            >
                              {isTestMode ? (
                                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                              ) : (
                                <Zap className="w-4 h-4" aria-hidden="true" />
                              )}
                              <span>
                                {isTestMode ? 'Test Escalate (Copy & Paste)' : 'Build & Send Plan'}
                              </span>
                              <ArrowRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                          ) : (
                            <button
                              type="submit"
                              disabled={thinking}
                              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                            >
                              <span className="tabular-nums">{thinking ? thinkingLabel : 'Reason it'}</span>
                              <ArrowRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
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
                  </div>
                )}
              </div>
            )}

            {view === 'challenges' && !creatingNew && !activeChallenge && (() => {
              const sortedThreads = [...payload.challenges].sort(
                (a, b) =>
                  new Date(b.createdAt || b.updatedAt).getTime() -
                  new Date(a.createdAt || a.updatedAt).getTime(),
              );
              return (
                <div className="w-full max-w-4xl glass-panel rounded-3xl overflow-hidden flex flex-col">
                  <div className="px-5 py-3.5 sm:px-6 bg-[var(--fb-heading-band)] border-b border-slate-300/45 flex items-center justify-between gap-4">
                    <div className="flex items-baseline gap-2.5 min-w-0">
                      <h1 className="text-lg font-bold text-[var(--fb-heading)] tracking-tight">
                        Threads
                      </h1>
                      <span className="text-xs font-mono text-slate-600 tabular-nums">
                        {sortedThreads.length}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCreatingNew(true);
                        setIntakeStage('pick');
                        setNewKind('project');
                        setNewTemplateId('custom');
                        setNewTitle('');
                        setNewContext('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold fb-theme-btn rounded-xl cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>New Thread</span>
                    </button>
                  </div>

                  {sortedThreads.length === 0 ? (
                    <div className="px-6 py-14 text-center flex flex-col items-center gap-2">
                      <p className="text-sm font-semibold text-slate-800">Your inbox is empty</p>
                      <p className="text-xs text-slate-600 max-w-sm">
                        Click New Thread on the right to start a thread.
                      </p>
                    </div>
                  ) : (
                    <div role="list" className="divide-y divide-slate-300/35">
                      {sortedThreads.map((ch, idx) => {
                        const isLocked = lockedThreadIds.includes(ch.id);
                        const isConfirmingDelete = confirmDeleteThreadId === ch.id;
                        const isDeleting = deletingThreadId === ch.id;
                        const displayTitle = isLocked
                          ? `Encrypted Thread #${String(idx + 1).padStart(2, '0')}`
                          : ch.title;
                        const { Icon: GroupIcon, label: groupLabel, toneClass } =
                          getThreadGroupMeta(ch.templateId, ch.kind);
                        const madeAt = ch.createdAt || ch.updatedAt;

                        return (
                          <div
                            key={ch.id}
                            role="listitem"
                            className="flex flex-col hover:bg-white/45 transition-colors"
                          >
                            <div className="px-4 sm:px-5 py-3 flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveChallengeId(ch.id);
                                  setResolvedLockerOpen(false);
                                  setThreadUnlockCode('');
                                  setThreadUnlockError(null);
                                  setConfirmDeleteThreadId(null);
                                  setPausedNotice(null);
                                  setError(null);
                                }}
                                className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                              >
                                <span
                                  title={ch.templateLabel || groupLabel}
                                  className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                                    isLocked
                                      ? 'bg-slate-100/85 border-slate-200 text-slate-700'
                                      : toneClass
                                  }`}
                                >
                                  {isLocked ? (
                                    <Lock className="w-4 h-4" aria-hidden="true" />
                                  ) : (
                                    <GroupIcon className="w-4 h-4" aria-hidden="true" />
                                  )}
                                </span>
                                <div className="min-w-0 flex-1">
                                  <div className="text-sm font-semibold text-slate-900 truncate">
                                    {displayTitle}
                                  </div>
                                  <div className="text-[11px] text-slate-600 truncate mt-0.5">
                                    {isLocked
                                      ? 'Unlock required'
                                      : ch.templateLabel || groupLabel}
                                    {madeAt ? ` · Created ${formatInboxCreatedFull(madeAt)}` : ''}
                                  </div>
                                </div>
                                <span
                                  title={formatInboxCreatedFull(madeAt)}
                                  className="text-[11px] font-medium text-slate-600 tabular-nums whitespace-nowrap shrink-0"
                                >
                                  {formatInboxDate(madeAt)}
                                </span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  setConfirmDeleteThreadId(isConfirmingDelete ? null : ch.id)
                                }
                                aria-label={`Delete ${displayTitle}`}
                                title="Delete"
                                className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50/80 transition-colors shrink-0 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </div>

                            {isConfirmingDelete && (
                              <div className="mx-4 sm:mx-5 mb-3 px-3 py-2 rounded-xl bg-red-50/85 border border-red-200/80 flex items-center justify-between gap-2 text-[11px]">
                                <span className="text-red-900 font-medium">Delete thread?</span>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    disabled={isDeleting}
                                    onClick={() => setConfirmDeleteThreadId(null)}
                                    className="px-2 py-0.5 text-slate-700 bg-white/85 rounded cursor-pointer"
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
                      })}
                    </div>
                  )}
                </div>
              );
            })()}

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
                        onClick={() => {
                          setActiveChallengeId(null);
                          setCreatingNew(true);
                          setIntakeStage('pick');
                        }}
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
              <div
                className={`flex flex-col gap-5 w-full ${
                  activeChallenge.kind === 'project' && activeChallenge.escalationHistory.length > 0
                    ? 'max-w-none'
                    : 'max-w-4xl mx-auto'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingNew(true);
                      setActiveChallengeId(null);
                      setIntakeStage('pick');
                      setNewKind('project');
                      setNewTemplateId('custom');
                      setNewTitle('');
                      setNewContext('');
                      setPausedNotice(null);
                      setError(null);
                    }}
                    className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                  >
                    ← New Thread
                  </button>
                </div>
                {/* Active Thread Header (hidden when merged directly into the PublicResponseCard header) */}
                {!(activeChallenge.kind === 'project' && activeChallenge.escalationHistory.length > 0) && (
                <div className="glass-panel rounded-2xl p-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-medium text-slate-500 mb-0.5">
                        {activeChallenge.kind === 'daily'
                          ? 'To-Do Thread'
                          : activeChallenge.templateLabel
                            ? `Life / Project · ${activeChallenge.templateLabel}`
                            : 'Life / Project Thread'}{' '}
                        · {resolvedBubbles.length} resolved ·{' '}
                        {activeChallenge.escalationHistory.length} response{activeChallenge.escalationHistory.length === 1 ? '' : 's'}
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h1 className="text-lg sm:text-xl font-bold text-slate-900 text-balance leading-tight">
                          {activeChallenge.title}
                        </h1>
                        {activeChallenge.initialContext?.trim() && (
                          <button
                            type="button"
                            aria-expanded={expandedPromptThreadId === activeChallenge.id}
                            onClick={() =>
                              setExpandedPromptThreadId((prev) =>
                                prev === activeChallenge.id ? null : activeChallenge.id,
                              )
                            }
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-white/60 hover:bg-white/90 border border-slate-200/80 transition-colors cursor-pointer"
                          >
                            <span>
                              {expandedPromptThreadId === activeChallenge.id
                                ? 'Hide prompt'
                                : 'View prompt'}
                            </span>
                            <ChevronDown
                              className={`w-3 h-3 transition-transform duration-200 ${
                                expandedPromptThreadId === activeChallenge.id ? 'rotate-180' : ''
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeChallenge.kind === 'daily' && (
                        <>
                          <button
                            type="button"
                            disabled={generatingEvents || !isThreadLive}
                            onClick={handleGenerateDailyFocusEvents}
                            title={
                              !isThreadLive
                                ? 'Turn Live ON to generate Daily Focus Events'
                                : 'Generate Daily Focus Events'
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-teal-900 bg-teal-50/80 backdrop-blur-sm hover:bg-teal-100/85 disabled:opacity-45 disabled:cursor-not-allowed border border-teal-200/80 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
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
                            disabled={summarizingThread || !isThreadLive}
                            onClick={handleGenerateThreadSummary}
                            title={
                              !isThreadLive
                                ? 'Turn Live ON to generate or refresh Thread Summary'
                                : 'Thread Summary'
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 glass-subpanel hover:bg-white/75 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                          >
                            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {summarizingThread
                                ? `Summarizing... (${formattedThinkingTime})`
                                : 'Thread Summary'}
                            </span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {expandedPromptThreadId === activeChallenge.id &&
                    activeChallenge.initialContext?.trim() && (
                      <div className="mt-3 pt-3 border-t border-slate-200/60">
                        <pre className="rounded-xl bg-white/75 border border-slate-200/80 px-3.5 py-2.5 text-[11px] font-mono text-slate-700 whitespace-pre-wrap leading-relaxed max-h-52 overflow-y-auto">
                          {activeChallenge.initialContext}
                        </pre>
                      </div>
                    )}

                  {anyThinking && (
                    <div className="mt-4 pt-3 border-t border-white/60 flex flex-wrap items-center justify-between gap-3">
                      <div className="inline-flex items-center gap-2 text-xs font-semibold text-teal-900 tabular-nums">
                        {consolidatingThread?.threadId === activeChallenge.id ? (
                          <Hourglass className="w-3.5 h-3.5 animate-spin text-amber-700 shrink-0" aria-hidden="true" />
                        ) : (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" aria-hidden="true" />
                        )}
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
                )}

                {/* Dev Mode Direct Background Request Card (Spinning Hourglass + Live Elapsed Time) */}
                {directEscalating?.targetThreadId === activeChallenge.id && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-2xl bg-gradient-to-br from-teal-50/90 via-white/85 to-amber-50/75 border border-teal-300/80 p-5 shadow-[0_14px_34px_-14px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.95)] flex flex-wrap items-center justify-between gap-4 relative overflow-hidden"
                  >
                    <div aria-hidden="true" className="fan-card-sweep" />
                    <div className="relative z-10 flex items-start gap-3.5 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-xl bg-teal-100/90 border border-teal-300/85 flex items-center justify-center shrink-0 shadow-sm">
                        <Hourglass className="w-5 h-5 text-teal-800 animate-spin" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            Sending directly to {directEscalating.providerLabel}...
                          </span>
                          <span className="font-mono text-xs font-bold tabular-nums text-teal-900">
                            {formattedDirectEscalationTime}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Running in the background with no approval popup. Your exact prompt and response will be saved inside Escalations automatically.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handlePauseLocalLlm}
                      className="relative z-10 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 bg-white/85 hover:bg-amber-100 border border-amber-300/85 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Pause</span>
                    </button>
                  </div>
                )}

                {/* Background Escalation Consolidation Status Card (Spinning Hourglass + Live Elapsed Time) */}
                {consolidatingThread?.threadId === activeChallenge.id && (
                  <div
                    role="status"
                    aria-live="polite"
                    className="rounded-2xl bg-gradient-to-br from-amber-50/90 via-white/85 to-teal-50/80 border border-amber-300/80 p-5 shadow-[0_14px_34px_-14px_rgba(15,23,42,0.16),inset_0_1px_0_rgba(255,255,255,0.95)] flex flex-wrap items-center justify-between gap-4 relative overflow-hidden"
                  >
                    <div aria-hidden="true" className="fan-card-sweep" />
                    <div className="relative z-10 flex items-start gap-3.5 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-xl bg-amber-100/90 border border-amber-300/85 flex items-center justify-center shrink-0 shadow-sm">
                        <Hourglass className="w-5 h-5 text-amber-800 animate-spin" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">
                            Synthesizing {consolidatingThread.providerLabel} response in background...
                          </span>
                          <span className="font-mono text-xs font-bold tabular-nums text-amber-900">
                            {formattedConsolidationTime}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          Held safely in memory while your Private LLM matches every option against your profile and links sources. Rich cards will appear automatically as soon as it finishes.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handlePauseLocalLlm}
                      className="relative z-10 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 bg-white/85 hover:bg-amber-100 border border-amber-300/85 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Pause</span>
                    </button>
                  </div>
                )}

                {/* Saved Public LLM Responses: Main plan FIRST, minimizable Quick Answers at the BOTTOM */}
                {activeChallenge.escalationHistory.length > 0 && (() => {
                  const quickAnswers = activeChallenge.escalationHistory.filter(
                    (r) => r.recordKind === 'qa',
                  );
                  const planRecords = activeChallenge.escalationHistory.filter(
                    (r) =>
                      r.recordKind !== 'qa' &&
                      r.recordKind !== 'stay_anchor' &&
                      r.recordKind !== 'explore_refresh',
                  );
                  const latestPlanRecord = planRecords[0];
                  const olderPlanRecords = planRecords.slice(1);
                  const routed = getRecommendedProviderForScenario(activeChallenge.templateId);
                  const isTripsTemplate = activeChallenge.templateId === 'trips';

                  const handleRefreshFromQuickAnswer = (qaRec: EscalationRecord) => {
                    const snippet = qaRec.responseText.trim().slice(0, 600);
                    const detected =
                      isTripsTemplate && latestPlanRecord
                        ? detectAffectedPlanScope(
                            `${qaRec.questionNote || ''} ${qaRec.responseText}`,
                            latestPlanRecord.responseText,
                          )
                        : 'both';
                    setMoreClarityMode('redraw');
                    setRefreshPlanScope(detected);
                    setMoreClarityNote(
                      `Based on this follow-up answer ("${qaRec.questionNote || 'Quick check'}"), please update the affected stop:\n${snippet}`,
                    );
                    setMoreClarityOpen(true);
                    window.setTimeout(() => {
                      moreClarityRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 60);
                  };

                  const isShoppingTemplate = activeChallenge.templateId === 'shopping';
                  const isStage1VariantRecord = (r: EscalationRecord) =>
                    /^===\s*VARIANTS\s*===/im.test(r.responseText);
                  const extractShoppingStage2Label = (r: EscalationRecord, fallbackIdx: number) => {
                    if (r.questionNote && /^dig\s*deep/i.test(r.questionNote.trim())) {
                      return r.questionNote.replace(/^dig\s*deep\s*:\s*/i, '').trim();
                    }
                    const match = r.literalPrompt?.match(/Selected exact model to buy:\s*([^.(]+)/i);
                    if (match?.[1]?.trim()) return match[1].trim();
                    return `Check #${fallbackIdx + 1}`;
                  };

                  const stage1Record = isShoppingTemplate
                    ? planRecords.find(isStage1VariantRecord)
                    : undefined;
                  const stage2Records =
                    isShoppingTemplate && stage1Record
                      ? planRecords.filter((r) => r.id !== stage1Record.id)
                      : [];
                  const showBuyerChoiceSwitcher = Boolean(
                    isShoppingTemplate && stage1Record && stage2Records.length > 0,
                  );
                  const stage1VariantCount = stage1Record
                    ? (
                        stage1Record.responseText.match(
                          /^(?:[-*•]\s*|\d+[.)]\s*)?(?:\*\*|###?\s*)?(?:NAME|MODEL)\s*(?:\*\*)?:/gim,
                        ) || []
                      ).length
                    : 0;
                  const existingDigDeepLabels = stage2Records.map((r, idx) => ({
                    recordId: r.id,
                    label: extractShoppingStage2Label(r, idx),
                  }));
                  const geminiPlanRecords = planRecords.filter((r) => r.provider !== 'claude');
                  const claudePlanRecords = planRecords.filter((r) => r.provider === 'claude');
                  const effectiveProviderTab: 'gemini' | 'claude' =
                    activeProviderTab === 'claude' && claudePlanRecords.length > 0
                      ? 'claude'
                      : activeProviderTab === 'gemini' && geminiPlanRecords.length > 0
                        ? 'gemini'
                        : latestPlanRecord?.provider === 'claude'
                          ? 'claude'
                          : 'gemini';
                  const activeProviderRecords =
                    effectiveProviderTab === 'claude' ? claudePlanRecords : geminiPlanRecords;
                  const selectedGeminiPlan =
                    geminiPlanRecords.find((r) => r.id === selectedPlanRecordByProvider.gemini) ||
                    geminiPlanRecords[0];
                  const selectedClaudePlan =
                    claudePlanRecords.find((r) => r.id === selectedPlanRecordByProvider.claude) ||
                    claudePlanRecords[0];
                  const selectedProviderPlan =
                    effectiveProviderTab === 'claude' ? selectedClaudePlan : selectedGeminiPlan;
                  const displayedPlanRecord = showBuyerChoiceSwitcher
                    ? planRecords.find((r) => r.id === selectedShoppingRecordId) || latestPlanRecord
                    : selectedProviderPlan || latestPlanRecord;
                  const remainingOlderRecords = showBuyerChoiceSwitcher
                    ? []
                    : activeProviderRecords.length > 0
                      ? []
                      : olderPlanRecords;
                  const otherProvider: 'gemini' | 'claude' =
                    effectiveProviderTab === 'claude' ? 'gemini' : 'claude';
                  const otherProviderShortName = otherProvider === 'claude' ? 'Claude' : 'Gemini';
                  const canDownloadBothTrips = Boolean(
                    selectedGeminiPlan &&
                      selectedClaudePlan &&
                      looksLikeTripsDashboard(
                        selectedGeminiPlan.responseText,
                        activeChallenge.templateId,
                      ) &&
                      looksLikeTripsDashboard(
                        selectedClaudePlan.responseText,
                        activeChallenge.templateId,
                      ),
                  );

                  const handleSendSamePromptToProvider = (
                    sourceRecord: EscalationRecord,
                    targetProvider: 'gemini' | 'claude',
                  ) => {
                    if (activeChallenge.isLive === false) {
                      setError('Live is OFF for this thread. Toggle Live back ON to send to another provider.');
                      return;
                    }
                    const exactPrompt = (
                      sourceRecord.literalPrompt ||
                      activeChallenge.initialContext ||
                      ''
                    ).trim();
                    if (!exactPrompt) {
                      setError('No prompt text found on this plan to resend.');
                      return;
                    }
                    const targetLabel = formatProviderDisplayName(targetProvider);
                    setError(null);
                    setPausedNotice(null);

                    if (isTestMode) {
                      const preparedDraft = buildPreparedDraftForPrompt(exactPrompt, 'direct-retry');
                      pendingEscalationMetaRef.current = {
                        recordKind: 'main',
                        questionNote: `Cross-provider run · ${targetLabel}`,
                      };
                      setEscalationModalState({
                        goalNote: `${activeChallenge.title} · Run exact prompt on ${targetLabel}`,
                        preparedDraft,
                        suggestedProvider: targetProvider,
                        suggestedReason: `Resending the exact same prompt from your current plan to ${targetLabel} without rebuilding from a template.`,
                        recordKind: 'main',
                        questionNote: `Cross-provider run · ${targetLabel}`,
                        lockTargetProvider: true,
                        lockExactPrompt: true,
                      });
                      return;
                    }

                    pendingEscalationMetaRef.current = null;
                    void runDirectBackgroundEscalation({
                      targetThreadId: activeChallenge.id,
                      exactPrompt,
                      provider: targetProvider,
                      label: `${activeChallenge.title} · Run on ${targetLabel}`,
                      recordKind: 'main',
                      questionNote: `Cross-provider run · ${targetLabel}`,
                    });
                  };

                  const exportSingleTripRecord = async (rec: EscalationRecord) => {
                    const snapshots = getOrderedItinerarySnapshots(rec);
                    const matchedSnap = rec.activeSnapshotId
                      ? snapshots.find((s) => s.snapshotId === rec.activeSnapshotId)
                      : rec.preferredStayId
                        ? [...snapshots].reverse().find((s) => s.stayId === rec.preferredStayId)
                        : undefined;
                    const effectiveText = matchedSnap?.planSectionsText
                      ? spliceStayAnchoredPlans(rec.responseText, matchedSnap.planSectionsText)
                      : rec.responseText;
                    const parsedTrip = parseTripsBlueprint(effectiveText);
                    const activeSnapNum = matchedSnap?.snapshotNumber ?? 1;
                    const activeSnapLabel = matchedSnap?.stayName || 'Default';
                    const activeStaySummary = matchedSnap
                      ? [matchedSnap.stayArea, matchedSnap.insight?.timeVerdict]
                          .filter(Boolean)
                          .join(' · ')
                      : undefined;
                    await exportTripPlanZip({
                      title: activeChallenge.title || 'Real-Time Intelligence Trip Plan',
                      provider: rec.provider === 'claude' ? 'claude' : 'gemini',
                      generatedAt: matchedSnap?.updatedAt || rec.createdAt || new Date().toISOString(),
                      snapshotNumber: activeSnapNum,
                      snapshotLabel: activeSnapLabel,
                      activeStayName: matchedSnap?.stayName,
                      activeStaySummary: activeStaySummary || undefined,
                      parsed: parsedTrip,
                      quickAnswers: mapQuickAnswerRecords(quickAnswers),
                      rawText: effectiveText,
                    });
                  };

                  const handleDownloadBothItineraries = async () => {
                    if (!selectedGeminiPlan || !selectedClaudePlan || downloadingBoth) return;
                    setDownloadingBoth(true);
                    setError(null);
                    try {
                      await exportSingleTripRecord(selectedGeminiPlan);
                      await new Promise((resolve) => window.setTimeout(resolve, 350));
                      await exportSingleTripRecord(selectedClaudePlan);
                      setDownloadedBothOk(true);
                      window.setTimeout(() => setDownloadedBothOk(false), 2400);
                    } catch {
                      setError('Could not download both itinerary ZIP files. Please try again.');
                    } finally {
                      setDownloadingBoth(false);
                    }
                  };

                  const handleDigDeepFromVariant = (payload: {
                    title: string;
                    prompt: string;
                    variantName: string;
                    area: string;
                  }) => {
                    if (activeChallenge.isLive === false) {
                      setError('Live is OFF for this thread. Toggle Live back ON to run Stage 2 availability checks.');
                      return;
                    }
                    setError(null);
                    setPausedNotice(null);
                    setSelectedShoppingRecordId(null);
                    pendingEscalationMetaRef.current = {
                      recordKind: 'main',
                      questionNote: payload.title,
                    };
                    const preparedDraft = buildPreparedDraftForPrompt(
                      payload.prompt,
                      'buyer-choice-dig-deep',
                    );
                    const routeDecision = getRecommendedProviderForScenario('shopping');
                    if (isTestMode) {
                      setEscalationModalState({
                        goalNote: payload.title,
                        preparedDraft,
                        suggestedProvider: routeDecision.provider,
                        suggestedReason: `Stage 2 Dig Deep availability check for ${payload.variantName} (${payload.area}). ${routeDecision.reason}. ${preparedDraft.whyEscalate}`,
                      });
                    } else {
                      pendingEscalationMetaRef.current = null;
                      void runDirectBackgroundEscalation({
                        targetThreadId: activeChallenge.id,
                        exactPrompt: payload.prompt,
                        provider: routeDecision.provider,
                        label: payload.title,
                        recordKind: 'main',
                        questionNote: payload.title,
                      });
                    }
                  };

                  const isTripsDashboardActive = Boolean(
                    displayedPlanRecord &&
                      looksLikeTripsDashboard(
                        displayedPlanRecord.responseText,
                        activeChallenge.templateId,
                      ),
                  );
                  const clarityTargetRecord =
                    latestPlanRecord || activeChallenge.escalationHistory[0];

                  const quickAnswersNode =
                    quickAnswers.length > 0 ? (
                      <div className="flex flex-col gap-2.5 pt-1">
                        {quickAnswers.map((qaRec, idx) => {
                          const detectedScope =
                            isTripsTemplate && latestPlanRecord
                              ? detectAffectedPlanScope(
                                  `${qaRec.questionNote || ''} ${qaRec.responseText}`,
                                  latestPlanRecord.responseText,
                                )
                              : undefined;
                          return (
                            <QuickAnswerCard
                              key={qaRec.id}
                              record={qaRec}
                              providerLabel={formatProviderDisplayName(qaRec.provider || routed.provider)}
                              defaultCollapsed={idx > 0}
                              detectedScopeLabel={
                                detectedScope && detectedScope !== 'both'
                                  ? formatPlanScopeLabel(detectedScope)
                                  : undefined
                              }
                              onDelete={
                                isThreadLive ? (id) => void handleDeleteEscalationRecord(id) : undefined
                              }
                              onRefreshPlan={
                                activeChallenge.kind === 'project' && isThreadLive
                                  ? handleRefreshFromQuickAnswer
                                  : undefined
                              }
                            />
                          );
                        })}
                      </div>
                    ) : null;

                  const moreClarityNode =
                    activeChallenge.kind === 'project' && clarityTargetRecord
                      ? (() => {
                          const providerLabel = formatProviderDisplayName(
                            clarityTargetRecord.provider || routed.provider,
                          );
                          const autoDetectedScope: TargetPlanScope = isTripsTemplate
                            ? detectAffectedPlanScope(
                                moreClarityNote,
                                clarityTargetRecord.responseText,
                              )
                            : 'both';
                          const effectiveScope: TargetPlanScope =
                            refreshPlanScope === 'auto' ? autoDetectedScope : refreshPlanScope;

                          const handleSubmitMoreClarity = (e: React.FormEvent) => {
                            e.preventDefault();
                            const note = moreClarityNote.trim();
                            if (!note) return;

                            const cleanOriginal = activeChallenge.initialContext
                              .split(/OUTPUT FORMAT\s*[—-]\s*(?:QUICK-READ SUMMARY CARDS|STRUCTURED TRIPS BLUEPRINT)/i)[0]
                              .trim();
                            const priorResponse = clarityTargetRecord.responseText.trim();
                            const targetScopeForSubmit: TargetPlanScope =
                              moreClarityMode === 'redraw' && isTripsTemplate
                                ? refreshPlanScope === 'auto'
                                  ? detectAffectedPlanScope(note, priorResponse)
                                  : refreshPlanScope
                                : 'both';

                            let bundledPrompt: string;
                            if (moreClarityMode === 'qa') {
                              bundledPrompt = [
                                'SPECIFIC FOLLOW-UP QUESTION — QUICK ANSWER ONLY (DO NOT REDRAW THE FULL PLAN)',
                                '',
                                'CONTEXT (MY ORIGINAL TRIP / PROJECT):',
                                cleanOriginal || activeChallenge.title,
                                '',
                                `REFERENCE (${providerLabel.toUpperCase()}'S CURRENT PLAN):`,
                                priorResponse,
                                '',
                                'MY SPECIFIC QUESTION:',
                                note,
                                '',
                                'INSTRUCTIONS:',
                                '- Answer ONLY my specific question directly, practically, and concisely (short bullets allowed).',
                                '- Check real-time/seasonal conditions (e.g., water flow, closures, hours, weather, better nearby substitute) if relevant.',
                                '- If the original spot is NOT worth visiting right now, say so clearly and name 1–2 better nearby alternatives.',
                                '- Mention explicitly whether this affects Plan A, Plan B, or both.',
                                '- Do NOT regenerate the full itinerary or output === PLAN === / === STAY === / === CARD === markers.',
                                '- Include ONLY verified official/trusted HTTPS URLs (no shorteners, http://, or guessed links).',
                              ].join('\n');
                            } else if (isTripsTemplate && targetScopeForSubmit !== 'both') {
                              const targetLabel = targetScopeForSubmit === 'planA' ? 'Plan A' : 'Plan B';
                              const otherLabel = targetScopeForSubmit === 'planA' ? 'Plan B' : 'Plan A';
                              bundledPrompt = [
                                `TARGETED REFRESH — UPDATE ONLY ${targetLabel.toUpperCase()} (DO NOT TOUCH ${otherLabel.toUpperCase()} OR OTHER SECTIONS)`,
                                '',
                                '1) ORIGINAL TRIP CONTEXT:',
                                cleanOriginal || activeChallenge.title,
                                '',
                                `2) ${providerLabel.toUpperCase()}'S CURRENT PLAN:`,
                                priorResponse,
                                '',
                                '3) WHAT NEEDS TO BE REPLACED / UPDATED:',
                                note,
                                '',
                                `STRICT INSTRUCTIONS:`,
                                `- ONLY update the specific affected stop(s) inside ${targetLabel}.`,
                                `- Do NOT change ${otherLabel}, Alerts, Transit, Stays, Explore, or Contacts & Links.`,
                                `- Return the updated === PLAN: ${targetLabel} — <Name> === section with all its STOP: lines in the exact pipe-separated format:`,
                                '  STOP: <Date e.g. 22/6/2026> | <Exact clock range e.g. 8:00 AM – 10:00 AM (never vague Morning/Afternoon/Evening)> | <Location> | <Duration> | <Weather> | <What to do> | <Food to try> | <Watch out> | <Optional HTTPS image> | <Optional HTTPS link> | <Commute to next stop: Mode · Duration · km e.g. Cab · 25 min · 9 km / Walk · 8 min · 0.6 km / End of day — Cab · 20 min · 7 km back to stay>',
                                '- Include ONLY verified official/trusted HTTPS URLs (no shorteners, http://, or guessed links).',
                              ].join('\n');
                            } else {
                              const redrawBase = [
                                'FOLLOW-UP REFRESH — UPDATE MY EXISTING PLAN IN THE EXACT SAME TEMPLATE',
                                '',
                                '1) WHAT I ORIGINALLY ASKED:',
                                cleanOriginal || activeChallenge.title,
                                '',
                                `2) ${providerLabel.toUpperCase()}'S CURRENT PLAN:`,
                                priorResponse,
                                '',
                                '3) WHAT TO CHANGE / IMPROVE:',
                                note,
                                '',
                                'Synthesize all three parts into an updated, sharper plan. Preserve unchanged sections and update only what needs changing.',
                              ].join('\n');
                              bundledPrompt = isTripsTemplate
                                ? `${redrawBase}\n\n${TRIPS_BLUEPRINT_REDRAW_SUFFIX}`
                                : appendQuickReadFormat(redrawBase);
                            }

                            const preparedDraft = buildPreparedDraftForPrompt(
                              bundledPrompt,
                              'direct-retry',
                            );
                            const chosenKind = moreClarityMode;
                            const shortQuestion = note.replace(/\s+/g, ' ').slice(0, 120);
                            pendingEscalationMetaRef.current = {
                              recordKind: chosenKind,
                              questionNote: chosenKind === 'qa' ? shortQuestion : undefined,
                              targetPlanScope: chosenKind === 'redraw' ? targetScopeForSubmit : undefined,
                              basePlanResponseText: chosenKind === 'redraw' ? priorResponse : undefined,
                            };
                            const suggestedProvider: OutboundProviderId =
                              clarityTargetRecord.provider === 'gemini' ||
                              clarityTargetRecord.provider === 'claude'
                                ? clarityTargetRecord.provider
                                : routed.provider;
                            const goalLabel =
                              chosenKind === 'qa'
                                ? `${activeChallenge.title} · Quick Question`
                                : `${activeChallenge.title} · Refresh ${
                                    isTripsTemplate ? formatPlanScopeLabel(targetScopeForSubmit) : 'Plan'
                                  }`;
                            setMoreClarityOpen(false);
                            setMoreClarityNote('');
                            setRefreshPlanScope('auto');
                            if (isTestMode) {
                              setEscalationModalState({
                                goalNote: goalLabel,
                                preparedDraft,
                                suggestedProvider,
                                suggestedReason:
                                  chosenKind === 'qa'
                                    ? `Adds a minimizable answer without touching your plan.`
                                    : isTripsTemplate && targetScopeForSubmit !== 'both'
                                      ? `Updates ONLY ${formatPlanScopeLabel(targetScopeForSubmit)} — everything else stays untouched.`
                                      : `Refreshes the same ${isTripsTemplate ? 'Trips' : 'structured'} layout with your requested changes.`,
                                recordKind: chosenKind,
                                questionNote: chosenKind === 'qa' ? shortQuestion : undefined,
                              });
                            } else {
                              pendingEscalationMetaRef.current = null;
                              void runDirectBackgroundEscalation({
                                targetThreadId: activeChallenge.id,
                                exactPrompt: bundledPrompt,
                                provider: suggestedProvider,
                                label: goalLabel,
                                recordKind: chosenKind,
                                questionNote: chosenKind === 'qa' ? shortQuestion : undefined,
                                targetPlanScope: chosenKind === 'redraw' ? targetScopeForSubmit : undefined,
                                basePlanResponseText: chosenKind === 'redraw' ? priorResponse : undefined,
                              });
                            }
                          };

                          return (
                            <div
                              ref={moreClarityRef}
                              className="rounded-2xl bg-white/58 backdrop-blur-xl border border-white/80 p-5 shadow-[0_14px_32px_-20px_rgba(15,23,42,0.22),inset_0_1px_0_rgba(255,255,255,0.9)]"
                            >
                              {!moreClarityOpen ? (
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                  <div className="min-w-0 flex-1">
                                    <h3 className="text-sm font-bold text-slate-900">Need more clarity or changes?</h3>
                                    <p className="text-xs text-slate-600 mt-0.5">
                                      Ask a specific question to keep your plan untouched — then delete it or refresh only the affected Plan A or Plan B.
                                    </p>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                                    <button
                                      type="button"
                                      disabled={!isThreadLive}
                                      onClick={() => {
                                        setMoreClarityMode('qa');
                                        setMoreClarityOpen(true);
                                      }}
                                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-gradient-to-b from-teal-600 to-teal-800 hover:from-teal-700 hover:to-teal-900 disabled:opacity-45 disabled:cursor-not-allowed rounded-xl shadow-[0_6px_14px_-6px_rgba(15,118,110,0.5),inset_0_1px_0_rgba(255,255,255,0.28)] cursor-pointer transition-all"
                                    >
                                      <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>Ask Question</span>
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!isThreadLive}
                                      onClick={() => {
                                        setMoreClarityMode('redraw');
                                        setMoreClarityOpen(true);
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 bg-white/80 hover:bg-white border border-slate-300/80 disabled:opacity-45 disabled:cursor-not-allowed rounded-xl cursor-pointer transition-all"
                                    >
                                      <RefreshCw className="w-3.5 h-3.5 text-teal-800" aria-hidden="true" />
                                      <span>Refresh Plan</span>
                                    </button>

                                    {confirmDeleteThreadId === activeChallenge.id ? (
                                      <div className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50/95 border border-rose-200 px-2.5 py-1.5 text-xs">
                                        <span className="font-semibold text-rose-900">Delete?</span>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteThreadId(null)}
                                          className="px-2 py-0.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 font-semibold text-slate-700 cursor-pointer"
                                        >
                                          Cancel
                                        </button>
                                        <button
                                          type="button"
                                          disabled={deletingThreadId === activeChallenge.id}
                                          onClick={() => void handleDeleteThread(activeChallenge.id)}
                                          className="px-2.5 py-0.5 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 font-semibold text-white cursor-pointer"
                                        >
                                          {deletingThreadId === activeChallenge.id ? 'Deleting…' : 'Confirm'}
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteThreadId(activeChallenge.id)}
                                        aria-label={`Delete ${activeChallenge.title}`}
                                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50/80 hover:bg-rose-100 border border-rose-200/90 rounded-xl cursor-pointer transition-all"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Delete</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <form onSubmit={handleSubmitMoreClarity} className="flex flex-col gap-3.5">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-white/75 border border-slate-200/80">
                                      <button
                                        type="button"
                                        aria-pressed={moreClarityMode === 'qa'}
                                        onClick={() => setMoreClarityMode('qa')}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                                          moreClarityMode === 'qa'
                                            ? 'bg-teal-700 text-white'
                                            : 'text-slate-700 hover:text-slate-950'
                                        }`}
                                      >
                                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Ask Question (Keep Layout)</span>
                                      </button>
                                      <button
                                        type="button"
                                        aria-pressed={moreClarityMode === 'redraw'}
                                        onClick={() => setMoreClarityMode('redraw')}
                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                                          moreClarityMode === 'redraw'
                                            ? 'bg-slate-900 text-white'
                                            : 'text-slate-700 hover:text-slate-950'
                                        }`}
                                      >
                                        <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                                        <span>Refresh Plan</span>
                                      </button>
                                    </div>
                                    <span className="text-[11px] font-medium text-slate-500">
                                      {moreClarityMode === 'qa'
                                        ? 'Adds a minimizable answer right here — current cards stay untouched'
                                        : isTripsTemplate
                                          ? `Updates: ${formatPlanScopeLabel(effectiveScope)} (other sections stay untouched)`
                                          : 'Refreshes the same card layout with your updates'}
                                    </span>
                                  </div>

                                  {moreClarityMode === 'redraw' && isTripsTemplate && (
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[11px] font-semibold text-slate-700 mr-1">
                                        Target to refresh:
                                      </span>
                                      {(
                                        [
                                          {
                                            id: 'auto',
                                            label: `Auto (${formatPlanScopeLabel(autoDetectedScope)})`,
                                          },
                                          { id: 'planA', label: 'Plan A only' },
                                          { id: 'planB', label: 'Plan B only' },
                                          { id: 'both', label: 'Entire trip plan' },
                                        ] as Array<{ id: 'auto' | TargetPlanScope; label: string }>
                                      ).map((opt) => (
                                        <button
                                          key={opt.id}
                                          type="button"
                                          aria-pressed={refreshPlanScope === opt.id}
                                          onClick={() => setRefreshPlanScope(opt.id)}
                                          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                                            refreshPlanScope === opt.id
                                              ? 'bg-teal-700 text-white border-teal-800'
                                              : 'bg-white/75 text-slate-700 border-slate-200/90 hover:bg-white'
                                          }`}
                                        >
                                          {opt.label}
                                        </button>
                                      ))}
                                    </div>
                                  )}

                                  <textarea
                                    rows={3}
                                    autoFocus
                                    value={moreClarityNote}
                                    onChange={(e) => setMoreClarityNote(e.target.value)}
                                    placeholder={
                                      moreClarityMode === 'qa'
                                        ? 'Ask a specific question (e.g., does Abbey Falls have enough water at this time of day, or is there a better option nearby?)...'
                                        : 'Describe what to replace inside Plan A or Plan B (e.g., replace Abbey Falls with a better waterfall/sunset spot)...'
                                    }
                                    className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm leading-relaxed"
                                  />

                                  <div className="flex flex-wrap items-center justify-end gap-2">
                                    <button
                                      type="button"
                                      onClick={() => setMoreClarityOpen(false)}
                                      className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 glass-subpanel hover:bg-white/80 rounded-lg cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      type="submit"
                                      disabled={!moreClarityNote.trim() || !isThreadLive}
                                      className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer ${
                                        moreClarityMode === 'qa'
                                          ? 'bg-teal-700 hover:bg-teal-800'
                                          : 'bg-slate-900 hover:bg-slate-800'
                                      }`}
                                    >
                                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                      <span>
                                        {moreClarityMode === 'qa'
                                          ? isTestMode
                                            ? 'Ask in Test Mode (Copy & Paste)'
                                            : 'Ask Question (Keep Layout)'
                                          : isTripsTemplate
                                            ? isTestMode
                                              ? `Refresh ${formatPlanScopeLabel(effectiveScope)} (Copy & Paste)`
                                              : `Refresh ${formatPlanScopeLabel(effectiveScope)}`
                                            : isTestMode
                                              ? 'Refresh Plan (Copy & Paste)'
                                              : 'Refresh Plan'}
                                      </span>
                                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                                    </button>
                                  </div>
                                </form>
                              )}
                            </div>
                          );
                        })()
                      : null;

                  return (
                    <div className="flex flex-col gap-4">
                      {/* Persistent 2-Stage Buyer's Choice Switcher so Stage 1 variants are never buried */}
                      {showBuyerChoiceSwitcher && stage1Record && (
                        <div className="glass-panel rounded-2xl p-2.5 sm:p-3 flex flex-wrap items-center gap-2 border-white/85">
                          <button
                            type="button"
                            onClick={() => setSelectedShoppingRecordId(stage1Record.id)}
                            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                              displayedPlanRecord?.id === stage1Record.id
                                ? 'bg-slate-900 text-white shadow-[0_8px_18px_-8px_rgba(15,23,42,0.55)]'
                                : 'bg-white/80 hover:bg-white text-slate-800 border border-slate-200/80'
                            }`}
                          >
                            {displayedPlanRecord?.id !== stage1Record.id && (
                              <ArrowLeft className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <Layers className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {stage1VariantCount > 0
                                ? `All ${stage1VariantCount} Variants (Stage 1)`
                                : 'All Variants (Stage 1)'}
                            </span>
                          </button>

                          <span
                            aria-hidden="true"
                            className="h-5 w-px bg-slate-300/80 hidden sm:inline-block"
                          />

                          {stage2Records.map((rec, idx) => {
                            const label = extractShoppingStage2Label(rec, idx);
                            const isActive = displayedPlanRecord?.id === rec.id;
                            return (
                              <button
                                key={rec.id}
                                type="button"
                                onClick={() => setSelectedShoppingRecordId(rec.id)}
                                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer max-w-full ${
                                  isActive
                                    ? 'bg-teal-700 text-white shadow-[0_8px_18px_-8px_rgba(15,118,110,0.55)]'
                                    : 'bg-teal-50/80 hover:bg-teal-100/90 text-teal-950 border border-teal-200/80'
                                }`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span className="truncate max-w-[200px]">Dig Deep: {label}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {displayedPlanRecord && (
                        <PublicResponseCard
                          key={displayedPlanRecord.id}
                          record={displayedPlanRecord}
                          templateId={activeChallenge.templateId}
                          threadTitle={activeChallenge.title}
                          promptText={activeChallenge.initialContext}
                          toolbarSlot={
                            !showBuyerChoiceSwitcher && planRecords.length > 0 ? (
                              <>
                                <button
                                  type="button"
                                  disabled={
                                    effectiveProviderTab === 'gemini' ||
                                    (geminiPlanRecords.length === 0 &&
                                      (!isThreadLive || directEscalating !== null))
                                  }
                                  onClick={() => {
                                    if (geminiPlanRecords.length > 0) {
                                      setActiveProviderTab('gemini');
                                    } else {
                                      handleSendSamePromptToProvider(displayedPlanRecord, 'gemini');
                                    }
                                  }}
                                  aria-label={
                                    effectiveProviderTab === 'gemini'
                                      ? 'Gemini (currently active)'
                                      : geminiPlanRecords.length > 0
                                        ? 'Switch to Gemini itinerary'
                                        : 'Run same prompt on Gemini'
                                  }
                                  title={
                                    effectiveProviderTab === 'gemini'
                                      ? 'Gemini (active — disabled)'
                                      : geminiPlanRecords.length > 0
                                        ? `Switch to Gemini (${geminiPlanRecords.length})`
                                        : 'Run same prompt on Gemini'
                                  }
                                  className={`w-9 h-9 rounded-xl border inline-flex items-center justify-center transition-colors shrink-0 ${
                                    effectiveProviderTab === 'gemini'
                                      ? 'bg-teal-700/15 border-teal-300/80 text-teal-800 opacity-55 cursor-not-allowed'
                                      : 'bg-white/95 hover:bg-teal-50 border-teal-200/90 text-teal-800 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed'
                                  }`}
                                >
                                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                                </button>

                                <button
                                  type="button"
                                  disabled={
                                    effectiveProviderTab === 'claude' ||
                                    (claudePlanRecords.length === 0 &&
                                      (!isThreadLive || directEscalating !== null))
                                  }
                                  onClick={() => {
                                    if (claudePlanRecords.length > 0) {
                                      setActiveProviderTab('claude');
                                    } else {
                                      handleSendSamePromptToProvider(displayedPlanRecord, 'claude');
                                    }
                                  }}
                                  aria-label={
                                    effectiveProviderTab === 'claude'
                                      ? 'Claude (currently active)'
                                      : claudePlanRecords.length > 0
                                        ? 'Switch to Claude itinerary'
                                        : 'Run same prompt on Claude'
                                  }
                                  title={
                                    effectiveProviderTab === 'claude'
                                      ? 'Claude (active — disabled)'
                                      : claudePlanRecords.length > 0
                                        ? `Switch to Claude (${claudePlanRecords.length})`
                                        : 'Run same prompt on Claude'
                                  }
                                  className={`w-9 h-9 rounded-xl border inline-flex items-center justify-center transition-colors shrink-0 ${
                                    effectiveProviderTab === 'claude'
                                      ? 'bg-indigo-700/15 border-indigo-300/80 text-indigo-800 opacity-55 cursor-not-allowed'
                                      : 'bg-white/95 hover:bg-indigo-50 border-indigo-200/90 text-indigo-800 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed'
                                  }`}
                                >
                                  <Brain className="w-4 h-4" aria-hidden="true" />
                                </button>

                                {canDownloadBothTrips && (
                                  <button
                                    type="button"
                                    disabled={downloadingBoth}
                                    onClick={() => void handleDownloadBothItineraries()}
                                    aria-label={
                                      downloadedBothOk
                                        ? 'Downloaded both itineraries'
                                        : 'Download both itineraries (Gemini and Claude)'
                                    }
                                    title={
                                      downloadedBothOk
                                        ? 'Downloaded Both'
                                        : downloadingBoth
                                          ? 'Downloading Both…'
                                          : 'Download Both Itineraries (ZIP)'
                                    }
                                    className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-55 border border-slate-900 text-white inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
                                  >
                                    {downloadedBothOk ? (
                                      <Check className="w-4 h-4 text-emerald-300" aria-hidden="true" />
                                    ) : (
                                      <Download className="w-4 h-4" aria-hidden="true" />
                                    )}
                                  </button>
                                )}
                              </>
                            ) : undefined
                          }
                          toolbarSubRow={
                            !showBuyerChoiceSwitcher && activeProviderRecords.length > 1 ? (
                              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/60">
                                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-600 mr-1">
                                  <History className="w-3 h-3" aria-hidden="true" />
                                  <span>
                                    {effectiveProviderTab === 'claude' ? 'Claude' : 'Gemini'} versions:
                                  </span>
                                </span>
                                {[...activeProviderRecords]
                                  .reverse()
                                  .map((rec, idx) => {
                                    const isSelected = displayedPlanRecord.id === rec.id;
                                    const shortTime = new Date(rec.createdAt).toLocaleString(
                                      undefined,
                                      { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
                                    );
                                    return (
                                      <button
                                        key={rec.id}
                                        type="button"
                                        onClick={() =>
                                          setSelectedPlanRecordByProvider((prev) => ({
                                            ...prev,
                                            [effectiveProviderTab]: rec.id,
                                          }))
                                        }
                                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap tabular-nums ${
                                          isSelected
                                            ? 'bg-slate-900 text-white'
                                            : 'bg-white/75 hover:bg-white text-slate-700 border border-slate-200/80'
                                        }`}
                                      >
                                        Run {idx + 1} · {shortTime}
                                      </button>
                                    );
                                  })}
                              </div>
                            ) : undefined
                          }
                          onDigDeepPrompt={
                            isShoppingTemplate ? handleDigDeepFromVariant : undefined
                          }
                          existingDigDeepLabels={existingDigDeepLabels}
                          onSelectDigDeepRecord={
                            showBuyerChoiceSwitcher
                              ? (recordId) => setSelectedShoppingRecordId(recordId)
                              : undefined
                          }
                          onSelectPreferredStay={
                            isTripsTemplate
                              ? (recId, stay) => void handleSelectPreferredStay(recId, stay, false)
                              : undefined
                          }
                          onResetPreferredStay={
                            isTripsTemplate
                              ? (recId) => void handleResetPreferredStay(recId)
                              : undefined
                          }
                          onRebuildPreferredStay={
                            isTripsTemplate
                              ? (recId, stay) => void handleSelectPreferredStay(recId, stay, true)
                              : undefined
                          }
                          onSelectSnapshot={
                            isTripsTemplate
                              ? (recId, snapshotId) => void handleSelectSnapshot(recId, snapshotId)
                              : undefined
                          }
                          onRefreshExplore={
                            isTripsTemplate
                              ? (recId, items, destination) =>
                                  void handleRefreshExplore(recId, items, destination)
                              : undefined
                          }
                          refreshingExplore={
                            refreshingExploreRecordId === displayedPlanRecord.id
                          }
                          refreshExploreError={refreshExploreError}
                          reanchoringStayId={
                            reanchoringStay?.recordId === displayedPlanRecord.id
                              ? reanchoringStay.stayId
                              : null
                          }
                          reanchoringSeconds={reanchoringSeconds}
                          reanchorError={reanchorError}
                          claritySlot={
                            isTripsDashboardActive ? (
                              <>
                                {quickAnswersNode}
                                {moreClarityNode}
                              </>
                            ) : undefined
                          }
                          quickAnswers={isTripsDashboardActive ? quickAnswers : undefined}
                        />
                      )}

                      {remainingOlderRecords.length > 0 && (
                        <div className="flex flex-col gap-3">
                          <button
                            type="button"
                            onClick={() => setShowOlderPlans((prev) => !prev)}
                            className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/60 hover:bg-white/85 border border-white/80 text-[11px] font-semibold text-slate-700 cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
                            <span>
                              {showOlderPlans ? 'Hide' : 'Show'} {remainingOlderRecords.length} earlier plan version
                              {remainingOlderRecords.length === 1 ? '' : 's'}
                            </span>
                          </button>
                          {showOlderPlans &&
                            remainingOlderRecords.map((escRecord) => (
                              <PublicResponseCard
                                key={escRecord.id}
                                record={escRecord}
                                templateId={activeChallenge.templateId}
                                threadTitle={`${activeChallenge.title} (Earlier Version)`}
                                promptText={activeChallenge.initialContext}
                                onDigDeepPrompt={
                                  isShoppingTemplate ? handleDigDeepFromVariant : undefined
                                }
                                onSelectPreferredStay={
                                  isTripsTemplate
                                    ? (recId, stay) => void handleSelectPreferredStay(recId, stay, false)
                                    : undefined
                                }
                                onResetPreferredStay={
                                  isTripsTemplate
                                    ? (recId) => void handleResetPreferredStay(recId)
                                    : undefined
                                }
                                onRebuildPreferredStay={
                                  isTripsTemplate
                                    ? (recId, stay) => void handleSelectPreferredStay(recId, stay, true)
                                    : undefined
                                }
                                onSelectSnapshot={
                                  isTripsTemplate
                                    ? (recId, snapshotId) => void handleSelectSnapshot(recId, snapshotId)
                                    : undefined
                                }
                                onRefreshExplore={
                                  isTripsTemplate
                                    ? (recId, items, destination) =>
                                        void handleRefreshExplore(recId, items, destination)
                                    : undefined
                                }
                                refreshingExplore={refreshingExploreRecordId === escRecord.id}
                                refreshExploreError={refreshExploreError}
                                reanchoringStayId={
                                  reanchoringStay?.recordId === escRecord.id
                                    ? reanchoringStay.stayId
                                    : null
                                }
                                reanchoringSeconds={reanchoringSeconds}
                                reanchorError={reanchorError}
                              />
                            ))}
                        </div>
                      )}

                      {/* Non-Trips templates keep Quick Answers & More Clarity at the bottom */}
                      {!isTripsDashboardActive && quickAnswersNode}
                      {!isTripsDashboardActive && moreClarityNode}
                    </div>
                  );
                })()}

                {/* Empty Direct-to-MITM Thread State (ready for MITM review or local brainstorming) */}
                {!activeBubble &&
                  activeChallenge.bubbles.length === 0 &&
                  activeChallenge.escalationHistory.length === 0 && (() => {
                    const routed = getRecommendedProviderForScenario(activeChallenge.templateId);
                    return (
                      <div className="glass-panel border-teal-700/35 rounded-2xl p-6 flex flex-col gap-4 relative overflow-hidden">
                        {thinking && <div aria-hidden="true" className="fan-card-sweep" />}
                        <div className="relative z-10 flex flex-col gap-4">
                          <div className="flex items-start gap-3">
                            <ShieldCheck className="w-5 h-5 text-teal-800 shrink-0 mt-0.5" aria-hidden="true" />
                            <div className="flex flex-col gap-1">
                              <h2 className="text-sm font-bold text-slate-900">
                                {isTestMode
                                  ? `Ready for Test Copy-Paste (${routed.label})`
                                  : `Ready to Send to ${routed.label}`}
                              </h2>
                              <p className="text-xs text-slate-600 leading-relaxed">
                                {isTestMode
                                  ? `Your prompt is saved locally. Copy it out, run it externally, and paste the reply back in Test Mode.`
                                  : `Your prompt is saved locally and sends directly to ${routed.label} in the background — exact prompt and reply are logged in Escalations.`}
                              </p>
                            </div>
                          </div>
                          <div className="rounded-xl bg-white/60 border border-white/80 p-3.5 text-xs text-slate-700 whitespace-pre-wrap max-h-44 overflow-y-auto leading-relaxed">
                            {activeChallenge.initialContext}
                          </div>
                          <div className="flex flex-wrap items-center justify-end gap-2.5">
                            <button
                              type="button"
                              disabled={thinking || !isThreadLive || directEscalating !== null}
                              onClick={() => {
                                if (isTestMode) {
                                  const preparedDraft = buildPreparedDraftForPrompt(
                                    activeChallenge.initialContext,
                                    'direct-retry',
                                  );
                                  setEscalationModalState({
                                    goalNote: activeChallenge.title,
                                    preparedDraft,
                                    suggestedProvider: routed.provider,
                                    suggestedReason: `${routed.reason}. ${preparedDraft.whyEscalate}`,
                                  });
                                } else {
                                  void runDirectBackgroundEscalation({
                                    targetThreadId: activeChallenge.id,
                                    exactPrompt: activeChallenge.initialContext,
                                    provider: routed.provider,
                                    label: activeChallenge.title,
                                    recordKind: 'main',
                                  });
                                }
                              }}
                              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              {isTestMode ? (
                                <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                              ) : (
                                <Zap className="w-4 h-4" aria-hidden="true" />
                              )}
                              <span>
                                {isTestMode
                                  ? `Open Copy-Paste for ${routed.label}`
                                  : `Send to ${routed.label}`}
                              </span>
                              <ArrowRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                {/* Active Context Card: Reiterate & Dig Deeper (Daily To-Do threads only) */}
                {activeChallenge.kind === 'daily' && activeBubble && (
                  <div className="glass-panel border-teal-700/35 rounded-2xl p-6 relative overflow-hidden">
                    {thinking && <div aria-hidden="true" className="fan-card-sweep" />}
                    <div className="relative z-10 flex flex-col gap-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-semibold text-teal-800">
                          {activeBubble.source === 'consolidated'
                            ? 'Applied Escalation · Reiterate & Dig Deeper'
                            : 'Reiterate & Dig Deeper · Current Context'}
                          {activeBubble.thinkingDurationSeconds !== undefined
                            ? ` (${formatElapsedDuration(activeBubble.thinkingDurationSeconds)})`
                            : ''}
                        </span>
                        <span className="tabular-nums font-medium text-slate-600">
                          {resolvedBubbles.length === 0
                            ? 'Round 1 of 2 · Explore'
                            : resolvedBubbles.length === 1
                              ? 'Round 2 of 2 · Final Dig'
                              : 'Settled · Ready to Wrap Up'}
                        </span>
                      </div>

                      {activeBubble.biggerPicture && (
                        <div className="rounded-xl bg-teal-50/65 border border-teal-200/80 p-3.5 text-xs text-teal-950 leading-relaxed">
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                            <span className="font-bold text-teal-900">
                              Bigger Picture
                            </span>
                            {!(activeBubble.appliedNarrative || activeBubble.appliedLayout) && (
                              <VoiceOutButton
                                text={`Bigger Picture. ${activeBubble.biggerPicture}`}
                                label="Read aloud"
                                ariaLabel="Read Bigger Picture aloud"
                              />
                            )}
                          </div>
                          <p>{activeBubble.biggerPicture}</p>
                        </div>
                      )}

                      {(activeBubble.appliedNarrative || activeBubble.appliedLayout) && (
                        <AppliedSolutionRenderer
                          title="Applied Solution from Escalation"
                          biggerPicture={activeBubble.biggerPicture}
                          appliedNarrative={activeBubble.appliedNarrative}
                          appliedLayout={activeBubble.appliedLayout}
                          groundingLinks={activeBubble.groundingLinks}
                          durationSeconds={activeBubble.thinkingDurationSeconds}
                        />
                      )}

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
                                disabled={!isThreadLive}
                                onClick={() => setBubbleAnswer(opt)}
                                className={`px-3.5 py-2 rounded-xl border text-xs transition-colors ${
                                  !isThreadLive ? 'opacity-60 cursor-not-allowed ' : 'cursor-pointer '
                                }${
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
                                disabled={!isThreadLive}
                                onClick={() => setChosenWorkaround(selected ? '' : w)}
                                className={`text-left px-3.5 py-2.5 rounded-xl border text-xs leading-relaxed transition-colors ${
                                  !isThreadLive ? 'opacity-60 cursor-not-allowed ' : 'cursor-pointer '
                                }${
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

                    {activeBubble.suggestEscalation && isThreadLive && (
                      <div className="rounded-xl bg-amber-50/80 border border-amber-200/85 p-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-start gap-2 text-xs text-amber-950 max-w-xl">
                          <Zap className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" aria-hidden="true" />
                          <div>
                            <div className="font-semibold">
                              Escalation Recommended ·{' '}
                              {activeBubble.capabilityAssessment?.suggestedProvider === 'claude'
                                ? "Anthropic's Claude"
                                : "Google's Gemini"}
                            </div>
                            <p className="text-amber-900 mt-0.5 leading-relaxed">
                              {activeBubble.escalationReason ||
                                activeBubble.capabilityAssessment?.suggestedProviderReason ||
                                'Live lookup or heavy cloud optimization can sharpen this step. Escalate with Zero-PII review and apply the result straight back here.'}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void replaceChallenge({
                                ...activeChallenge,
                                bubbles: activeChallenge.bubbles.map((b) =>
                                  b.id === activeBubble.id
                                    ? { ...b, suggestEscalation: false, escalationReason: undefined }
                                    : b,
                                ),
                              })
                            }
                            className="px-3 py-2 text-xs font-medium text-amber-950 hover:text-slate-900 cursor-pointer whitespace-nowrap"
                          >
                            Stay Local
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const goalNote = `${activeBubble.question}${
                                activeBubble.escalationReason ? `\nReason: ${activeBubble.escalationReason}` : ''
                              }${bubbleAnswer.trim() ? `\nExtra input: ${bubbleAnswer.trim()}` : ''}`;
                              const suggestedProvider =
                                activeBubble.capabilityAssessment?.suggestedProvider || 'gemini';
                              if (isTestMode) {
                                setEscalationModalState({
                                  goalNote,
                                  suggestedProvider,
                                  suggestedReason: activeBubble.escalationReason,
                                });
                              } else {
                                void runDirectBackgroundEscalation({
                                  targetThreadId: activeChallenge.id,
                                  exactPrompt: goalNote,
                                  provider: suggestedProvider,
                                  label: activeBubble.question,
                                  recordKind: 'main',
                                });
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold fb-theme-btn rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              Escalate to{' '}
                              {activeBubble.capabilityAssessment?.suggestedProvider === 'claude'
                                ? 'Claude'
                                : 'Gemini'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                      <div className="rounded-xl border border-teal-200/80 bg-teal-50/60 px-3.5 py-2.5 flex items-center gap-2 text-xs text-teal-900">
                        <ShieldCheck className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
                        <span>
                          {isTestMode
                            ? 'Handled locally with your Private LLM. External escalation uses Test Mode copy-paste review.'
                            : 'Handled locally with your Private LLM. Escalations run directly in the background and log in Escalations.'}
                        </span>
                      </div>

                      <div className="flex flex-col gap-2.5 pt-2 border-t border-white/60">
                        <div className="relative rounded-xl overflow-hidden">
                          <textarea
                            id="bubble-answer-input"
                            rows={3}
                            readOnly={thinking || consolidatingThread?.threadId === activeChallenge.id || !isThreadLive}
                            value={bubbleAnswer}
                            onChange={(e) => setBubbleAnswer(e.target.value)}
                            placeholder={
                              !isThreadLive
                                ? 'Live is OFF — toggle Live back ON above if you want to reiterate or dig deeper.'
                                : resolvedBubbles.length >= 1
                                  ? activeChallenge.kind === 'daily'
                                    ? 'Confirm your final preference or steering note—or skip straight to Daily Focus Events / Live OFF above.'
                                    : 'Confirm your final preference or steering note—or toggle Live OFF above once satisfied.'
                                  : 'Answer this step or add extra requirements for Round 2 (threads converge in 1–2 rounds)...'
                            }
                            className={`w-full rounded-xl glass-input px-3.5 py-2.5 text-sm block ${
                              !isThreadLive ? 'opacity-70 cursor-not-allowed' : ''
                            }`}
                          />
                          {(thinking || consolidatingThread?.threadId === activeChallenge.id) && (
                            <div aria-hidden="true" className="fan-box-sweep" />
                          )}
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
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
                          {isTestMode && isThreadLive && !activeBubble.suggestEscalation && (
                            <button
                              type="button"
                              disabled={thinking || consolidatingThread?.threadId === activeChallenge.id}
                              onClick={() =>
                                setEscalationModalState({
                                  goalNote: `${activeBubble.question}${
                                    bubbleAnswer.trim() ? `\nExtra input: ${bubbleAnswer.trim()}` : ''
                                  }`,
                                  suggestedProvider: 'gemini',
                                })
                              }
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[var(--fb-heading)] bg-[var(--fb-heading-band)] hover:bg-white/75 border border-[var(--fb-glass-border)] disabled:opacity-45 rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <Zap className="w-3.5 h-3.5 text-[var(--fb-heading)]" aria-hidden="true" />
                              <span>Test Escalate (Copy &amp; Paste)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={thinking || consolidatingThread?.threadId === activeChallenge.id || !isThreadLive}
                            onClick={handleResolveBubbleAndThinkNext}
                            title={
                              !isThreadLive
                                ? 'Turn Live ON to reiterate and dig deeper'
                                : resolvedBubbles.length >= 1
                                  ? 'Wrap Up Final Round'
                                  : 'Reiterate & Dig Deeper'
                            }
                            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                            <span className="tabular-nums">
                              {thinking
                                ? thinkingLabel
                                : resolvedBubbles.length === 0
                                  ? 'Reiterate & Dig Deeper'
                                  : resolvedBubbles.length === 1
                                    ? 'Finalize Round 2'
                                    : 'Update Final Answer'}
                            </span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Settled / Recovery card when no open context bubble remains (Daily To-Do threads only) */}
                {activeChallenge.kind === 'daily' && !activeBubble && (() => {
                  const hasCompletedRounds = resolvedBubbles.length >= 2;
                  const latestAppliedBubble = [...resolvedBubbles]
                    .reverse()
                    .find((b) => Boolean(b.appliedNarrative));
                  const latestEscalation =
                    activeChallenge.escalationHistory[activeChallenge.escalationHistory.length - 1];
                  const settledNarrative =
                    latestAppliedBubble?.appliedNarrative || latestEscalation?.consolidatedSummary;
                  const settledLinks =
                    latestAppliedBubble?.groundingLinks || latestEscalation?.groundingLinks;

                  const latestBiggerPictureBubble = [...resolvedBubbles]
                    .reverse()
                    .find((b) => Boolean(b.biggerPicture));
                  const settledBiggerPicture =
                    latestAppliedBubble?.biggerPicture || latestBiggerPictureBubble?.biggerPicture;
                  const settledLayout =
                    latestAppliedBubble?.appliedLayout || latestEscalation?.appliedLayout;

                  return (
                    <div className="glass-panel rounded-2xl p-6 relative overflow-hidden">
                      {thinking && <div aria-hidden="true" className="fan-card-sweep" />}
                      <div className="relative z-10 flex flex-col gap-4">
                        {(settledNarrative || settledLayout) && (
                          <AppliedSolutionRenderer
                            title="Applied Guidance Summary"
                            biggerPicture={settledBiggerPicture}
                            appliedNarrative={settledNarrative}
                            appliedLayout={settledLayout}
                            groundingLinks={settledLinks}
                            durationSeconds={
                              latestAppliedBubble?.thinkingDurationSeconds ??
                              latestEscalation?.consolidationDurationSeconds
                            }
                          />
                        )}
                        {!settledNarrative && !settledLayout && settledBiggerPicture && (
                          <div className="rounded-xl bg-teal-50/65 border border-teal-200/80 p-3.5 text-xs text-teal-950 leading-relaxed">
                            <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                              <span className="font-bold text-teal-900">Bigger Picture</span>
                              <VoiceOutButton
                                text={`Bigger Picture. ${settledBiggerPicture}`}
                                label="Read aloud"
                                ariaLabel="Read Bigger Picture aloud"
                              />
                            </div>
                            <p>{settledBiggerPicture}</p>
                          </div>
                        )}

                        <div className="text-center flex flex-col items-center gap-2.5">
                          <div className="text-sm font-semibold text-slate-900">
                            {!isThreadLive
                              ? 'Thread concluded (Live is OFF)'
                              : hasCompletedRounds
                                ? 'Exploration Complete (2 of 2 Rounds Resolved)'
                                : 'Ready to continue Reiterate & Dig Deeper'}
                          </div>
                          <p className="text-xs text-slate-600 max-w-lg">
                            {!isThreadLive
                              ? 'All resolved rounds are archived in your Resolved Context Locker above. Toggle Live ON in the header if you ever want to reopen iteration.'
                              : hasCompletedRounds
                                ? activeChallenge.kind === 'daily'
                                  ? 'All 2 rounds are complete and saved in your Resolved Context Locker above. Generate Daily Focus Events, review Thread Summary, or toggle Live OFF above once satisfied.'
                                  : 'All 2 rounds are complete and saved in your Resolved Context Locker above. Toggle Live OFF above once satisfied.'
                                : 'All prior context is archived in your Resolved Context Locker above. Click below to open the next iteration locally.'}
                          </p>
                          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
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
                            {activeChallenge.kind === 'daily' && hasCompletedRounds && isThreadLive && (
                              <button
                                type="button"
                                disabled={generatingEvents}
                                onClick={handleGenerateDailyFocusEvents}
                                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                <CalendarCheck className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>
                                  {generatingEvents
                                    ? `Building Events... (${formattedThinkingTime})`
                                    : 'Generate Daily Focus Events'}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={thinking || !isThreadLive}
                              onClick={handleTriggerFirstBubble}
                              className={
                                hasCompletedRounds
                                  ? 'inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 glass-subpanel hover:bg-white/80 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer whitespace-nowrap'
                                  : 'inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer whitespace-nowrap'
                              }
                            >
                              <GitBranch className="w-3.5 h-3.5" aria-hidden="true" />
                              <span className="tabular-nums">
                                {thinking
                                  ? thinkingLabel
                                  : hasCompletedRounds
                                    ? 'Optional Extra Dig'
                                    : 'Continue Reiterate & Dig Deeper'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {activeChallenge.kind === 'daily' && (
                <>
                {/* Thread-to-Daily-Focus Events Card (What to Take Care Of, Do's, Don'ts, How-To) */}
                <div
                  id="daily-focus-events-section"
                  className="glass-panel rounded-2xl p-6 relative overflow-hidden"
                >
                  {generatingEvents && <div aria-hidden="true" className="fan-card-sweep" />}
                  <div className="relative z-10 flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                        <CalendarCheck className="w-4 h-4 text-teal-800" aria-hidden="true" />
                        <span>Daily Focus Events · Take Care, Do&apos;s, Don&apos;ts &amp; How-To</span>
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Generate structured action events from this thread, edit or check off steps, and click Go to Daily Focus to track them in your Daily Focus checklist.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeChallenge.tasks.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleExportChallengeMarkdown(activeChallenge)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 glass-subpanel hover:bg-white/75 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Export Markdown</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSendAllToDailyFocus(activeChallenge)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-900 bg-teal-50/80 backdrop-blur-sm hover:bg-teal-100/85 border border-teal-200/80 rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <span>Send All &amp; Go to Daily Focus</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        disabled={generatingEvents || !isThreadLive}
                        onClick={handleGenerateDailyFocusEvents}
                        title={
                          !isThreadLive
                            ? 'Turn Live ON to generate or regenerate Daily Focus Events'
                            : 'Generate Daily Focus Events'
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer whitespace-nowrap"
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
                      {activeChallenge.tasks.map((ev, idx) => {
                        const isEditing = editingTaskId === ev.id;
                        return (
                          <div
                            key={ev.id}
                            className="rounded-2xl glass-subpanel p-4 flex flex-col gap-3 text-xs"
                          >
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="flex items-start gap-2.5">
                                <button
                                  type="button"
                                  onClick={() => handleToggleTaskComplete(activeChallenge, ev.id)}
                                  aria-label={`Mark ${ev.title} complete`}
                                  className="mt-0.5 text-teal-700 cursor-pointer shrink-0"
                                >
                                  {ev.completed ? (
                                    <CheckSquare className="w-4 h-4" />
                                  ) : (
                                    <Square className="w-4 h-4 text-slate-400" />
                                  )}
                                </button>
                                <div>
                                  <div
                                    className={`font-bold text-sm ${
                                      ev.completed ? 'line-through text-slate-400' : 'text-slate-900'
                                    }`}
                                  >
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
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleToggleTaskDailyFocus(activeChallenge, ev.id)}
                                  className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                                    ev.dailyFocus
                                      ? 'border-amber-300/80 bg-amber-50/80 text-amber-900'
                                      : 'border-white/75 bg-white/55 text-slate-700 hover:bg-white/85'
                                  }`}
                                >
                                  {ev.dailyFocus ? 'Pinned in Daily Focus' : 'Pin'}
                                </button>
                                <button
                                  type="button"
                                  disabled={!isThreadLive}
                                  onClick={() => handleStartEditTask(ev)}
                                  title={
                                    isThreadLive
                                      ? 'Edit event & steps'
                                      : 'Turn Live ON to edit thread events'
                                  }
                                  aria-label={`Edit ${ev.title}`}
                                  className="p-1.5 text-slate-400 hover:text-slate-800 disabled:opacity-40 disabled:cursor-not-allowed rounded-md cursor-pointer"
                                >
                                  <Edit3 className="w-4 h-4" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  disabled={!isThreadLive}
                                  onClick={() => handleDeleteTask(activeChallenge, ev.id)}
                                  title={
                                    isThreadLive
                                      ? 'Remove event'
                                      : 'Turn Live ON to remove thread events'
                                  }
                                  aria-label={`Remove ${ev.title}`}
                                  className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-40 disabled:cursor-not-allowed rounded-md cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleGoToDailyFocusForTask(activeChallenge, ev.id)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer whitespace-nowrap"
                                >
                                  <span>Go to Daily Focus</span>
                                  <ArrowRight className="w-3 h-3" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => toggleTaskTip(ev.id)}
                                  title="Why this is suggested"
                                  aria-label="Why this is suggested"
                                  className={`p-1.5 rounded-md cursor-pointer ${
                                    openTipTaskIds.includes(ev.id)
                                      ? 'text-teal-900 bg-teal-50/90'
                                      : 'text-slate-400 hover:text-teal-800'
                                  }`}
                                >
                                  <Info className="w-4 h-4" aria-hidden="true" />
                                </button>
                              </div>
                            </div>

                            {openTipTaskIds.includes(ev.id) && (
                              <div className="rounded-lg bg-teal-50/65 border border-teal-200/80 px-3 py-2 text-xs text-teal-950 leading-relaxed">
                                <span className="font-semibold">Tip · Why this is suggested: </span>
                                {ev.whySuggestedTip ||
                                  ev.workaroundNote ||
                                  'Recommended to keep key dependencies covered smoothly and on time.'}
                              </div>
                            )}

                            {isEditing ? (
                              <div className="rounded-xl bg-white/65 border border-white/80 p-3.5 flex flex-col gap-2.5">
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
                                    onClick={() => handleSaveTaskEdit(activeChallenge, ev.id)}
                                    className="px-3 py-1 text-xs font-semibold text-white bg-teal-700 rounded-md cursor-pointer"
                                  >
                                    Save Changes
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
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

                                {ev.workaroundNote && (
                                  <div className="text-xs text-amber-900 bg-amber-50/75 backdrop-blur-sm rounded-lg px-3 py-2">
                                    <span className="font-semibold">Workaround: </span>
                                    {ev.workaroundNote}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-white/75 bg-white/35 px-4 py-5 text-center text-xs text-slate-600">
                      Click <span className="font-semibold text-slate-800">Generate Daily Focus Events</span> to turn this thread into actionable events with what to take care of, Do&apos;s, Don&apos;ts, and how-to steps.
                    </div>
                  )}

                  {/* Add Custom Event / Task */}
                  <form onSubmit={handleAddCustomTask} className="pt-2 border-t border-white/60 flex flex-col gap-2">
                    <div className="text-xs font-semibold text-slate-700">Add Custom Event / Task</div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="text"
                        disabled={!isThreadLive}
                        value={customTaskTitle}
                        onChange={(e) => setCustomTaskTitle(e.target.value)}
                        placeholder={
                          isThreadLive
                            ? 'Event or task title'
                            : 'Live is OFF — turn Live ON to add new events'
                        }
                        className="sm:col-span-5 rounded-xl glass-input px-3 py-2 text-xs disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                      <input
                        type="text"
                        disabled={!isThreadLive}
                        value={customTaskHowTo}
                        onChange={(e) => setCustomTaskHowTo(e.target.value)}
                        placeholder="How to do it (step summary)"
                        className="sm:col-span-5 rounded-xl glass-input px-3 py-2 text-xs disabled:opacity-60 disabled:cursor-not-allowed"
                      />
                      <button
                        type="submit"
                        disabled={!isThreadLive}
                        className="sm:col-span-2 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg cursor-pointer whitespace-nowrap"
                      >
                        Add Event
                      </button>
                    </div>
                  </form>
                  </div>
                </div>

                {/* Bottom Thread Summary — What We Discussed & Agreed Upon */}
                <div
                  id="thread-summary-section"
                  className="glass-panel rounded-2xl p-6 relative overflow-hidden"
                >
                  {summarizingThread && <div aria-hidden="true" className="fan-card-sweep" />}
                  <div className="relative z-10 flex flex-col gap-4">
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
                        disabled={summarizingThread || !isThreadLive}
                        onClick={handleGenerateThreadSummary}
                        title={
                          !isThreadLive
                            ? 'Turn Live ON to generate or refresh Thread Summary'
                            : 'Thread Summary'
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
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
                </>
                )}
              </div>
            )}

            {view === 'daily' && (
              <div className="glass-panel rounded-2xl p-6 max-w-4xl w-full flex flex-col gap-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigateToView('challenges');
                      if (!activeChallenge) {
                        setCreatingNew(true);
                        setIntakeStage('pick');
                      }
                    }}
                    className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
                  >
                    {activeChallenge ? `← Back to "${activeChallenge.title}"` : '← Back to New Thread'}
                  </button>
                </div>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-bold text-slate-900">
                      {activeChallenge
                        ? `Daily Focus · ${activeChallenge.title}`
                        : 'Thread Daily Focus'}
                    </h1>
                    <p className="text-xs text-slate-600 mt-0.5">
                      {activeChallenge
                        ? "Actionable events for this thread—complete with what to take care of, Do's, Don'ts, and step-by-step how-to guides."
                        : 'Open a thread from Threads Inbox to view its Daily Focus events.'}
                    </p>
                  </div>
                </div>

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
                    {activeChallenge
                      ? 'No Daily Focus events pinned for this thread yet. Add a to-do above or send events from this thread here.'
                      : 'Open a thread from the bottom-right Threads button to view its Daily Focus events.'}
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
                              <button
                                type="button"
                                onClick={() => toggleTaskTip(task.id)}
                                title="Why this is suggested"
                                aria-label="Why this is suggested"
                                className={`p-1 rounded-md cursor-pointer ${
                                  openTipTaskIds.includes(task.id)
                                    ? 'text-teal-900 bg-teal-50/90'
                                    : 'text-slate-400 hover:text-teal-800'
                                }`}
                              >
                                <Info className="w-4 h-4" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {openTipTaskIds.includes(task.id) && (
                            <div className="ml-6 rounded-lg bg-teal-50/65 border border-teal-200/80 px-3 py-2 text-xs text-teal-950 leading-relaxed">
                              <span className="font-semibold">Tip · Why this is suggested: </span>
                              {task.whySuggestedTip ||
                                task.workaroundNote ||
                                'Planned to keep this step comfortable, practical, and well-timed.'}
                            </div>
                          )}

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

            {view === 'coach' && (
              <PrivateCoachView
                notes={currentCoachNotes}
                localLlmConfig={payload.localLlmConfig}
                onSaveNotes={handleSavePrivateCoachNotes}
                onBack={() => navigateToView('challenges')}
              />
            )}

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

              const closeSettings = () => {
                navigateToView('challenges');
                if (!activeChallengeId) {
                  setCreatingNew(true);
                  setIntakeStage('pick');
                }
              };

              return (
              <div className="max-w-3xl w-full glass-panel rounded-3xl overflow-hidden flex flex-col">
                <div className="px-5 py-4 sm:px-6 border-b border-slate-300/45 bg-[var(--fb-heading-band)] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="text-lg font-bold tracking-tight text-[var(--fb-heading)]">
                      Settings
                    </h1>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Expand any section below to update your preferences.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={closeSettings}
                    aria-label="Close Settings"
                    title="Close Settings"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl fb-theme-btn text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Close</span>
                  </button>
                </div>

                <div className="divide-y divide-slate-300/40">
                  {/* 1. Export & Import Threads (Portable Unlocked ZIP) */}
                  <ThreadsArchiveSettingsCard
                    embedded
                    payload={payload}
                    username={username}
                    isTestMode={isTestMode}
                    onUpdatePayload={onUpdatePayload}
                  />

                  {/* 2. Appearance & Theme (Collapsible, starts minimized) */}
                  <div className="px-5 py-4 sm:px-6 flex flex-col gap-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <h2 className="text-base font-bold text-slate-900">
                        Appearance &amp; Theme
                      </h2>
                      <p className="text-xs text-slate-600">
                        Active:{' '}
                        <span className="font-semibold text-[var(--fb-heading)]">
                          {appTheme === 'mono'
                            ? 'White & Black'
                            : appTheme === 'mist-teal'
                              ? 'Soft Ocean Glass'
                              : 'Sky Green & Dark Blue'}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setThemeSettingsOpen((prev) => !prev)}
                      aria-expanded={themeSettingsOpen}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-subpanel hover:bg-white/80 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      <span>{themeSettingsOpen ? 'Shrink' : 'Expand'}</span>
                      {themeSettingsOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {themeSettingsOpen && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {(
                        [
                          {
                            id: 'sky-breeze' as AppThemeId,
                            name: 'Sky Green & Dark Blue',
                            desc: 'Light green & blue glass, sky-blue headings, dark blue buttons.',
                            bgSwatch: 'linear-gradient(135deg, #dcfce7 0%, #e0f2fe 55%, #bae6fd 100%)',
                            headingSwatch: '#bae6fd',
                            btnSwatch: '#0f3d75',
                          },
                          {
                            id: 'mono' as AppThemeId,
                            name: 'White & Black',
                            desc: 'Clean white glass background, crisp black text & black buttons.',
                            bgSwatch: 'linear-gradient(135deg, #ffffff 0%, #f4f4f5 100%)',
                            headingSwatch: '#e4e4e7',
                            btnSwatch: '#0a0a0a',
                          },
                          {
                            id: 'mist-teal' as AppThemeId,
                            name: 'Soft Ocean Glass',
                            desc: 'Pale seafoam & cyan glass, deep teal headings & buttons.',
                            bgSwatch: 'linear-gradient(135deg, #ccfbf1 0%, #e0f2fe 100%)',
                            headingSwatch: '#99f6e4',
                            btnSwatch: '#0f766e',
                          },
                        ] as const
                      ).map((themeOpt) => {
                        const selected = appTheme === themeOpt.id;
                        return (
                          <button
                            key={themeOpt.id}
                            type="button"
                            onClick={() => onChangeAppTheme(themeOpt.id)}
                            aria-pressed={selected}
                            className={`text-left rounded-2xl p-3.5 border transition-all cursor-pointer flex flex-col gap-2.5 ${
                              selected
                                ? 'bg-white/75 border-2 border-[var(--fb-btn-bg)] shadow-sm'
                                : 'glass-subpanel border-white/80 hover:bg-white/60'
                            }`}
                          >
                            <div
                              className="h-12 w-full rounded-xl border border-black/10 p-2 flex flex-col justify-between"
                              style={{ background: themeOpt.bgSwatch }}
                            >
                              <div
                                className="h-2.5 w-2/3 rounded-sm"
                                style={{ backgroundColor: themeOpt.headingSwatch }}
                              />
                              <div className="flex justify-end">
                                <div
                                  className="h-3.5 w-11 rounded-md"
                                  style={{ backgroundColor: themeOpt.btnSwatch }}
                                />
                              </div>
                            </div>
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-bold text-slate-900">
                                {themeOpt.name}
                              </span>
                              <span className="text-[11px] text-slate-600 leading-snug">
                                {themeOpt.desc}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 3. Outbound LLM Settings (Collapsible, starts minimized) */}
                <form
                  onSubmit={handleSaveSettings}
                  className="px-5 py-4 sm:px-6 flex flex-col gap-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <h2 className="text-base font-bold text-slate-900">
                        Outbound LLM Settings
                      </h2>
                      <p className="text-xs text-slate-600">
                        {OUTBOUND_PROVIDER_ORDER.filter((id) => outboundDraft[id].enabled).length} of {OUTBOUND_PROVIDER_ORDER.length} providers enabled
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setOutboundSettingsOpen((prev) => !prev)}
                      aria-expanded={outboundSettingsOpen}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-subpanel hover:bg-white/80 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                    >
                      <span>{outboundSettingsOpen ? 'Shrink' : 'Expand'}</span>
                      {outboundSettingsOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>

                  {outboundSettingsOpen && (
                    <>
                  <div className="flex flex-col gap-3">
                    {OUTBOUND_PROVIDER_ORDER.map((providerId) => {
                      const meta = OUTBOUND_PROVIDER_CATALOG[providerId];
                      const cfg = outboundDraft[providerId];
                      const testResult = adapterTestResults[providerId];
                      const isTesting = testingAdapterId === providerId;
                      const infoOpen = Boolean(outboundInfoOpen[providerId]);

                      const categoryAccent =
                        providerId === 'gemini'
                          ? 'border-teal-300/80 bg-teal-50/65 text-teal-950'
                          : 'border-indigo-300/80 bg-indigo-50/65 text-indigo-950';

                      return (
                        <div
                          key={providerId}
                          className="rounded-2xl glass-subpanel p-4 flex flex-col gap-3 border border-white/75"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              <span className="text-sm font-bold text-slate-900">
                                {meta.name}
                              </span>
                              <span
                                className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md border ${categoryAccent}`}
                              >
                                {cfg.model || meta.defaultModel}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setOutboundInfoOpen((prev) => ({
                                    ...prev,
                                    [providerId]: !prev[providerId],
                                  }))
                                }
                                aria-expanded={infoOpen}
                                aria-label={`Toggle ${meta.name} details`}
                                title="Know the details"
                                className={`p-1 rounded-full border transition-colors cursor-pointer ${
                                  infoOpen
                                    ? 'bg-teal-700 border-teal-700 text-white'
                                    : 'bg-white/75 border-slate-200/90 text-slate-600 hover:text-teal-800 hover:bg-white'
                                }`}
                              >
                                <Info className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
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
                                <span>{cfg.enabled ? 'Enabled' : 'Disabled'}</span>
                              </label>
                              <button
                                type="button"
                                disabled={isTesting}
                                onClick={() => void handleTestOutboundAdapter(providerId)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-900 bg-white/85 hover:bg-white border border-white/95 rounded-lg cursor-pointer whitespace-nowrap"
                              >
                                <RefreshCw
                                  className={`w-3.5 h-3.5 ${isTesting ? 'animate-spin' : ''}`}
                                  aria-hidden="true"
                                />
                                <span>{isTesting ? 'Testing...' : 'Test'}</span>
                              </button>
                            </div>
                          </div>

                          {infoOpen && (
                            <div className="pt-3 border-t border-white/65 flex flex-col gap-3">
                              <div className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${categoryAccent}`}>
                                <span className="font-semibold">{meta.category}: </span>
                                {meta.suggestion}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                Adapter: {meta.adapterLabel} · Route:{' '}
                                {cfg.endpointUrl.trim() ||
                                  (providerId === 'gemini'
                                    ? 'Native @google/genai SDK'
                                    : meta.defaultEndpointUrl)}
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

                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] text-slate-500 mr-1">Presets:</span>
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
                                    Enable live Google Search grounding for real-time schedules, URLs, and solutions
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
                            </div>
                          )}

                          {testResult && (
                            <div
                              className={`rounded-xl border p-3.5 flex flex-col gap-2 ${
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
                                    {testResult.ok ? 'Connected & Verified' : 'Adapter Test Failed'}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono opacity-80">
                                  <span>Model: {testResult.model}</span>
                                  <span>·</span>
                                  <span>{testResult.latencyMs}ms</span>
                                </div>
                              </div>
                              <div className="text-xs leading-relaxed">{testResult.message}</div>
                              {testResult.sampleOutput && (
                                <pre className="rounded-lg bg-white/80 border border-white/90 px-3 py-2 text-xs font-mono text-slate-900 whitespace-pre-wrap break-words leading-relaxed max-h-40 overflow-y-auto">
                                  {testResult.sampleOutput}
                                </pre>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                    <button
                      type="submit"
                      disabled={savingVault}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{savingVault ? 'Encrypting & Saving...' : 'Save Outbound Settings'}</span>
                    </button>
                  </div>
                    </>
                  )}
                </form>


                {/* 4. Versioned Prompt Templates (Stored in /prompts) */}
                <PromptTemplatesSettingsPanel
                  embedded
                  activePromptVersions={payload.activePromptVersions}
                  saving={savingVault}
                  onChangeVersion={async (sectionId, version) => {
                    await onUpdatePayload((prev) => ({
                      ...prev,
                      activePromptVersions: {
                        ...(prev.activePromptVersions ?? {}),
                        [sectionId]: version,
                      },
                      updatedAt: new Date().toISOString(),
                    }));
                  }}
                  onResetVersion={async (sectionId) => {
                    await onUpdatePayload((prev) => {
                      const nextMap = { ...(prev.activePromptVersions ?? {}) };
                      delete nextMap[sectionId];
                      return {
                        ...prev,
                        activePromptVersions: nextMap,
                        updatedAt: new Date().toISOString(),
                      };
                    });
                  }}
                />
                </div>
              </div>
              );
            })()}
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
          isTestMode={isTestMode}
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
          lockTargetProvider={escalationModalState.lockTargetProvider}
          lockExactPrompt={escalationModalState.lockExactPrompt}
          onClose={() => {
            pendingEscalationMetaRef.current = null;
            setEscalationModalState(null);
          }}
          onCancelFlow={() => {
            pendingEscalationMetaRef.current = null;
            setEscalationModalState(null);
            setPausedNotice(
              activeChallenge.bubbles.length === 0
                ? 'Escalation cancelled — nothing was sent externally. Your thread is saved locally.'
                : 'Escalation cancelled — nothing was sent externally. You are back on your previous local Focused Path.',
            );
          }}
          onConsolidate={handleConsolidateEscalation}
        />
      )}



      {/* Bottom-Left Corner Escalations Inbox Trigger */}
      <button
        type="button"
        onClick={() => {
          setExpandedAuditIds([]);
          setShowEscalationsModal(true);
        }}
        aria-label="Open Escalations Inbox"
        title="Open Escalations Inbox"
        className="fixed bottom-4 left-4 z-40 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-panel hover:bg-white/90 text-xs font-semibold text-slate-800 shadow-[0_8px_22px_-8px_rgba(15,23,42,0.22)] transition-colors cursor-pointer"
      >
        <History className="w-3.5 h-3.5 text-[var(--fb-heading)] shrink-0" aria-hidden="true" />
        <span>Escalations</span>
      </button>

      {/* Bottom-Right Corner Threads Inbox Trigger */}
      <button
        type="button"
        onClick={() => {
          setConfirmDeleteThreadId(null);
          setShowThreadsModal(true);
        }}
        aria-label="Open Threads Inbox"
        title="Open Threads Inbox"
        className="fixed bottom-4 right-4 z-40 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl glass-panel hover:bg-white/90 text-xs font-semibold text-slate-800 shadow-[0_8px_22px_-8px_rgba(15,23,42,0.22)] transition-colors cursor-pointer"
      >
        <Layers className="w-3.5 h-3.5 text-[var(--fb-heading)] shrink-0" aria-hidden="true" />
        <span>Threads ({payload.challenges.length})</span>
      </button>

      {/* Threads Inbox Modal Window */}
      {showThreadsModal && (() => {
        const sortedThreads = [...payload.challenges].sort(
          (a, b) =>
            new Date(b.createdAt || b.updatedAt).getTime() -
            new Date(a.createdAt || a.updatedAt).getTime(),
        );
        return (
          <div
            className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="threads-modal-title"
          >
            <div className="w-full max-w-4xl glass-modal rounded-3xl overflow-hidden flex flex-col max-h-[88vh]">
              <div className="px-5 py-3.5 sm:px-6 bg-[var(--fb-heading-band)] border-b border-slate-300/45 flex items-center justify-between gap-4">
                <div className="flex items-baseline gap-2.5 min-w-0">
                  <h2
                    id="threads-modal-title"
                    className="text-base font-bold text-[var(--fb-heading)] tracking-tight"
                  >
                    Threads
                  </h2>
                  <span className="text-xs font-mono text-slate-600 tabular-nums">
                    {sortedThreads.length}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      navigateToView('challenges');
                      setCreatingNew(true);
                      setActiveChallengeId(null);
                      setIntakeStage('pick');
                      setNewKind('project');
                      setNewTemplateId('custom');
                      setNewTitle('');
                      setNewContext('');
                      setShowThreadsModal(false);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold fb-theme-btn rounded-xl cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>New Thread</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteThreadId(null);
                      setShowThreadsModal(false);
                    }}
                    aria-label="Close Threads window"
                    className="p-1.5 text-slate-600 hover:text-slate-950 rounded-lg hover:bg-white/60 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto flex-1">
                {sortedThreads.length === 0 ? (
                  <div className="px-6 py-14 text-center flex flex-col items-center gap-2">
                    <p className="text-sm font-semibold text-slate-800">Your inbox is empty</p>
                    <p className="text-xs text-slate-600 max-w-sm">
                      Click New Thread on the right to start a thread.
                    </p>
                  </div>
                ) : lockedThreadIds.length > 0 &&
                  sortedThreads.some((c) => lockedThreadIds.includes(c.id)) ? (
                  <div className="max-w-md mx-auto w-full flex flex-col gap-4 py-8 px-6">
                    <div className="flex items-start gap-3">
                      <Lock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <h3 className="text-sm font-bold text-slate-900">
                          One-Time Unlock for All Threads
                        </h3>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                          Enter your 6-digit Authenticator code once to unlock all {sortedThreads.length} threads for this session.
                        </p>
                      </div>
                    </div>

                    {!totpEnabled || threadNeedsTotpSetup ? (
                      <div className="flex flex-col gap-3">
                        <div className="rounded-xl border border-amber-200/80 bg-amber-50/65 px-3.5 py-2.5 text-xs text-amber-950 leading-relaxed">
                          <span className="font-semibold">Authenticator Setup Needed: </span>
                          Pair your Authenticator app once below to unlock all threads.
                        </div>
                        <AuthenticatorEnrollmentPanel
                          token={token}
                          totpEnabled={totpEnabled}
                          onEnrolled={() => {
                            onTotpEnrolled();
                            setThreadNeedsTotpSetup(false);
                            setThreadUnlockError(null);
                          }}
                        />
                      </div>
                    ) : (
                      <form onSubmit={handleUnlockThread} className="flex flex-col gap-3">
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          autoFocus
                          value={threadUnlockCode}
                          onChange={(e) =>
                            setThreadUnlockCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          placeholder="Enter 6-digit code"
                          aria-label="6-digit Authenticator code"
                          className="w-full rounded-xl glass-input px-3.5 py-2.5 text-center text-base font-mono tracking-[0.35em]"
                        />
                        {threadUnlockError && (
                          <div className="rounded-xl bg-red-50/80 border border-red-200/80 px-3 py-2 text-xs text-red-800">
                            {threadUnlockError}
                          </div>
                        )}
                        <button
                          type="submit"
                          disabled={unlockingThread || threadUnlockCode.trim().length !== 6}
                          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold fb-theme-btn disabled:opacity-50 rounded-xl cursor-pointer"
                        >
                          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                          <span>{unlockingThread ? 'Verifying...' : 'Unlock All Threads'}</span>
                        </button>
                      </form>
                    )}
                  </div>
                ) : (
                  <div role="list" className="divide-y divide-slate-300/35">
                    {sortedThreads.map((ch, idx) => {
                      const isLocked = lockedThreadIds.includes(ch.id);
                      const isConfirmingDelete = confirmDeleteThreadId === ch.id;
                      const isDeleting = deletingThreadId === ch.id;
                      const displayTitle = isLocked
                        ? `Encrypted Thread #${String(idx + 1).padStart(2, '0')}`
                        : ch.title;
                      const { Icon: GroupIcon, label: groupLabel, toneClass } =
                        getThreadGroupMeta(ch.templateId, ch.kind);
                      const madeAt = ch.createdAt || ch.updatedAt;

                      return (
                        <div
                          key={ch.id}
                          role="listitem"
                          className="flex flex-col hover:bg-white/55 transition-colors"
                        >
                          <div className="px-4 sm:px-6 py-3 flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                navigateToView('challenges');
                                setCreatingNew(false);
                                setActiveChallengeId(ch.id);
                                setResolvedLockerOpen(false);
                                setThreadUnlockCode('');
                                setThreadUnlockError(null);
                                setConfirmDeleteThreadId(null);
                                setPausedNotice(null);
                                setError(null);
                                setShowThreadsModal(false);
                              }}
                              className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                            >
                              <span
                                title={ch.templateLabel || groupLabel}
                                className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${
                                  isLocked
                                    ? 'bg-slate-100/85 border-slate-200 text-slate-700'
                                    : toneClass
                                }`}
                              >
                                {isLocked ? (
                                  <Lock className="w-4 h-4" aria-hidden="true" />
                                ) : (
                                  <GroupIcon className="w-4 h-4" aria-hidden="true" />
                                )}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-semibold text-slate-900 truncate">
                                  {displayTitle}
                                </div>
                                <div className="text-[11px] text-slate-600 truncate mt-0.5">
                                  {isLocked
                                    ? 'Unlock required'
                                    : ch.templateLabel || groupLabel}
                                  {madeAt ? ` · Created ${formatInboxCreatedFull(madeAt)}` : ''}
                                </div>
                              </div>
                              <span
                                title={formatInboxCreatedFull(madeAt)}
                                className="text-[11px] font-medium text-slate-600 tabular-nums whitespace-nowrap shrink-0"
                              >
                                {formatInboxDate(madeAt)}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setConfirmDeleteThreadId(isConfirmingDelete ? null : ch.id)
                              }
                              aria-label={`Delete ${displayTitle}`}
                              title="Delete"
                              className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50/80 transition-colors shrink-0 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>

                          {isConfirmingDelete && (
                            <div className="mx-4 sm:mx-6 mb-3 px-3 py-2 rounded-xl bg-red-50/85 border border-red-200/80 flex items-center justify-between gap-2 text-[11px]">
                              <span className="text-red-900 font-medium">Delete thread?</span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={isDeleting}
                                  onClick={() => setConfirmDeleteThreadId(null)}
                                  className="px-2 py-0.5 text-slate-700 bg-white/85 rounded cursor-pointer"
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
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Escalations Inbox Modal Window (Gemini & Claude Tabs) */}
      {showEscalationsModal && (() => {
        const allAuditEntries = payload.challenges
          .flatMap((ch) =>
            ch.escalationHistory.map((esc) => ({
              challengeId: ch.id,
              challengeTitle: ch.title,
              templateId: ch.templateId,
              kind: ch.kind,
              record: esc,
            })),
          )
          .sort(
            (a, b) =>
              new Date(b.record.createdAt).getTime() - new Date(a.record.createdAt).getTime(),
          );

        const geminiEntries = allAuditEntries.filter((item) => item.record.provider === 'gemini');
        const claudeEntries = allAuditEntries.filter((item) => item.record.provider !== 'gemini');
        const visibleEntries = escalationsTab === 'gemini' ? geminiEntries : claudeEntries;

        const tabTotalTokens = visibleEntries.reduce(
          (sum, item) =>
            sum +
            (item.record.totalTokens ??
              (item.record.inputTokens ?? 0) + (item.record.outputTokens ?? 0)),
          0,
        );

        return (
          <div
            className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="escalations-audit-modal-title"
          >
            <div className="w-full max-w-4xl glass-modal rounded-3xl overflow-hidden flex flex-col max-h-[88vh]">
              <div className="px-5 py-3.5 sm:px-6 bg-[var(--fb-heading-band)] border-b border-slate-300/45 flex items-center justify-between gap-4">
                <div className="flex items-baseline gap-2.5 min-w-0">
                  <h2
                    id="escalations-audit-modal-title"
                    className="text-base font-bold text-[var(--fb-heading)] tracking-tight"
                  >
                    Escalations
                  </h2>
                  <span className="text-xs font-mono text-slate-600 tabular-nums">
                    {allAuditEntries.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCloseEscalationsModal}
                  aria-label="Close Escalations"
                  className="p-1.5 text-slate-600 hover:text-slate-950 rounded-lg hover:bg-white/60 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Inbox Tabs: Gemini vs Claude */}
              <div className="px-4 sm:px-6 border-b border-slate-300/40 bg-white/35 flex flex-wrap items-center justify-between gap-3">
                <div role="tablist" aria-label="Escalation provider tabs" className="flex items-center gap-1">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={escalationsTab === 'gemini'}
                    onClick={() => {
                      setEscalationsTab('gemini');
                      setExpandedAuditIds([]);
                    }}
                    className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                      escalationsTab === 'gemini'
                        ? 'border-[var(--fb-btn-bg)] text-[var(--fb-heading)]'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Gemini ({geminiEntries.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={escalationsTab === 'claude'}
                    onClick={() => {
                      setEscalationsTab('claude');
                      setExpandedAuditIds([]);
                    }}
                    className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                      escalationsTab === 'claude'
                        ? 'border-[var(--fb-btn-bg)] text-[var(--fb-heading)]'
                        : 'border-transparent text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Claude ({claudeEntries.length})
                  </button>
                </div>
                <span className="text-[11px] font-mono text-slate-600 tabular-nums py-2">
                  {tabTotalTokens.toLocaleString()} tokens
                </span>
              </div>

              <div className="overflow-y-auto flex-1">
                {visibleEntries.length === 0 ? (
                  <div className="px-6 py-14 text-center flex flex-col items-center gap-2">
                    <p className="text-sm font-semibold text-slate-800">
                      No {escalationsTab === 'gemini' ? 'Gemini' : 'Claude'} escalations yet
                    </p>
                    <p className="text-xs text-slate-600 max-w-sm">
                      Requests sent to {escalationsTab === 'gemini' ? 'Gemini' : 'Claude'} will appear in this inbox.
                    </p>
                  </div>
                ) : (
                  <div role="list" className="divide-y divide-slate-300/35">
                    {visibleEntries.map(({ challengeTitle, templateId, kind, record }) => {
                      const isExpanded = expandedAuditIds.includes(record.id);
                      const { Icon: GroupIcon, label: groupLabel, toneClass } =
                        getThreadGroupMeta(templateId, kind);
                      const hasTokenTelemetry =
                        record.inputTokens !== undefined ||
                        record.outputTokens !== undefined ||
                        record.totalTokens !== undefined;
                      const previewText = summarizeEscalationPreview(record.literalPrompt);

                      return (
                        <div
                          key={record.id}
                          role="listitem"
                          className="flex flex-col hover:bg-white/50 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedAuditIds((prev) =>
                                prev.includes(record.id)
                                  ? prev.filter((id) => id !== record.id)
                                  : [...prev, record.id],
                              )
                            }
                            aria-expanded={isExpanded}
                            className="w-full px-4 sm:px-6 py-3 flex items-center gap-3 text-left cursor-pointer"
                          >
                            <span
                              title={groupLabel}
                              className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${toneClass}`}
                            >
                              <GroupIcon className="w-4 h-4" aria-hidden="true" />
                            </span>

                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                <span className="text-sm font-semibold text-slate-900 truncate">
                                  {challengeTitle}
                                </span>
                                {record.recordKind === 'stay_anchor' && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/75 border border-slate-200 text-slate-700 whitespace-nowrap">
                                    Stay Anchor
                                  </span>
                                )}
                                {record.recordKind === 'explore_refresh' && (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/75 border border-slate-200 text-slate-700 whitespace-nowrap">
                                    Explore Refresh
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-slate-600 truncate mt-0.5">
                                {previewText || formatProviderDisplayName(record.provider)}
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              {record.model && (
                                <span className="hidden sm:inline-block font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/65 border border-slate-200/80 text-slate-700">
                                  {record.model}
                                </span>
                              )}
                              <span
                                title={formatInboxCreatedFull(record.createdAt)}
                                className="text-[11px] font-medium text-slate-600 tabular-nums whitespace-nowrap"
                              >
                                {formatInboxDate(record.createdAt)}
                              </span>
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-4 sm:px-6 pb-4 pt-2 border-t border-slate-200/45 bg-white/35 flex flex-col gap-3 text-xs">
                              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 tabular-nums">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="w-3 h-3 text-slate-400" aria-hidden="true" />
                                  {new Date(record.createdAt).toLocaleString()}
                                </span>
                                <span>
                                  Duration:{' '}
                                  <span className="font-semibold text-slate-800">
                                    {record.latencyMs !== undefined
                                      ? `${(record.latencyMs / 1000).toFixed(2)}s`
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
                              <div>
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                                  Exact Prompt Sent
                                </div>
                                <pre className="rounded-xl bg-white/75 border border-white/85 p-3 text-xs font-mono text-slate-900 whitespace-pre-wrap break-words leading-relaxed max-h-56 overflow-y-auto">
                                  {record.literalPrompt}
                                </pre>
                              </div>
                              <div>
                                <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                                  Response Received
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
                                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--fb-heading)] hover:underline bg-white/70 border border-white/80 rounded-md px-2 py-1"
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
            </div>
          </div>
        );
      })()}

      {/* Setup Guide Modal (opened from Settings last section link) */}
    </div>
  );
};
