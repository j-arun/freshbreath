import { LifeProjectTemplateId } from '../types/planner';

export type BuilderFieldKind =
  | 'text'
  | 'textarea'
  | 'date'
  | 'time'
  | 'number'
  | 'segmented'
  | 'cards'
  | 'chips'
  | 'toggles';

export interface BuilderOption {
  id: string;
  label: string;
  subtitle?: string;
}

export interface BuilderFieldDef {
  key: string;
  label: string;
  kind: BuilderFieldKind;
  placeholder?: string;
  hint?: string;
  required?: boolean;
  fullWidth?: boolean;
  min?: number;
  max?: number;
  options?: BuilderOption[];
  defaultValue: string | string[] | number;
}

export interface BuilderPromptTemplate {
  id: string;
  label: string;
  shortHint: string;
  buildPrompt: (narrative: string) => string;
}

export type BuilderValues = Record<string, string | string[] | number>;

export interface LifeProjectBuilderSpec {
  id: Exclude<LifeProjectTemplateId, 'commute'>;
  heading: string;
  privacyNote?: string;
  missingRequiredMessage: string;
  fields: BuilderFieldDef[];
  templates: BuilderPromptTemplate[];
  buildTitle: (values: BuilderValues) => string;
  buildNarrative: (values: BuilderValues) => string;
  isReady: (values: BuilderValues) => boolean;
}

function getStr(values: BuilderValues, key: string): string {
  const val = values[key];
  return typeof val === 'string' ? val.trim() : '';
}

function getArr(values: BuilderValues, key: string): string[] {
  const val = values[key];
  return Array.isArray(val) ? val : [];
}

function getNum(values: BuilderValues, key: string, fallback = 1): number {
  const val = values[key];
  return typeof val === 'number' && !Number.isNaN(val) ? val : fallback;
}

function labelFor(fieldDefs: BuilderFieldDef[], key: string, id: string): string {
  const field = fieldDefs.find((f) => f.key === key);
  const opt = field?.options?.find((o) => o.id === id);
  return opt?.label ?? id;
}

function labelsFor(fieldDefs: BuilderFieldDef[], key: string, ids: string[]): string[] {
  return ids.map((id) => labelFor(fieldDefs, key, id));
}

function formatReadableDate(raw: string): string {
  if (!raw) return '';
  const parsed = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatReadableTime(raw: string): string {
  const match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return raw;
  const h = Number(match[1]);
  const m = match[2];
  if (Number.isNaN(h) || h < 0 || h > 23) return raw;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${suffix}`;
}

export function getInitialBuilderValues(spec: LifeProjectBuilderSpec): BuilderValues {
  const init: BuilderValues = {};
  for (const field of spec.fields) {
    init[field.key] = Array.isArray(field.defaultValue)
      ? [...field.defaultValue]
      : field.defaultValue;
  }
  return init;
}

// ---------------------------------------------------------------------------
// 2. BUYER'S CHOICE (shopping)
// ---------------------------------------------------------------------------
const SHOPPING_FIELDS: BuilderFieldDef[] = [
  {
    key: 'items',
    label: 'Item you want to buy',
    kind: 'text',
    required: true,
    fullWidth: true,
    placeholder: 'e.g., wireless ergonomic mouse, blue-light spectacles, desert room cooler',
    defaultValue: '',
  },
  {
    key: 'area',
    label: 'City / Area',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Indiranagar, Bengaluru',
    hint: 'Used for 5–15 min delivery apps and nearby walk-in stores',
    defaultValue: '',
  },
  {
    key: 'budget',
    label: 'Target Budget',
    kind: 'text',
    required: true,
    placeholder: 'e.g., ₹2,000 or ₹1,500 – ₹2,500',
    hint: 'Exact budget so we judge quality vs. stretching',
    defaultValue: '',
  },
  {
    key: 'stretchLimit',
    label: 'Stretch Limit (optional)',
    kind: 'text',
    placeholder: 'e.g., Up to ₹3,200 if much better quality',
    defaultValue: '',
  },
  {
    key: 'urgency',
    label: 'How soon do you need it?',
    kind: 'segmented',
    options: [
      { id: 'express', label: '10–30 min' },
      { id: 'soon', label: 'Today / Tomorrow' },
      { id: 'relaxed', label: 'No rush' },
    ],
    defaultValue: 'soon',
  },
  {
    key: 'channel',
    label: 'Where to Compare',
    kind: 'segmented',
    options: [
      { id: 'both', label: 'Online & Store' },
      { id: 'local', label: 'Offline Focus' },
      { id: 'online', label: 'Online Focus' },
    ],
    defaultValue: 'both',
  },
  {
    key: 'priorities',
    label: 'What Matters Most',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'authentic', label: 'Avoid fakes / duplicates' },
      { id: 'durability', label: 'Durability' },
      { id: 'offers', label: 'Best discount / offer' },
      { id: 'quick_delivery', label: '5–15 min express' },
      { id: 'warranty', label: 'Easy warranty / returns' },
      { id: 'try_in_person', label: 'Try & check in person' },
    ],
    defaultValue: ['authentic', 'durability', 'offers'],
  },
  {
    key: 'note',
    label: 'Specs / brand / quick preference (optional)',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Silent clicks, USB-C rechargeable, medium size, matte black',
    defaultValue: '',
  },
];

// ---------------------------------------------------------------------------
// 3. TRIPS (trips)
// ---------------------------------------------------------------------------
const TRIPS_FIELDS: BuilderFieldDef[] = [
  {
    key: 'origin',
    label: 'From (Origin City)',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Hyderabad',
    defaultValue: '',
  },
  {
    key: 'destination',
    label: 'To (Destination)',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Coorg / Mysuru',
    defaultValue: '',
  },
  {
    key: 'startDate',
    label: 'Start Date',
    kind: 'date',
    defaultValue: '',
  },
  {
    key: 'days',
    label: 'Duration (Days)',
    kind: 'number',
    min: 1,
    max: 30,
    defaultValue: 3,
  },
  {
    key: 'groupCount',
    label: 'Travelers',
    kind: 'number',
    min: 1,
    max: 20,
    defaultValue: 2,
  },
  {
    key: 'pace',
    label: 'Trip Pace',
    kind: 'cards',
    fullWidth: true,
    options: [
      { id: 'relaxed', label: 'Relaxed', subtitle: 'Fewer stops, generous buffers & easy pace' },
      { id: 'balanced', label: 'Balanced', subtitle: 'Smooth mix of highlights & rest windows' },
      { id: 'packed', label: 'Full Coverage', subtitle: 'Cover maximum key spots efficiently' },
    ],
    defaultValue: 'relaxed',
  },
  {
    key: 'budgetTier',
    label: 'Spend Tier',
    kind: 'segmented',
    options: [
      { id: 'budget', label: 'Budget' },
      { id: 'moderate', label: 'Balanced' },
      { id: 'comfort', label: 'Comfort / Premium' },
    ],
    defaultValue: 'moderate',
  },
  {
    key: 'maxNightlyBudget',
    label: 'Stay Budget / Night (optional)',
    kind: 'text',
    placeholder: 'e.g., ₹3,500–₹6,000 / night',
    defaultValue: '',
  },
  {
    key: 'transitModes',
    label: 'Connectivity Options to Explore',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'car', label: 'Car / Cab' },
      { id: 'bus', label: 'Bus' },
      { id: 'train', label: 'Train' },
      { id: 'flight', label: 'Flight' },
    ],
    defaultValue: ['car', 'bus', 'train', 'flight'],
  },
  {
    key: 'stayTypes',
    label: 'Stay Types to Price',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'budget_stay', label: 'Budget stays / hostels' },
      { id: 'apartments', label: 'Serviced apartments / homestays' },
      { id: 'hotels', label: 'Mid-range hotels' },
      { id: 'resorts', label: 'Resorts' },
    ],
    defaultValue: ['budget_stay', 'apartments', 'hotels', 'resorts'],
  },
  {
    key: 'priorities',
    label: 'Focus Areas',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'live_alerts', label: 'New restrictions & e-passes' },
      { id: 'transit', label: 'Transit fares (cab/bus/train)' },
      { id: 'stays', label: 'Stay ranges & market reality' },
      { id: 'weather', label: 'Weather & crowd odds' },
      { id: 'food', label: 'Food & dining watch-outs' },
      { id: 'backup', label: 'Rain / delay backup' },
    ],
    defaultValue: ['live_alerts', 'transit', 'stays', 'weather', 'food'],
  },
  {
    key: 'note',
    label: 'Any quick preference?',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Avoid overnight bus, prefer scenic stops, direct train if possible',
    defaultValue: '',
  },
];

// ---------------------------------------------------------------------------
// 4. PARTY (party)
// ---------------------------------------------------------------------------
const PARTY_FIELDS: BuilderFieldDef[] = [
  {
    key: 'area',
    label: 'Area / Venue Type',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Indiranagar rooftop lounge / indoor hall',
    defaultValue: '',
  },
  {
    key: 'role',
    label: 'Your Role',
    kind: 'segmented',
    options: [
      { id: 'guest', label: 'Attending' },
      { id: 'host', label: 'Hosting' },
    ],
    defaultValue: 'guest',
  },
  {
    key: 'setting',
    label: 'Event Setting',
    kind: 'cards',
    fullWidth: true,
    options: [
      { id: 'casual', label: 'Casual Gathering', subtitle: 'Easy, relaxed & approachable vibe' },
      { id: 'dinner', label: 'Evening Dinner', subtitle: 'Neat smart-casual setting & pacing' },
      { id: 'formal', label: 'Formal Event', subtitle: 'Polished attire & structured flow' },
    ],
    defaultValue: 'casual',
  },
  {
    key: 'date',
    label: 'Date',
    kind: 'date',
    defaultValue: '',
  },
  {
    key: 'timeWindow',
    label: 'Time Slot',
    kind: 'segmented',
    options: [
      { id: 'afternoon', label: 'Afternoon' },
      { id: 'evening', label: 'Evening' },
      { id: 'night', label: 'Late Night' },
    ],
    defaultValue: 'evening',
  },
  {
    key: 'pillars',
    label: 'What to Plan',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'commute', label: 'Arrival & return commute' },
      { id: 'outfit', label: 'What to wear' },
      { id: 'menu', label: 'Food & drink picks' },
      { id: 'flow', label: 'Easy social flow' },
    ],
    defaultValue: ['commute', 'outfit', 'menu', 'flow'],
  },
  {
    key: 'note',
    label: 'Any quick preference?',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Prefer non-alcoholic drinks, comfortable shoes, light clothing',
    defaultValue: '',
  },
];

// ---------------------------------------------------------------------------
// 5. OUTING & MALL (outing)
// ---------------------------------------------------------------------------
const OUTING_FIELDS: BuilderFieldDef[] = [
  {
    key: 'area',
    label: 'City / Mall / Area',
    kind: 'text',
    required: true,
    fullWidth: true,
    placeholder: 'e.g., Phoenix Mall area / central city district',
    defaultValue: '',
  },
  {
    key: 'day',
    label: 'Day / Date',
    kind: 'date',
    defaultValue: '',
  },
  {
    key: 'startTime',
    label: 'Start Time',
    kind: 'time',
    defaultValue: '11:00',
  },
  {
    key: 'endTime',
    label: 'End Time',
    kind: 'time',
    defaultValue: '19:00',
  },
  {
    key: 'stops',
    label: 'Stops to Combine',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'cinema', label: 'Cinema' },
      { id: 'mall', label: 'Mall browsing' },
      { id: 'dining', label: 'Dining break' },
      { id: 'park', label: 'Park walk' },
      { id: 'amusement', label: 'Arcade / Amusements' },
    ],
    defaultValue: ['cinema', 'mall', 'dining', 'park'],
  },
  {
    key: 'pace',
    label: 'Pace & Budget',
    kind: 'segmented',
    options: [
      { id: 'light', label: 'Light & Budget' },
      { id: 'balanced', label: 'Balanced' },
      { id: 'premium', label: 'Unhurried Comfort' },
    ],
    defaultValue: 'balanced',
  },
  {
    key: 'extras',
    label: 'Routing Preferences',
    kind: 'toggles',
    fullWidth: true,
    options: [
      { id: 'avoid_crowds', label: 'Beat peak crowds' },
      { id: 'min_walking', label: 'Minimize walking' },
      { id: 'parking_info', label: 'Parking & entry gate tips' },
      { id: 'rest_breaks', label: 'Built-in rest breaks' },
    ],
    defaultValue: ['avoid_crowds', 'parking_info'],
  },
  {
    key: 'note',
    label: 'Any quick preference?',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Prefer indoor stops in afternoon heat, backup if showtime shifts',
    defaultValue: '',
  },
];

// ---------------------------------------------------------------------------
// 6. GIFTS (gifts)
// ---------------------------------------------------------------------------
const GIFTS_FIELDS: BuilderFieldDef[] = [
  {
    key: 'category',
    label: 'Recipient Profile (No Names)',
    kind: 'segmented',
    fullWidth: true,
    options: [
      { id: 'adult', label: 'Adult' },
      { id: 'senior', label: 'Senior' },
      { id: 'young', label: 'Young Adult' },
      { id: 'child', label: 'Child' },
      { id: 'general', label: 'General / Neutral' },
    ],
    defaultValue: 'adult',
  },
  {
    key: 'area',
    label: 'City / Area',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Koramangala / Central area',
    defaultValue: '',
  },
  {
    key: 'budget',
    label: 'Budget Ceiling',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Under 1,500 / Moderate',
    defaultValue: '',
  },
  {
    key: 'timeline',
    label: 'When Needed',
    kind: 'segmented',
    options: [
      { id: 'today', label: 'Pickup Today' },
      { id: 'week', label: 'This Week' },
      { id: 'delivery', label: 'Fast Delivery' },
    ],
    defaultValue: 'week',
  },
  {
    key: 'directions',
    label: 'Gift Directions',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'practical', label: 'Practical everyday' },
      { id: 'experiential', label: 'Experiential / voucher' },
      { id: 'keepsake', label: 'Memorable keepsake' },
      { id: 'wrapping', label: 'Gift wrapping needed' },
    ],
    defaultValue: ['practical', 'keepsake'],
  },
  {
    key: 'note',
    label: 'General style or theme (keep anonymous)',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Minimalist, reading, coffee/tea, desk accessories',
    defaultValue: '',
  },
];

// ---------------------------------------------------------------------------
// 7. MEDICINES (medicines)
// ---------------------------------------------------------------------------
const MEDICINES_FIELDS: BuilderFieldDef[] = [
  {
    key: 'area',
    label: 'City / Neighborhood',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Jayanagar 4th Block',
    defaultValue: '',
  },
  {
    key: 'items',
    label: 'General Item Type (Optional)',
    kind: 'text',
    placeholder: 'e.g., standard refill, OTC essentials',
    hint: 'Keep descriptions generic — avoid health history or personal identifiers.',
    defaultValue: '',
  },
  {
    key: 'urgency',
    label: 'Timeframe',
    kind: 'cards',
    fullWidth: true,
    options: [
      { id: 'urgent', label: 'Needed Today', subtitle: 'Focus on open-now & 24×7 trusted branches' },
      { id: 'routine', label: 'Routine Refill', subtitle: 'Compare stock, hours & convenient pickup' },
    ],
    defaultValue: 'routine',
  },
  {
    key: 'channel',
    label: 'Preferred Fulfillment',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'walkin', label: 'Walk-in counter' },
      { id: 'call_reserve', label: 'Call ahead to reserve' },
      { id: 'delivery', label: 'Authorized delivery' },
      { id: 'open_24x7', label: '24×7 branch' },
    ],
    defaultValue: ['call_reserve', 'open_24x7'],
  },
  {
    key: 'note',
    label: 'Generic logistics note',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Prefer branches with parking or WhatsApp confirmation',
    defaultValue: '',
  },
];

// ---------------------------------------------------------------------------
// 8. GROCERY (grocery)
// ---------------------------------------------------------------------------
const GROCERY_FIELDS: BuilderFieldDef[] = [
  {
    key: 'area',
    label: 'Neighborhood / City',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Whitefield / HSR Layout',
    defaultValue: '',
  },
  {
    key: 'budget',
    label: 'Budget Target',
    kind: 'text',
    placeholder: 'e.g., 2,500 / Moderate',
    defaultValue: '',
  },
  {
    key: 'span',
    label: 'Restock Span',
    kind: 'segmented',
    options: [
      { id: 'quick', label: 'Quick Top-Up' },
      { id: 'weekly', label: 'Weekly' },
      { id: 'monthly', label: 'Monthly' },
    ],
    defaultValue: 'weekly',
  },
  {
    key: 'categories',
    label: 'Sections Needed',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'produce', label: 'Fresh produce' },
      { id: 'staples', label: 'Pantry staples' },
      { id: 'dairy', label: 'Dairy / chilled' },
      { id: 'snacks', label: 'Light snacks' },
      { id: 'household', label: 'Household essentials' },
    ],
    defaultValue: ['produce', 'staples', 'snacks'],
  },
  {
    key: 'marketTypes',
    label: 'Store Formats',
    kind: 'toggles',
    fullWidth: true,
    options: [
      { id: 'supermarket', label: 'Supermarkets' },
      { id: 'fresh_market', label: 'Local fresh markets' },
      { id: 'wholesale', label: 'Wholesale / bulk' },
      { id: 'delivery', label: 'WhatsApp / app delivery' },
    ],
    defaultValue: ['supermarket', 'fresh_market'],
  },
  {
    key: 'note',
    label: 'Any quick preference?',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Morning fresh slot, seasonal value picks, bring carry bags',
    defaultValue: '',
  },
];

// ---------------------------------------------------------------------------
// 9. DIET & MEALS (diet)
// ---------------------------------------------------------------------------
const DIET_FIELDS: BuilderFieldDef[] = [
  {
    key: 'area',
    label: 'City / Neighborhood',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Malleswaram / Central area',
    defaultValue: '',
  },
  {
    key: 'setting',
    label: 'Setting',
    kind: 'segmented',
    options: [
      { id: 'regular', label: 'Regular Days' },
      { id: 'travel', label: 'While Traveling' },
      { id: 'light', label: 'Light & Simple' },
    ],
    defaultValue: 'regular',
  },
  {
    key: 'effort',
    label: 'Food Source',
    kind: 'cards',
    fullWidth: true,
    options: [
      { id: 'minimal', label: 'Minimal Prep', subtitle: 'Quick assembly + clean nearby outlets' },
      { id: 'moderate', label: 'Mixed Prep', subtitle: 'Simple home rotation + occasional dining' },
      { id: 'outside', label: 'Mostly Outside', subtitle: 'Trusted dining halls, hotels & tiffins' },
    ],
    defaultValue: 'minimal',
  },
  {
    key: 'windows',
    label: 'Meal Windows',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'breakfast', label: 'Breakfast' },
      { id: 'lunch', label: 'Lunch' },
      { id: 'dinner', label: 'Dinner' },
      { id: 'snacks', label: 'Light snacks' },
    ],
    defaultValue: ['breakfast', 'lunch', 'dinner'],
  },
  {
    key: 'style',
    label: 'General Food Style (Non-PII)',
    kind: 'toggles',
    fullWidth: true,
    options: [
      { id: 'veg', label: 'Vegetarian' },
      { id: 'nonveg', label: 'Non-vegetarian' },
      { id: 'low_spice', label: 'Low-spice' },
      { id: 'fresh', label: 'Fresh & hygienic' },
      { id: 'offers', label: 'Combo / thali value' },
    ],
    defaultValue: ['fresh', 'low_spice'],
  },
  {
    key: 'note',
    label: 'Any quick preference?',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Quiet meal window, takeaway friendly, simple swaps',
    defaultValue: '',
  },
];

// ---------------------------------------------------------------------------
// 10. CUSTOM PROJECT (custom)
// ---------------------------------------------------------------------------
const CUSTOM_FIELDS: BuilderFieldDef[] = [
  {
    key: 'title',
    label: 'Short Topic or Goal',
    kind: 'text',
    required: true,
    fullWidth: true,
    placeholder: 'e.g., Compare two options before deciding',
    defaultValue: '',
  },
  {
    key: 'focus',
    label: 'Type of Thinking',
    kind: 'cards',
    fullWidth: true,
    options: [
      { id: 'compare', label: 'Compare Options', subtitle: 'Weigh trade-offs across viable paths' },
      { id: 'plan', label: 'Step-by-Step Plan', subtitle: 'Turn an open idea into clear milestones' },
      { id: 'lookup', label: 'Live Reality Check', subtitle: 'Gather verified places, facts & hours' },
    ],
    defaultValue: 'compare',
  },
  {
    key: 'area',
    label: 'Location (optional)',
    kind: 'text',
    placeholder: 'e.g., City or region if relevant',
    defaultValue: '',
  },
  {
    key: 'horizon',
    label: 'Horizon',
    kind: 'segmented',
    options: [
      { id: 'immediate', label: 'Immediate' },
      { id: 'soon', label: 'This Week' },
      { id: 'open', label: 'Flexible' },
    ],
    defaultValue: 'open',
  },
  {
    key: 'idea',
    label: 'Describe the idea briefly (keep private details neutral)',
    kind: 'textarea',
    required: true,
    fullWidth: true,
    placeholder: 'Share what you want to decide, compare, or explore without revealing personal identifiers...',
    defaultValue: '',
  },
];

// ---------------------------------------------------------------------------
// REGISTRY OF ALL 9 BUILDER SPECS
// ---------------------------------------------------------------------------
export const LIFE_PROJECT_BUILDERS: Record<
  Exclude<LifeProjectTemplateId, 'commute'>,
  LifeProjectBuilderSpec
> = {
  shopping: {
    id: 'shopping',
    heading: 'Shape Your Search',
    privacyNote: 'Compare online (incl. 5–15 min apps) vs. walk-in stores with fake-risk checks.',
    missingRequiredMessage: 'Enter the item, city/area, and target budget to build your buying brief.',
    fields: SHOPPING_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'items') && getStr(v, 'area') && getStr(v, 'budget')),
    buildTitle: (v) => {
      const items = getStr(v, 'items');
      return items ? `Buyer's Choice: ${items.slice(0, 48)}` : "Buyer's Choice";
    },
    buildNarrative: (v) => {
      const items = getStr(v, 'items') || 'the requested item';
      const area = getStr(v, 'area') || 'my area';
      const budget = getStr(v, 'budget');
      const stretch = getStr(v, 'stretchLimit');
      const urgency = labelFor(SHOPPING_FIELDS, 'urgency', getStr(v, 'urgency'));
      const channel = labelFor(SHOPPING_FIELDS, 'channel', getStr(v, 'channel')).toLowerCase();
      const priorities = labelsFor(SHOPPING_FIELDS, 'priorities', getArr(v, 'priorities'));
      const note = getStr(v, 'note');
      return [
        `I want to buy ${items} in ${area} (comparing ${channel} options).`,
        budget ? `Target budget: ${budget}${stretch ? ` (willing to stretch ${stretch} only if quality/warranty clearly jumps)` : ''}.` : '',
        urgency ? `Delivery/urgency need: ${urgency}.` : '',
        priorities.length > 0 ? `Priorities: ${priorities.join(', ')}.` : '',
        note ? `Preferences: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'full_advisor',
        label: 'Online vs. Store (Top 5 Each)',
        shortHint: 'Weightage verdict · Up to 5 online & 5 store picks',
        buildPrompt: (n) =>
          `${n}\n\nAdvise whether this item is safer and smarter to buy ONLINE or at an OFFLINE walk-in store (give explicit percentage weightage + separate out-of-5 ratings + reasoning on fake/duplicate/forgery risk, warranty, try-on/fit, and variety). Check if my budget buys genuine quality — if not, say clearly how much more to stretch for a real upgrade. Provide up to 5 ONLINE picks (including 5–15 min quick-commerce apps like Blinkit, Zepto, Swiggy Instamart if available in this city) AND up to 5 OFFLINE walk-in store picks.\n\nOUTPUT FORMAT — STRUCTURED BUYER'S CHOICE BLUEPRINT (STRICT, COPY-SAFE):\nDo NOT write long paragraphs. Format every section using these exact plain-text markers so Fresh Breath renders the Online vs. Store dashboard identically in Test Mode and Dev Mode:\n\n=== VERDICT ===\nONLINE_WEIGHT: <e.g. 60%>\nOFFLINE_WEIGHT: <e.g. 40%>\nONLINE_RATING: <e.g. 4.2/5>\nOFFLINE_RATING: <e.g. 4.6/5>\nBEST_CHANNEL: <Online | Offline Store | Both — Depends on Need>\nWHY: <1-2 crisp sentences weighing fake/duplicate risk, try-on/feel, warranty, and variety>\nBUDGET_VERDICT: <Fits Budget | Stretch Recommended | Under Budget — brief honest judgment>\nSTRETCH_TIP: <If slightly above budget gives clearly better quality/warranty, state exact extra amount & what improves>\nSAVE_TIP: <Optional note if spending less still gives solid reliability>\n\n=== ALERTS ===\n(Flag counterfeit/duplicate hotspots, gray-market/no-warranty warnings, open-box/serial checks, and live offers expiring soon.)\nALERT: <Category: Fake / Duplicate Risk | Seal & Serial Check | Offer Expiring | Warranty Warning | Stock Watch> | <Window / Urgency> | <Short crisp title> | <Exact check or warning> | <Official HTTPS URL or blank>\n\n=== ONLINE ===\n(Include 3 to 5 viable Online picks — include 5–15 min quick-commerce apps like Blinkit/Zepto/Swiggy Instamart when available in the city, plus major marketplaces/brand sites. Always include SKU/item code, quantity, discount benefit, delivery ETA, and a verified HTTPS link.)\nSTORE: <Platform/Store name e.g. Blinkit | Zepto | Swiggy Instamart | Amazon.in | Flipkart | Croma | Brand Site>\nITEM: <Exact product & variant name>\nCODE: <Model number / SKU / item code if known>\nQTY: <Quantity or pack size e.g. 1 Unit>\nTOP_PICK: <Yes — brief reason | No>\nRATING: <e.g. 4.5/5 · 8k+ reviews>\nPRICE: <Current live price>\nMRP: <Original MRP if discounted>\nDISCOUNT: <What the discount is for & exact savings e.g. 28% off · Save ₹500 + ₹150 bank card offer>\nDELIVERY: <Exact ETA e.g. 10 mins (Express) | Same-day | 2 days courier>\nQUICK_COMMERCE: <Yes | No>\nAUTH_CHECK: <Seller check / hologram / open-box check to avoid fakes>\nIMAGE: <Direct verified HTTPS public product image URL ONLY if genuine; otherwise omit>\nLINK: <Verified official HTTPS product/store URL so the user can open and inspect>\n(Repeat STORE: ... block for 3 to 5 ONLINE picks.)\n\n=== OFFLINE ===\n(Include 3 to 5 reputable walk-in stores in/near the user's city/area. Include item code, quantity, live offer, exact offer validity window, what to check in person, contact/WhatsApp if verified, and a verified HTTPS store/Maps link.)\nSTORE: <Shop / chain name>\nITEM: <Exact product or model stocked>\nCODE: <Model number / SKU / item code if known>\nQTY: <Quantity or pack size e.g. 1 Unit>\nTOP_PICK: <Yes — brief reason | No>\nAREA: <Neighborhood / street / mall>\nHOURS: <Opening & closing hours>\nRATING: <e.g. 4.5/5>\nPRICE: <Approx in-store price>\nMRP: <Original MRP if relevant>\nOFFER: <Active in-store discount, bank cashback, exchange, or bundle offer>\nOFFER_VALID: <How long the offer is valid e.g. Valid until Sun, 28 Dec | Ongoing — confirm in store>\nCHECK_IN_STORE: <What to try/verify in person: comfort, build, GST bill, seal/serial, warranty>\nCONTACT: <Public phone/WhatsApp if verified; otherwise omit>\nIMAGE: <Direct verified HTTPS public image URL ONLY if genuine; otherwise omit>\nLINK: <Verified official HTTPS store or Google Maps URL>\n(Repeat STORE: ... block for 3 to 5 OFFLINE picks.)\n\n=== CONTACTS & LINKS ===\nLINK: <Label> | <Verified official HTTPS URL>\nPHONE: <Label> | <Public phone number>\n\nURL SAFETY (STRICT):\n- ONLY include verified, official, trusted HTTPS URLs (amazon.in, flipkart.com, blinkit.com, zeptonow.com, swiggy.com, bigbasket.com, croma.com, reliancedigital.in, vijaysales.com, lenskart.com, myntra.com, decathlon.in, brand sites, maps.google.com, .gov/.nic.in).\n- NEVER include shortened links (bit.ly, tinyurl, etc.), non-HTTPS http:// links, affiliate/redirect URLs, personal blogs, or fabricated URLs. If unsure of a deep product URL, link the verified official brand/store homepage or search URL.`,
      },
      {
        id: 'offers_delivery',
        label: 'Fastest Delivery & Offers',
        shortHint: '10-min apps · Discounts · Savings & validity',
        buildPrompt: (n) =>
          `${n}\n\nPrioritize fastest delivery (5–15 min quick-commerce apps in the city first, then same-day/standard online) alongside walk-in stores with active discounts. Clearly show MRP vs selling price, what each discount applies to, exact savings, and offer validity windows.\n\nOUTPUT FORMAT — STRUCTURED BUYER'S CHOICE BLUEPRINT (STRICT, COPY-SAFE):\nDo NOT write long paragraphs. Format every section using these exact plain-text markers so Fresh Breath renders the glass Verdict, moving Online vs. Offline strip, floating Buy-Safe Alerts pane, and Resources/Links/Contacts footer:\n\n=== VERDICT ===\nONLINE_WEIGHT: <e.g. 60%>\nOFFLINE_WEIGHT: <e.g. 40%>\nONLINE_RATING: <e.g. 4.2/5>\nOFFLINE_RATING: <e.g. 4.6/5>\nBEST_CHANNEL: <Online | Offline Store | Both — Depends on Need>\nWHY: <1-2 crisp sentences weighing speed, discount, fake risk, and warranty>\nBUDGET_VERDICT: <Fits Budget | Stretch Recommended | Under Budget — brief honest judgment>\nSTRETCH_TIP: <Exact extra amount & upgrade if worth stretching>\nSAVE_TIP: <Best savings move or offer window>\n\n=== ALERTS ===\n(Flag expiring offers, flash-sale conditions, fake/duplicate hotspots, and warranty checks. Always include at least 2 concrete alerts.)\nALERT: <Category: Offer Expiring | Fake / Duplicate Risk | Seal & Serial Check | Warranty Warning | Stock Watch> | <Window / Urgency> | <Short crisp title> | <Exact check or warning> | <Official HTTPS URL or blank>\n\n=== ONLINE ===\nSTORE: <Platform/Store name e.g. Blinkit | Zepto | Swiggy Instamart | Amazon.in | Flipkart | Croma | Brand Site>\nITEM: <Exact product & variant name>\nCODE: <Model number / SKU / item code>\nQTY: <Quantity or pack size>\nTOP_PICK: <Yes — brief reason | No>\nRATING: <e.g. 4.5/5 · 8k+ reviews>\nPRICE: <Current live price>\nMRP: <Original MRP>\nDISCOUNT: <Exact savings & bank/coupon details>\nDELIVERY: <Exact ETA e.g. 10 mins (Express) | Same-day | 2 days courier>\nQUICK_COMMERCE: <Yes | No>\nAUTH_CHECK: <Seller check / hologram / open-box check>\nIMAGE: <Verified HTTPS image URL or omit>\nLINK: <Verified official HTTPS URL>\n(Repeat STORE: ... block for 3 to 5 ONLINE picks.)\n\n=== OFFLINE ===\nSTORE: <Shop / chain name>\nITEM: <Exact product or model stocked>\nCODE: <Model number / SKU / item code>\nQTY: <Quantity or pack size>\nTOP_PICK: <Yes — brief reason | No>\nAREA: <Neighborhood / street / mall>\nHOURS: <Opening & closing hours>\nRATING: <e.g. 4.5/5>\nPRICE: <Approx in-store price>\nMRP: <Original MRP>\nOFFER: <Active in-store discount, cashback, or bundle>\nOFFER_VALID: <Validity window e.g. Valid until Sun, 28 Dec>\nCHECK_IN_STORE: <What to verify in person: seal, serial, GST bill, warranty>\nCONTACT: <Public phone/WhatsApp if verified; otherwise omit>\nIMAGE: <Verified HTTPS image URL or omit>\nLINK: <Verified official HTTPS store or Google Maps URL>\n(Repeat STORE: ... block for 3 to 5 OFFLINE picks.)\n\n=== CONTACTS & LINKS ===\nLINK: <Label> | <Verified official HTTPS URL>\nPHONE: <Label> | <Public phone number>\n\nStrictly trusted HTTPS URLs only — never fabricate URLs or use shorteners.`,
      },
      {
        id: 'fake_proof_walkin',
        label: 'Fake-Proof & Quality Check',
        shortHint: 'Counterfeit risk · Serial checks · Authorized shops',
        buildPrompt: (n) =>
          `${n}\n\nFocus strictly on authenticity, warranty safety, and avoiding counterfeit/duplicate/refurbished-as-new items. Clearly compare Online authorized sellers vs. Offline authorized dealers/stores, list concrete hologram/serial/GST checks, and flag if my budget puts me in the high-fake-risk zone where stretching slightly is safer.\n\nOUTPUT FORMAT — STRUCTURED BUYER'S CHOICE BLUEPRINT (STRICT, COPY-SAFE):\nDo NOT write long paragraphs. Format every section using these exact plain-text markers so Fresh Breath renders the glass Verdict, moving Online vs. Offline strip, floating Buy-Safe Alerts pane, and Resources/Links/Contacts footer:\n\n=== VERDICT ===\nONLINE_WEIGHT: <e.g. 45%>\nOFFLINE_WEIGHT: <e.g. 55%>\nONLINE_RATING: <e.g. 4.0/5>\nOFFLINE_RATING: <e.g. 4.7/5>\nBEST_CHANNEL: <Online | Offline Store | Both — Depends on Need>\nWHY: <1-2 crisp sentences focusing on counterfeit risk, authorized sellers, and warranty>\nBUDGET_VERDICT: <Fits Budget | Stretch Recommended | Under Budget — flag fake-risk zone if too low>\nSTRETCH_TIP: <Exact extra amount to reach genuine authorized stock>\nSAVE_TIP: <Safe lower-cost verified option>\n\n=== ALERTS ===\n(Prioritize counterfeit/duplicate hotspots, gray-market warnings, hologram/serial checks, and GST bill requirements. Always include at least 2 concrete alerts.)\nALERT: <Category: Fake / Duplicate Risk | Seal & Serial Check | Warranty Warning | Offer Expiring | Stock Watch> | <Window / Urgency> | <Short crisp title> | <Exact authenticity check or warning> | <Official HTTPS URL or blank>\n\n=== ONLINE ===\nSTORE: <Authorized platform / Brand site>\nITEM: <Exact product & variant name>\nCODE: <Model number / SKU / item code>\nQTY: <Quantity or pack size>\nTOP_PICK: <Yes — brief reason | No>\nRATING: <e.g. 4.5/5 · 8k+ reviews>\nPRICE: <Current live price>\nMRP: <Original MRP>\nDISCOUNT: <Verified discount details>\nDELIVERY: <Exact ETA>\nQUICK_COMMERCE: <Yes | No>\nAUTH_CHECK: <Authorized seller name, hologram, serial lookup, open-box check>\nIMAGE: <Verified HTTPS image URL or omit>\nLINK: <Verified official HTTPS URL>\n(Repeat STORE: ... block for 3 to 5 ONLINE picks.)\n\n=== OFFLINE ===\nSTORE: <Authorized dealer / flagship store>\nITEM: <Exact product or model stocked>\nCODE: <Model number / SKU / item code>\nQTY: <Quantity or pack size>\nTOP_PICK: <Yes — brief reason | No>\nAREA: <Neighborhood / street / mall>\nHOURS: <Opening & closing hours>\nRATING: <e.g. 4.5/5>\nPRICE: <Approx in-store price>\nMRP: <Original MRP>\nOFFER: <Active verified offer>\nOFFER_VALID: <Validity window>\nCHECK_IN_STORE: <Hologram, serial verification URL, GST invoice, warranty card>\nCONTACT: <Public phone/WhatsApp if verified; otherwise omit>\nIMAGE: <Verified HTTPS image URL or omit>\nLINK: <Verified official HTTPS store or Google Maps URL>\n(Repeat STORE: ... block for 3 to 5 OFFLINE picks.)\n\n=== CONTACTS & LINKS ===\nLINK: <Label> | <Verified official HTTPS URL>\nPHONE: <Label> | <Public phone number>\n\nStrictly trusted HTTPS URLs only — never fabricate URLs or use shorteners.`,
      },
    ],
  },

  trips: {
    id: 'trips',
    heading: 'Shape Your Trip',
    privacyNote: 'Purpose-neutral—no need to state why you are traveling.',
    missingRequiredMessage: 'Enter both Origin City and Destination to build your narrative.',
    fields: TRIPS_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'origin') && getStr(v, 'destination')),
    buildTitle: (v) => {
      const origin = getStr(v, 'origin');
      const dest = getStr(v, 'destination');
      return origin && dest ? `Trip: ${origin} → ${dest}` : 'Trip Plan';
    },
    buildNarrative: (v) => {
      const origin = getStr(v, 'origin') || 'my origin city';
      const dest = getStr(v, 'destination') || 'my destination';
      const start = formatReadableDate(getStr(v, 'startDate'));
      const days = getNum(v, 'days', 3);
      const count = getNum(v, 'groupCount', 2);
      const pace = labelFor(TRIPS_FIELDS, 'pace', getStr(v, 'pace')).toLowerCase();
      const budget = labelFor(TRIPS_FIELDS, 'budgetTier', getStr(v, 'budgetTier')).toLowerCase();
      const nightlyBudget = getStr(v, 'maxNightlyBudget');
      const transitModes = labelsFor(TRIPS_FIELDS, 'transitModes', getArr(v, 'transitModes'));
      const stayTypes = labelsFor(TRIPS_FIELDS, 'stayTypes', getArr(v, 'stayTypes'));
      const priorities = labelsFor(TRIPS_FIELDS, 'priorities', getArr(v, 'priorities'));
      const note = getStr(v, 'note');
      const checkedOn = new Date().toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });
      return [
        `I am planning a ${days}-day trip from ${origin} to ${dest}${start ? ` starting ${start}` : ''} for ${count} ${count === 1 ? 'traveler' : 'travelers'} (real-time check as of ${checkedOn}).`,
        `Preferred pace is ${pace} with a ${budget} spend tier${nightlyBudget ? ` and target stay budget around ${nightlyBudget}` : ''}.`,
        transitModes.length > 0 ? `Explore these travel modes (pick up to 3 best viable ones for this route & budget): ${transitModes.join(', ')}.` : '',
        stayTypes.length > 0 ? `Compare approximate nightly rates for: ${stayTypes.join(', ')}.` : '',
        priorities.length > 0 ? `Must cover: ${priorities.join(', ')}.` : '',
        note ? `Additional preference: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'full_reality',
        label: 'Full Trip Blueprint',
        shortHint: 'Transit (flip legs) · 3 stays w/ booking links · 2 plans · Explore · Alerts',
        buildPrompt: (n) =>
          `${n}

OUTPUT FORMAT — STRUCTURED TRIPS BLUEPRINT (STRICT, COPY-SAFE):
Use these exact plain-text markers so every section renders in dedicated visual cards. Do NOT write long prose paragraphs.

=== ALERTS ===
(Real-time checks for these travel dates — ideal when checking 3+ days before departure. Cover weather warnings, local/political unrest or protests, road closures, food/water scarcity, safety reminders to confirm locally, AND mandatory prerequisites such as e-passes, trekking/entry permits, or ID requirements.)
ALERT: <Category e.g. Weather · Watch | Safety · Alert | Scarcity · Watch | Pass Required | Prerequisite> | <Date or window> | <Short crisp title> | <2-line explanation of what to watch out for or confirm locally> | <Official portal HTTPS URL if verified, else blank>

=== TRANSIT ===
(Include ONLY viable modes from the user's selected options — MAXIMUM 3 cards total, prioritizing the smartest picks for this duration and budget. Never fabricate a train/flight if none serves the destination directly; explain any in-between transit/transfer step. Provide BOTH outbound From→To AND return To→From details so each card can be flipped.)
MODE: <Car | Bus | Train | Flight>
TITLE: <Short headline e.g. Self-Drive / Cab via NH 275>
TOP_PICK: <Yes — brief reason | No>
OUTBOUND_ROUTE: <From → To step-by-step including boarding point, stations/airports, and ANY in-between transfer/transit steps>
OUTBOUND_TIME: <Duration or departure → arrival times>
OUTBOUND_COST: <Approx cost range; for Car include total km, approx ₹/km or fuel+toll, and total>
RETURN_ROUTE: <To → From return leg step-by-step including any transfer steps>
RETURN_TIME: <Return duration or departure → arrival times>
RETURN_COST: <Return cost or round-trip estimate>
DETAIL: <Key detail: for Flight include travel time to/from airports; for Car include total round-trip km & rate/km; for Bus/Train include transfer/last-mile guidance>
LINK: <Verified official HTTPS booking URL e.g. irctc.co.in, redbus.in, makemytrip.com, goindigo.in; omit if unsure>
(Repeat MODE: ... block for each viable mode, max 3 cards total.)

=== STAY: Below Budget ===
NAME: <Specific stay or area name>
PRICE: <Approx nightly rate e.g. ₹2,200 / night>
AREA: <Neighborhood / distance from key spots>
PLANS: <Which tour plan(s) this stay is close & easy to commute to: Plan A | Plan B | Plan A, Plan B>
COMMUTE: <Short commute distance/time to matched plan start & stops e.g. 12 min to Plan A · 35 min to Plan B>
RATING: <Type & approx rating e.g. Basic Lodge · 3.9/5>
INCLUDED: <Comma-separated what IS included>
EXCLUDED: <Comma-separated what is NOT included>
EXTRA: None — budget-first basic stay
SUMMARY: <Crisp 1-2 line reality check relative to my stated nightly stay budget>
IMAGE: <Genuine direct HTTPS public image URL ONLY if verified; otherwise omit>
CONTACT: <Public phone/WhatsApp if verified; otherwise omit>
LINK: <Verified official stay HTTPS URL if known; otherwise omit>
BOOK_LINKS: <Up to 2 safe HTTPS cross-check links as Label|URL separated by ; e.g. Booking.com|https://www.booking.com/... ; MakeMyTrip|https://www.makemytrip.com/...>

=== STAY: Within Budget ===
NAME: <Specific stay or area name>
PRICE: <Approx nightly rate matching my budget>
AREA: <Neighborhood / distance from key spots>
PLANS: <Which tour plan(s) this stay is close & easy to commute to: Plan A | Plan B | Plan A, Plan B>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & approx rating e.g. Boutique Hotel / Homestay · 4.4/5>
INCLUDED: <Comma-separated inclusions>
EXCLUDED: <Comma-separated exclusions if any>
EXTRA: <Balanced highlights at the exact budget>
SUMMARY: <Crisp 1-2 line explanation of why this best balances my stay budget>
IMAGE: <Genuine direct HTTPS public image URL ONLY if verified; otherwise omit>
CONTACT: <Public phone/WhatsApp if verified; otherwise omit>
LINK: <Verified official stay HTTPS URL if known; otherwise omit>
BOOK_LINKS: <Up to 2 safe HTTPS cross-check links as Label|URL separated by ;>

=== STAY: Slightly Above Budget ===
NAME: <Specific resort / upgraded stay name>
PRICE: <Approx nightly rate slightly above my budget>
AREA: <Neighborhood / scenic setting>
PLANS: <Which tour plan(s) this stay is close & easy to commute to: Plan A | Plan B | Plan A, Plan B>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & approx rating e.g. Nature Resort · 4.7/5>
INCLUDED: <Comma-separated base inclusions>
EXCLUDED: <Any minor exclusions if relevant>
EXTRA: <EXACT extra features gained: meals included, campfire, party lawn, attached bar/pool, scenic views>
SUMMARY: <Crisp 1-2 line pitch showing why stretching slightly gives noticeably more experience>
IMAGE: <Genuine direct HTTPS public image URL ONLY if verified; otherwise omit>
CONTACT: <Public phone/WhatsApp if verified; otherwise omit>
LINK: <Verified official stay HTTPS URL if known; otherwise omit>
BOOK_LINKS: <Up to 2 safe HTTPS cross-check links as Label|URL separated by ;>

=== PLAN: Plan A — <Short Catchy Name> ===
(Top pick #1: Complete end-to-end timeline from Start Date departure to Return Home. Target 6 to 10 STOP entries.)
STOP: <Day label> | <Time> | <Location / Stop name> | <Duration> | <Weather e.g. Sunny · 28°C / Misty & Cold · 14°C / Light Rain · 19°C> | <What to do in under 16 words> | <Local food to try here> | <Watch out for / tip> | <Optional verified HTTPS image URL or blank> | <Optional verified HTTPS URL or blank>

=== PLAN: Plan B — <Short Catchy Name> ===
(Top pick #2: Alternative pace or route from Start Date departure through Return Home. Target 6 to 10 STOP entries.)
STOP: <Day label> | <Time> | <Location / Stop name> | <Duration> | <Weather> | <What to do> | <Local food to try> | <Watch out for / tip> | <Optional verified HTTPS image URL or blank> | <Optional verified HTTPS URL or blank>

=== EXPLORE ===
(List 3 to 5 must-do signature experiences across the covered places. Max 5 items.)
ITEM: <Short action title> | <Location> | <Category> | <1-line "don't miss this" reason> | <Approx cost & time needed> | <Genuine verified HTTPS photo URL or blank> | <Verified official HTTPS URL or blank>

=== CONTACTS & LINKS ===
LINK: <Label> | <Verified official HTTPS URL>
PHONE: <Label e.g. State Tourism Helpline> | <Public phone number>

URL SAFETY (STRICT):
- ONLY include verified, official, trusted HTTPS URLs (.gov/.nic.in, official tourism boards, irctc.co.in, redbus.in, booking.com, makemytrip.com, agoda.com, airbnb.co.in, airline sites, reputable news).
- NEVER include shortened links (bit.ly, tinyurl, etc.), non-HTTPS http:// links, affiliate/redirect URLs, personal blogs, or fabricated URLs.`,
      },
      {
        id: 'transit_stays',
        label: 'Transit, Stays & Alerts',
        shortHint: 'Up to 3 flippable transit cards · Budget stays · Booking links',
        buildPrompt: (n) =>
          `${n}

OUTPUT FORMAT — STRUCTURED TRIPS BLUEPRINT (STRICT, COPY-SAFE):
Use these exact markers focusing on viable connectivity (with From→To and To→From legs), budget-matched stays with cross-check booking links, and live alerts/passes.

=== ALERTS ===
ALERT: <Category> | <Date or window> | <Short title> | <2-line explanation & local check reminder> | <Official HTTPS URL or blank>

=== TRANSIT ===
(Max 3 viable modes from user's selections; include both outbound & return legs.)
MODE: <Car | Bus | Train | Flight>
TITLE: <Headline>
TOP_PICK: <Yes — reason | No>
OUTBOUND_ROUTE: <From → To incl. transfers>
OUTBOUND_TIME: <Duration or departure/arrival times>
OUTBOUND_COST: <Cost; for Car include km & ₹/km>
RETURN_ROUTE: <To → From incl. transfers>
RETURN_TIME: <Duration or departure/arrival times>
RETURN_COST: <Return cost>
DETAIL: <Airport transit time / total km & rate / transfer instructions>
LINK: <Verified HTTPS booking URL or omit>

=== STAY: Below Budget ===
NAME: <Stay name>
PRICE: <Approx nightly rate>
AREA: <Area / distance>
PLANS: <Plan A | Plan B | Plan A, Plan B — only plans close & easy to commute to>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & rating>
INCLUDED: <What is included>
EXCLUDED: <What is NOT included>
EXTRA: Basic stay-only option
SUMMARY: <1-2 line comparison vs my budget>
IMAGE: <Verified HTTPS URL or omit>
CONTACT: <Public phone or omit>
LINK: <Official HTTPS URL or omit>
BOOK_LINKS: <Label|https://... ; Label|https://...>

=== STAY: Within Budget ===
NAME: <Stay name>
PRICE: <Approx nightly rate>
AREA: <Area / distance>
PLANS: <Plan A | Plan B | Plan A, Plan B — only plans close & easy to commute to>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & rating>
INCLUDED: <What is included>
EXCLUDED: <What is NOT included>
EXTRA: <Balanced perks>
SUMMARY: <1-2 line comparison vs my budget>
IMAGE: <Verified HTTPS URL or omit>
CONTACT: <Public phone or omit>
LINK: <Official HTTPS URL or omit>
BOOK_LINKS: <Label|https://... ; Label|https://...>

=== STAY: Slightly Above Budget ===
NAME: <Stay / resort name>
PRICE: <Approx nightly rate slightly above budget>
AREA: <Area / setting>
PLANS: <Plan A | Plan B | Plan A, Plan B — only plans close & easy to commute to>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & rating>
INCLUDED: <Base inclusions>
EXCLUDED: <Minor exclusions if any>
EXTRA: <Exact extra perks: meals, campfire, party space, bar/pool, views>
SUMMARY: <1-2 line pitch showing what the extra spend unlocks>
IMAGE: <Verified HTTPS URL or omit>
CONTACT: <Public phone or omit>
LINK: <Official HTTPS URL or omit>
BOOK_LINKS: <Label|https://... ; Label|https://...>

=== PLAN: Plan A — Direct & Efficient ===
STOP: <Day> | <Time> | <Location> | <Duration> | <Weather> | <What to do> | <Food to try> | <Watch out> | <Optional HTTPS image> | <Optional HTTPS link>

=== PLAN: Plan B — Scenic & Relaxed ===
STOP: <Day> | <Time> | <Location> | <Duration> | <Weather> | <What to do> | <Food to try> | <Watch out> | <Optional HTTPS image> | <Optional HTTPS link>

=== EXPLORE ===
ITEM: <Title> | <Location> | <Category> | <Why not to miss> | <Cost & time> | <Optional HTTPS image> | <Optional HTTPS link>

=== CONTACTS & LINKS ===
LINK: <Label> | <Verified official HTTPS URL>
PHONE: <Label> | <Public phone number>

Only include verified official/trusted HTTPS URLs (no shorteners, http://, affiliates, or guessed links).`,
      },
      {
        id: 'relaxed_flow',
        label: 'Relaxed Scenic Escape',
        shortHint: 'Easy-pace timeline · Flippable transit · Comfort stays',
        buildPrompt: (n) =>
          `${n}

OUTPUT FORMAT — STRUCTURED TRIPS BLUEPRINT (STRICT, COPY-SAFE):
Design a calm, low-fatigue trip with realistic resort returns and scenic highlights using these exact markers:

=== ALERTS ===
ALERT: <Category> | <Date or window> | <Short title> | <2-line explanation & local verification reminder> | <Official HTTPS URL or blank>

=== TRANSIT ===
(Max 3 calmest viable modes from user's selections; include both outbound & return legs.)
MODE: <Car | Bus | Train | Flight>
TITLE: <Headline>
TOP_PICK: <Yes — reason | No>
OUTBOUND_ROUTE: <From → To incl. transfers>
OUTBOUND_TIME: <Duration or departure/arrival times>
OUTBOUND_COST: <Cost; for Car include km & ₹/km>
RETURN_ROUTE: <To → From incl. transfers>
RETURN_TIME: <Duration or departure/arrival times>
RETURN_COST: <Return cost>
DETAIL: <Airport transit time / total km & rate / transfer instructions>
LINK: <Verified HTTPS booking URL or omit>

=== STAY: Below Budget ===
NAME: <Stay name>
PRICE: <Approx nightly rate>
AREA: <Area>
PLANS: <Plan A | Plan B | Plan A, Plan B — only plans close & easy to commute to>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & rating>
INCLUDED: <Included>
EXCLUDED: <Excluded>
EXTRA: Basic quiet stay
SUMMARY: <1-2 line note vs my budget>
IMAGE: <Verified HTTPS URL or omit>
CONTACT: <Public phone or omit>
LINK: <Official HTTPS URL or omit>
BOOK_LINKS: <Label|https://... ; Label|https://...>

=== STAY: Within Budget ===
NAME: <Stay name>
PRICE: <Approx nightly rate>
AREA: <Area>
PLANS: <Plan A | Plan B | Plan A, Plan B — only plans close & easy to commute to>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & rating>
INCLUDED: <Included>
EXCLUDED: <Excluded>
EXTRA: <Balanced comfort perks>
SUMMARY: <1-2 line note vs my budget>
IMAGE: <Verified HTTPS URL or omit>
CONTACT: <Public phone or omit>
LINK: <Official HTTPS URL or omit>
BOOK_LINKS: <Label|https://... ; Label|https://...>

=== STAY: Slightly Above Budget ===
NAME: <Resort name>
PRICE: <Approx nightly rate>
AREA: <Area>
PLANS: <Plan A | Plan B | Plan A, Plan B — only plans close & easy to commute to>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & rating>
INCLUDED: <Included>
EXCLUDED: <Excluded>
EXTRA: <Exact resort upgrades: meals, campfire, pool/bar, quiet views>
SUMMARY: <1-2 line note vs my budget>
IMAGE: <Verified HTTPS URL or omit>
CONTACT: <Public phone or omit>
LINK: <Official HTTPS URL or omit>
BOOK_LINKS: <Label|https://... ; Label|https://...>

=== PLAN: Plan A — Calm Highlights ===
STOP: <Day> | <Time> | <Location> | <Duration> | <Weather> | <What to do> | <Food to try> | <Watch out> | <Optional HTTPS image> | <Optional HTTPS link>

=== PLAN: Plan B — Slow & Restful ===
STOP: <Day> | <Time> | <Location> | <Duration> | <Weather> | <What to do> | <Food to try> | <Watch out> | <Optional HTTPS image> | <Optional HTTPS link>

=== EXPLORE ===
ITEM: <Title> | <Location> | <Category> | <Why not to miss> | <Cost & time> | <Optional HTTPS image> | <Optional HTTPS link>

=== CONTACTS & LINKS ===
LINK: <Label> | <Verified official HTTPS URL>
PHONE: <Label> | <Public phone number>

Only include verified official/trusted HTTPS URLs (no shorteners, http://, affiliates, or guessed links).`,
      },
    ],
  },

  party: {
    id: 'party',
    heading: 'Shape the Plan',
    privacyNote: 'Keep details general—no names or private occasion cues needed.',
    missingRequiredMessage: 'Enter the area or venue type to build your narrative.',
    fields: PARTY_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'area')),
    buildTitle: (v) => {
      const setting = labelFor(PARTY_FIELDS, 'setting', getStr(v, 'setting'));
      const area = getStr(v, 'area');
      return area ? `${setting}: ${area.slice(0, 36)}` : setting;
    },
    buildNarrative: (v) => {
      const role = getStr(v, 'role') === 'host' ? 'hosting' : 'attending';
      const setting = labelFor(PARTY_FIELDS, 'setting', getStr(v, 'setting')).toLowerCase();
      const area = getStr(v, 'area') || 'the venue area';
      const date = formatReadableDate(getStr(v, 'date'));
      const slot = labelFor(PARTY_FIELDS, 'timeWindow', getStr(v, 'timeWindow')).toLowerCase();
      const pillars = labelsFor(PARTY_FIELDS, 'pillars', getArr(v, 'pillars'));
      const note = getStr(v, 'note');
      return [
        `I am ${role} a ${setting} around ${area}${date ? ` on ${date}` : ''} during the ${slot}.`,
        pillars.length > 0 ? `Please organize recommendations around: ${pillars.join(', ')}.` : '',
        note ? `Additional preference: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'four_pillars',
        label: '4 Pillars Plan',
        shortHint: 'Commute · Attire · Menu · Social flow',
        buildPrompt: (n) =>
          `${n}\n\nOrganize a practical plan covering: (1) arrival and reliable return commute timing, (2) venue- and weather-appropriate attire, (3) smart food and drink choices to order or serve, and (4) natural, low-effort social etiquette and pacing tips.`,
      },
      {
        id: 'logistics_first',
        label: 'Logistics & Commute',
        shortHint: 'Timing, parking & late return safety',
        buildPrompt: (n) =>
          `${n}\n\nFocus on smooth timing, traffic/parking expectations, arrival buffer, and reliable return transport options for that area and time slot, plus quick venue tips.`,
      },
      {
        id: 'host_prep',
        label: 'Style & Menu Focus',
        shortHint: 'Attire, pairings & crowd-pleasing picks',
        buildPrompt: (n) =>
          `${n}\n\nFocus on sharp attire options fitting the setting and weather, balanced food/starter/drink pairings, and simple prep steps so everything flows effortlessly.`,
      },
    ],
  },

  outing: {
    id: 'outing',
    heading: 'Shape Your Outing',
    privacyNote: 'Purely schedule and venue planning—zero personal identifiers.',
    missingRequiredMessage: 'Enter the target city, mall, or area to build your narrative.',
    fields: OUTING_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'area')),
    buildTitle: (v) => {
      const area = getStr(v, 'area');
      return area ? `Outing Plan: ${area.slice(0, 42)}` : 'Outing & Mall Plan';
    },
    buildNarrative: (v) => {
      const area = getStr(v, 'area') || 'the target area';
      const day = formatReadableDate(getStr(v, 'day'));
      const start = formatReadableTime(getStr(v, 'startTime'));
      const end = formatReadableTime(getStr(v, 'endTime'));
      const stops = labelsFor(OUTING_FIELDS, 'stops', getArr(v, 'stops'));
      const pace = labelFor(OUTING_FIELDS, 'pace', getStr(v, 'pace')).toLowerCase();
      const extras = labelsFor(OUTING_FIELDS, 'extras', getArr(v, 'extras'));
      const note = getStr(v, 'note');
      return [
        `Plan a ${pace} outing around ${area}${day ? ` on ${day}` : ''}${start && end ? ` from ${start} to ${end}` : ''}.`,
        stops.length > 0 ? `Stops to combine: ${stops.join(', ')}.` : '',
        extras.length > 0 ? `Preferences: ${extras.join(', ')}.` : '',
        note ? `Additional preference: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'time_planner',
        label: 'Time-Block Planner',
        shortHint: 'Chronological order with hours & entry tips',
        buildPrompt: (n) =>
          `${n}\n\nBuild an optimal chronological sequence minimizing backtracking and peak crowds. For each venue (cinema, mall, dining, park, or amusement), include verified public URLs, exact locations/landmarks, opening & closing hours, public contact numbers if listed, and how to approach (best gate, parking/transit, ticket booking).`,
      },
      {
        id: 'crowd_beat',
        label: 'Beat-the-Crowd Route',
        shortHint: 'Quiet windows, backups & rest pauses',
        buildPrompt: (n) =>
          `${n}\n\nPrioritize quiet visit windows, peak-hour avoidance, comfortable rest/dining breaks, and quick swaps if showtimes shift or weather changes.`,
      },
      {
        id: 'compact_loop',
        label: 'Minimal Walking Loop',
        shortHint: 'Tight nearby stops & easiest transfers',
        buildPrompt: (n) =>
          `${n}\n\nArrange the stops into the shortest logical walking loop with clear entry/drop points, parking/metro tips, and realistic buffer times between blocks.`,
      },
    ],
  },

  gifts: {
    id: 'gifts',
    heading: 'Shape Your Gift Search',
    privacyNote: 'Never enter recipient names or relationship details.',
    missingRequiredMessage: 'Enter the city/area and budget ceiling to build your narrative.',
    fields: GIFTS_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'area') && getStr(v, 'budget')),
    buildTitle: (v) => {
      const budget = getStr(v, 'budget');
      return budget ? `Gift Options (${budget})` : 'Gift Ideas & Shops';
    },
    buildNarrative: (v) => {
      const category = labelFor(GIFTS_FIELDS, 'category', getStr(v, 'category')).toLowerCase();
      const area = getStr(v, 'area') || 'my area';
      const budget = getStr(v, 'budget') || 'a moderate budget';
      const timeline = labelFor(GIFTS_FIELDS, 'timeline', getStr(v, 'timeline')).toLowerCase();
      const directions = labelsFor(GIFTS_FIELDS, 'directions', getArr(v, 'directions'));
      const note = getStr(v, 'note');
      return [
        `I need gift ideas suited for a ${category} profile within ${budget} around ${area}, needed via ${timeline}.`,
        directions.length > 0 ? `Preferred directions: ${directions.join(', ')}.` : '',
        note ? `General theme: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'tiers_shops',
        label: 'Ideas & Local Shops',
        shortHint: '3–4 directions with verified store details',
        buildPrompt: (n) =>
          `${n}\n\nSuggest 3–4 distinct gift directions within budget (practical, experiential, and keepsake) paired with reputable local boutiques or fast-delivery stores. Include verified public URLs, locations, opening & closing hours, public phone/WhatsApp contacts if listed, wrapping/pickup approach tips, and genuine public image URLs when available.`,
      },
      {
        id: 'same_day',
        label: 'Quick In-Store Today',
        shortHint: 'Easy walk-in pickup & gift wrapping',
        buildPrompt: (n) =>
          `${n}\n\nFocus strictly on readily available options for quick walk-in pickup today, highlighting stores known for reliable stock, gift wrapping, opening hours, and phone check-ahead info.`,
      },
      {
        id: 'presentation',
        label: 'Memorable & Curated',
        shortHint: 'Thoughtful combinations & presentation',
        buildPrompt: (n) =>
          `${n}\n\nHighlight distinctive, well-crafted options that feel thoughtful within the budget, along with clean presentation touches and verified local or online links.`,
      },
    ],
  },

  medicines: {
    id: 'medicines',
    heading: 'Shape Pharmacy Lookup',
    privacyNote: 'Zero health history—keep descriptions strictly generic.',
    missingRequiredMessage: 'Enter the city or neighborhood to build your narrative.',
    fields: MEDICINES_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'area')),
    buildTitle: (v) => {
      const area = getStr(v, 'area');
      return area ? `Pharmacy Check: ${area.slice(0, 38)}` : 'Pharmacy Check';
    },
    buildNarrative: (v) => {
      const area = getStr(v, 'area') || 'my neighborhood';
      const items = getStr(v, 'items');
      const urgency = labelFor(MEDICINES_FIELDS, 'urgency', getStr(v, 'urgency')).toLowerCase();
      const channels = labelsFor(MEDICINES_FIELDS, 'channel', getArr(v, 'channel'));
      const note = getStr(v, 'note');
      return [
        `I need to locate trusted pharmacies around ${area}${items ? ` for ${items}` : ''} (${urgency}).`,
        channels.length > 0 ? `Preferred fulfillment: ${channels.join(', ')}.` : '',
        note ? `Logistics note: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'trusted_24x7',
        label: 'Trusted & 24×7 Check',
        shortHint: 'Branches, hours, WhatsApp/phone & delivery',
        buildPrompt: (n) =>
          `${n}\n\nStrictly without assuming any personal health details, list trusted major and 24×7 pharmacy branches plus authorized delivery platforms in that neighborhood. Include verified public URLs, exact branch locations, opening & closing hours, public phone/WhatsApp contacts if listed, and step-by-step approach (call ahead, prescription upload if applicable, pickup/delivery window).`,
      },
      {
        id: 'fastest_pickup',
        label: 'Open-Now Priority',
        shortHint: 'Fastest stock confirmation & backups',
        buildPrompt: (n) =>
          `${n}\n\nPrioritize branches most likely to be open right now with reliable stock confirmation by phone, plus two backup branches nearby.`,
      },
      {
        id: 'delivery_focus',
        label: 'Authorized Delivery',
        shortHint: 'App/WhatsApp ordering & delivery windows',
        buildPrompt: (n) =>
          `${n}\n\nCompare verified authorized delivery options operating in that neighborhood, covering ordering approach, typical delivery windows, public URLs, and fallback walk-in branches.`,
      },
    ],
  },

  grocery: {
    id: 'grocery',
    heading: 'Shape Your Restock',
    privacyNote: 'Generic pantry planning—keep personal routines private.',
    missingRequiredMessage: 'Enter your neighborhood or city to build your narrative.',
    fields: GROCERY_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'area')),
    buildTitle: (v) => {
      const span = labelFor(GROCERY_FIELDS, 'span', getStr(v, 'span'));
      const area = getStr(v, 'area');
      return area ? `${span} Grocery: ${area.slice(0, 32)}` : `${span} Grocery Plan`;
    },
    buildNarrative: (v) => {
      const span = labelFor(GROCERY_FIELDS, 'span', getStr(v, 'span')).toLowerCase();
      const area = getStr(v, 'area') || 'my neighborhood';
      const budget = getStr(v, 'budget');
      const categories = labelsFor(GROCERY_FIELDS, 'categories', getArr(v, 'categories'));
      const markets = labelsFor(GROCERY_FIELDS, 'marketTypes', getArr(v, 'marketTypes'));
      const note = getStr(v, 'note');
      return [
        `Help me plan a ${span} grocery run around ${area}${budget ? ` within ${budget}` : ''}.`,
        categories.length > 0 ? `Sections to cover: ${categories.join(', ')}.` : '',
        markets.length > 0 ? `Store formats to compare: ${markets.join(', ')}.` : '',
        note ? `Additional preference: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'aisle_markets',
        label: 'Structured List & Markets',
        shortHint: 'Fresh-vs-staples + verified local stores',
        buildPrompt: (n) =>
          `${n}\n\nOrganize a clean aisle-by-aisle restock plan (dry staples before chilled/fresh), suggest seasonal value picks and smart swaps, and highlight well-reviewed nearby supermarkets, fresh markets, or wholesale/delivery options with verified public URLs, locations, opening & closing hours, public phone/WhatsApp contacts if listed, current value days/offers, and approach tips.`,
      },
      {
        id: 'budget_smart',
        label: 'Best Value & Bulk',
        shortHint: 'Stretch budget across markets & offers',
        buildPrompt: (n) =>
          `${n}\n\nOptimize for total cost and freshness: separate items best bought in bulk vs local fresh markets, highlight value days/offers, and include practical shopping order.`,
      },
      {
        id: 'quick_order',
        label: 'Fast Pre-Order / Delivery',
        shortHint: 'WhatsApp/app stores & best morning slots',
        buildPrompt: (n) =>
          `${n}\n\nHighlight reliable stores supporting phone/WhatsApp pre-order or doorstep delivery in that neighborhood, with public links, contact details, hours, and best slots for fresh stock.`,
      },
    ],
  },

  diet: {
    id: 'diet',
    heading: 'Shape Your Meal Plan',
    privacyNote: 'Zero medical or personal hints—keep food preferences neutral.',
    missingRequiredMessage: 'Enter the city or neighborhood to build your narrative.',
    fields: DIET_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'area')),
    buildTitle: (v) => {
      const area = getStr(v, 'area');
      return area ? `Meals & Dining: ${area.slice(0, 34)}` : 'Meals & Local Food';
    },
    buildNarrative: (v) => {
      const setting = labelFor(DIET_FIELDS, 'setting', getStr(v, 'setting')).toLowerCase();
      const area = getStr(v, 'area') || 'my area';
      const effort = labelFor(DIET_FIELDS, 'effort', getStr(v, 'effort')).toLowerCase();
      const windows = labelsFor(DIET_FIELDS, 'windows', getArr(v, 'windows'));
      const style = labelsFor(DIET_FIELDS, 'style', getArr(v, 'style'));
      const note = getStr(v, 'note');
      return [
        `Plan practical meal options for ${setting} around ${area} with ${effort}.`,
        windows.length > 0 ? `Meal windows: ${windows.join(', ')}.` : '',
        style.length > 0 ? `General food preferences: ${style.join(', ')}.` : '',
        note ? `Additional preference: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'rotation_spots',
        label: 'Rotation & Local Spots',
        shortHint: 'Meal rhythm + hygienic nearby eateries',
        buildPrompt: (n) =>
          `${n}\n\nSuggest simple balanced meal rotations plus well-reviewed, hygienic nearby dining halls, outlets, or tiffin services. For each spot include: verified public URLs, location details, opening & closing hours, public phone/WhatsApp contacts if listed, what is best about it, best time to eat, any verified offers/combos, how to approach, and genuine public image URLs when available.`,
      },
      {
        id: 'dining_only',
        label: 'Best Nearby Eateries',
        shortHint: 'Signature dishes, fresh hours & deals',
        buildPrompt: (n) =>
          `${n}\n\nFocus strictly on trusted nearby dining halls, clean food joints, and meal services—covering what each is best known for, quiet vs fresh batch timings, verified links/hours/contacts, current combo/thali value, and takeaway/dine-in approach.`,
      },
      {
        id: 'simple_prep',
        label: 'Low-Effort Rotation',
        shortHint: 'Quick balanced structure & smart swaps',
        buildPrompt: (n) =>
          `${n}\n\nBuild a repeatable, low-effort meal structure with simple swaps and hydration rhythm, plus 2–3 reliable nearby fallback outlets when cooking isn't convenient.`,
      },
    ],
  },

  custom: {
    id: 'custom',
    heading: 'Shape Your Idea',
    privacyNote: 'Keep the summary purpose-neutral—omit names or sensitive identifiers.',
    missingRequiredMessage: 'Enter a short topic and brief idea description to build your narrative.',
    fields: CUSTOM_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'title') && getStr(v, 'idea')),
    buildTitle: (v) => getStr(v, 'title') || 'Custom Project',
    buildNarrative: (v) => {
      const title = getStr(v, 'title');
      const focus = labelFor(CUSTOM_FIELDS, 'focus', getStr(v, 'focus')).toLowerCase();
      const area = getStr(v, 'area');
      const horizon = labelFor(CUSTOM_FIELDS, 'horizon', getStr(v, 'horizon')).toLowerCase();
      const idea = getStr(v, 'idea');
      return [
        title ? `Goal: ${title.replace(/\.$/, '')}.` : '',
        `Approach: ${focus} with a ${horizon} timeline${area ? ` around ${area}` : ''}.`,
        idea ? `${idea.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'compare',
        label: 'Options & Trade-Offs',
        shortHint: 'Balanced comparison + fallback path',
        buildPrompt: (n) =>
          `${n}\n\nCompare viable real-world options with clear pros, cons, costs, and trade-offs. Include verified public links or locations wherever relevant and recommend a practical primary path plus one backup.`,
      },
      {
        id: 'step_plan',
        label: 'Actionable Roadmap',
        shortHint: 'Sequence, milestones & key checks',
        buildPrompt: (n) =>
          `${n}\n\nBreak this down into a clear, realistic sequence with prerequisites, decision checkpoints, timing buffers, and common mistakes to avoid.`,
      },
      {
        id: 'reality_check',
        label: 'Live Reality Check',
        shortHint: 'Verify real facts, hours & availability',
        buildPrompt: (n) =>
          `${n}\n\nGather verified, up-to-date real-world facts, availability, hours, and official public links related to this goal, separating confirmed details from open assumptions.`,
      },
    ],
  },
};

/**
 * Reusable strict Trips blueprint schema suffix used when redrawing an existing
 * trip thread via "More Clarity -> Redraw Plan" so the moving 3D dashboard layout
 * (including Plan A/B stay stickers, flippable transit, and weather-tinted stops)
 * is preserved cleanly.
 */
export const TRIPS_BLUEPRINT_REDRAW_SUFFIX = `OUTPUT FORMAT — STRUCTURED TRIPS BLUEPRINT (STRICT, COPY-SAFE):
Rewrite the updated plan using these exact markers so the entire Trips dashboard redraws cleanly in the same layout (preserve unchanged sections, update only what needs changing):

=== ALERTS ===
ALERT: <Category> | <Date or window> | <Short title> | <2-line explanation & local verification reminder> | <Official HTTPS URL or blank>

=== TRANSIT ===
(Max 3 viable modes; include both outbound & return legs.)
MODE: <Car | Bus | Train | Flight>
TITLE: <Headline>
TOP_PICK: <Yes — reason | No>
OUTBOUND_ROUTE: <From → To incl. transfers>
OUTBOUND_TIME: <Duration or departure/arrival times>
OUTBOUND_COST: <Cost; for Car include km & ₹/km>
RETURN_ROUTE: <To → From incl. transfers>
RETURN_TIME: <Duration or departure/arrival times>
RETURN_COST: <Return cost>
DETAIL: <Airport transit time / total km & rate / transfer instructions>
LINK: <Verified HTTPS booking URL or omit>

=== STAY: Below Budget ===
NAME: <Stay name>
PRICE: <Approx nightly rate>
AREA: <Neighborhood / distance>
PLANS: <Plan A | Plan B | Plan A, Plan B — only plans close & easy to commute to>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & rating>
INCLUDED: <Included>
EXCLUDED: <Excluded>
EXTRA: Basic stay option
SUMMARY: <1-2 line reality check vs stated budget>
IMAGE: <Verified HTTPS URL or omit>
CONTACT: <Public phone or omit>
LINK: <Official HTTPS URL or omit>
BOOK_LINKS: <Up to 2 safe HTTPS links as Label|https://... separated by ;>

=== STAY: Within Budget ===
NAME: <Stay name>
PRICE: <Approx nightly rate>
AREA: <Neighborhood / distance>
PLANS: <Plan A | Plan B | Plan A, Plan B — only plans close & easy to commute to>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & rating>
INCLUDED: <Included>
EXCLUDED: <Excluded>
EXTRA: <Balanced perks>
SUMMARY: <1-2 line reality check vs stated budget>
IMAGE: <Verified HTTPS URL or omit>
CONTACT: <Public phone or omit>
LINK: <Official HTTPS URL or omit>
BOOK_LINKS: <Up to 2 safe HTTPS links as Label|https://... separated by ;>

=== STAY: Slightly Above Budget ===
NAME: <Resort / upgraded stay name>
PRICE: <Approx nightly rate>
AREA: <Neighborhood / setting>
PLANS: <Plan A | Plan B | Plan A, Plan B — only plans close & easy to commute to>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & rating>
INCLUDED: <Base inclusions>
EXCLUDED: <Minor exclusions if any>
EXTRA: <Extra features gained: meals, campfire, pool/bar, views>
SUMMARY: <1-2 line pitch showing why stretching gives noticeably more>
IMAGE: <Verified HTTPS URL or omit>
CONTACT: <Public phone or omit>
LINK: <Official HTTPS URL or omit>
BOOK_LINKS: <Up to 2 safe HTTPS links as Label|https://... separated by ;>

=== PLAN: Plan A — <Short Catchy Name> ===
STOP: <Day> | <Time> | <Location> | <Duration> | <Weather> | <What to do> | <Food to try> | <Watch out> | <Optional HTTPS image> | <Optional HTTPS link>

=== PLAN: Plan B — <Short Catchy Name> ===
STOP: <Day> | <Time> | <Location> | <Duration> | <Weather> | <What to do> | <Food to try> | <Watch out> | <Optional HTTPS image> | <Optional HTTPS link>

=== EXPLORE ===
ITEM: <Title> | <Location> | <Category> | <Why not to miss> | <Cost & time> | <Optional HTTPS image> | <Optional HTTPS link>

=== CONTACTS & LINKS ===
LINK: <Label> | <Verified official HTTPS URL>
PHONE: <Label> | <Public phone number>

Only include verified official/trusted HTTPS URLs (no shorteners, http://, affiliates, or guessed links).`;
