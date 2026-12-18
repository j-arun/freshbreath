import {
  AvatarPresetId,
  InferredFact,
  InferredProfileState,
  InferredWeeklyVersion,
  PortableProfileBackup,
  PrivacyPolicy,
  ProfileDraftState,
} from '../types/profile';

export const MAX_WEEKLY_INFERRED_SNAPSHOTS = 5;

export const EMPTY_INFERRED_PROFILE = (): InferredProfileState => ({
  facts: [],
  updatedAt: '',
});

export interface IsoWeekInfo {
  weekKey: string;
  weekLabel: string;
  weekStartIso: string;
  weekEndIso: string;
}

/**
 * Computes ISO-8601 week key (YYYY-Www), human label, and week boundaries (Mon 00:00 -> Sun 23:59 UTC).
 */
export function getIsoWeekInfo(date: Date = new Date()): IsoWeekInfo {
  const utc = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = utc.getUTCDay() || 7; // Mon=1 .. Sun=7
  // Set to nearest Thursday for ISO year/week calculation
  utc.setUTCDate(utc.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const isoYear = utc.getUTCFullYear();
  const weekKey = `${isoYear}-W${String(weekNo).padStart(2, '0')}`;

  // Compute Monday and Sunday of this ISO week
  const monday = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() || 7) - 1));
  monday.setUTCHours(0, 0, 0, 0);

  const sunday = new Date(monday);
  sunday.setUTCDate(monday.getUTCDate() + 6);
  sunday.setUTCHours(23, 59, 59, 999);

  const fmt = (d: Date) =>
    d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  return {
    weekKey,
    weekLabel: `${weekKey} · ${fmt(monday)} – ${fmt(sunday)}, ${isoYear}`,
    weekStartIso: monday.toISOString(),
    weekEndIso: sunday.toISOString(),
  };
}

export interface IncomingInferredCandidate {
  section: string;
  label: string;
  value: string;
  confidence?: 'high' | 'medium';
  sourceSummary: string;
}

/**
 * Merges newly inferred durable facts into Inferred Profile and records/updates
 * the current week's encrypted snapshot (retaining up to 5 rolling weekly snapshots / ~1 month).
 */
export function applyInferredFactsWithWeeklyVersion(
  currentInferred: InferredProfileState | undefined,
  currentVersions: InferredWeeklyVersion[] | undefined,
  incoming: IncomingInferredCandidate[],
  now: Date = new Date(),
): {
  nextInferred: InferredProfileState;
  nextVersions: InferredWeeklyVersion[];
  addedOrUpdatedCount: number;
} {
  const baseFacts: InferredFact[] = [...(currentInferred?.facts ?? [])];
  const week = getIsoWeekInfo(now);
  const nowIso = now.toISOString();
  let addedOrUpdatedCount = 0;

  for (const item of incoming) {
    const cleanSection = item.section.trim() || 'General Patterns';
    const cleanLabel = item.label.trim();
    const cleanValue = item.value.trim();
    if (!cleanLabel || !cleanValue) continue;

    const existingIdx = baseFacts.findIndex(
      (f) =>
        f.section.trim().toLowerCase() === cleanSection.toLowerCase() &&
        f.label.trim().toLowerCase() === cleanLabel.toLowerCase(),
    );

    const nextFact: InferredFact = {
      id: existingIdx !== -1 ? baseFacts[existingIdx].id : `inf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      section: cleanSection,
      label: cleanLabel,
      value: cleanValue,
      confidence: item.confidence === 'medium' ? 'medium' : 'high',
      sourceSummary: item.sourceSummary.trim() || 'Thread inference',
      inferredAt: nowIso,
      weekKey: week.weekKey,
    };

    if (existingIdx !== -1) {
      baseFacts[existingIdx] = nextFact;
    } else {
      baseFacts.push(nextFact);
    }
    addedOrUpdatedCount += 1;
  }

  const nextInferred: InferredProfileState = {
    facts: baseFacts,
    updatedAt: nowIso,
  };

  const versions = [...(currentVersions ?? [])];
  const existingWeekIdx = versions.findIndex((v) => v.weekKey === week.weekKey);
  const weekLearnedCount = baseFacts.filter((f) => f.weekKey === week.weekKey).length;

  const weekVersion: InferredWeeklyVersion = {
    weekKey: week.weekKey,
    weekLabel: week.weekLabel,
    weekStartIso: week.weekStartIso,
    weekEndIso: week.weekEndIso,
    snapshotFacts: baseFacts.map((f) => ({ ...f })),
    itemsLearnedCount: weekLearnedCount,
    updatedAt: nowIso,
  };

  if (existingWeekIdx !== -1) {
    versions[existingWeekIdx] = weekVersion;
  } else {
    versions.push(weekVersion);
  }

  versions.sort((a, b) => b.weekKey.localeCompare(a.weekKey));
  const cappedVersions = versions.slice(0, MAX_WEEKLY_INFERRED_SNAPSHOTS);

  return {
    nextInferred,
    nextVersions: cappedVersions,
    addedOrUpdatedCount,
  };
}

/**
 * Reverts Inferred Profile to a chosen weekly snapshot and removes newer weekly snapshots.
 */
export function revertInferredToWeek(
  versions: InferredWeeklyVersion[] | undefined,
  targetWeekKey: string,
  now: Date = new Date(),
): {
  nextInferred: InferredProfileState;
  nextVersions: InferredWeeklyVersion[];
} {
  const list = [...(versions ?? [])];
  const target = list.find((v) => v.weekKey === targetWeekKey);
  if (!target) {
    throw new Error(`Weekly snapshot ${targetWeekKey} was not found.`);
  }

  const trimmedVersions = list
    .filter((v) => v.weekKey.localeCompare(targetWeekKey) <= 0)
    .sort((a, b) => b.weekKey.localeCompare(a.weekKey))
    .slice(0, MAX_WEEKLY_INFERRED_SNAPSHOTS);

  return {
    nextInferred: {
      facts: target.snapshotFacts.map((f) => ({ ...f })),
      updatedAt: now.toISOString(),
    },
    nextVersions: trimmedVersions,
  };
}

/**
 * Overwrites Inferred Profile by ignoring all inferred knowledge learned within the last N days
 * (7 days for "Ignore Last Week", 30 days for "Ignore Last Month").
 */
export function ignoreInferredRecentWindow(
  currentInferred: InferredProfileState | undefined,
  versions: InferredWeeklyVersion[] | undefined,
  daysBack: 7 | 30,
  now: Date = new Date(),
): {
  nextInferred: InferredProfileState;
  nextVersions: InferredWeeklyVersion[];
  removedFactsCount: number;
  removedWeeksCount: number;
} {
  const cutoffMs = now.getTime() - daysBack * 24 * 60 * 60 * 1000;
  const currentFacts = currentInferred?.facts ?? [];
  const currentVersions = [...(versions ?? [])].sort((a, b) => b.weekKey.localeCompare(a.weekKey));

  const currentWeekKey = getIsoWeekInfo(now).weekKey;

  // For a 1-week rollback, prefer the latest snapshot strictly before the current ISO week;
  // for a 1-month rollback, prefer the latest snapshot ending before the 30-day cutoff.
  const safeBaseline =
    daysBack === 7
      ? currentVersions.find((v) => v.weekKey < currentWeekKey)
      : currentVersions.find((v) => new Date(v.weekEndIso).getTime() < cutoffMs);

  let nextFacts: InferredFact[];
  if (safeBaseline) {
    nextFacts =
      daysBack === 7
        ? safeBaseline.snapshotFacts.map((f) => ({ ...f }))
        : safeBaseline.snapshotFacts
            .filter((f) => new Date(f.inferredAt).getTime() < cutoffMs)
            .map((f) => ({ ...f }));
  } else {
    nextFacts = currentFacts
      .filter((f) => new Date(f.inferredAt).getTime() < cutoffMs)
      .map((f) => ({ ...f }));
  }

  const remainingVersions = (
    daysBack === 7
      ? currentVersions.filter((v) => v.weekKey < currentWeekKey)
      : currentVersions.filter((v) => new Date(v.weekEndIso).getTime() < cutoffMs)
  ).slice(0, MAX_WEEKLY_INFERRED_SNAPSHOTS);

  const removedFactsCount = Math.max(0, currentFacts.length - nextFacts.length);
  const removedWeeksCount = Math.max(0, currentVersions.length - remainingVersions.length);

  return {
    nextInferred: {
      facts: nextFacts,
      updatedAt: now.toISOString(),
    },
    nextVersions: remainingVersions,
    removedFactsCount,
    removedWeeksCount,
  };
}

export function removeSingleInferredFact(
  currentInferred: InferredProfileState | undefined,
  factId: string,
  now: Date = new Date(),
): InferredProfileState {
  const facts = (currentInferred?.facts ?? []).filter((f) => f.id !== factId);
  return {
    facts,
    updatedAt: now.toISOString(),
  };
}

export function buildPortableProfileBackup(params: {
  username: string;
  originalProfile: ProfileDraftState;
  inferredProfile?: InferredProfileState;
  inferredWeeklyVersions?: InferredWeeklyVersion[];
  includeInferred?: boolean;
}): PortableProfileBackup {
  return {
    format: 'fresh-breath-profile-backup-v1',
    exportedAt: new Date().toISOString(),
    sourceUsername: params.username,
    originalProfile: {
      ...(params.originalProfile.avatarId ? { avatarId: params.originalProfile.avatarId } : {}),
      answers: { ...params.originalProfile.answers },
      skippedIds: [...params.originalProfile.skippedIds],
      customFacts: params.originalProfile.customFacts.map((f) => ({ ...f })),
      updatedAt: params.originalProfile.updatedAt || new Date().toISOString(),
    },
    ...(params.includeInferred && params.inferredProfile
      ? {
          inferredProfile: {
            facts: params.inferredProfile.facts.map((f) => ({ ...f })),
            updatedAt: params.inferredProfile.updatedAt,
          },
          inferredWeeklyVersions: (params.inferredWeeklyVersions ?? []).map((v) => ({
            ...v,
            snapshotFacts: v.snapshotFacts.map((f) => ({ ...f })),
          })),
        }
      : {}),
  };
}

export function parsePortableProfileBackup(rawJson: string): {
  originalProfile: ProfileDraftState;
  inferredProfile?: InferredProfileState;
  inferredWeeklyVersions?: InferredWeeklyVersion[];
  exportedAt?: string;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Selected backup file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid profile backup file format.');
  }

  const obj = parsed as Record<string, unknown>;

  // Support either PortableProfileBackup or a raw ProfileDraftState shape
  let rawProfile: Record<string, unknown> | null = null;
  if (obj.format === 'fresh-breath-profile-backup-v1' && obj.originalProfile && typeof obj.originalProfile === 'object') {
    rawProfile = obj.originalProfile as Record<string, unknown>;
  } else if (obj.answers && typeof obj.answers === 'object') {
    rawProfile = obj;
  }

  if (!rawProfile || !rawProfile.answers || typeof rawProfile.answers !== 'object') {
    throw new Error(
      'This file does not look like a Fresh Breath Profile Backup (.fbprofile.json). (Raw encrypted .fbvault.json containers cannot be imported un-decrypted during new onboarding.)',
    );
  }

  const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

  const sanitizedAnswers: ProfileDraftState['answers'] = {};
  for (const [k, v] of Object.entries(rawProfile.answers as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) continue;
    if (typeof v === 'string' || Array.isArray(v)) {
      if (Array.isArray(v)) {
        sanitizedAnswers[k] = v.filter((item): item is string => typeof item === 'string');
      } else {
        sanitizedAnswers[k] = v;
      }
    }
  }

  const skippedIds = Array.isArray(rawProfile.skippedIds)
    ? rawProfile.skippedIds.filter((x): x is string => typeof x === 'string')
    : [];
  const customFacts = Array.isArray(rawProfile.customFacts)
    ? (rawProfile.customFacts as Record<string, unknown>[])
        .filter(
          (f) =>
            f &&
            typeof f === 'object' &&
            typeof f.label === 'string' &&
            typeof f.value === 'string',
        )
        .map((f, idx) => ({
          id: typeof f.id === 'string' ? f.id : `custom-imported-${idx}`,
          label: String(f.label).trim(),
          value: String(f.value).trim(),
          privacyPolicy: (
            f.privacyPolicy === 'generalize_on_escalate' || f.privacyPolicy === 'abstract_safe'
              ? f.privacyPolicy
              : 'private_only'
          ) as PrivacyPolicy,
        }))
    : [];

  const importedAvatarId: AvatarPresetId | undefined =
    rawProfile.avatarId === 'breeze' ||
    rawProfile.avatarId === 'crest' ||
    rawProfile.avatarId === 'grove' ||
    rawProfile.avatarId === 'compass'
      ? rawProfile.avatarId
      : undefined;

  const originalProfile: ProfileDraftState = {
    ...(importedAvatarId ? { avatarId: importedAvatarId } : {}),
    answers: sanitizedAnswers,
    skippedIds,
    customFacts,
    updatedAt: typeof rawProfile.updatedAt === 'string' ? rawProfile.updatedAt : new Date().toISOString(),
  };

  const sanitizeInferredFactList = (arr: unknown[]): InferredFact[] =>
    arr
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as Record<string, unknown>).label === 'string' &&
          typeof (item as Record<string, unknown>).value === 'string',
      )
      .map((item, idx) => ({
        id: typeof item.id === 'string' ? item.id : `inf-imported-${idx}`,
        section: typeof item.section === 'string' ? item.section : 'General Patterns',
        label: String(item.label),
        value: String(item.value),
        confidence: item.confidence === 'medium' ? ('medium' as const) : ('high' as const),
        sourceSummary: typeof item.sourceSummary === 'string' ? item.sourceSummary : 'Imported backup',
        inferredAt: typeof item.inferredAt === 'string' ? item.inferredAt : new Date().toISOString(),
        weekKey: typeof item.weekKey === 'string' ? item.weekKey : getIsoWeekInfo().weekKey,
      }));

  let inferredProfile: InferredProfileState | undefined;
  if (obj.inferredProfile && typeof obj.inferredProfile === 'object') {
    const infObj = obj.inferredProfile as Record<string, unknown>;
    if (Array.isArray(infObj.facts)) {
      inferredProfile = {
        facts: sanitizeInferredFactList(infObj.facts),
        updatedAt: typeof infObj.updatedAt === 'string' ? infObj.updatedAt : new Date().toISOString(),
      };
    }
  }

  let inferredWeeklyVersions: InferredWeeklyVersion[] | undefined;
  if (Array.isArray(obj.inferredWeeklyVersions)) {
    inferredWeeklyVersions = obj.inferredWeeklyVersions
      .filter(
        (v): v is Record<string, unknown> =>
          Boolean(v) &&
          typeof v === 'object' &&
          typeof (v as Record<string, unknown>).weekKey === 'string' &&
          Array.isArray((v as Record<string, unknown>).snapshotFacts),
      )
      .map((v) => ({
        weekKey: String(v.weekKey),
        weekLabel: typeof v.weekLabel === 'string' ? v.weekLabel : String(v.weekKey),
        weekStartIso: typeof v.weekStartIso === 'string' ? v.weekStartIso : new Date().toISOString(),
        weekEndIso: typeof v.weekEndIso === 'string' ? v.weekEndIso : new Date().toISOString(),
        snapshotFacts: sanitizeInferredFactList(v.snapshotFacts as unknown[]),
        itemsLearnedCount: typeof v.itemsLearnedCount === 'number' ? v.itemsLearnedCount : 0,
        updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : new Date().toISOString(),
      }));
  }

  return {
    originalProfile,
    inferredProfile,
    inferredWeeklyVersions,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : undefined,
  };
}
