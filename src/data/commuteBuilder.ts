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

const COMMUTE_URL_SAFETY_RULE = `URL SAFETY (STRICT):
- ONLY include verified, official, trusted HTTPS URLs (.gov/.nic.in, official metro/bus/rail/transit sites like bmrc.co.in, hmrl.co.in, delhimetrorail.com, irctc.co.in, ksrtc.in, tgsrtc.telangana.gov.in, redbus.in, uber.com, olacabs.com, rapido.bike, nammayatri.in, maps.google.com, imd.gov.in, or reputable major news outlets).
- NEVER include shortened links (bit.ly, tinyurl, etc.), non-HTTPS http:// links, affiliate/redirect URLs, personal blogs, or fabricated URLs. If unsure, omit LINK completely.`;

const COMMUTE_STRUCTURED_FORMAT = `OUTPUT FORMAT — STRUCTURED COMMUTE BLUEPRINT (STRICT, COPY-SAFE):
Do NOT write long paragraphs. Format every section using these exact plain-text markers so Fresh Breath renders moving timeline cards, mode tabs (no flights), surge guidance, and the floating Alerts & Precautions pane identically in Test Mode and Dev Mode:

=== ALERTS ===
(Real-time checks for this commute date & time window. Prioritize TRAFFIC JAMS as the main risk, plus processions, local functions/events, road closures, diversions, rain/waterlogging, and surge windows. Tell me clearly what area/road to avoid and which alternate direction to take.)
ALERT: <Category: Traffic Jam | Procession / Event | Road Closure | Diversion | Rain / Weather | Surge Risk> | <Time window e.g. 7:30–9:00 AM> | <Short crisp title> | <What to avoid, alternate direction, and local precaution> | <Official HTTPS URL or blank>

=== MODES ===
(Include 2 to 4 viable local commute options from the user's preferences — Cab, Bus, Metro, Train, Auto, or Mixed. NEVER include Flight. Provide rating, approx cost, pre-booking steps, how-to guidance, public contact numbers if verified, and concrete ways to avoid surge pricing. For MODE: Bus, ALWAYS include 2 to 3 BUS_ROUTE: lines with exact bus numbers, start→via→end corridor, boarding/drop stops, 2–3 rough bus timings, and estimated/inferred peak-hour crowd caution — clearly noting it is an estimate, NOT live sensor data.)
MODE: <Cab | Bus | Metro | Train | Auto | Mixed>
TITLE: <Short headline e.g. Direct Cab (Ola / Uber / Namma Yatri) or City Bus (570 / 500-D)>
RATING: <Score & strength e.g. 4.4/5 · Most Reliable | 4.6/5 · Beats Traffic | 4.1/5 · Best Budget>
TOP_PICK: <Yes — brief reason | No>
COST: <Approx fare range incl. normal vs peak/surge estimate>
DURATION: <Door-to-door time & approx distance>
PREBOOK: <Yes — book X min ahead, or No — walk in; plus exact how-to pre-book>
HOW_TO: <Step-by-step what to do, app/counter/gate to use, and how to board or catch it>
SURGE: <Expected surge window & pricing risk + concrete ways to avoid surge pricing (e.g. fixed-fare apps, depart 15 min earlier, metro-hop past bottleneck)>
BUS_ROUTE: <Bus No e.g. 570> | <Start Terminus → Via Stops → End Terminus> | <Boarding Stop> | <Drop Stop> | <2–3 rough timings / frequency e.g. ~7:10, 7:25, 7:40 AM (every 15 min)> | <Estimated Crowd: Low | Moderate | High — brief caution why at boarding stop (inferred estimate, not live data)>
CONTACT: <Public helpline/booking phone if verified; otherwise omit>
LINK: <Verified official HTTPS URL; omit if unsure>
(Repeat MODE: ... block for each viable mode — Cab, Bus, Metro/Train, Auto/Mixed. NO Flight.)

=== PLAN: Plan A — <Short Catchy Name> ===
(Top pick #1: Complete door-to-door timeline from departure to arrival using timed legs, e.g. 7:00–7:20 take Metro, 7:25–7:50 take cab/bus. Target 3 to 6 LEG entries. For Bus legs, mention bus number, start→end route, and estimated crowd caution.)
LEG: <Time window e.g. 7:00–7:20 AM> | <Mode e.g. Metro | Bus | Cab | Auto | Train | Walk> | <From → To (incl. approx distance)> | <Approx cost> | <Weather & Traffic e.g. Heavy Traffic · 26°C / Light Rain · Slow> | <Step-by-step action, stop/gate, or app (for Bus include bus no. & start→via→end)> | <Avoid / Watch-out (for Bus include est. crowd caution at boarding stop)> | <Official HTTPS URL or blank>

=== PLAN: Plan B — <Short Catchy Name> ===
(Top pick #2: Alternative mode mix or bypass route avoiding jams/processions. Target 3 to 6 LEG entries.)
LEG: <Time window> | <Mode> | <From → To (incl. approx distance)> | <Approx cost> | <Weather & Traffic> | <Step-by-step action> | <Avoid / Watch-out> | <Official HTTPS URL or blank>

=== PLAN: Plan C — <Short Catchy Name> ===
(Optional #3: Most affordable or backup plan if delays/rain/surge spike. Target 3 to 6 LEG entries.)
LEG: <Time window> | <Mode> | <From → To (incl. approx distance)> | <Approx cost> | <Weather & Traffic> | <Step-by-step action> | <Avoid / Watch-out> | <Official HTTPS URL or blank>

=== CONTACTS & LINKS ===
LINK: <Label> | <Verified official HTTPS URL>
PHONE: <Label e.g. Metro Helpline / City Traffic Helpline> | <Public phone number>

${COMMUTE_URL_SAFETY_RULE}`;

export const COMMUTE_PROMPT_TEMPLATES: CommutePromptTemplate[] = [
  {
    id: 'all_tiers',
    label: 'All 3 Tiers',
    shortHint: 'Fastest · Smart mixed-mode · Most affordable',
    buildPrompt: (narrative) =>
      `${narrative}\n\nCompare ALL viable local commute options across three plans (Fastest / Highest-Reliability, Smart Mixed-Mode, and Most Affordable / Budget Transit — NO flights). Include real-time traffic jams, processions/functions, diversions, rain risk, per-mode ratings, pre-booking steps, verified helpline numbers/links, and surge-avoidance tips.\n\n${COMMUTE_STRUCTURED_FORMAT}`,
  },
  {
    id: 'reliability',
    label: 'Cut-Off & Reliability',
    shortHint: 'Safest departure slots, buffers & Plan B',
    buildPrompt: (narrative) =>
      `${narrative}\n\nPrioritize arriving strictly before the target time with realistic safety buffers. Work backward from the reach-by time to highlight safest departure cut-offs, peak traffic jams, processions/diversions, rain/waterlogging risks, surge windows (and how to avoid them), plus reliable Plan A, Plan B, and Plan C backup timelines (NO flights).\n\n${COMMUTE_STRUCTURED_FORMAT}`,
  },
  {
    id: 'budget_transit',
    label: 'Transit & Budget',
    shortHint: 'Public rail/bus connections, fares & stops',
    buildPrompt: (narrative) =>
      `${narrative}\n\nFocus primarily on cost-effective public transit and smart last-mile connectors (metro, train, city bus, feeder auto/bike-taxi — NO flights) while still arriving on time. Detail boarding stops, interchange points, ticket/pass pre-booking steps, verified transit links/helplines, traffic/weather watch-outs, and one faster low-surge paid backup plan.\n\n${COMMUTE_STRUCTURED_FORMAT}`,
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
