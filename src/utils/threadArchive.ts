import JSZip from 'jszip';
import {
  ChallengeItem,
  EscalationRecord,
  StayAnchoredPlanCache,
} from '../types/planner';

export interface ThreadArchiveManifest {
  format: 'fresh-breath-threads-archive';
  version: 1;
  locked: false;
  exportedAt: string;
  sourceLabel?: string;
  threadCount: number;
}

export interface ParsedThreadArchive {
  manifest: ThreadArchiveManifest | null;
  challenges: ChallengeItem[];
  sourceName: string;
}

export interface ThreadArchiveMergeResult {
  challenges: ChallengeItem[];
  addedCount: number;
  mergedCount: number;
  skippedCount: number;
  totalIncoming: number;
}

function slugifyFilePart(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'thread';
}

export function buildThreadsExportFileName(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(
    now.getHours(),
  )}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;
  return `threads-backup-${stamp}.zip`;
}

function sanitizeChallengeItem(raw: unknown): ChallengeItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : '';
  const title = typeof obj.title === 'string' ? obj.title : '';
  const initialContext = typeof obj.initialContext === 'string' ? obj.initialContext : '';
  if (!id || (!title.trim() && !initialContext.trim())) return null;

  const nowIso = new Date().toISOString();
  const safeArray = <T,>(val: unknown): T[] => (Array.isArray(val) ? (val as T[]) : []);

  const item: ChallengeItem = {
    ...(obj as unknown as ChallengeItem),
    id,
    title: title || 'Imported Thread',
    initialContext,
    kind: obj.kind === 'daily' || obj.kind === 'project' ? obj.kind : 'project',
    stage:
      obj.stage === 'discovering' ||
      obj.stage === 'choosing_path' ||
      obj.stage === 'blueprint'
        ? obj.stage
        : 'discovering',
    bubbles: safeArray(obj.bubbles),
    escalationHistory: safeArray(obj.escalationHistory),
    proposedPaths: safeArray(obj.proposedPaths),
    tasks: safeArray(obj.tasks),
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : nowIso,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : nowIso,
  };

  return item;
}

export async function buildThreadsArchiveZipBuffer(
  challenges: ChallengeItem[],
  sourceLabel = 'workspace',
): Promise<{
  zip: JSZip;
  manifest: ThreadArchiveManifest;
  fileName: string;
}> {
  const exportedAt = new Date().toISOString();
  const fileName = buildThreadsExportFileName();
  const manifest: ThreadArchiveManifest = {
    format: 'fresh-breath-threads-archive',
    version: 1,
    locked: false,
    exportedAt,
    sourceLabel,
    threadCount: challenges.length,
  };

  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  zip.file('threads.json', JSON.stringify(challenges, null, 2));

  const folder = zip.folder('threads');
  if (folder) {
    challenges.forEach((ch, idx) => {
      const prefix = String(idx + 1).padStart(3, '0');
      folder.file(`${prefix}-${slugifyFilePart(ch.title)}.json`, JSON.stringify(ch, null, 2));
    });
  }

  zip.file(
    'README.txt',
    [
      'Portable Unlocked Threads Archive',
      `Exported: ${exportedAt}`,
      `Source: ${sourceLabel}`,
      `Threads: ${challenges.length}`,
      '',
      'This ZIP is unlocked (no passphrase or user lock).',
      'Import it inside Settings -> Thread Backup (Export & Import ZIP)',
      'in Test Mode, any logged-in user, or on another desktop.',
    ].join('\n'),
  );

  return { zip, manifest, fileName };
}

export async function buildThreadsArchiveBlob(
  challenges: ChallengeItem[],
  sourceLabel = 'workspace',
): Promise<{ blob: Blob; manifest: ThreadArchiveManifest; fileName: string }> {
  const { zip, manifest, fileName } = await buildThreadsArchiveZipBuffer(challenges, sourceLabel);
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  return { blob, manifest, fileName };
}

export async function parseThreadsArchiveZip(
  input: Blob | ArrayBuffer | Uint8Array,
  sourceName = 'threads-backup.zip',
): Promise<ParsedThreadArchive> {
  const zip = await JSZip.loadAsync(input);

  let manifest: ThreadArchiveManifest | null = null;
  const manifestEntry = zip.file('manifest.json');
  if (manifestEntry) {
    try {
      const rawManifest = JSON.parse(await manifestEntry.async('text')) as ThreadArchiveManifest;
      if (rawManifest && typeof rawManifest === 'object') {
        manifest = rawManifest;
      }
    } catch {
      // Ignore malformed manifest and fall back to reading threads directly
    }
  }

  const collected: ChallengeItem[] = [];
  const threadsJsonEntry = zip.file('threads.json');

  if (threadsJsonEntry) {
    const parsed = JSON.parse(await threadsJsonEntry.async('text')) as unknown;
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { challenges?: unknown }).challenges)
        ? (parsed as { challenges: unknown[] }).challenges
        : [];
    for (const raw of list) {
      const item = sanitizeChallengeItem(raw);
      if (item) collected.push(item);
    }
  } else {
    const threadEntries = Object.values(zip.files)
      .filter((entry) => !entry.dir && /^threads\/.+\.json$/i.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of threadEntries) {
      try {
        const parsed = JSON.parse(await entry.async('text')) as unknown;
        const item = sanitizeChallengeItem(parsed);
        if (item) collected.push(item);
      } catch {
        // Skip unreadable individual thread JSON
      }
    }
  }

  // Fallback: check root-level *.json if nothing found in threads.json / threads/
  if (collected.length === 0) {
    const rootJsonEntries = Object.values(zip.files).filter(
      (entry) =>
        !entry.dir &&
        /\.json$/i.test(entry.name) &&
        !entry.name.endsWith('manifest.json') &&
        !entry.name.includes('__MACOSX'),
    );
    for (const entry of rootJsonEntries) {
      try {
        const parsed = JSON.parse(await entry.async('text')) as unknown;
        if (Array.isArray(parsed)) {
          for (const raw of parsed) {
            const item = sanitizeChallengeItem(raw);
            if (item) collected.push(item);
          }
        } else if (parsed && typeof parsed === 'object') {
          const obj = parsed as { challenges?: unknown };
          if (Array.isArray(obj.challenges)) {
            for (const raw of obj.challenges) {
              const item = sanitizeChallengeItem(raw);
              if (item) collected.push(item);
            }
          } else {
            const single = sanitizeChallengeItem(parsed);
            if (single) collected.push(single);
          }
        }
      } catch {
        // Ignore non-JSON/corrupt files
      }
    }
  }

  if (collected.length === 0) {
    throw new Error('No valid threads were found inside this ZIP archive.');
  }

  return { manifest, challenges: collected, sourceName };
}

function mergeById<T extends { id: string }>(existing: T[], incoming: T[]): T[] {
  const seen = new Set(existing.map((x) => x.id));
  const merged = [...existing];
  for (const item of incoming) {
    if (item && typeof item.id === 'string' && !seen.has(item.id)) {
      seen.add(item.id);
      merged.push(item);
    }
  }
  return merged;
}

function mergeEscalationSnapshots(
  existingRec: EscalationRecord,
  incomingRec: EscalationRecord,
): EscalationRecord {
  const existingSnaps = Array.isArray(existingRec.itinerarySnapshots)
    ? existingRec.itinerarySnapshots
    : [];
  const incomingSnaps = Array.isArray(incomingRec.itinerarySnapshots)
    ? incomingRec.itinerarySnapshots
    : [];
  if (incomingSnaps.length === 0) return existingRec;

  const snapById = new Map<string, StayAnchoredPlanCache>();
  for (const s of existingSnaps) {
    const key = s.snapshotId || s.stayId;
    if (key) snapById.set(key, s);
  }
  for (const s of incomingSnaps) {
    const key = s?.snapshotId || s?.stayId;
    if (key && !snapById.has(key)) {
      snapById.set(key, s);
    }
  }
  const mergedSnaps = Array.from(snapById.values()).sort(
    (a, b) => (a.snapshotNumber || 0) - (b.snapshotNumber || 0),
  );
  return {
    ...existingRec,
    itinerarySnapshots: mergedSnaps,
  };
}

export function mergeImportedThreads(
  existing: ChallengeItem[],
  incoming: ChallengeItem[],
  mode: 'merge' | 'replace' = 'merge',
): ThreadArchiveMergeResult {
  if (mode === 'replace') {
    const deduped: ChallengeItem[] = [];
    const seen = new Set<string>();
    for (const ch of incoming) {
      if (!seen.has(ch.id)) {
        seen.add(ch.id);
        deduped.push(ch);
      }
    }
    return {
      challenges: deduped,
      addedCount: deduped.length,
      mergedCount: 0,
      skippedCount: incoming.length - deduped.length,
      totalIncoming: incoming.length,
    };
  }

  const next = [...existing];
  const indexById = new Map<string, number>();
  next.forEach((ch, idx) => indexById.set(ch.id, idx));

  let addedCount = 0;
  let mergedCount = 0;
  let skippedCount = 0;

  for (const inc of incoming) {
    const existingIdx = indexById.get(inc.id);
    if (existingIdx === undefined) {
      next.push(inc);
      indexById.set(inc.id, next.length - 1);
      addedCount += 1;
      continue;
    }

    const cur = next[existingIdx];
    const existingEscById = new Map(cur.escalationHistory.map((r) => [r.id, r]));
    let changed = false;

    const mergedEscalations: EscalationRecord[] = cur.escalationHistory.map((r) => {
      const incRec = inc.escalationHistory.find((ir) => ir.id === r.id);
      if (!incRec) return r;
      const mergedRec = mergeEscalationSnapshots(r, incRec);
      if (
        (mergedRec.itinerarySnapshots?.length ?? 0) !== (r.itinerarySnapshots?.length ?? 0)
      ) {
        changed = true;
      }
      return mergedRec;
    });

    for (const incRec of inc.escalationHistory) {
      if (incRec && typeof incRec.id === 'string' && !existingEscById.has(incRec.id)) {
        mergedEscalations.push(incRec);
        existingEscById.set(incRec.id, incRec);
        changed = true;
      }
    }

    mergedEscalations.sort((a, b) => {
      const tA = Date.parse(a.createdAt || '') || 0;
      const tB = Date.parse(b.createdAt || '') || 0;
      return tB - tA;
    });

    const mergedBubbles = mergeById(cur.bubbles, inc.bubbles);
    const mergedPaths = mergeById(cur.proposedPaths, inc.proposedPaths);
    const mergedTasks = mergeById(cur.tasks, inc.tasks);
    if (
      mergedBubbles.length !== cur.bubbles.length ||
      mergedPaths.length !== cur.proposedPaths.length ||
      mergedTasks.length !== cur.tasks.length
    ) {
      changed = true;
    }

    if (changed) {
      const latestUpdated =
        Date.parse(inc.updatedAt || '') > Date.parse(cur.updatedAt || '')
          ? inc.updatedAt
          : cur.updatedAt;
      next[existingIdx] = {
        ...cur,
        escalationHistory: mergedEscalations,
        bubbles: mergedBubbles,
        proposedPaths: mergedPaths,
        tasks: mergedTasks,
        updatedAt: latestUpdated,
      };
      mergedCount += 1;
    } else {
      skippedCount += 1;
    }
  }

  return {
    challenges: next,
    addedCount,
    mergedCount,
    skippedCount,
    totalIncoming: incoming.length,
  };
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
