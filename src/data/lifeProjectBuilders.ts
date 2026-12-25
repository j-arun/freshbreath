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

function formatTripDateWithYear(raw: string): string {
  if (!raw) return '';
  const parsed = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return raw;
  const readable = parsed.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const dmy = `${parsed.getDate()}/${parsed.getMonth() + 1}/${parsed.getFullYear()}`;
  return `${readable} (${dmy})`;
}

function addDaysToIsoDate(raw: string, daysToAdd: number): string {
  if (!raw) return '';
  const parsed = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  parsed.setDate(parsed.getDate() + daysToAdd);
  const y = parsed.getFullYear();
  const m = String(parsed.getMonth() + 1).padStart(2, '0');
  const d = String(parsed.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysInclusive(startRaw: string, endRaw: string): number | null {
  if (!startRaw || !endRaw) return null;
  const s = new Date(`${startRaw}T00:00:00`);
  const e = new Date(`${endRaw}T00:00:00`);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return null;
  const diff = Math.round((e.getTime() - s.getTime()) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff + 1 : null;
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
    placeholder: 'e.g., Puma shoe, cooling glass, wireless ergonomic mouse',
    defaultValue: '',
  },
  {
    key: 'purpose',
    label: 'Why do you need this? (2–3 lines)',
    kind: 'textarea',
    required: true,
    fullWidth: true,
    placeholder:
      'e.g., Casual walking, daily use, going to office. Need something cool and breathable on my feet, very comfortable all day, and sharp looking.',
    defaultValue: '',
  },
  {
    key: 'area',
    label: 'Area / Pincode (optional)',
    kind: 'text',
    placeholder: 'e.g., 560038 / Indiranagar, Bengaluru',
    hint: 'Helps suggest realistic 10–15 min apps & pre-fills Stage 2 nearby stores',
    defaultValue: '',
  },
  {
    key: 'itemCode',
    label: 'Item Code / Size / Variant (optional)',
    kind: 'text',
    placeholder: 'e.g., UK 8, SKU / model code, medium frame',
    defaultValue: '',
  },
  {
    key: 'budget',
    label: 'Rough Budget (optional)',
    kind: 'text',
    placeholder: 'e.g., ₹2,500 – ₹4,500',
    hint: 'Keeps suggestions realistic without skipping great upgrades',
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
    label: 'Journey Start Date (Leave Origin)',
    kind: 'date',
    defaultValue: '',
  },
  {
    key: 'startTime',
    label: 'Departure Time from Origin',
    kind: 'time',
    defaultValue: '06:00',
  },
  {
    key: 'arriveDate',
    label: 'Reach Destination Date (optional)',
    kind: 'date',
    defaultValue: '',
  },
  {
    key: 'arriveTime',
    label: 'Reach Destination By (Clock Starts Here)',
    kind: 'time',
    defaultValue: '',
  },
  {
    key: 'endDate',
    label: 'Last Full Day at Destination (incl. Night)',
    kind: 'date',
    defaultValue: '',
  },
  {
    key: 'returnHomeTime',
    label: 'Back Home By (Next Morning)',
    kind: 'time',
    defaultValue: '07:00',
  },
  {
    key: 'days',
    label: 'Duration (Days, if End Date blank)',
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
    key: 'stayAmenities',
    label: 'Stay Vibe & Must-Haves (click what you want)',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'campfire', label: 'Campfire' },
      { id: 'pool', label: 'Swimming Pool' },
      { id: 'party_alcohol', label: 'Alcohol / Party Allowed' },
      { id: 'meals', label: 'Food / Meals Included' },
      { id: 'entertainment', label: 'Nearby Entertainment' },
      { id: 'scenic', label: 'Scenic View' },
      { id: 'couples_two', label: 'Couples / 2-Guest Friendly' },
      { id: 'lawn_balcony', label: 'Private Lawn / Balcony' },
      { id: 'parking', label: 'Parking' },
      { id: 'spa', label: 'Spa' },
      { id: 'veg_hotel_resort', label: 'Vegetarian Hotel / Resort' },
    ],
    defaultValue: [],
  },
  {
    key: 'stayAvoid',
    label: 'Skip / Avoid at Stay',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'no_spa', label: 'Skip Spa' },
      { id: 'no_remote', label: 'Avoid Remote / Bad Roads' },
      { id: 'no_dorms', label: 'No Shared Dorms' },
      { id: 'no_noisy', label: 'Avoid Noisy Clubs' },
    ],
    defaultValue: [],
  },
  {
    key: 'stayRequirement',
    label: 'Extra Stay Requirement (optional)',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Campfire + music allowed, good dinner & breakfast, easy cab access',
    hint: 'Sent directly so Below / On Par / Little More stay picks match your exact vibe',
    defaultValue: '',
  },
  {
    key: 'exploreCategories',
    label: 'What to Explore (pick your vibes)',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'party_nightlife', label: 'Party & Nightlife' },
      { id: 'beaches_seashores', label: 'Beaches & Seashores' },
      { id: 'cruise_casino', label: 'Cruise Parties & Floating Casinos' },
      { id: 'veg_food', label: 'Good Vegetarian Hotels / Dining' },
      { id: 'heritage_culture', label: 'Heritage Forts & Culture' },
      { id: 'temples', label: 'Temples' },
      { id: 'pilgrimage_places', label: 'Pilgrimage Places' },
      { id: 'adventure_water', label: 'Adventure & Water Sports' },
      { id: 'local_food', label: 'Iconic Local Food & Cafes' },
      { id: 'markets_shopping', label: 'Markets & Shopping' },
      { id: 'viewpoints_nature', label: 'Viewpoints & Nature' },
      { id: 'scenic_valleys', label: 'Scenic Valleys' },
      { id: 'waterfalls', label: 'Waterfalls' },
      { id: 'trekking', label: 'Trekking & Trails' },
      { id: 'special_attractions', label: 'Special Attractions (Toy Train, Ropeway, etc.)' },
      { id: 'live_music', label: 'Live Music, Lounges & Pubs' },
      { id: 'family_fun', label: 'Family / Group Fun Activities' },
      { id: 'sunset_relax', label: 'Sunset Spots & Relaxation' },
    ],
    defaultValue: [],
  },
  {
    key: 'exploreCustom',
    label: 'Specific Explore Ideas (comma-separated, optional)',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., night party cruise / floating casino ship, sea shores, pure veg restaurants, heritage forts, parasailing',
    hint: 'Add anything comma-separated so What to Explore includes signature, fun experiences — not generic spots',
    defaultValue: '',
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
      { id: 'trails_waterfalls', label: 'Valleys, waterfalls & trek conditions' },
      { id: 'special_attractions_focus', label: 'Special area attractions (booking & timings)' },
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
// 7. MEDICAL HELP (internal id: 'medicines' kept for saved thread compatibility)
// ---------------------------------------------------------------------------
const MEDICINES_FIELDS: BuilderFieldDef[] = [
  {
    key: 'area',
    label: 'Exact Landmark / Mall / Street Address',
    kind: 'text',
    required: true,
    placeholder: 'e.g., Gopalan Innovation Mall, BTM Layout 2nd Stage',
    hint: 'Enter a Google Maps–registered mall, street name, junction, or full address (no pincode needed)',
    defaultValue: '',
  },
  {
    key: 'city',
    label: 'Neighborhood & City',
    kind: 'text',
    placeholder: 'e.g., BTM Layout, Bengaluru',
    hint: 'Keeps hospitals & pharmacies strictly within a few km of you',
    defaultValue: '',
  },
  {
    key: 'country',
    label: 'Country / Region (default India)',
    kind: 'text',
    placeholder: 'India (override if searching elsewhere)',
    defaultValue: 'India',
  },
  {
    key: 'urgency',
    label: 'Urgency',
    kind: 'segmented',
    options: [
      { id: 'emergency', label: 'Emergency / Now' },
      { id: 'today', label: 'Needed Today' },
      { id: 'routine', label: 'Keep Handy / Refill' },
    ],
    defaultValue: 'today',
  },
  {
    key: 'specialties',
    label: 'Hospital Focus (Optional)',
    kind: 'chips',
    fullWidth: true,
    options: [
      { id: 'er_trauma', label: '24×7 ER & Trauma' },
      { id: 'cardiac', label: 'Cardiac' },
      { id: 'maternity_peds', label: 'Maternity & Pediatrics' },
      { id: 'ortho', label: 'Orthopedics' },
      { id: 'neuro', label: 'Neurology' },
      { id: 'pharmacy_only', label: '24×7 Medical Shops' },
    ],
    defaultValue: ['er_trauma', 'pharmacy_only'],
  },
  {
    key: 'note',
    label: 'Extra note / generic item (optional)',
    kind: 'text',
    fullWidth: true,
    placeholder: 'e.g., Need ambulance availability confirmed, wheelchair access, online medicine delivery',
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
    heading: 'Tell Us What You Need (Stage 1)',
    privacyNote: 'First pick the right variant — no noisy shop lists or guessed prices until you click Dig Deep.',
    missingRequiredMessage: 'Enter the item name and 2–3 lines on why you need it.',
    fields: SHOPPING_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'items') && getStr(v, 'purpose')),
    buildTitle: (v) => {
      const items = getStr(v, 'items');
      const code = getStr(v, 'itemCode');
      const suffix = code ? ` (${code.slice(0, 16)})` : '';
      return items ? `Buyer's Choice: ${items.slice(0, 40)}${suffix}` : "Buyer's Choice";
    },
    buildNarrative: (v) => {
      const items = getStr(v, 'items') || 'the requested item';
      const purpose = getStr(v, 'purpose');
      const area = getStr(v, 'area');
      const itemCode = getStr(v, 'itemCode');
      const budget = getStr(v, 'budget');
      return [
        `I am looking to buy: ${items}${itemCode ? ` (size/code/variant: ${itemCode})` : ''}.`,
        purpose ? `Why I need this: ${purpose.replace(/\.$/, '')}.` : '',
        budget ? `Rough budget range: ${budget}.` : '',
        area ? `Area / pincode (for honest quick-commerce check only, NOT shop listings yet): ${area}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'discover_variants',
        label: 'Stage 1: Discover 3–4 Variants',
        shortHint: 'Best-matching models, honest quick-commerce tip, then Dig Deep',
        buildPrompt: (n) =>
          `${n}\n\nSTAGE 1 — PRODUCT DISCOVERY ONLY (NO SHOP LISTS, NO FAKE LIVE PRICES):\nHelp me pick the RIGHT variant first before searching shops. Suggest 3 to 4 concrete models/variants that genuinely match my purpose (include stronger rival brands if they fit better). Do NOT list retail shops, fake live discounts, promo expiry dates, or invented MRP numbers — give only honest typical price ranges. Honestly advise whether 10–15 minute quick-commerce apps (Blinkit, Zepto, Swiggy Instamart) are realistic for this item category/pincode.\n\nOUTPUT FORMAT — BUYER'S CHOICE v3 STAGE 1 (STRICT, COPY-SAFE):\nDo NOT write long paragraphs. Format every section using these exact plain-text markers:\n\n=== CHANNEL_NOTE ===\nQUICK_COMMERCE: <Yes — <apps/channel to try> | Maybe — <basic variants only> | No — <why not realistic for this item>>\nBEST_APPROACH: <1-2 crisp sentences advising how to narrow & try this category smartly>\nAVOID_TRAP: <1 crisp sentence on the #1 mistake buyers make in this category>\n\n=== ALERTS ===\nALERT: <Category: Fit / Sizing Trap | Comfort Warning | Fake / Duplicate Risk | Spec Watch> | <Before Choosing> | <Short crisp title> | <Exact thing to check or avoid> | <Official HTTPS URL or blank>\n\n=== VARIANTS ===\nNAME: <Exact model / variant name>\nBRAND: <Brand name>\nCODE: <Model/article code if reliably known, else blank>\nTIER: <Best Overall | Best Comfort | Best Value | Smart Stretch>\nBUDGET_RANGE: <Honest typical price range e.g. Typically ₹2,800–₹4,200 — check live>\nWHY_IT_FITS: <1-2 crisp sentences linking directly to my stated purpose>\nPROS: <Pro 1> ; <Pro 2> ; <Pro 3>\nWATCH_OUT: <Honest trade-off: sizing/width, heat, durability, break-in, or fake risk>\nQUICK_COMMERCE: <Yes — <app note> | No — <why>>\nLINK: <Verified official brand/category/search HTTPS URL>\n(Repeat NAME: ... block for 3 to 4 variants.)\n\n=== CONTACTS & LINKS ===\nLINK: <Label> | <Verified official HTTPS URL>\n\nStrictly trusted HTTPS URLs only — never fabricate URLs or use shorteners.`,
      },
      {
        id: 'full_advisor',
        label: 'Legacy: Online vs. Store (v2)',
        shortHint: 'Direct single-step comparison with online & offline picks',
        buildPrompt: (n) =>
          `${n}\n\nCompare online platforms and reputable walk-in stores directly with Buy-Safe alerts and verified HTTPS links. Write "Check live" whenever exact price, stock, or promo expiry is not confirmed.\n\nOUTPUT FORMAT — STRUCTURED BUYER'S CHOICE BLUEPRINT (STRICT, COPY-SAFE):\n\n=== VERDICT ===\nONLINE_WEIGHT: <e.g. 50%>\nOFFLINE_WEIGHT: <e.g. 50%>\nONLINE_RATING: <e.g. 4.2/5>\nOFFLINE_RATING: <e.g. 4.5/5>\nBEST_CHANNEL: <Online | Offline Store | Both — Depends on Need>\nWHY: <1-2 crisp sentences>\nBUDGET_VERDICT: <Fits Budget | Stretch Recommended | Check Live Price>\nSTRETCH_TIP: <Optional>\nSAVE_TIP: <Optional>\n\n=== ALERTS ===\nALERT: <Category> | <Window> | <Short title> | <Exact check> | <Official HTTPS URL or blank>\n\n=== ONLINE ===\nSTORE: <Platform>\nITEM: <Exact model>\nCODE: <Code if known>\nQTY: <1 Unit / size>\nTOP_PICK: <Yes — reason | No>\nRATING: <Note>\nPRICE: <Range or Check live>\nMRP: <If known>\nDISCOUNT: <Check live offers>\nDELIVERY: <Realistic ETA>\nQUICK_COMMERCE: <Yes | No>\nAUTH_CHECK: <Verification check>\nLINK: <Verified HTTPS URL>\n\n=== OFFLINE ===\nSTORE: <Shop name>\nITEM: <Exact model>\nCODE: <Code if known>\nQTY: <1 Unit / size>\nTOP_PICK: <Yes — reason | No>\nAREA: <Area>\nHOURS: <Typical hours>\nRATING: <Approx rating>\nPRICE: <Range or Check in store>\nMRP: <If known>\nOFFER: <Ask in store>\nOFFER_VALID: <Confirm in store>\nCHECK_IN_STORE: <What to inspect>\nCONTACT: <Public phone or omit>\nLINK: <Verified HTTPS URL>\n\n=== CONTACTS & LINKS ===\nLINK: <Label> | <Verified official HTTPS URL>\nPHONE: <Label> | <Public phone number>`,
      },
      {
        id: 'fake_proof_walkin',
        label: 'Authenticity & Fit Check',
        shortHint: 'Counterfeit traps, sizing warnings & authorized buying',
        buildPrompt: (n) =>
          `${n}\n\nFocus strictly on finding 3 to 4 genuine, durable, authentic variants that avoid counterfeit/lookalike traps and poor-fit regret. Emphasize fit/sizing checks, material quality, article/serial verification, and honest quick-commerce guidance.\n\nUse the EXACT Buyer's Choice v3 Stage 1 markers: === CHANNEL_NOTE ===, === ALERTS ===, === VARIANTS === (3–4 concrete blocks with NAME/BRAND/CODE/TIER/BUDGET_RANGE/WHY_IT_FITS/PROS/WATCH_OUT/QUICK_COMMERCE/LINK), and === CONTACTS & LINKS ===. Strictly trusted HTTPS URLs only.`,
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
      const startRaw = getStr(v, 'startDate');
      const start = formatTripDateWithYear(startRaw);
      const startTime = formatReadableTime(getStr(v, 'startTime'));
      const arriveRaw = getStr(v, 'arriveDate') || startRaw;
      const arriveDateFmt = formatTripDateWithYear(arriveRaw);
      const arriveTime = formatReadableTime(getStr(v, 'arriveTime'));
      const endRaw = getStr(v, 'endDate');
      const endDateFmt = formatTripDateWithYear(endRaw);
      const returnHomeRaw = endRaw
        ? addDaysToIsoDate(endRaw, 1)
        : startRaw
          ? addDaysToIsoDate(startRaw, getNum(v, 'days', 3))
          : '';
      const returnHomeFmt = formatTripDateWithYear(returnHomeRaw);
      const returnHomeTime = formatReadableTime(getStr(v, 'returnHomeTime'));
      const computedDays =
        endRaw && arriveRaw ? diffDaysInclusive(arriveRaw, endRaw) : null;
      const days = computedDays ?? getNum(v, 'days', 3);
      const count = getNum(v, 'groupCount', 2);
      const pace = labelFor(TRIPS_FIELDS, 'pace', getStr(v, 'pace')).toLowerCase();
      const budget = labelFor(TRIPS_FIELDS, 'budgetTier', getStr(v, 'budgetTier')).toLowerCase();
      const nightlyBudget = getStr(v, 'maxNightlyBudget');
      const transitModes = labelsFor(TRIPS_FIELDS, 'transitModes', getArr(v, 'transitModes'));
      const stayTypes = labelsFor(TRIPS_FIELDS, 'stayTypes', getArr(v, 'stayTypes'));
      const stayAmenities = labelsFor(TRIPS_FIELDS, 'stayAmenities', getArr(v, 'stayAmenities'));
      const stayAvoid = labelsFor(TRIPS_FIELDS, 'stayAvoid', getArr(v, 'stayAvoid'));
      const stayRequirement = getStr(v, 'stayRequirement');
      const exploreCategoryIds = getArr(v, 'exploreCategories');
      const exploreCategories = labelsFor(TRIPS_FIELDS, 'exploreCategories', exploreCategoryIds);
      const exploreCustom = getStr(v, 'exploreCustom');
      const wantsFoodInExplore =
        exploreCategoryIds.includes('veg_food') ||
        exploreCategoryIds.includes('local_food') ||
        /\b(food|veg|vegetarian|non[- ]?veg|restaurant|restaurants|hotel|dining|cafe|cafes|buffet|street food|eat)\b/i.test(
          exploreCustom,
        );
      const priorityIds = getArr(v, 'priorities');
      const priorities = labelsFor(TRIPS_FIELDS, 'priorities', priorityIds);
      const wantsSpecialAttractions =
        exploreCategoryIds.includes('special_attractions') ||
        priorityIds.includes('special_attractions_focus');
      const note = getStr(v, 'note');
      const checkedOn = new Date().toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      });
      const timingDetails: string[] = [];
      if (arriveDateFmt || arriveTime) {
        timingDetails.push(
          `TARGET DESTINATION ARRIVAL (ON-GROUND CLOCK STARTS HERE): ${arriveDateFmt || 'arrival day'}${arriveTime ? ` around ${arriveTime}` : ''}. Do NOT schedule sightseeing before I arrive in ${dest}; if arriving in the evening/night, plan only check-in, dinner, or a light nearby walk that night and start full sightseeing the next morning.`,
        );
      }
      if (endDateFmt || returnHomeFmt || returnHomeTime) {
        timingDetails.push(
          `END DATE & OVERNIGHT RETURN RULE: ${endDateFmt ? `Treat ${endDateFmt} as a COMPLETE full day AND night at ${dest} (right through evening/dinner/nightlife).` : `Treat the final trip day as a COMPLETE full day AND night at ${dest}.`} Schedule overnight return travel so I am back home in ${origin}${returnHomeFmt ? ` on ${returnHomeFmt} morning` : ' the next morning'}${returnHomeTime ? ` by ${returnHomeTime}` : ''}.`,
        );
      }
      return [
        `I am planning a ${days}-day trip from ${origin} to ${dest}${start ? ` leaving ${origin} on ${start}` : ''}${startTime ? ` at ${startTime}` : ''}${endDateFmt ? ` with last full day + night on ${endDateFmt}` : ''} for ${count} ${count === 1 ? 'traveler' : 'travelers'} (real-time check as of ${checkedOn}).`,
        ...timingDetails,
        `Schedule every STOP using exact clock time ranges (never vague Morning/Afternoon/Evening labels) and include exact travel duration AND distance in km between every consecutive stop.`,
        `Preferred pace is ${pace} with a ${budget} spend tier${nightlyBudget ? ` and target stay budget around ${nightlyBudget}` : ''}.`,
        transitModes.length > 0 ? `Explore these travel modes (pick up to 3 best viable ones for this route & budget): ${transitModes.join(', ')}.` : '',
        stayTypes.length > 0 ? `Compare approximate nightly rates for: ${stayTypes.join(', ')}.` : '',
        stayAmenities.length > 0 ? `Preferred stay vibe & amenities: ${stayAmenities.join(', ')}.` : '',
        stayAvoid.length > 0 ? `Do NOT prioritize / avoid at stay: ${stayAvoid.join(', ')}.` : '',
        stayRequirement ? `Extra stay requirement: ${stayRequirement.replace(/\.$/, '')}.` : '',
        exploreCategories.length > 0 ? `What to explore — prioritize these vibes & signature local experiences: ${exploreCategories.join(', ')}.` : '',
        wantsSpecialAttractions
          ? `SPECIAL ATTRACTIONS TO DISCOVER FOR ${dest.toUpperCase()}: Actively identify the unique, iconic attraction(s) this destination is specifically famous for (for example, a heritage toy train in Ooty/Darjeeling, cable car/ropeway, houseboat, boat cruise, safari, light show, or signature ride) — do not stop at generic sightseeing. Include exact timings, advance booking window, approximate ticket price, official booking link, and practical tips for each.`
          : '',
        exploreCustom ? `Specific explore ideas to definitely cover: ${exploreCustom.replace(/\.$/, '')}.` : '',
        !wantsFoodInExplore
          ? 'Do NOT include food, restaurants, cafes, or dining spots in the EXPLORE section unless explicitly requested.'
          : '',
        priorities.length > 0 ? `Must cover: ${priorities.join(', ')}.` : '',
        note ? `Additional preference: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'full_reality',
        label: 'Full Trip Blueprint (v3)',
        shortHint: '3-tab multi-stay · tailored signature Explore picks · full alerts & links',
        buildPrompt: (n) =>
          `${n}

STRICT STAY & BUDGET BAND RULES (TRIPS v2):
- Suggest real, well-known properties matching the requested stay vibes/amenities and strictly respecting any skip/avoid items.
- Use repeated NAME: blocks inside each stay tier:
  - Below Budget: 1–3 options ~20%–40% under target nightly rate.
  - On Par: 2–3 best-matching options within ±10% of target nightly rate.
  - Little More: 1–3 upgraded options strictly capped at +10% to +30% MAX above target nightly rate (never double!). State the exact extra perks gained.
- Write honest approximate ranges (e.g. "~₹3,800–₹4,400 / night · check live") rather than fake guaranteed tariffs.

OUTPUT FORMAT — STRUCTURED TRIPS v2 BLUEPRINT (STRICT, COPY-SAFE):
Use these exact plain-text markers so every section renders in dedicated visual cards. Do NOT write long prose paragraphs.

=== ALERTS ===
ALERT: <Category e.g. Weather · Watch | Safety · Alert | Scarcity · Watch | Pass Required | Prerequisite> | <Date or window> | <Short crisp title> | <2-line explanation of what to watch out for or confirm locally> | <Official portal HTTPS URL if verified, else blank>

=== TRANSIT ===
(NO vague durations like "10–15 hrs" alone! Use real search-grounded schedules for the exact travel dates. BUS: give EXACTLY 2 named omnibus/operator options per direction with exact boarding point & drop point. TRAIN: give specific real train name + number, exact boarding station e.g. Bengaluru Cantonment/KSR/Yesvantpur, exact Dep → Arr time & operating days. FLIGHT: give specific flight(s) for that day plus day-before/day-after option if smarter, AND ALWAYS set BUFFER_TIP with a 4–5 hr door-to-airport buffer incl. exact leave-home time.)
MODE: <Car | Bus | Train | Flight>
TITLE: <Short headline>
TOP_PICK: <Yes — brief reason | No>
OUTBOUND_ROUTE: <Short From → To summary incl. boarding hub & transfers>
OUTBOUND_TIME: <Exact Dep → Arr window e.g. 9:00 PM → 6:45 AM (9h 45m)>
OUTBOUND_COST: <Approx cost range; for Car include km & ₹/km>
OUTBOUND_OPT: <Operator/Train#/Flight# & Name> | <Exact boarding → Exact drop> | <Exact Dep → Arr time + day> | <Approx fare & class> | <Short note e.g. Daily / Day-before option / Verify live>
OUTBOUND_OPT: <(Repeat for 2nd option — 2 required for Bus; 1–2 for Train/Flight)>
RETURN_ROUTE: <Short To → From summary incl. boarding hub & transfers>
RETURN_TIME: <Exact return Dep → Arr window>
RETURN_COST: <Return cost or round-trip estimate>
RETURN_OPT: <Operator/Train#/Flight# & Name> | <Exact return boarding → Exact drop> | <Exact Dep → Arr time + day> | <Approx fare & class> | <Short note>
RETURN_OPT: <(Repeat for 2nd return option — 2 required for Bus; 1–2 for Train/Flight)>
BUFFER_TIP: <For Flight ALWAYS state 4–5 hr door-to-airport buffer incl. leave-home time; for Bus/Train state reporting buffer & last-mile>
DETAIL: <Key practical tip>
LINK: <Verified official HTTPS booking URL; omit if unsure>
(Repeat MODE: ... block for each viable mode, max 3 cards total.)

=== STAY: Below Budget ===
(Repeat NAME: ... block for 1 to 3 options ~20–40% under budget.)
NAME: <Specific hotel / homestay / guesthouse name>
PRICE: <Approx nightly range · check live>
AREA: <Neighborhood / locality / distance from key spots>
PLANS: <Plan A | Plan B | Plan A, Plan B>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & approx rating>
MATCHED_PERKS: <Comma-separated requested amenities present here>
INCLUDED: <What IS included>
EXCLUDED: <What is traded off>
EXTRA: None — budget-first basic stay
SUMMARY: <Crisp 1-2 line reality check>
CONTACT: <Public phone/WhatsApp if verified; otherwise omit>
LINK: <Verified official stay HTTPS URL if known; otherwise omit>
BOOK_LINKS: <Up to 2 safe HTTPS links as Label|URL separated by ;>

=== STAY: On Par ===
(Repeat NAME: ... block for 2 to 3 options within ±10% of target budget.)
NAME: <Specific resort / homestay / hotel name>
PRICE: <Approx nightly range matching budget · check live>
AREA: <Neighborhood / locality / distance from key spots>
PLANS: <Plan A | Plan B | Plan A, Plan B>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & approx rating>
MATCHED_PERKS: <Comma-separated requested amenities present here>
INCLUDED: <Included amenities / meals>
EXCLUDED: <Minor exclusions if any>
EXTRA: <Balanced highlights at target budget>
SUMMARY: <Crisp 1-2 line explanation of fit>
CONTACT: <Public phone/WhatsApp if verified; otherwise omit>
LINK: <Verified official stay HTTPS URL if known; otherwise omit>
BOOK_LINKS: <Up to 2 safe HTTPS links as Label|URL separated by ;>

=== STAY: Little More ===
(Repeat NAME: ... block for 1 to 3 options strictly +10% to +30% MAX above target budget — never double!)
NAME: <Specific upgraded resort / estate stay name>
PRICE: <Approx nightly range +10–30% above budget · check live>
AREA: <Neighborhood / scenic setting>
PLANS: <Plan A | Plan B | Plan A, Plan B>
COMMUTE: <Short commute distance/time to matched plan start & stops>
RATING: <Type & approx rating>
MATCHED_PERKS: <Comma-separated requested amenities present here>
INCLUDED: <Base inclusions>
EXCLUDED: <Minor exclusions if any>
EXTRA: <EXACT extra features gained for this modest +10–30% stretch>
SUMMARY: <Crisp 1-2 line pitch showing value for this modest stretch>
CONTACT: <Public phone/WhatsApp if verified; otherwise omit>
LINK: <Verified official stay HTTPS URL if known; otherwise omit>
BOOK_LINKS: <Up to 2 safe HTTPS links as Label|URL separated by ;>

=== PLAN: Plan A — <Short Catchy Name> ===
(Top pick #1: Complete end-to-end timeline. Start the ON-GROUND sightseeing clock strictly AFTER reaching the destination at the stated Target Arrival Date & Time — if arriving at night, only plan check-in/dinner/light nearby walk that night and start full sightseeing the next morning. Treat the End Date as a COMPLETE full day AND night at the destination, then schedule overnight return travel so the traveler is back home on End Date + 1 morning. Target 6 to 10 STOP entries. Use real D/M/YYYY calendar dates like 22/6/2026, ALWAYS give exact clock start–end time slots like 8:00 AM – 10:00 AM — NEVER vague labels like "Morning", "Afternoon", or "Evening". The 11th field is MANDATORY on every STOP and MUST include travel mode + duration + distance in km e.g. "Cab · 25 min · 9 km", "Walk · 8 min · 0.6 km", "Cab · 1 hr 15 min · 42 km", or "End of day — Cab · 22 min · 8 km back to hotel".)
STOP: <Date e.g. 22/6/2026> | <Exact clock range e.g. 8:00 AM – 10:00 AM> | <Location / Stop name> | <Duration> | <Weather e.g. Sunny · 28°C / Misty & Cold · 14°C / Light Rain · 19°C> | <What to do in under 16 words> | <Local food to try here> | <Watch out for / tip> | <Optional verified HTTPS image URL or blank> | <Optional verified HTTPS link URL or blank> | <Commute to next stop: Mode · Duration · km e.g. Cab · 25 min · 9 km / Walk · 8 min · 0.6 km / End of day — Cab · 20 min · 7 km back to stay>

=== PLAN: Plan B — <Short Catchy Name> ===
(Top pick #2: Alternative pace or route obeying the exact same arrival clock-start, full End Date + night, and next-morning home return rules. Target 6 to 10 STOP entries. NEVER use vague Morning/Afternoon/Evening labels — use exact clock ranges and mandatory Mode · Duration · km in the 11th field.)
STOP: <Date e.g. 22/6/2026> | <Exact clock range e.g. 8:00 AM – 10:00 AM> | <Location / Stop name> | <Duration> | <Weather> | <What to do> | <Local food to try> | <Watch out for / tip> | <Optional verified HTTPS image URL or blank> | <Optional verified HTTPS link URL or blank> | <Commute to next stop: Mode · Duration · km e.g. Cab · 25 min · 9 km / Walk · 8 min · 0.6 km / End of day — Cab · 20 min · 7 km back to stay>

=== EXPLORE ===
(List 6 to 10 concrete, FUN, destination-signature experiences — NO flat generic blurbs! Directly match every requested explore vibe and comma-separated idea. Include what the destination is genuinely famous for — e.g. offshore floating casino ships / night party cruises / yacht parties where applicable, specific party clubs, beaches/seashores, heritage forts/churches, and adventure/water sports with real venue or activity names. Do NOT include food, restaurants, cafes, or dining spots unless explicitly requested in the user's explore choices. Include BOTH a verified official/booking HTTPS URL in field 7 AND a public enquiry/booking phone or WhatsApp number with country code in field 8 whenever verified.)
ITEM: <Specific catchy title & venue/activity name> | <Exact area / location> | <Category matching user vibe> | <1-2 punchy lines on why it's uniquely fun or must-do> | <Approx cost & best time / duration> | <blank> | <Verified official HTTPS URL or blank> | <Public phone / WhatsApp number if verified, otherwise blank>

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
(Max 3 viable modes; NO vague "10–15 hrs" summaries. BUS: 2 named omnibus options per direction w/ boarding & drop points. TRAIN: named train # + exact boarding station + Dep→Arr. FLIGHT: day-specific flight + day-before/after note + 4–5 hr airport BUFFER_TIP.)
MODE: <Car | Bus | Train | Flight>
TITLE: <Headline>
TOP_PICK: <Yes — reason | No>
OUTBOUND_ROUTE: <Short From → To summary incl. transfers>
OUTBOUND_TIME: <Exact Dep → Arr window>
OUTBOUND_COST: <Cost; for Car include km & ₹/km>
OUTBOUND_OPT: <Operator/Train#/Flight#> | <Exact boarding → drop> | <Exact Dep → Arr + day> | <Fare & class> | <Note>
OUTBOUND_OPT: <(2nd option — mandatory for Bus)>
RETURN_ROUTE: <Short To → From summary incl. transfers>
RETURN_TIME: <Exact return Dep → Arr window>
RETURN_COST: <Return cost>
RETURN_OPT: <Operator/Train#/Flight#> | <Exact boarding → drop> | <Exact Dep → Arr + day> | <Fare & class> | <Note>
RETURN_OPT: <(2nd return option — mandatory for Bus)>
BUFFER_TIP: <4–5 hr airport buffer for Flight incl. leave-home time / reporting tip for Bus/Train>
DETAIL: <Total km & rate / transfer guidance>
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
ITEM: <Title> | <Location> | <Category> | <Why not to miss> | <Cost & time> | <Optional HTTPS image> | <Optional HTTPS link> | <Public phone / WhatsApp if verified, otherwise blank>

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
(Max 3 calmest viable modes; NO vague "10–15 hrs" summaries. BUS: 2 named omnibus options per direction w/ boarding & drop points. TRAIN: named train # + exact boarding station + Dep→Arr. FLIGHT: day-specific flight + day-before/after note + 4–5 hr airport BUFFER_TIP.)
MODE: <Car | Bus | Train | Flight>
TITLE: <Headline>
TOP_PICK: <Yes — reason | No>
OUTBOUND_ROUTE: <Short From → To summary incl. transfers>
OUTBOUND_TIME: <Exact Dep → Arr window>
OUTBOUND_COST: <Cost; for Car include km & ₹/km>
OUTBOUND_OPT: <Operator/Train#/Flight#> | <Exact boarding → drop> | <Exact Dep → Arr + day> | <Fare & class> | <Note>
OUTBOUND_OPT: <(2nd option — mandatory for Bus)>
RETURN_ROUTE: <Short To → From summary incl. transfers>
RETURN_TIME: <Exact return Dep → Arr window>
RETURN_COST: <Return cost>
RETURN_OPT: <Operator/Train#/Flight#> | <Exact boarding → drop> | <Exact Dep → Arr + day> | <Fare & class> | <Note>
RETURN_OPT: <(2nd return option — mandatory for Bus)>
BUFFER_TIP: <4–5 hr airport buffer for Flight incl. leave-home time / reporting tip for Bus/Train>
DETAIL: <Total km & rate / transfer guidance>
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
ITEM: <Title> | <Location> | <Category> | <Why not to miss> | <Cost & time> | <Optional HTTPS image> | <Optional HTTPS link> | <Public phone / WhatsApp if verified, otherwise blank>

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
    heading: 'Shape Medical Help Lookup',
    privacyNote: 'Anchored to your exact Google Maps landmark/address — India by default (override country above if needed).',
    missingRequiredMessage: 'Enter an exact registered landmark, mall, or street address to find truly nearby hospitals and 24×7 medical shops.',
    fields: MEDICINES_FIELDS,
    isReady: (v) => Boolean(getStr(v, 'area')),
    buildTitle: (v) => {
      const area = getStr(v, 'area');
      const city = getStr(v, 'city');
      if (area && city) return `Medical Help: ${area.slice(0, 26)}, ${city.slice(0, 20)}`;
      return area ? `Medical Help: ${area.slice(0, 38)}` : 'Medical Help';
    },
    buildNarrative: (v) => {
      const area = getStr(v, 'area') || 'my landmark';
      const city = getStr(v, 'city');
      const country = getStr(v, 'country') || 'India';
      const urgency = labelFor(MEDICINES_FIELDS, 'urgency', getStr(v, 'urgency'));
      const specialties = labelsFor(MEDICINES_FIELDS, 'specialties', getArr(v, 'specialties'));
      const note = getStr(v, 'note');
      return [
        `I need location-specific medical help strictly around this exact registered landmark/address: "${area}"${city ? `, ${city}` : ''}, ${country}.`,
        'Proximity & phone accuracy rule: Do NOT jump to distant hubs or suburbs 15–30 km away — list the 5 truly closest reputable hospitals (within ~1–8 km) and 4–5 closest 24×7 medical shops (within ~0.5–4 km), showing approximate distance in km. Provide ONLY real, verified public landline (with STD code) AND mobile/WhatsApp numbers (with +91) — never fabricate or guess digits.',
        urgency ? `Urgency: ${urgency}.` : '',
        specialties.length > 0 ? `Focus areas: ${specialties.join(', ')}.` : '',
        note ? `Additional note: ${note.replace(/\.$/, '')}.` : '',
      ]
        .filter(Boolean)
        .join(' ');
    },
    templates: [
      {
        id: 'full_medical_help',
        label: 'Hospitals, Ambulance & 24×7',
        shortHint: 'Closest 5 hospitals · Mobile & ER numbers · 24×7 shops',
        buildPrompt: (n) =>
          `${n}\n\nProvide location-specific Medical Help (India-first defaults 108/102/112 unless another country is specified above). Strictly keep hospitals within ~1–8 km and 24×7 medical shops within ~0.5–4 km of the exact landmark, stating ~km distance in every AREA line. Include === EMERGENCY === (COUNTRY, LOCATION, AMBULANCE_NUMBER, ALT_AMBULANCE, NATIONAL_EMERGENCY, NOTE), === HOSPITALS === (top 5 closest with NAME, AMBULANCE, EMERGENCY_PHONE, MOBILE, PHONE, HOW_TO_CONTACT, GOOD_AT, AREA, HOURS, LINK), === PHARMACIES === (4–5 open 24×7 shops with NAME, HOURS, AREA, MOBILE, PHONE, HOW_TO_ORDER, DELIVERY, LINK), === ONLINE_PHARMACY === (4–5 platforms with PLATFORM, DELIVERY, PRESCRIPTION, HOW_TO_ORDER, OFFER, LINK), === ALERTS ===, and === CONTACTS & LINKS ===. Use only verified official HTTPS links and real public landline/mobile numbers.`,
      },
      {
        id: 'emergency_first',
        label: 'Emergency & Ambulance First',
        shortHint: 'Closest 5 ERs, direct phone/mobile & ambulance check',
        buildPrompt: (n) =>
          `${n}\n\nPrioritize the 5 physically CLOSEST emergency hospitals (within ~1–8 km, state ~km distance from landmark), confirmed ambulance availability, and verified direct ER, mobile/WhatsApp, and reception numbers (default India 108/102/112 unless overridden). Never return hospitals from distant suburbs 15–30 km away or guess phone digits. Use the exact markers: === EMERGENCY ===, === HOSPITALS === (top 5), === PHARMACIES === (4–5 nearby 24×7), === ONLINE_PHARMACY ===, === ALERTS ===, and === CONTACTS & LINKS ===. Strictly trusted HTTPS URLs only.`,
      },
      {
        id: 'pharmacy_online',
        label: '24×7 Shops & Online Ordering',
        shortHint: 'Nearest open-anytime pharmacies & fastest app delivery',
        buildPrompt: (n) =>
          `${n}\n\nFocus on 4–5 open-24×7 medical shops closest to this exact landmark (within ~0.5–4 km, state ~km distance, verified mobile/WhatsApp & landline) and 4–5 trusted online medicine ordering platforms delivering here, while still listing the 5 closest nearby hospitals with ambulance status for safety. Use the exact markers: === EMERGENCY ===, === HOSPITALS === (top 5), === PHARMACIES ===, === ONLINE_PHARMACY ===, === ALERTS ===, and === CONTACTS & LINKS ===. Strictly trusted HTTPS URLs only.`,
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
(Max 3 viable modes; NO vague durations. BUS: 2 named omnibus options per direction w/ boarding & drop points. TRAIN: named train # + exact boarding station + Dep→Arr. FLIGHT: day-specific flight + day-before/after note + 4–5 hr airport BUFFER_TIP.)
MODE: <Car | Bus | Train | Flight>
TITLE: <Headline>
TOP_PICK: <Yes — reason | No>
OUTBOUND_ROUTE: <Short From → To summary incl. transfers>
OUTBOUND_TIME: <Exact Dep → Arr window>
OUTBOUND_COST: <Cost; for Car include km & ₹/km>
OUTBOUND_OPT: <Operator/Train#/Flight#> | <Exact boarding → drop> | <Exact Dep → Arr + day> | <Fare & class> | <Note>
OUTBOUND_OPT: <(2nd option — mandatory for Bus)>
RETURN_ROUTE: <Short To → From summary incl. transfers>
RETURN_TIME: <Exact return Dep → Arr window>
RETURN_COST: <Return cost>
RETURN_OPT: <Operator/Train#/Flight#> | <Exact boarding → drop> | <Exact Dep → Arr + day> | <Fare & class> | <Note>
RETURN_OPT: <(2nd return option — mandatory for Bus)>
BUFFER_TIP: <4–5 hr airport buffer for Flight incl. leave-home time / reporting tip for Bus/Train>
DETAIL: <Total km & rate / transfer guidance>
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
(On-ground clock starts strictly AFTER reaching the destination at the stated arrival date & time. Treat the End Date as a full day AND night, then overnight return to reach home the next morning. Use exact clock ranges like 8:00 AM – 10:00 AM — NEVER vague Morning/Afternoon/Evening labels. The 11th field is MANDATORY with Mode · Duration · km.)
STOP: <Date e.g. 22/6/2026> | <Exact clock range e.g. 8:00 AM – 10:00 AM> | <Location> | <Duration> | <Weather> | <What to do> | <Food to try> | <Watch out> | <Optional HTTPS image> | <Optional HTTPS link> | <Commute to next stop: Mode · Duration · km e.g. Cab · 25 min · 9 km / Walk · 8 min · 0.6 km / End of day — Cab · 20 min · 7 km back to stay>

=== PLAN: Plan B — <Short Catchy Name> ===
STOP: <Date e.g. 22/6/2026> | <Exact clock range e.g. 8:00 AM – 10:00 AM> | <Location> | <Duration> | <Weather> | <What to do> | <Food to try> | <Watch out> | <Optional HTTPS image> | <Optional HTTPS link> | <Commute to next stop: Mode · Duration · km e.g. Cab · 25 min · 9 km / Walk · 8 min · 0.6 km / End of day — Cab · 20 min · 7 km back to stay>

=== EXPLORE ===
ITEM: <Title> | <Location> | <Category> | <Why not to miss> | <Cost & time> | <Optional HTTPS image> | <Optional HTTPS link> | <Public phone / WhatsApp if verified, otherwise blank>

=== CONTACTS & LINKS ===
LINK: <Label> | <Verified official HTTPS URL>
PHONE: <Label> | <Public phone number>

Only include verified official/trusted HTTPS URLs (no shorteners, http://, affiliates, or guessed links).`;
