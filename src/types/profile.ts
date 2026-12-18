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

export interface ProfileDraftState {
  answers: Record<string, AnswerValue>;
  skippedIds: string[];
  customFacts: CustomProfileFact[];
  updatedAt: string;
}
