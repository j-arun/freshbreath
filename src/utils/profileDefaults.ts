import { ProfileDraftState } from '../types/profile';

export function EMPTY_PROFILE_DRAFT(): ProfileDraftState {
  return {
    answers: {},
    skippedIds: [],
    customFacts: [],
    updatedAt: new Date().toISOString(),
  };
}
