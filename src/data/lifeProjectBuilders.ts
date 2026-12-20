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
    label: 'What are you looking to buy?',
    kind: 'text',
    required: true,
    fullWidth: true,
    placeholder: 'e.g., cotton t-shirts, quiet room cooler, everyday fragrance',
    defaultValue: '',
  },
  {
    key: 'area',
    label: 'City / Area',
    kind: 'text',
    required: true,
    placeholder: 'e.g., South Bengaluru',
    defaultValue: '',
  },
  {
    key: 'channel',
    label: 'Where to Buy',
    kind: 'segmented',
    options: [
      { id: 'both', label: 'Local & Online' },
      { id: 'local', label: 'Local Shops' },
      { id: 'online', label: 'Online Only' },
    ],
    defaultValue: 'both',
  },
  {
    key: 'tierFocus',
    label: 'Price & Quality Scope',
    kind: 'cards',
    fullWidth: true,
    options: [
      { id: 'all', label: 'All Tiers', subtitle: 'Compare entry, balanced mid-range & premium' },
      { id: 'value', label: 'Value First', subtitle: 'Strongest quality per cost spent' },
      { id: 'balanced', label: 'Balanced Mid', subtitle: 'Reliable everyday durability & finish' },
      { id: 'premium', label: 'Premium', subtitle: 'Top build quality, longevity & finish' },
    ],
    defaultValue: 'all',
  },
  {
    key: 'priorities',
    label: 'What Matters Most',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'durability', label: 'Durability' },
      { id: 'warranty', label: 'Easy warranty / returns' },
      { id: 'offers', label: 'Current offers' },
      { id: 'in_stock', label: 'Available immediately' },
      { id: 'low_maint', label: 'Low maintenance' },
    ],
    defaultValue: ['durability', 'warranty'],
  },
  {
    key: 'note',
    label: 'Any quick preference?',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Matte finish, neutral colors, compact size',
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
    privacyNote: 'Keep selections neutral—buying capability stays private locally.',
    missingRequiredMessage: 'Enter what you want to buy and the city/area to build your narrative.',
    fields: SHOPPING_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'items') && getStr(v, 'area')),
    buildTitle: (v) => {
      const items = getStr(v, 'items');
      return items ? `Buyer's Choice: ${items.slice(0, 48)}` : "Buyer's Choice";
    },
    buildNarrative: (v) => {
      const items = getStr(v, 'items') || 'the requested items';
      const area = getStr(v, 'area') || 'my area';
      const channel = labelFor(SHOPPING_FIELDS, 'channel', getStr(v, 'channel')).toLowerCase();
      const tier = labelFor(SHOPPING_FIELDS, 'tierFocus', getStr(v, 'tierFocus'));
      const priorities = labelsFor(SHOPPING_FIELDS, 'priorities', getArr(v, 'priorities'));
      const note = getStr(v, 'note');
      return [
        `I am looking for ${items} around ${area} via ${channel} options.`,
        `Scope focus: ${tier}.`,
        priorities.length > 0 ? `Key priorities: ${priorities.join(', ')}.` : '',
        note ? `Additional preference: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'all_tiers',
        label: 'All Tiers & Ratings',
        shortHint: 'Entry · Mid-range · Premium with verified links',
        buildPrompt: (n) =>
          `${n}\n\nBreak down ALL worthwhile product types/categories across Entry/Budget, Balanced Mid-Range, and Premium tiers. Rate each on durability, real performance, and value. Include verified public product/store URLs, local shop locations, opening hours, public contact/WhatsApp numbers if listed, current offers, how to approach (walk-in/call/order/returns), and genuine direct public image URLs when available.`,
      },
      {
        id: 'value_matrix',
        label: 'Value Comparison',
        shortHint: 'Side-by-side trade-offs & warranty check',
        buildPrompt: (n) =>
          `${n}\n\nProvide a crisp side-by-side comparison focusing on value per cost, real-world longevity, common pitfalls to avoid, warranty/return terms, and verified store URLs or local availability.`,
      },
      {
        id: 'quick_shortlist',
        label: 'Fast Shortlist',
        shortHint: 'Top 3 picks to check or buy quickly',
        buildPrompt: (n) =>
          `${n}\n\nRecommend a focused shortlist of top 3 reliable options across tiers, explaining why each wins, where to verify stock quickly (public URLs, hours, contact info), and one smart alternative if out of stock.`,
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
        label: 'Full Reality Check',
        shortHint: 'Fares · Stay market · Live passes · Weather & food · Reads',
        buildPrompt: (n) =>
          `${n}

Include every section below as its own === CARD: ... === block with concrete numbers and live web checks:
1) LIVE ALERTS & PASSES (TAG: Live Alert): Check the latest real-time updates (including rules added in the last few days/weeks) for the destination and every suggested site—mandatory e-passes, vehicle/entry permits, timed slot bookings, road closures, maintenance, festivals, strikes, or new local restrictions on these travel dates. Clearly state if a pass must be carried/booked in advance with its official portal URL.
2) TRANSIT & APPROXIMATE PRICES (separate card per viable mode—cab, bus, train, flight, self-drive): Attach an approximate fare range (per person AND group total when relevant), duration, reliability, weekend surge note, and official booking URL to every single option.
3) STAY AREAS & MARKET REALITY (separate card per recommended area): Give approximate nightly rent/price ranges (low to high) for budget stays/hostels, serviced apartments/homestays, mid-range hotels, and resorts. Explicitly compare what my budget tier can realistically afford vs. what the area is actually charging right now (floor, ceiling, peak spikes), with public links/contacts if verified.
4) DAY-BY-DAY FLOW: Smooth itinerary with opening/closing hours, approximate entry/activity costs, crowd-avoidance windows, and travel buffers.
5) WEATHER & FOOD REALITY: Expected weather/conditions and packing cues for those exact dates, plus local food availability, typical meal cost ranges, water/hygiene notes, and early closing times.
6) WATCH-OUTS: Practical ground warnings (cash-only stretches, weak mobile signal, steep/rough roads, parking rules, local scams).
7) ADDITIONAL READS (TAG: Reads): End with ONLY verified, official, trusted HTTPS links (e.g., government/e-pass portals, official tourism boards, transit operators, reputable major news outlets). Never append untrusted blogs, shortened links, affiliate URLs, or guessed URLs—omit the link if unsure.`,
      },
      {
        id: 'transit_stays',
        label: 'Fares, Stays & Passes',
        shortHint: 'Transit prices · Apartments vs resorts · Live pass check',
        buildPrompt: (n) =>
          `${n}

Focus on actionable pricing and live rules using separate === CARD: ... === blocks:
1) LIVE ALERTS & PASSES (TAG: Live Alert): Check recent changes (last few days/weeks) for mandatory e-passes, permits, entry restrictions, or road closures affecting the travel dates, with official HTTPS portal links only if verified.
2) TRANSIT OPTIONS WITH PRICES: Compare cab, bus, train, flight, and self-drive options—include approximate fare range, travel time, reliability, and official HTTPS booking URL for EVERY option (omit if unverified).
3) STAY & RENT COMPARISON: For the top 2–3 areas, list approximate nightly rates (low–high) across budget stays, serviced apartments/homestays, mid-range hotels, and resorts. Explicitly explain what fits my budget vs. what is actually happening in the local market right now.
4) WEATHER, FOOD & WATCH-OUTS: Brief snapshot of expected weather, typical meal prices, key cautions, and backup options.
5) ADDITIONAL READS (TAG: Reads): End with ONLY verified official/trusted HTTPS portals and major-outlet advisories (never untrusted blogs, shorteners, affiliate links, or fabricated URLs).`,
      },
      {
        id: 'relaxed_flow',
        label: 'Unhurried Day Flow',
        shortHint: 'Low-fatigue schedule · Costs · Live restrictions & weather',
        buildPrompt: (n) =>
          `${n}

Design a calm, low-fatigue day-by-day plan using separate === CARD: ... === blocks:
- LIVE ALERTS & PASSES (TAG: Live Alert): Verify any newly introduced e-passes, timed entries, closures, or restrictions for these dates.
- TRANSIT & STAY COST SNAPSHOT: Approximate fares for each recommended transit mode (cab/bus/train) and nightly stay ranges across apartments, budget stays, hotels, and resorts—comparing affordability vs. current market rates.
- DAY-BY-DAY FLOW: Realistic buffers, opening/closing hours, approximate entry fees, quiet visit windows, and meal breaks with typical meal cost.
- WEATHER, FOOD & WATCH-OUTS: Dates-specific weather, food/water tips, rain/delay indoor swaps, and ground cautions.
- ADDITIONAL READS (TAG: Reads): End with ONLY verified official/trusted HTTPS pass portals, advisories, and major-outlet reads (never untrusted, shortened, affiliate, or fabricated URLs).`,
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
