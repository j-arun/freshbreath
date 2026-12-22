import {
  InferredProfileState,
  InferredWeeklyVersion,
  ProfileDraftState,
} from './profile';

export type ChallengeKind = 'daily' | 'project';
export type ChallengeStage = 'discovering' | 'choosing_path' | 'blueprint';
export type LifeProjectTemplateId =
  | 'commute'
  | 'shopping'
  | 'trips'
  | 'party'
  | 'outing'
  | 'gifts'
  | 'medicines'
  | 'grocery'
  | 'diet'
  | 'custom';

export interface CapabilityAssessment {
  canHandleLocally: boolean;
  reasoning: string;
  escalationItems: string[];
  suggestedProvider?: OutboundProviderId;
  suggestedProviderReason?: string;
  handoffPromptHint?: string;
}

export interface AppliedOptionCard {
  title: string;
  tierLabel?: string;
  isRecommended?: boolean;
  imageUrl?: string;
  location?: string;
  hours?: string;
  contact?: string;
  howToApproach?: string;
  highlight?: string;
  bestTime?: string;
  offer?: string;
  metrics?: string[];
  summary: string;
  details: string[];
  links?: GroundingLink[];
}

export interface AppliedEscalationView {
  bestPickTitle?: string;
  bestPickReasoning?: string;
  optionCards: AppliedOptionCard[];
  backupAndWatchOuts?: string[];
}

export interface ReasoningBubble {
  id: string;
  question: string;
  rationale: string;
  biggerPicture?: string;
  appliedNarrative?: string;
  appliedLayout?: AppliedEscalationView;
  options: string[];
  workarounds: string[];
  answer: string;
  chosenWorkaround?: string;
  resolved: boolean;
  suggestEscalation?: boolean;
  escalationReason?: string;
  capabilityAssessment?: CapabilityAssessment;
  thinkingDurationSeconds?: number;
  resolvedDurationSeconds?: number;
  groundingLinks?: GroundingLink[];
  source: 'local' | 'consolidated';
  createdAt: string;
}

export interface SolutionPathOption {
  id: string;
  label: string;
  summary: string;
  biggerPicture?: string;
  appliedEscalationNarrative?: string;
  timeline: string;
  effortLevel: 'Low' | 'Balanced' | 'Intensive';
  tradeOffs: string[];
  workarounds: string[];
  openQuestions?: string[];
  needsExternalSynthesis?: boolean;
  synthesisRecommendation?: string;
  suggestedProvider?: OutboundProviderId;
  refinementNotes?: Array<{ input: string; createdAt: string }>;
}

export interface ActionTask {
  id: string;
  title: string;
  phase: string;
  priority: 'high' | 'medium' | 'low';
  estimatedTime: string;
  eventWhen?: string;
  takeCareOf?: string[];
  dos?: string[];
  donts?: string[];
  howToSteps: string[];
  workaroundNote: string;
  whySuggestedTip?: string;
  completed: boolean;
  dailyFocus: boolean;
  googleTaskId?: string;
  googleTaskListId?: string;
  googleSyncedAt?: string;
  source?: 'thread' | 'custom' | 'google_tasks';
}

export interface GroundingLink {
  uri: string;
  title: string;
}

export type OutboundProviderId = 'gemini' | 'claude';

export interface StayAnchorInsight {
  timeVerdict?: string;
  nightSafety?: string;
  returnCutoff?: string;
  nightlife?: string;
  tips: string[];
}

export interface StayAnchoredPlanCache {
  /** Unique permanent ID for this generated snapshot (so re-running the same stay keeps both versions) */
  snapshotId?: string;
  /** Sequential permanent snapshot number (Snapshot 1 is always Default; generated stay snapshots start at 2) */
  snapshotNumber?: number;
  stayId: string;
  stayName: string;
  stayArea?: string;
  stayPrice?: string;
  stayTierLabel?: string;
  /** Only the rebuilt === PLAN: ... === sections spliced cleanly over the standard itinerary */
  planSectionsText: string;
  insight?: StayAnchorInsight;
  escalationRecordId: string;
  updatedAt: string;
}

export interface EscalationRecord {
  id: string;
  provider: OutboundProviderId | 'fable' | 'public-llama';
  model?: string;
  adapter?: string;
  literalPrompt: string;
  responseText: string;
  groundingLinks: GroundingLink[];
  consolidatedSummary?: string;
  appliedLayout?: AppliedEscalationView;
  consolidationDurationSeconds?: number;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  tokensEstimated?: boolean;
  /** Optional second-level private judgment generated strictly on demand when requested by the user */
  privateJudgment?: string;
  privateJudgmentQuestion?: string;
  privateJudgmentAt?: string;
  privateJudgmentDurationSeconds?: number;
  /** Distinguishes main plans, minimizable Quick Answers, full plan redraws, stay-anchored itinerary audit logs, and Explore refreshes */
  recordKind?: 'main' | 'qa' | 'redraw' | 'stay_anchor' | 'explore_refresh';
  /** Short user question or stay-anchor label displayed on audit logs / minimizable headers */
  questionNote?: string;
  /** Active preferred stay selected on a trip card (undefined = original standard itinerary) */
  preferredStayId?: string;
  /** Per-stay cached itinerary rebuilds so switching hotels or reverting to standard is instant */
  stayAnchoredPlans?: Record<string, StayAnchoredPlanCache>;
  /** Currently selected permanent Tab 2 snapshot ID (undefined = Snapshot 1 · Default) */
  activeSnapshotId?: string;
  /** Append-only permanent list of all generated Stay & Itinerary snapshots (never deleted) */
  itinerarySnapshots?: StayAnchoredPlanCache[];
  createdAt: string;
}

export interface PrivateCoachNote {
  id: string;
  category: string;
  statement: string;
  createdAt: string;
  updatedAt: string;
}

export interface PreparedEscalationDraft {
  cacheKey: string;
  whyEscalate: string;
  sanitizedPrompt: string;
  redactedFields: string[];
  includeLiveLocations: boolean;
  notice?: string | null;
  durationSeconds?: number;
}

export interface ThreadSummaryItem {
  topic: string;
  discussed: string;
  agreedOutcome: string;
}

export interface ThreadSummaryRecord {
  overallAgreement: string;
  items: ThreadSummaryItem[];
  generatedBy: 'local-llm' | 'structured';
  updatedAt: string;
}

export interface ChallengeItem {
  id: string;
  title: string;
  initialContext: string;
  kind: ChallengeKind;
  stage: ChallengeStage;
  isLive?: boolean;
  isTestThread?: boolean;
  templateId?: LifeProjectTemplateId;
  templateLabel?: string;
  bubbles: ReasoningBubble[];
  escalationHistory: EscalationRecord[];
  proposedPaths: SolutionPathOption[];
  selectedPathId?: string;
  tasks: ActionTask[];
  threadSummary?: ThreadSummaryRecord;
  createdAt: string;
  updatedAt: string;
}

export interface LocalLlmConfig {
  providerType: 'ollama' | 'openai-compatible';
  baseUrl: string;
  model: string;
}

export interface FableConfig {
  endpointUrl: string;
  model: string;
}

export interface OutboundProviderEndpointConfig {
  enabled: boolean;
  endpointUrl: string;
  model: string;
  useSearchGrounding?: boolean;
}

export interface OutboundProvidersConfig {
  activeProvider: OutboundProviderId;
  gemini: OutboundProviderEndpointConfig;
  claude: OutboundProviderEndpointConfig;
}

export interface AdapterTestResult {
  ok: boolean;
  provider: OutboundProviderId;
  adapter: string;
  model: string;
  targetRoute?: string;
  latencyMs: number;
  message: string;
  sampleOutput?: string;
  testedAt?: string;
}

export interface EncryptedVaultPayload {
  version: 1;
  username: string;
  profileCompleted: boolean;
  /** Optional small round icon preset id or compact resized data URL shown on the left side of the app */
  avatarPreset?: string;
  avatarDataUrl?: string;
  /** Copy 1: Authoritative Explicit Profile (updated strictly by onboarding and manual updates only) */
  profile: ProfileDraftState;
  /** Manually curated Private Coach memory notes (only added when the user explicitly approves or writes them) */
  privateCoachNotes?: PrivateCoachNote[];
  /** Legacy optional fields kept solely for backwards-compatible vault decryption */
  inferredProfile?: InferredProfileState;
  inferredWeeklyVersions?: InferredWeeklyVersion[];
  challenges: ChallengeItem[];
  localLlmConfig: LocalLlmConfig;
  fableConfig?: FableConfig;
  outboundProviders?: OutboundProvidersConfig;
  googleSyncConfig?: {
    enabled: boolean;
    taskListId?: string;
    taskListTitle?: string;
    lastSyncedAt?: string;
    connectedEmail?: string;
    customOAuthClientId?: string;
  };
  /** User-selected active filesystem prompt versions per section (e.g. { shopping: 'v2' }) */
  activePromptVersions?: Record<string, string>;
  /** Portable unlocked ZIP export/import folder preference and last dump summary */
  threadBackupConfig?: {
    folderPath?: string;
    lastExportPath?: string;
    lastExportFileName?: string;
    lastExportedAt?: string;
    lastExportThreadCount?: number;
  };
  updatedAt: string;
}
