export type TargetPlanScope = 'planA' | 'planB' | 'both';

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
    .replace(/\r\n/g, '\n')
    .trim()
    .split(/(?=^===\s*(?:ALERTS|TRANSIT|STAY:|PLAN:|EXPLORE|CONTACTS\s*&\s*LINKS))/im)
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
