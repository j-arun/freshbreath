export type ProfileSectionId =
  | 'identity'
  | 'finances'
  | 'mobility'
  | 'family'
  | 'ties';

export type QuestionInputType =
  | 'text'
  | 'number'
  | 'select'
  | 'multi-select'
  | 'textarea'
  | 'group-select';

export type PrivacyPolicy =
  | 'private_only'
  | 'generalize_on_escalate'
  | 'abstract_safe';

export interface SubSelectField {
  id: string;
  label: string;
  options: string[];
}

export interface ProfileQuestion {
  id: string;
  number: number;
  section: ProfileSectionId;
  prompt: string;
  helperText: string;
  inputType: QuestionInputType;
  placeholder?: string;
  options?: string[];
  subFields?: SubSelectField[];
  allowCustomChip?: boolean;
  customChipPlaceholder?: string;
  privacyPolicy: PrivacyPolicy;
  privacyNote: string;
  llmUsageHint: string;
}

export interface ProfileSectionMeta {
  id: ProfileSectionId;
  indexLabel: string;
  title: string;
  subtitle: string;
}

export type AnswerValue = string | string[] | Record<string, string>;

export interface CustomProfileFact {
  id: string;
  section?: string;
  label: string;
  value: string;
  privacyPolicy: PrivacyPolicy;
}

export type AvatarPresetId = 'breeze' | 'crest' | 'grove' | 'compass';

export interface ProfileDraftState {
  avatarId?: AvatarPresetId;
  answers: Record<string, AnswerValue>;
  skippedIds: string[];
  customFacts: CustomProfileFact[];
  updatedAt: string;
}

export type AppOperatingMode = 'normal' | 'sensitive';

export interface InferredFact {
  id: string;
  section: string;
  label: string;
  value: string;
  confidence: 'high' | 'medium';
  sourceSummary: string;
  inferredAt: string;
  weekKey: string;
}

export interface InferredProfileState {
  facts: InferredFact[];
  updatedAt: string;
}

export interface InferredWeeklyVersion {
  weekKey: string;
  weekLabel: string;
  weekStartIso: string;
  weekEndIso: string;
  snapshotFacts: InferredFact[];
  itemsLearnedCount: number;
  updatedAt: string;
}

export interface PendingInferencePrompt {
  id: string;
  source: 'thread_goal' | 'bubble_answer' | 'path_selection' | 'manual_profile_update';
  threadId?: string;
  threadTitle?: string;
  promptText: string;
  createdAt: string;
}

export interface PortableProfileBackup {
  format: 'fresh-breath-profile-backup-v1';
  exportedAt: string;
  sourceUsername?: string;
  originalProfile: ProfileDraftState;
  inferredProfile?: InferredProfileState;
  inferredWeeklyVersions?: InferredWeeklyVersion[];
}
