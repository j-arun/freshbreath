import { ActionTask, ChallengeItem } from '../types/planner';

const GOOGLE_TASKS_BASE = 'https://tasks.googleapis.com/tasks/v1';

export class GoogleTasksAuthError extends Error {
  status: number;
  constructor(message: string, status = 401) {
    super(message);
    this.name = 'GoogleTasksAuthError';
    this.status = status;
  }
}

export interface GoogleTaskListItem {
  id: string;
  title: string;
  updated?: string;
}

export interface GoogleTaskRemoteItem {
  id: string;
  title: string;
  notes?: string;
  status: 'needsAction' | 'completed';
  due?: string;
  completed?: string;
  updated?: string;
}

export interface OutboundGoogleTaskChange {
  challengeId: string;
  challengeTitle: string;
  taskId: string;
  operation: 'create' | 'update';
  googleTaskId?: string;
  originalTitle: string;
  outboundTitle: string;
  completed: boolean;
  wasSanitized: boolean;
  redactionNotes: string[];
  includeItem: boolean;
}

export interface InboundGoogleTaskAddition {
  googleTaskId: string;
  title: string;
  completed: boolean;
  updated?: string;
  includeItem: boolean;
}

export interface GoogleTasksSyncPlan {
  taskListId: string;
  taskListTitle: string;
  outboundChanges: OutboundGoogleTaskChange[];
  inboundAdditions: InboundGoogleTaskAddition[];
  inboundStatusUpdates: Array<{
    challengeId: string;
    taskId: string;
    title: string;
    nextCompleted: boolean;
  }>;
  remoteCount: number;
}

async function googleTasksFetch<T>(
  path: string,
  accessToken: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(`${GOOGLE_TASKS_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (res.status === 401 || res.status === 403) {
    const errText = await res.text().catch(() => '');
    throw new GoogleTasksAuthError(
      errText || 'Google Tasks authorization expired. Please sign in with Google again.',
      res.status,
    );
  }

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg =
      body?.error?.message || `Google Tasks request failed (${res.status}).`;
    throw new Error(msg);
  }

  if (res.status === 204) {
    return {} as T;
  }

  return (await res.json()) as T;
}

export async function fetchGoogleTaskLists(
  accessToken: string,
): Promise<GoogleTaskListItem[]> {
  const data = await googleTasksFetch<{ items?: GoogleTaskListItem[] }>(
    '/users/@me/lists?maxResults=50',
    accessToken,
  );
  return data.items ?? [];
}

export async function fetchGoogleTasksInList(
  accessToken: string,
  taskListId = '@default',
): Promise<GoogleTaskRemoteItem[]> {
  const encodedId = encodeURIComponent(taskListId);
  const data = await googleTasksFetch<{ items?: GoogleTaskRemoteItem[] }>(
    `/lists/${encodedId}/tasks?showCompleted=true&showHidden=false&maxResults=100`,
    accessToken,
  );
  return (data.items ?? []).filter((item) => Boolean(item.title?.trim()));
}

export async function createGoogleTask(
  accessToken: string,
  taskListId: string,
  payload: { title: string; status?: 'needsAction' | 'completed' },
): Promise<GoogleTaskRemoteItem> {
  const encodedId = encodeURIComponent(taskListId);
  return googleTasksFetch<GoogleTaskRemoteItem>(`/lists/${encodedId}/tasks`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      title: payload.title,
      status: payload.status ?? 'needsAction',
    }),
  });
}

export async function updateGoogleTask(
  accessToken: string,
  taskListId: string,
  googleTaskId: string,
  payload: {
    title?: string;
    status?: 'needsAction' | 'completed';
    completed?: string | null;
  },
): Promise<GoogleTaskRemoteItem> {
  const encodedListId = encodeURIComponent(taskListId);
  const encodedTaskId = encodeURIComponent(googleTaskId);
  return googleTasksFetch<GoogleTaskRemoteItem>(
    `/lists/${encodedListId}/tasks/${encodedTaskId}`,
    accessToken,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

/**
 * Strips common PII patterns (Aadhaar-like 12-digit numbers, PAN numbers, emails, phone numbers,
 * and currency figures) from task titles before sending to Google Tasks.
 * Private steps, notes, and profile answers never leave Fresh Breath's encrypted vault.
 */
export function sanitizeTaskTitleForGoogleTasks(rawTitle: string): {
  sanitized: string;
  wasSanitized: boolean;
  redactionNotes: string[];
} {
  let cleaned = rawTitle.trim();
  const redactionNotes: string[] = [];

  const rules: Array<{ pattern: RegExp; replacement: string; label: string }> = [
    {
      pattern: /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,
      replacement: '[email]',
      label: 'email address',
    },
    {
      pattern: /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g,
      replacement: '[tax ID]',
      label: 'PAN / tax ID',
    },
    {
      pattern: /\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g,
      replacement: '[ID]',
      label: '12-digit ID',
    },
    {
      pattern: /(?:\+?\d{1,3}[\s-]?)?\b[6-9]\d{9}\b/g,
      replacement: '[phone]',
      label: 'phone number',
    },
    {
      pattern: /(?:₹|INR|Rs\.?|\$)\s?\d[\d,]*(?:\.\d+)?(?:\s?(?:k|K|lakh|lakhs|cr|crore))?/g,
      replacement: '[amount]',
      label: 'financial figure',
    },
  ];

  for (const rule of rules) {
    if (rule.pattern.test(cleaned)) {
      cleaned = cleaned.replace(rule.pattern, rule.replacement);
      if (!redactionNotes.includes(rule.label)) {
        redactionNotes.push(rule.label);
      }
    }
  }

  return {
    sanitized: cleaned,
    wasSanitized: redactionNotes.length > 0,
    redactionNotes,
  };
}

export function buildGoogleTasksSyncPlan(params: {
  challenges: ChallengeItem[];
  lockedThreadIds: string[];
  remoteTasks: GoogleTaskRemoteItem[];
  taskListId: string;
  taskListTitle: string;
}): GoogleTasksSyncPlan {
  const { challenges, lockedThreadIds, remoteTasks, taskListId, taskListTitle } = params;
  const remoteById = new Map(remoteTasks.map((rt) => [rt.id, rt]));

  const outboundChanges: OutboundGoogleTaskChange[] = [];
  const inboundStatusUpdates: GoogleTasksSyncPlan['inboundStatusUpdates'] = [];
  const linkedGoogleTaskIds = new Set<string>();

  for (const ch of challenges) {
    if (lockedThreadIds.includes(ch.id)) continue;
    for (const task of ch.tasks) {
      if (!task.dailyFocus) continue;

      if (task.googleTaskId) {
        linkedGoogleTaskIds.add(task.googleTaskId);
        const remote = remoteById.get(task.googleTaskId);
        if (remote) {
          const remoteCompleted = remote.status === 'completed';
          if (remoteCompleted !== task.completed) {
            // Reflect local status to Google Tasks when modified in Fresh Breath, or pull if Fresh Breath hasn't synced yet
            const sanitized = sanitizeTaskTitleForGoogleTasks(task.title);
            outboundChanges.push({
              challengeId: ch.id,
              challengeTitle: ch.title,
              taskId: task.id,
              operation: 'update',
              googleTaskId: task.googleTaskId,
              originalTitle: task.title,
              outboundTitle: sanitized.sanitized,
              completed: task.completed,
              wasSanitized: sanitized.wasSanitized,
              redactionNotes: sanitized.redactionNotes,
              includeItem: true,
            });
          }
          continue;
        }
      }

      // Check if an unlinked remote task already has the exact same title
      const sanitized = sanitizeTaskTitleForGoogleTasks(task.title);
      const matchingRemoteByTitle = remoteTasks.find(
        (rt) => rt.title.trim().toLowerCase() === sanitized.sanitized.toLowerCase(),
      );
      if (matchingRemoteByTitle) {
        linkedGoogleTaskIds.add(matchingRemoteByTitle.id);
        const remoteCompleted = matchingRemoteByTitle.status === 'completed';
        if (remoteCompleted !== task.completed) {
          outboundChanges.push({
            challengeId: ch.id,
            challengeTitle: ch.title,
            taskId: task.id,
            operation: 'update',
            googleTaskId: matchingRemoteByTitle.id,
            originalTitle: task.title,
            outboundTitle: sanitized.sanitized,
            completed: task.completed,
            wasSanitized: sanitized.wasSanitized,
            redactionNotes: sanitized.redactionNotes,
            includeItem: true,
          });
        }
        continue;
      }

      outboundChanges.push({
        challengeId: ch.id,
        challengeTitle: ch.title,
        taskId: task.id,
        operation: 'create',
        originalTitle: task.title,
        outboundTitle: sanitized.sanitized,
        completed: task.completed,
        wasSanitized: sanitized.wasSanitized,
        redactionNotes: sanitized.redactionNotes,
        includeItem: true,
      });
    }
  }

  const inboundAdditions: InboundGoogleTaskAddition[] = [];
  for (const rt of remoteTasks) {
    if (linkedGoogleTaskIds.has(rt.id)) continue;
    inboundAdditions.push({
      googleTaskId: rt.id,
      title: rt.title.trim(),
      completed: rt.status === 'completed',
      updated: rt.updated,
      includeItem: true,
    });
  }

  return {
    taskListId,
    taskListTitle,
    outboundChanges,
    inboundAdditions,
    inboundStatusUpdates,
    remoteCount: remoteTasks.length,
  };
}

export function buildImportedGoogleActionTask(item: InboundGoogleTaskAddition, taskListId: string): ActionTask {
  return {
    id: `gtask-${item.googleTaskId}`,
    title: item.title,
    phase: 'Google Tasks',
    priority: 'medium',
    estimatedTime: 'Flexible',
    howToSteps: ['Imported from your connected Google Tasks list into Daily Focus.'],
    workaroundNote: '',
    completed: item.completed,
    dailyFocus: true,
    googleTaskId: item.googleTaskId,
    googleTaskListId: taskListId,
    googleSyncedAt: new Date().toISOString(),
    source: 'google_tasks',
  };
}
