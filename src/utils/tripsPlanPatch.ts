import type { StayAnchorInsight } from '../types/planner';

export type TargetPlanScope = 'planA' | 'planB' | 'both';

export interface ZeroPiiStayAnchorInput {
  destination: string;
  tripWindow?: string;
  stayName: string;
  stayArea?: string;
  stayTierLabel?: string;
  stayPrice?: string;
  stayPerks?: string[];
  stayCommuteNote?: string;
  plansOnlyText: string;
}

const STOP_WORDS = new Set([
  'plan',
  'stop',
  'time',
  'trip',
  'good',
  'best',
  'very',
  'have',
  'has',
  'with',
  'from',
  'that',
  'this',
  'your',
  'there',
  'here',
  'what',
  'when',
  'where',
  'which',
  'does',
  'will',
  'would',
  'could',
  'should',
  'enough',
  'right',
  'today',
  'morning',
  'afternoon',
  'evening',
  'night',
  'hour',
  'hours',
  'mins',
  'minutes',
  'visit',
  'view',
  'spot',
  'place',
  'town',
  'city',
  'road',
  'main',
  'area',
  'near',
  'back',
  'home',
  'rest',
  'food',
  'lunch',
  'dinner',
  'break',
  'drive',
  'walk',
  'check',
  'stay',
  'resort',
  'hotel',
  'better',
  'option',
  'other',
  'water',
  'worth',
  'going',
]);

function splitTopLevelSections(raw: string): string[] {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D]/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
    .replace(/^```[a-zA-Z]*\n([\s\S]*?)\n```$/m, '$1')
    .replace(
      /^[ \t]*(?:#{1,4}\s*|\*{1,2})?(===\s*[^=\n]+?)(?:\s*=+)?(?:\*{1,2})?[ \t]*$/gm,
      '$1 ===',
    )
    .split(/(?=^===\s*(?:STAY_INSIGHT|ALERTS|TRANSIT|STAY:|PLAN:|EXPLORE|CONTACTS\s*&\s*LINKS))/im)
    .map((s) => s.trim())
    .filter(Boolean);
}

function getPlanLetter(sectionHeader: string): 'A' | 'B' | null {
  if (!/^===\s*PLAN:/i.test(sectionHeader)) return null;
  if (/^===\s*PLAN:\s*Plan\s*A\b/i.test(sectionHeader)) return 'A';
  if (/^===\s*PLAN:\s*Plan\s*B\b/i.test(sectionHeader)) return 'B';
  return null;
}

function extractLocationTokens(planSection: string): Set<string> {
  const tokens = new Set<string>();
  const lines = planSection.split('\n').slice(1);
  for (const raw of lines) {
    const line = raw.trim().replace(/^[-*•]\s+/, '');
    const m = line.match(/^STOP:\s*(.+)$/i);
    if (!m) continue;
    const fields = m[1].split('|').map((s) => s.trim());
    const location = fields[2] || '';
    const todo = fields[5] || '';
    for (const w of `${location} ${todo}`.toLowerCase().split(/[^a-z0-9]+/)) {
      if (w.length >= 4 && !STOP_WORDS.has(w)) {
        tokens.add(w);
      }
    }
  }
  return tokens;
}

/**
 * Detects whether a user's question or Gemini's quick answer applies to
 * Plan A only, Plan B only, or both plans inside a structured Trips blueprint.
 */
export function detectAffectedPlanScope(
  queryAndAnswerText: string,
  currentPlanText: string,
): TargetPlanScope {
  const text = queryAndAnswerText.toLowerCase();
  const mentionsA = /\bplan\s*a\b/.test(text);
  const mentionsB = /\bplan\s*b\b/.test(text);
  if (mentionsA && !mentionsB) return 'planA';
  if (mentionsB && !mentionsA) return 'planB';
  if (mentionsA && mentionsB) return 'both';

  const sections = splitTopLevelSections(currentPlanText);
  const planSections = sections.filter((s) => /^===\s*PLAN:/i.test(s.split('\n')[0] || ''));
  const planA =
    planSections.find((s) => getPlanLetter(s.split('\n')[0] || '') === 'A') || planSections[0];
  const planB =
    planSections.find((s) => getPlanLetter(s.split('\n')[0] || '') === 'B') || planSections[1];

  if (!planA && !planB) return 'both';
  if (planA && !planB) return 'planA';
  if (!planA && planB) return 'planB';

  const tokensA = extractLocationTokens(planA);
  const tokensB = extractLocationTokens(planB);
  const queryWords = Array.from(
    new Set(
      text
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 4 && !STOP_WORDS.has(w)),
    ),
  );

  // Score unique-to-Plan-A vs unique-to-Plan-B location words higher
  let scoreA = 0;
  let scoreB = 0;
  for (const w of queryWords) {
    const inA = tokensA.has(w);
    const inB = tokensB.has(w);
    if (inA && !inB) scoreA += 2;
    else if (inB && !inA) scoreB += 2;
    else if (inA && inB) {
      scoreA += 0.25;
      scoreB += 0.25;
    }
  }

  if (scoreA > 0 && scoreB === 0) return 'planA';
  if (scoreB > 0 && scoreA === 0) return 'planB';
  if (scoreA >= scoreB + 2) return 'planA';
  if (scoreB >= scoreA + 2) return 'planB';
  return 'both';
}

export function formatPlanScopeLabel(scope: TargetPlanScope): string {
  if (scope === 'planA') return 'Plan A only';
  if (scope === 'planB') return 'Plan B only';
  return 'Entire trip plan';
}

/**
 * Guarantees that when refreshing Plan A only or Plan B only, ONLY that exact
 * === PLAN === section is replaced while Alerts, Transit, Stays, Explore,
 * Contacts & Links, and the unaffected plan stay byte-for-byte identical.
 */
export function spliceTargetedPlanUpdate(
  originalPlanText: string,
  incomingText: string,
  targetScope: TargetPlanScope,
): string {
  if (targetScope === 'both') return incomingText.trim();

  const targetLetter: 'A' | 'B' = targetScope === 'planA' ? 'A' : 'B';
  const origSections = splitTopLevelSections(originalPlanText);
  if (origSections.length === 0) return incomingText.trim();

  const findPlanIdx = (sections: string[], letter: 'A' | 'B'): number => {
    const explicit = sections.findIndex((s) => getPlanLetter(s.split('\n')[0] || '') === letter);
    if (explicit >= 0) return explicit;
    const planIndices = sections
      .map((s, idx) => (/^===\s*PLAN:/i.test(s.split('\n')[0] || '') ? idx : -1))
      .filter((i) => i >= 0);
    return letter === 'A' ? (planIndices[0] ?? -1) : (planIndices[1] ?? -1);
  };

  const targetOrigIdx = findPlanIdx(origSections, targetLetter);
  if (targetOrigIdx < 0) return incomingText.trim();

  const incomingClean = incomingText.replace(/\r\n/g, '\n').trim();
  const incomingSections = splitTopLevelSections(incomingClean);
  const incomingPlanIdx = findPlanIdx(incomingSections, targetLetter);

  if (incomingPlanIdx >= 0) {
    const nextSections = [...origSections];
    nextSections[targetOrigIdx] = incomingSections[incomingPlanIdx];
    return nextSections.join('\n\n');
  }

  // Fallback: if LLM returned just STOP: lines without repeating the header
  const stopLines = incomingClean
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^(?:[-*•]\s+)?STOP:/i.test(l));
  if (stopLines.length > 0) {
    const origHeader = origSections[targetOrigIdx].split('\n')[0] || `=== PLAN: Plan ${targetLetter} ===`;
    const nextSections = [...origSections];
    nextSections[targetOrigIdx] = [origHeader, ...stopLines].join('\n');
    return nextSections.join('\n\n');
  }

  return incomingClean;
}

/**
 * Deterministic ID for a stay option so switching hotels or restoring the standard itinerary is stable.
 */
export function buildStayId(tierKey: string, name: string): string {
  const normTier = (tierKey || 'within').trim().toLowerCase();
  const normName = (name || 'stay')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${normTier}::${normName || 'stay'}`;
}

/**
 * Extracts strictly the === PLAN: ... === sections from a Trips response so zero personal info
 * or unrelated sections ever leave in a background stay-anchor request.
 */
export function extractPlanSectionsOnly(rawText: string): string {
  const sections = splitTopLevelSections(rawText);
  return sections
    .filter((s) => /^===\s*PLAN:/i.test(s.split('\n')[0] || ''))
    .join('\n\n')
    .trim();
}

/**
 * Replaces ONLY the === PLAN: ... === blocks inside originalPlanText with the stay-anchored
 * plan blocks from incomingText, keeping Alerts, Transit, Stays, Explore, and Contacts untouched.
 */
export function spliceStayAnchoredPlans(
  originalPlanText: string,
  incomingText: string,
): string {
  const origSections = splitTopLevelSections(originalPlanText);
  const incomingPlanSections = splitTopLevelSections(incomingText).filter((s) =>
    /^===\s*PLAN:/i.test(s.split('\n')[0] || ''),
  );
  if (origSections.length === 0 || incomingPlanSections.length === 0) {
    return originalPlanText;
  }

  const firstPlanIdx = origSections.findIndex((s) => /^===\s*PLAN:/i.test(s.split('\n')[0] || ''));
  if (firstPlanIdx < 0) return originalPlanText;

  const nonPlanBefore = origSections.slice(0, firstPlanIdx).filter((s) => !/^===\s*PLAN:/i.test(s.split('\n')[0] || ''));
  const nonPlanAfter = origSections.slice(firstPlanIdx).filter((s) => !/^===\s*PLAN:/i.test(s.split('\n')[0] || ''));

  return [...nonPlanBefore, ...incomingPlanSections, ...nonPlanAfter].join('\n\n');
}

/**
 * Parses the structured === STAY_INSIGHT === block returned by the stay-anchor rebuild prompt.
 */
export function parseStayAnchorInsight(rawText: string): StayAnchorInsight | undefined {
  const sections = splitTopLevelSections(rawText);
  const insightBlock = sections.find((s) => /^===\s*STAY_INSIGHT\s*===?$/i.test(s.split('\n')[0] || ''));
  if (!insightBlock) return undefined;

  const lines = insightBlock.split('\n').slice(1);
  let timeVerdict: string | undefined;
  let nightSafety: string | undefined;
  let returnCutoff: string | undefined;
  let nightlife: string | undefined;
  const tips: string[] = [];

  for (const raw of lines) {
    const line = raw.trim().replace(/^[-*•]\s+/, '');
    if (!line) continue;
    const m = line.match(/^\*{0,2}([A-Za-z_ ]+)\*{0,2}:\s*(.+)$/);
    if (!m) continue;
    const key = m[1].trim().toUpperCase().replace(/\s+/g, '_');
    const val = m[2].replace(/\*\*/g, '').trim();
    if (!val || /^(none|n\/a|blank|omit|-)$/i.test(val)) continue;

    if (key === 'TIME_VERDICT' || key === 'TIME_MANAGEMENT' || key === 'TIME') {
      timeVerdict = val;
    } else if (key === 'NIGHT_SAFETY' || key === 'SAFETY') {
      nightSafety = val;
    } else if (key === 'RETURN_CUTOFF' || key === 'SAFE_RETURN_BY' || key === 'CUTOFF') {
      returnCutoff = val;
    } else if (key === 'NIGHTLIFE' || key === 'NEARBY_NIGHTLIFE' || key === 'EVENINGS') {
      nightlife = val;
    } else if (key === 'TIP' || key === 'SMART_TIP' || key === 'TIPS') {
      if (tips.length < 4) tips.push(val);
    }
  }

  if (!timeVerdict && !nightSafety && !returnCutoff && !nightlife && tips.length === 0) {
    return undefined;
  }

  return { timeVerdict, nightSafety, returnCutoff, nightlife, tips };
}

/**
 * Shared Zero-PII prompt builder for re-anchoring a trip's itinerary & timeline around one preferred stay.
 * Contains strictly trip geography, selected hotel details, and itinerary stops — zero user personal profile data.
 */
export function buildZeroPiiStayAnchorPrompt(input: ZeroPiiStayAnchorInput): string {
  const perks = (input.stayPerks || []).filter(Boolean).slice(0, 6).join(', ');
  const stayMeta = [
    `Name: ${input.stayName}`,
    input.stayArea ? `Area: ${input.stayArea}` : null,
    input.stayTierLabel ? `Tier: ${input.stayTierLabel}` : null,
    input.stayPrice ? `Approx rate: ${input.stayPrice}` : null,
    perks ? `Amenities: ${perks}` : null,
    input.stayCommuteNote ? `Baseline commute note: ${input.stayCommuteNote}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  return [
    'STAY-ANCHORED ITINERARY RE-OPTIMIZATION (ZERO PERSONAL DATA — TRIP LOGISTICS ONLY)',
    '',
    `DESTINATION: ${input.destination || 'Selected trip destination'}`,
    ...(input.tripWindow ? [`TRIP WINDOW: ${input.tripWindow}`] : []),
    '',
    'SELECTED PREFERRED HOTEL / STAY:',
    stayMeta,
    '',
    'CURRENT STANDARD ITINERARY (RE-OPTIMIZE AROUND THE HOTEL ABOVE):',
    input.plansOnlyText,
    '',
    'GOAL:',
    'Re-order and fine-tune the itinerary (keeping the same Plan A / Plan B structure and calendar dates) so staying at THIS exact hotel gives the smartest use of time, zero unnecessary backtracking, strong daylight & night-travel safety, and practical nearby evening/nightlife suggestions.',
    '',
    'STRICT INTELLIGENCE RULES:',
    '- Cluster stops geographically around this hotel so each day flows naturally with minimal back-and-forth transit.',
    '- Preserve the arrival clock-start (no sightseeing before reaching the destination; night arrival = check-in/dinner only) and treat the final End Date as a complete full day AND night before overnight return to reach home the next morning. ALWAYS use exact clock start–end time slots like `8:00 AM – 10:00 AM` — NEVER vague labels like "Morning", "Afternoon", "Evening", or "Night".',
    '- Include realistic departure time FROM this hotel (note commute in Stop 1 Watch Out or What to do) and avoid wasting long midday round-trips back to the hotel if it is far from the sights (explicitly mention when an afternoon rest break IS convenient if central).',
    '- Schedule remote hills, ghats, waterfalls, beaches, or poorly lit stretches in safe daylight hours and set clear evening return-to-hotel cutoffs.',
    '- Explicitly tell the traveler whether night travel back to this hotel is safe (lighting, cab/auto availability, traffic) and name nearby nightlife, late cafes, live music, sunset walks, or calm resort evening spots close to THIS hotel.',
    '- NEVER omit travel time or kilometers between consecutive stops: every STOP line MUST include the 11th field with travel mode + exact duration + approximate distance in km (e.g. `Cab · 25 min · 9 km`, `Walk · 8 min · 0.6 km`, `Cab · 1 hr 15 min · 38 km`, or `End of day — Cab · 20 min · 7 km back to hotel`).',
    '- Do NOT regenerate Alerts, Transit, Stays, Explore, or Contacts & Links.',
    '',
    'OUTPUT FORMAT (STRICT, EXACT MARKERS):',
    '=== STAY_INSIGHT ===',
    'TIME_VERDICT: <1-2 lines on time saved / km reduced / route flow / whether midday hotel rest breaks make sense from this stay>',
    'NIGHT_SAFETY: <1-2 lines on whether night travel back to this hotel is safe (roads, lighting, late cab availability)>',
    'RETURN_CUTOFF: <Short safe return target e.g. 8:30 PM from outer sights · 10:30 PM near town>',
    'NIGHTLIFE: <1-2 lines naming nearby nightlife, beach clubs, bars, night markets, late cafes, or quiet evening vibe close to this stay>',
    'TIP: <Small high-signal stay-specific tip 1>',
    'TIP: <Small high-signal stay-specific tip 2>',
    '',
    '=== PLAN: Plan A — <Short Catchy Name> ===',
    'STOP: <Date e.g. 22/6/2026> | <Exact clock range e.g. 8:00 AM – 10:00 AM> | <Location> | <Duration> | <Weather> | <What to do> | <Local food to try> | <Watch out / safety / hotel-return tip> | <blank> | <Optional verified HTTPS URL or blank> | <Commute to next stop: Mode · Duration · km e.g. Cab · 25 min · 9 km / Walk · 8 min · 0.6 km / End of day — Cab · 20 min · 7 km back to hotel>',
    '',
    '(Include === PLAN: Plan B — ... === as well if Plan B is present in the standard itinerary above.)',
  ].join('\n');
}

/**
 * Returns the permanent ordered list of stay-anchored itinerary snapshots (Snapshot 2, 3, ...),
 * seamlessly synthesizing entries from legacy stayAnchoredPlans for existing trips.
 */
export function getOrderedItinerarySnapshots(record: {
  itinerarySnapshots?: Array<{
    snapshotId?: string;
    snapshotNumber?: number;
    stayId: string;
    stayName: string;
    stayArea?: string;
    stayPrice?: string;
    stayTierLabel?: string;
    planSectionsText: string;
    insight?: StayAnchorInsight;
    escalationRecordId: string;
    updatedAt: string;
  }>;
  stayAnchoredPlans?: Record<
    string,
    {
      snapshotId?: string;
      snapshotNumber?: number;
      stayId: string;
      stayName: string;
      stayArea?: string;
      stayPrice?: string;
      stayTierLabel?: string;
      planSectionsText: string;
      insight?: StayAnchorInsight;
      escalationRecordId: string;
      updatedAt: string;
    }
  >;
}): Array<{
  snapshotId: string;
  snapshotNumber: number;
  stayId: string;
  stayName: string;
  stayArea?: string;
  stayPrice?: string;
  stayTierLabel?: string;
  planSectionsText: string;
  insight?: StayAnchorInsight;
  escalationRecordId: string;
  updatedAt: string;
}> {
  if (record.itinerarySnapshots && record.itinerarySnapshots.length > 0) {
    return [...record.itinerarySnapshots]
      .map((snap, idx) => ({
        ...snap,
        snapshotId: snap.snapshotId || `legacy-${snap.stayId}-${idx}`,
        snapshotNumber: snap.snapshotNumber ?? idx + 2,
      }))
      .sort((a, b) => a.snapshotNumber - b.snapshotNumber);
  }

  const legacyValues = Object.values(record.stayAnchoredPlans || {});
  if (legacyValues.length === 0) return [];
  return [...legacyValues]
    .sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime())
    .map((snap, idx) => ({
      ...snap,
      snapshotId: snap.snapshotId || `legacy-${snap.stayId}-${idx}`,
      snapshotNumber: snap.snapshotNumber ?? idx + 2,
    }));
}

/**
 * Extracts strictly the === EXPLORE === section from an incoming model response.
 */
export function extractExploreSectionOnly(rawText: string): string {
  const sections = splitTopLevelSections(rawText);
  const block = sections.find((s) => /^===\s*EXPLORE\b/i.test(s.split('\n')[0] || ''));
  return block ? block.trim() : '';
}

/**
 * Replaces ONLY the === EXPLORE === section inside originalPlanText, preserving Tabs 1 & 2
 * (ALERTS, TRANSIT, STAY, PLAN) and CONTACTS & LINKS byte-for-byte.
 */
export function spliceExploreSection(
  originalPlanText: string,
  incomingText: string,
): string {
  const origSections = splitTopLevelSections(originalPlanText);
  const newExploreBlock = extractExploreSectionOnly(incomingText);
  if (origSections.length === 0 || !newExploreBlock) {
    return originalPlanText;
  }

  const exploreIdx = origSections.findIndex((s) => /^===\s*EXPLORE\b/i.test(s.split('\n')[0] || ''));
  if (exploreIdx >= 0) {
    return [
      ...origSections.slice(0, exploreIdx),
      newExploreBlock,
      ...origSections.slice(exploreIdx + 1),
    ].join('\n\n');
  }

  const contactsIdx = origSections.findIndex((s) =>
    /^===\s*CONTACTS\s*&\s*LINKS/i.test(s.split('\n')[0] || ''),
  );
  if (contactsIdx >= 0) {
    return [
      ...origSections.slice(0, contactsIdx),
      newExploreBlock,
      ...origSections.slice(contactsIdx),
    ].join('\n\n');
  }

  return [...origSections, newExploreBlock].join('\n\n');
}

/**
 * Minimal zero-PII prompt to fetch verified official HTTPS links and public phone/WhatsApp contacts
 * strictly for the What to Explore items in Tab 3 without altering Tabs 1 or 2.
 */
export function buildZeroPiiExploreRefreshPrompt(input: {
  destination: string;
  items: Array<{ title: string; location?: string; category?: string; why?: string; cost?: string }>;
}): string {
  const listed = input.items
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.title}${item.location ? ` (${item.location})` : ''}${
          item.category ? ` [${item.category}]` : ''
        }${item.cost ? ` — ${item.cost}` : ''}${item.why ? ` · ${item.why}` : ''}`,
    )
    .join('\n');

  return [
    'REFRESH "WHAT TO EXPLORE" WITH VERIFIED OFFICIAL LINKS & PUBLIC CONTACT NUMBERS (ZERO PERSONAL DATA)',
    '',
    `DESTINATION: ${input.destination || 'Trip destination'}`,
    '',
    'EXISTING EXPLORE HIGHLIGHTS TO ENRICH (KEEP EVERY ITEM, ADD LINK + PUBLIC CONTACT):',
    listed || '(None listed — provide 6 to 8 destination-signature attractions with verified official links and public contact numbers.)',
    '',
    'STRICT OUTPUT FORMAT — RETURN ONLY === EXPLORE === (NO OTHER SECTIONS):',
    '=== EXPLORE ===',
    'ITEM: <Title> | <Area / location> | <Category> | <1-2 punchy lines on why must-do> | <Approx cost & best time / duration> | <blank> | <Verified official HTTPS URL or blank> | <Public phone / WhatsApp number with country code if verified, otherwise blank>',
    '',
    'RULES:',
    '- Do NOT include ALERTS, TRANSIT, STAY, PLAN, or CONTACTS & LINKS sections.',
    '- Include official booking/tourism/venue HTTPS URLs whenever verified (never shorteners, http://, affiliates, or fabricated URLs).',
    '- Include real public enquiry/booking/office phone or WhatsApp numbers when publicly listed; leave the 8th field blank if unknown rather than guessing.',
  ].join('\n');
}

