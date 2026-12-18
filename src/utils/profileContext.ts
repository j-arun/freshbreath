import { PROFILE_QUESTIONS, PROFILE_SECTIONS } from '../data/profileQuestions';
import {
  AnswerValue,
  AppOperatingMode,
  InferredProfileState,
  ProfileDraftState,
} from '../types/profile';

export function formatAnswerValue(value: AnswerValue | undefined): string {
  if (!value) return '';
  if (Array.isArray(value)) return value.join(', ');
  if (typeof value === 'object') {
    const entries = Object.entries(value).filter(([, v]) => typeof v === 'string' && v.trim().length > 0);
    return entries.map(([k, v]) => `${k}: ${v}`).join(' | ');
  }
  return value.trim();
}

export function isQuestionAnswered(
  questionId: string,
  answers: Record<string, AnswerValue>,
  skippedIds: string[],
): boolean {
  if (skippedIds.includes(questionId)) return false;
  const raw = answers[questionId];
  if (!raw) return false;
  if (Array.isArray(raw)) return raw.length > 0;
  if (typeof raw === 'object') {
    return Object.values(raw).some((v) => typeof v === 'string' && v.trim().length > 0);
  }
  return typeof raw === 'string' && raw.trim().length > 0;
}

export function computeProfileStats(draft: ProfileDraftState) {
  const total = PROFILE_QUESTIONS.length;
  let answered = 0;
  let skipped = 0;
  let privateOnlyCount = 0;

  for (const q of PROFILE_QUESTIONS) {
    if (draft.skippedIds.includes(q.id)) {
      skipped += 1;
    } else if (isQuestionAnswered(q.id, draft.answers, draft.skippedIds)) {
      answered += 1;
      if (q.privacyPolicy === 'private_only') {
        privateOnlyCount += 1;
      }
    }
  }

  const unanswered = total - answered - skipped;
  const completionPct = Math.round(((answered + skipped) / total) * 100);

  return {
    total,
    answered,
    skipped,
    unanswered,
    customCount: draft.customFacts.length,
    privateOnlyCount,
    completionPct,
  };
}

export function buildPrivateLocalPromptContext(
  draft: ProfileDraftState,
  options?: {
    mode?: AppOperatingMode;
    inferredProfile?: InferredProfileState;
  },
): string {
  const mode: AppOperatingMode = options?.mode === 'sensitive' ? 'sensitive' : 'normal';
  const inferredFacts = options?.inferredProfile?.facts ?? [];

  const lines: string[] = [
    mode === 'sensitive'
      ? '[MODE: SENSITIVE — USING COPY 1 (ORIGINAL EXPLICIT PROFILE) + COPY 2 (INFERRED KNOWLEDGE PROFILE) · STRICTLY LOCAL]'
      : '[MODE: NORMAL — USING COPY 1 (ORIGINAL EXPLICIT PROFILE) ONLY]',
    'Complete decrypted Copy 1 state of the user profile vault (organized by section):',
    '',
  ];

  let hasAny = false;
  const customBySection = new Map<string, typeof draft.customFacts>();
  for (const fact of draft.customFacts) {
    if (!fact.label.trim() || !fact.value.trim()) continue;
    const secKey = (fact.section?.trim() || 'Additional Personal Facts').toLowerCase();
    const list = customBySection.get(secKey) ?? [];
    list.push(fact);
    customBySection.set(secKey, list);
  }

  const consumedCustomKeys = new Set<string>();

  for (const section of PROFILE_SECTIONS) {
    const sectionQuestions = PROFILE_QUESTIONS.filter((q) => q.section === section.id);
    const matchingCustom = customBySection.get(section.title.toLowerCase()) ?? [];
    if (matchingCustom.length > 0) {
      consumedCustomKeys.add(section.title.toLowerCase());
    }

    const sectionLines: string[] = [];
    for (const q of sectionQuestions) {
      if (draft.skippedIds.includes(q.id)) continue;
      const formatted = formatAnswerValue(draft.answers[q.id]);
      if (!formatted) continue;
      hasAny = true;
      sectionLines.push(`  - Q${String(q.number).padStart(2, '0')} (${q.id} — ${q.prompt}): ${formatted}`);
    }

    for (const fact of matchingCustom) {
      hasAny = true;
      sectionLines.push(`  - Custom (${fact.label.trim()}): ${fact.value.trim()}`);
    }

    if (sectionLines.length > 0) {
      lines.push(`[Section ${section.indexLabel}: ${section.title}]`);
      lines.push(...sectionLines);
    }
  }

  for (const [secKey, facts] of customBySection.entries()) {
    if (consumedCustomKeys.has(secKey)) continue;
    const displaySection = facts[0]?.section?.trim() || 'Additional Personal Facts';
    hasAny = true;
    lines.push(`[Custom Section: ${displaySection}]`);
    for (const fact of facts) {
      lines.push(`  - (${fact.label.trim()}): ${fact.value.trim()}`);
    }
  }

  if (!hasAny) {
    lines.push('(No Copy 1 profile fields answered yet. Answer or update your profile so your Local LLM has explicit context.)');
  }

  if (mode === 'sensitive') {
    lines.push('');
    lines.push('[COPY 2 — INFERRED KNOWLEDGE PROFILE (LEARNED FROM PRIOR THREADS · STRICTLY LOCAL ONLY)]');
    if (inferredFacts.length === 0) {
      lines.push('(No inferred knowledge saved in Copy 2 yet.)');
    } else {
      for (const inf of inferredFacts) {
        lines.push(
          `  - [${inf.section}] ${inf.label}: ${inf.value} (confidence: ${inf.confidence}, week: ${inf.weekKey}, source: ${inf.sourceSummary})`,
        );
      }
    }
  }

  return lines.join('\n');
}

export function buildFullVaultStateForUpgrade(draft: ProfileDraftState): string {
  const lines: string[] = [];

  for (const section of PROFILE_SECTIONS) {
    lines.push(`### SECTION ${section.indexLabel}: ${section.title} (${section.subtitle})`);
    const sectionQuestions = PROFILE_QUESTIONS.filter((q) => q.section === section.id);
    for (const q of sectionQuestions) {
      const currentVal = formatAnswerValue(draft.answers[q.id]);
      const skipped = draft.skippedIds.includes(q.id);
      const opts = q.options ? ` | options: ${JSON.stringify(q.options)}` : '';
      const sub = q.subFields
        ? ` | subFields: ${q.subFields.map((s) => `${s.id} (${s.options.join(' / ')})`).join('; ')}`
        : '';
      lines.push(
        `- id="${q.id}" | prompt="${q.prompt}" | topic="${q.llmUsageHint}" | type="${q.inputType}" | current=${
          skipped ? '"[skipped]"' : currentVal ? JSON.stringify(currentVal) : '"(empty)"'
        }${opts}${sub}`,
      );
    }
    lines.push('');
  }

  lines.push('### EXISTING CUSTOM VAULT FACTS');
  if (draft.customFacts.length === 0) {
    lines.push('(None yet)');
  } else {
    for (const fact of draft.customFacts) {
      lines.push(
        `- factId="${fact.id}" | section="${fact.section?.trim() || 'Additional Personal Facts'}" | label="${fact.label}" | currentValue=${JSON.stringify(fact.value)} | privacyPolicy="${fact.privacyPolicy}"`,
      );
    }
  }

  return lines.join('\n');
}

function generalizeLocation(raw: string, fallback: string): string {
  const lower = raw.toLowerCase();
  if (!raw.trim()) return fallback;
  if (lower.includes('varanasi')) return 'a Tier-2 metro city in Uttar Pradesh';
  if (lower.includes('kumudipundi') || lower.includes('gummidipoondi')) {
    return 'a semi-urban town near Chennai in northern Tamil Nadu';
  }
  if (lower.includes('chennai')) return 'a major coastal metro in South India';
  if (lower.includes('bengaluru') || lower.includes('bangalore')) return 'a major tech metro in Karnataka';
  if (lower.includes('delhi')) return 'the NCR metro region';
  if (lower.includes('mumbai')) return 'a coastal western metro';
  return 'another Indian city/region (exact locality withheld)';
}

export interface ScrubbedDraftOptions {
  includeLiveLocations?: boolean;
  threadSummary?: string;
}

export function buildScrubbedEscalationDraft(
  draft: ProfileDraftState,
  options: ScrubbedDraftOptions = {},
): {
  promptText: string;
  redactions: Array<{ field: string; originalStatus: string; action: string }>;
} {
  const { includeLiveLocations = false, threadSummary } = options;
  const redactions: Array<{ field: string; originalStatus: string; action: string }> = [];

  const name = formatAnswerValue(draft.answers.preferred_name);
  if (name) {
    redactions.push({ field: 'Name / Alias', originalStatus: 'Provided', action: 'Removed completely' });
  }

  const rent = formatAnswerValue(draft.answers.monthly_rent);
  if (rent) {
    redactions.push({ field: 'Monthly Rent & Deposit', originalStatus: 'Provided', action: 'Withheld; generalized to rental exit notice only' });
  }

  const earlierWork = formatAnswerValue(draft.answers.earlier_workplace);
  if (earlierWork) {
    redactions.push({ field: 'Earlier Workplace', originalStatus: 'Provided', action: 'Removed employer & city history' });
  }

  const salary = formatAnswerValue(draft.answers.salary_drawn);
  if (salary) {
    redactions.push({ field: 'Salary Drawn', originalStatus: 'Provided', action: 'Replaced with budget posture only' });
  }

  const commitments = formatAnswerValue(draft.answers.financial_commitments);
  if (commitments) {
    redactions.push({ field: 'Financial Commitments (incl. Philanthropy)', originalStatus: 'Provided', action: 'Kept strictly inside local LLM' });
  }

  const familyParts = [
    formatAnswerValue(draft.answers.family_size),
    formatAnswerValue(draft.answers.living_with_whom),
    formatAnswerValue(draft.answers.brothers_count_context),
    formatAnswerValue(draft.answers.sisters_count_context),
  ].filter(Boolean);

  if (familyParts.length > 0) {
    redactions.push({
      field: 'Family & Sibling Details',
      originalStatus: `${familyParts.length} field(s) provided`,
      action: 'Stripped personal counts; kept generic support flag',
    });
  }

  const health = formatAnswerValue(draft.answers.health_climate_notes);
  if (health) {
    redactions.push({ field: 'Health / Climate Notes', originalStatus: 'Provided', action: 'Withheld from outbound prompt' });
  }

  const placesLived = formatAnswerValue(draft.answers.places_lived);
  if (placesLived) {
    redactions.push({ field: 'Residential History', originalStatus: 'Provided', action: 'Withheld from outbound prompt' });
  }

  const originRaw = formatAnswerValue(draft.answers.current_city);
  const destRaw = formatAnswerValue(draft.answers.base_location);

  if (originRaw) {
    redactions.push({
      field: 'Current City',
      originalStatus: originRaw,
      action: includeLiveLocations
        ? 'Kept public city name for live search (editable before send)'
        : 'Generalized to regional tier (editable before send)',
    });
  }
  if (destRaw) {
    redactions.push({
      field: 'Birthplace / Base Location',
      originalStatus: destRaw,
      action: includeLiveLocations
        ? 'Kept public city name for live search (editable before send)'
        : 'Generalized to regional tier (editable before send)',
    });
  }

  const originSafe = includeLiveLocations && originRaw
    ? originRaw
    : generalizeLocation(originRaw, 'an inland North Indian city');
  const destSafe = includeLiveLocations && destRaw
    ? destRaw
    : generalizeLocation(destRaw, 'a southern coastal town');

  const employment = formatAnswerValue(draft.answers.employment_status);
  const budget = formatAnswerValue(draft.answers.budget_comfort);
  const householdItems = Array.isArray(draft.answers.household_items)
    ? draft.answers.household_items
    : [];
  const twoWheeler = formatAnswerValue(draft.answers.two_wheeler);
  const hasTwoWheeler =
    twoWheeler && !twoWheeler.toLowerCase().startsWith('none') && !twoWheeler.toLowerCase().startsWith('no ');

  const constraints: string[] = [];
  if (employment) constraints.push(`work status: ${employment.toLowerCase()}`);
  if (householdItems.length > 0) {
    constraints.push(`household items to handle: ${householdItems.join(', ').toLowerCase()}`);
  }
  if (hasTwoWheeler) constraints.push('needs interstate two-wheeler transport/NOC guidance');
  if (budget) constraints.push(`cost preference: ${budget.split('—')[0].trim().toLowerCase()}`);

  const customSafe = draft.customFacts.filter((f) => f.privacyPolicy !== 'private_only');
  for (const f of customSafe) {
    if (f.value.trim()) {
      constraints.push(`${f.label.trim().toLowerCase()}: ${f.value.trim()}`);
    }
  }

  const privateCustomCount = draft.customFacts.filter((f) => f.privacyPolicy === 'private_only').length;
  if (privateCustomCount > 0) {
    redactions.push({
      field: 'Custom Private Facts',
      originalStatus: `${privateCustomCount} fact(s)`,
      action: 'Kept strictly local',
    });
  }

  const promptSections = [
    threadSummary ? `Context summary: ${threadSummary}` : '',
    `Locations & scope: ${originSafe} to ${destSafe}.`,
    constraints.length > 0
      ? `Relevant constraints: ${constraints.join('; ')}.`
      : 'Focus on practical logistics, live local options, current regulations/fees, and step-by-step execution.',
    'Use live, up-to-date information where helpful. Return clear, actionable options, key watch-outs, and realistic trade-offs without assuming unstated personal details.',
  ].filter(Boolean);

  return { promptText: promptSections.join('\n\n'), redactions };
}

export interface DetectedPrivacyLeak {
  fieldLabel: string;
  matchedText: string;
  replacement: string;
}

const GENERIC_SKIP_TOKENS = new Set([
  'none',
  'null',
  'true',
  'false',
  'india',
  'indian',
  'local',
  'remote',
  'other',
  'moderate',
  'monthly',
  'month',
  'year',
  'years',
  'daily',
  'family',
  'salary',
  'rent',
  'home',
  'house',
  'work',
  'single',
  'married',
]);

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function detectPrivateProfileLeaks(
  promptText: string,
  draft: ProfileDraftState,
  inferredProfile?: InferredProfileState,
): DetectedPrivacyLeak[] {
  if (!promptText.trim()) return [];

  const leaks: DetectedPrivacyLeak[] = [];
  const seenMatches = new Set<string>();

  const addCandidate = (fieldLabel: string, rawValue: string, replacement: string) => {
    const trimmed = rawValue.trim();
    if (!trimmed) return;

    // Check full value first if reasonably specific
    const candidates: string[] = [];
    if (trimmed.length >= 4 && !GENERIC_SKIP_TOKENS.has(trimmed.toLowerCase())) {
      candidates.push(trimmed);
    }

    // Also split comma/pipe/semicolon separated segments & currency/numbers (e.g. "28000", "INR 14,500")
    for (const part of trimmed.split(/[,;|/\n]+/)) {
      const cleanPart = part.trim();
      if (cleanPart.length >= 4 && !GENERIC_SKIP_TOKENS.has(cleanPart.toLowerCase())) {
        candidates.push(cleanPart);
      }
      const digitsOnly = cleanPart.replace(/[,₹$]/g, '').match(/\b\d{4,}\b/g);
      if (digitsOnly) {
        for (const num of digitsOnly) {
          candidates.push(num);
        }
      }
    }

    for (const candidate of candidates) {
      const normalized = candidate.toLowerCase();
      if (seenMatches.has(`${fieldLabel}:${normalized}`)) continue;

      const pattern = new RegExp(`(^|[^a-z0-9])${escapeRegExp(candidate)}([^a-z0-9]|$)`, 'i');
      if (pattern.test(promptText)) {
        seenMatches.add(`${fieldLabel}:${normalized}`);
        leaks.push({
          fieldLabel,
          matchedText: candidate,
          replacement,
        });
      }
    }
  };

  for (const q of PROFILE_QUESTIONS) {
    if (q.privacyPolicy !== 'private_only') continue;
    if (draft.skippedIds.includes(q.id)) continue;
    const val = formatAnswerValue(draft.answers[q.id]);
    if (!val) continue;
    addCandidate(q.section || q.id, val, `[REDACTED: ${q.id}]`);
  }

  for (const fact of draft.customFacts) {
    if (fact.privacyPolicy !== 'private_only') continue;
    if (!fact.value.trim()) continue;
    addCandidate(`Custom (${fact.label.trim()})`, fact.value, '[REDACTED: private fact]');
  }

  // Also guard Copy 2 Inferred Knowledge values so learned behaviors never leak outbound
  for (const inf of inferredProfile?.facts ?? []) {
    if (!inf.value.trim()) continue;
    addCandidate(`Inferred (${inf.label.trim()})`, inf.value, '[REDACTED: inferred knowledge]');
  }

  // Detect common sensitive identifiers (email, PAN, 10-12 digit phone/Aadhaar numbers)
  const emailMatch = promptText.match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi);
  if (emailMatch) {
    for (const email of emailMatch) {
      leaks.push({
        fieldLabel: 'Email Address',
        matchedText: email,
        replacement: '[REDACTED: email]',
      });
    }
  }

  const panMatch = promptText.match(/\b[A-Z]{5}\d{4}[A-Z]\b/g);
  if (panMatch) {
    for (const pan of panMatch) {
      leaks.push({
        fieldLabel: 'PAN Identifier',
        matchedText: pan,
        replacement: '[REDACTED: ID]',
      });
    }
  }

  const longDigits = promptText.match(/\b\d{10,12}\b/g);
  if (longDigits) {
    for (const digits of longDigits) {
      leaks.push({
        fieldLabel: 'Phone / ID Number',
        matchedText: digits,
        replacement: '[REDACTED: number]',
      });
    }
  }

  return leaks;
}

export function redactDetectedProfileLeaks(
  promptText: string,
  leaks: DetectedPrivacyLeak[],
): string {
  let next = promptText;
  const sorted = [...leaks].sort((a, b) => b.matchedText.length - a.matchedText.length);
  for (const leak of sorted) {
    const regex = new RegExp(escapeRegExp(leak.matchedText), 'gi');
    next = next.replace(regex, leak.replacement);
  }
  return next;
}

export async function buildSimulatedEncryptedVaultPreview(draft: ProfileDraftState): Promise<string> {
  const payload = JSON.stringify({
    answers: draft.answers,
    skippedIds: draft.skippedIds,
    customFacts: draft.customFacts,
  });

  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const enc = new TextEncoder();
      const key = await window.crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt'],
      );
      const iv = window.crypto.getRandomValues(new Uint8Array(12));
      const cipherBuffer = await window.crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        key,
        enc.encode(payload),
      );
      const toHex = (buf: ArrayBuffer | Uint8Array) =>
        Array.from(new Uint8Array(buf instanceof ArrayBuffer ? buf : buf.buffer))
          .slice(0, 24)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');

      return JSON.stringify(
        {
          format: 'fresh-breath-vault-v1',
          cipher: 'AES-256-GCM',
          kdf: 'PBKDF2-SHA256 (600,000 iterations)',
          keySlots: ['passphrase_slot_1 (wrapped)', 'passphrase_slot_2 (wrapped)'],
          ivHex: toHex(iv),
          ciphertextPreviewHex: `${toHex(cipherBuffer)}... (${cipherBuffer.byteLength} bytes total)`,
          plaintextBytes: payload.length,
        },
        null,
        2,
      );
    } catch {
      // Fallback below if crypto.subtle unavailable
    }
  }

  return JSON.stringify(
    {
      format: 'fresh-breath-vault-v1',
      cipher: 'AES-256-GCM',
      kdf: 'PBKDF2-SHA256',
      keySlots: ['passphrase_slot_1 (wrapped)', 'passphrase_slot_2 (wrapped)'],
      plaintextBytes: payload.length,
    },
    null,
    2,
  );
}
