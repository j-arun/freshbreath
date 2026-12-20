import { appendQuickReadFormat } from './quickReadFormat';

export type CommuteDayOption = 'today' | 'tomorrow' | 'custom';

export type CommutePriority = 'critical' | 'routine' | 'leisure';

export type CommuteModeId = 'cab' | 'metro' | 'bus' | 'auto' | 'mixed';

export type CommuteSafeguardId =
  | 'backup'
  | 'minimal_walk'
  | 'luggage'
  | 'return_leg'
  | 'fixed_fare';

export type CommutePromptTemplateId = 'all_tiers' | 'reliability' | 'budget_transit';

export interface CommuteBuilderState {
  origin: string;
  destination: string;
  dayOption: CommuteDayOption;
  customDate: string;
  reachByTime: string;
  departAfterTime: string;
  priority: CommutePriority;
  preferredModes: CommuteModeId[];
  safeguards: CommuteSafeguardId[];
  extraNote: string;
  promptTemplateId: CommutePromptTemplateId;
}

export interface CommutePromptTemplate {
  id: CommutePromptTemplateId;
  label: string;
  shortHint: string;
  buildPrompt: (narrative: string, state: CommuteBuilderState) => string;
}

export const COMMUTE_PRIORITY_OPTIONS: Array<{
  id: CommutePriority;
  label: string;
  subtitle: string;
  narrativePhrase: string;
  titleTag?: string;
}> = [
  {
    id: 'critical',
    label: 'High Criticality',
    subtitle: 'Strict deadline — arrive on time regardless of cost',
    narrativePhrase:
      'This is a high-criticality trip where arriving strictly on time matters more than cost.',
    titleTag: 'Critical',
  },
  {
    id: 'routine',
    label: 'Routine',
    subtitle: 'Balanced travel time, comfort, and fair cost',
    narrativePhrase:
      'This is a routine trip where I want a practical balance of travel time, comfort, and cost.',
  },
  {
    id: 'leisure',
    label: 'Flexible',
    subtitle: 'Relaxed pace and most affordable options',
    narrativePhrase:
      'This is a flexible trip where affordability and ease matter more than speed.',
    titleTag: 'Flexible',
  },
];

export const COMMUTE_MODE_OPTIONS: Array<{ id: CommuteModeId; label: string }> = [
  { id: 'cab', label: 'Direct Cab / Express' },
  { id: 'metro', label: 'Metro / Rail' },
  { id: 'bus', label: 'City / Express Bus' },
  { id: 'auto', label: 'Auto / Bike-Taxi' },
  { id: 'mixed', label: 'Mixed-Mode' },
];

export const COMMUTE_SAFEGUARD_OPTIONS: Array<{
  id: CommuteSafeguardId;
  label: string;
  narrativePhrase: string;
}> = [
  {
    id: 'backup',
    label: 'Backup route',
    narrativePhrase: 'include a reliable backup route',
  },
  {
    id: 'minimal_walk',
    label: 'Minimal walking',
    narrativePhrase: 'keep walking between stops minimal',
  },
  {
    id: 'luggage',
    label: 'Carrying luggage',
    narrativePhrase: 'account for carrying luggage comfortably',
  },
  {
    id: 'return_leg',
    label: 'Return leg later',
    narrativePhrase: 'flag return-commute reliability later in the day',
  },
  {
    id: 'fixed_fare',
    label: 'Avoid surge pricing',
    narrativePhrase: 'prefer predictable fares over heavy surge pricing',
  },
];

export const COMMUTE_PROMPT_TEMPLATES: CommutePromptTemplate[] = [
  {
    id: 'all_tiers',
    label: 'All 3 Tiers',
    shortHint: 'Fastest · Smart mixed-mode · Most affordable',
    buildPrompt: (narrative) =>
      `${narrative}\n\nCompare ALL viable single-mode and mixed-mode options across three tiers:\n1. Fastest / Highest-Reliability (direct cab or express, even if costlier)\n2. Smart Mixed-Mode Combinations (balancing speed, comfort, and moderate fare)\n3. Most Affordable / Budget Transit (city bus, rail, or shared shuttle)\n\nFor each option, provide exact cut-off departure times, door-to-door duration, typical fare range, operating hours, boarding points, official public route/booking URLs, helpline numbers where listed, how to board/book each leg, and a fallback route.`,
  },
  {
    id: 'reliability',
    label: 'Cut-Off & Reliability',
    shortHint: 'Safest departure slots, buffers & Plan B',
    buildPrompt: (narrative) =>
      `${narrative}\n\nPrioritize arriving strictly before the target time with realistic safety buffers. Work backward from the reach-by time to give:\n1. Safest latest departure cut-off times by mode\n2. Peak traffic, weather, or surge risk windows to watch out for\n3. Primary recommended route plus one low-risk Plan B fallback if delays happen\n4. Official live tracking/booking URLs, station/stop details, and boarding tips.`,
  },
  {
    id: 'budget_transit',
    label: 'Transit & Budget',
    shortHint: 'Public rail/bus connections, fares & stops',
    buildPrompt: (narrative) =>
      `${narrative}\n\nFocus primarily on cost-effective public transit and smart last-mile connectors (rail, metro, bus, feeder auto/shuttle) while still arriving on time. Include:\n1. Step-by-step boarding stops, interchange points, and transfer times\n2. Estimated total fare per route and ticket/pass tips\n3. Operating hours, frequency, and official transit URLs\n4. One faster paid upgrade option if running behind schedule.`,
  },
];

export const DEFAULT_COMMUTE_STATE: CommuteBuilderState = {
  origin: '',
  destination: '',
  dayOption: 'tomorrow',
  customDate: '',
  reachByTime: '09:00',
  departAfterTime: '07:30',
  priority: 'routine',
  preferredModes: [],
  safeguards: ['backup'],
  extraNote: '',
  promptTemplateId: 'all_tiers',
};

export function formatTime12Hour(time24: string): string {
  const match = time24.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return time24.trim();
  const hours = Number(match[1]);
  const minutes = match[2];
  if (Number.isNaN(hours) || hours < 0 || hours > 23) return time24.trim();
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const displayHour = hours % 12 === 0 ? 12 : hours % 12;
  return `${displayHour}:${minutes} ${suffix}`;
}

function formatDayLabel(dayOption: CommuteDayOption, customDate: string): string {
  if (dayOption === 'today') return 'today';
  if (dayOption === 'tomorrow') return 'tomorrow';
  if (customDate.trim()) {
    const parsed = new Date(`${customDate}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      return `on ${parsed.toLocaleDateString(undefined, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })}`;
    }
    return `on ${customDate.trim()}`;
  }
  return 'on my target day';
}

export function buildCommuteTitle(state: CommuteBuilderState): string {
  const origin = state.origin.trim();
  const destination = state.destination.trim();
  const priorityOpt = COMMUTE_PRIORITY_OPTIONS.find((p) => p.id === state.priority);
  const tag = priorityOpt?.titleTag ? ` (${priorityOpt.titleTag})` : '';

  if (origin && destination) {
    return `Commute${tag}: ${origin} → ${destination}`;
  }
  if (origin) return `Commute${tag} from ${origin}`;
  if (destination) return `Commute${tag} to ${destination}`;
  return 'Personal Commute Plan';
}

export function buildCommuteNarrative(state: CommuteBuilderState): string {
  const origin = state.origin.trim();
  const destination = state.destination.trim();
  const dayText = formatDayLabel(state.dayOption, state.customDate);
  const reachByText = state.reachByTime.trim() ? formatTime12Hour(state.reachByTime) : '';
  const departText = state.departAfterTime.trim() ? formatTime12Hour(state.departAfterTime) : '';

  const routePart =
    origin && destination
      ? `from ${origin} to ${destination}`
      : origin
        ? `starting from ${origin}`
        : destination
          ? `heading to ${destination}`
          : 'between my origin and destination';

  const timingParts: string[] = [];
  if (reachByText) timingParts.push(`and arrive by ${reachByText}`);
  if (departText) timingParts.push(`departing around or after ${departText}`);

  const sentenceOne = `I need to travel ${routePart} ${dayText}${
    timingParts.length > 0 ? ` ${timingParts.join(', ')}` : ''
  }.`;

  const priorityOpt = COMMUTE_PRIORITY_OPTIONS.find((p) => p.id === state.priority);
  const sentenceTwo = priorityOpt ? priorityOpt.narrativePhrase : '';

  const modeLabels = COMMUTE_MODE_OPTIONS.filter((m) =>
    state.preferredModes.includes(m.id),
  ).map((m) => m.label);
  const modeSentence =
    modeLabels.length > 0
      ? `I am open to prioritizing: ${modeLabels.join(', ')}.`
      : 'Show me all practical transport modes without limiting to a single option.';

  const safeguardPhrases = COMMUTE_SAFEGUARD_OPTIONS.filter((s) =>
    state.safeguards.includes(s.id),
  ).map((s) => s.narrativePhrase);
  const safeguardSentence =
    safeguardPhrases.length > 0
      ? `Please ${safeguardPhrases.join(', ')}.`
      : '';

  const note = state.extraNote.trim();
  const noteSentence = note
    ? `Additional context: ${note.endsWith('.') ? note : `${note}.`}`
    : '';

  return [sentenceOne, sentenceTwo, modeSentence, safeguardSentence, noteSentence]
    .filter(Boolean)
    .join(' ');
}

export function buildCommutePrompt(
  narrative: string,
  state: CommuteBuilderState,
): string {
  const tmpl =
    COMMUTE_PROMPT_TEMPLATES.find((t) => t.id === state.promptTemplateId) ||
    COMMUTE_PROMPT_TEMPLATES[0];
  return appendQuickReadFormat(tmpl.buildPrompt(narrative.trim(), state));
}
