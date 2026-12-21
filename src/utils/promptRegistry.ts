export interface PromptVersionMeta {
  version: string;
  name: string;
  createdAt: string;
  changelog: string;
  file: string;
}

export interface PromptSectionManifest {
  id: string;
  label: string;
  category: string;
  defaultVersion: string;
  latestVersion: string;
  versions: PromptVersionMeta[];
}

export interface PromptManifest {
  schemaVersion: number;
  updatedAt: string;
  sections: PromptSectionManifest[];
}

export interface LoadedPromptTemplate {
  sectionId: string;
  sectionLabel: string;
  version: string;
  isLatest: boolean;
  defaultVersion: string;
  latestVersion: string;
  meta: PromptVersionMeta;
  content: string;
}

let cachedManifest: PromptManifest | null = null;
const cachedTemplates = new Map<string, LoadedPromptTemplate>();

export async function fetchPromptManifest(forceRefresh = false): Promise<PromptManifest | null> {
  if (cachedManifest && !forceRefresh) return cachedManifest;
  try {
    const res = await fetch('/api/prompts', { cache: 'no-store' });
    if (!res.ok) return cachedManifest;
    const data = (await res.json()) as PromptManifest;
    if (Array.isArray(data.sections)) {
      cachedManifest = data;
      return data;
    }
    return null;
  } catch {
    return cachedManifest;
  }
}

export async function fetchPromptTemplate(
  sectionId: string,
  version: string,
): Promise<LoadedPromptTemplate | null> {
  const key = `${sectionId}:${version}`;
  if (cachedTemplates.has(key)) {
    return cachedTemplates.get(key) ?? null;
  }
  try {
    const res = await fetch(
      `/api/prompts/${encodeURIComponent(sectionId)}/${encodeURIComponent(version)}`,
      { cache: 'no-store' },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as LoadedPromptTemplate;
    if (typeof data.content === 'string') {
      cachedTemplates.set(key, data);
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Resolves the effective active version tag for a section using:
 * 1) User's saved vault selection (`activePromptVersions[sectionId]`)
 * 2) Manifest defaultVersion (if manifest loaded)
 * 3) Sensible built-in default (`v2` for Buyer's Choice, `v1` for others)
 */
export function resolveActivePromptVersion(
  sectionId: string,
  activePromptVersions?: Record<string, string>,
  manifest?: PromptManifest | null,
): string {
  const chosen = activePromptVersions?.[sectionId]?.trim().toLowerCase();
  const section = manifest?.sections.find((s) => s.id === sectionId);
  if (chosen && (!section || section.versions.some((v) => v.version.toLowerCase() === chosen))) {
    return chosen;
  }
  if (section?.defaultVersion) return section.defaultVersion;
  if (sectionId === 'shopping') return 'v3';
  if (sectionId === 'trips') return 'v3';
  return 'v1';
}

/**
 * Injects the user's guided narrative into a versioned template string containing `{{narrative}}`.
 */
export function applyPromptNarrative(templateContent: string, narrative: string): string {
  const cleanNarrative = narrative.trim();
  if (templateContent.includes('{{narrative}}')) {
    return templateContent.replace(/\{\{narrative\}\}/g, cleanNarrative).trim();
  }
  return cleanNarrative ? `${cleanNarrative}\n\n${templateContent.trim()}` : templateContent.trim();
}
