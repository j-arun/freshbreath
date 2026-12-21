import React, { useEffect, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  FileText,
  History,
  RotateCcw,
} from 'lucide-react';
import {
  LoadedPromptTemplate,
  PromptManifest,
  PromptSectionManifest,
  fetchPromptManifest,
  fetchPromptTemplate,
  resolveActivePromptVersion,
} from '../utils/promptRegistry';

interface PromptTemplatesSettingsPanelProps {
  activePromptVersions?: Record<string, string>;
  saving?: boolean;
  onChangeVersion: (sectionId: string, version: string) => Promise<void>;
  onResetVersion: (sectionId: string) => Promise<void>;
}

export const PromptTemplatesSettingsPanel: React.FC<PromptTemplatesSettingsPanelProps> = ({
  activePromptVersions,
  saving = false,
  onChangeVersion,
  onResetVersion,
}) => {
  const [expandedPanel, setExpandedPanel] = useState(true);
  const [manifest, setManifest] = useState<PromptManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedSectionId, setExpandedSectionId] = useState<string | null>('shopping');
  const [loadedPreview, setLoadedPreview] = useState<Record<string, LoadedPromptTemplate>>({});
  const [loadingPreviewKey, setLoadingPreviewKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError(null);
      const data = await fetchPromptManifest(true);
      if (cancelled) return;
      if (!data) {
        setError('Could not load /prompts/manifest.json from the local server.');
      } else {
        setManifest(data);
      }
      setLoading(false);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const loadTemplatePreview = async (sectionId: string, version: string) => {
    const key = `${sectionId}:${version}`;
    if (loadedPreview[key]) return;
    setLoadingPreviewKey(key);
    const tpl = await fetchPromptTemplate(sectionId, version);
    setLoadingPreviewKey(null);
    if (tpl) {
      setLoadedPreview((prev) => ({ ...prev, [key]: tpl }));
    }
  };

  useEffect(() => {
    if (!expandedSectionId || !manifest) return;
    const sec = manifest.sections.find((s) => s.id === expandedSectionId);
    if (!sec) return;
    const activeVer = resolveActivePromptVersion(sec.id, activePromptVersions, manifest);
    void loadTemplatePreview(sec.id, activeVer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expandedSectionId, manifest, activePromptVersions]);

  const handleSelectVersion = async (section: PromptSectionManifest, nextVersion: string) => {
    setNotice(null);
    await onChangeVersion(section.id, nextVersion);
    void loadTemplatePreview(section.id, nextVersion);
    setNotice(
      nextVersion === section.latestVersion
        ? `${section.label} updated to latest (${nextVersion}).`
        : `${section.label} switched to ${nextVersion}. You can reset to ${section.latestVersion} anytime.`,
    );
  };

  const handleReset = async (section: PromptSectionManifest) => {
    setNotice(null);
    await onResetVersion(section.id);
    void loadTemplatePreview(section.id, section.latestVersion);
    setNotice(`${section.label} reset to latest (${section.latestVersion}).`);
  };

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore clipboard restrictions
    }
  };

  const overriddenCount = manifest
    ? manifest.sections.filter((s) => {
        const activeVer = resolveActivePromptVersion(s.id, activePromptVersions, manifest);
        return activeVer !== s.latestVersion;
      }).length
    : 0;

  return (
    <div className="glass-panel rounded-2xl p-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-white/75 border border-white/90 flex items-center justify-center text-teal-800 shrink-0">
            <FileText className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">
              Prompt Templates &amp; Versions
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Stored in codebase folder{' '}
              <code className="font-mono bg-white/75 px-1.5 py-0.5 rounded text-slate-900">
                prompts/
              </code>{' '}
              {manifest ? `· ${manifest.sections.length} sections` : ''}
              {overriddenCount > 0 ? ` · ${overriddenCount} rolled back` : ''}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setExpandedPanel((prev) => !prev)}
          aria-expanded={expandedPanel}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-subpanel hover:bg-white/90 text-xs font-semibold text-slate-800 cursor-pointer"
        >
          <span>{expandedPanel ? 'Hide' : 'Manage'}</span>
          {expandedPanel ? (
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
          )}
        </button>
      </div>

      {expandedPanel && (
        <div className="flex flex-col gap-3">
          {notice && (
            <div className="rounded-xl bg-teal-50/85 border border-teal-200/80 px-3.5 py-2 text-xs font-medium text-teal-900">
              {notice}
            </div>
          )}

          {loading ? (
            <div className="rounded-xl glass-subpanel p-4 text-xs text-slate-600">
              Loading versioned prompt templates from <code className="font-mono">prompts/</code>...
            </div>
          ) : error ? (
            <div className="rounded-xl bg-amber-50/85 border border-amber-200/80 p-4 text-xs text-amber-900">
              {error}
            </div>
          ) : (
            manifest && (
              <div className="flex flex-col gap-2.5">
                {manifest.sections.map((section) => {
                  const activeVersion = resolveActivePromptVersion(
                    section.id,
                    activePromptVersions,
                    manifest,
                  );
                  const activeMeta =
                    section.versions.find((v) => v.version === activeVersion) ||
                    section.versions[section.versions.length - 1];
                  const isLatest = activeVersion === section.latestVersion;
                  const isExpanded = expandedSectionId === section.id;
                  const previewKey = `${section.id}:${activeVersion}`;
                  const previewData = loadedPreview[previewKey];
                  const hasMultipleVersions = section.versions.length > 1;

                  return (
                    <div
                      key={section.id}
                      className={`rounded-2xl border transition-colors ${
                        isExpanded
                          ? 'bg-white/75 border-teal-200/90'
                          : 'glass-subpanel border-white/75'
                      }`}
                    >
                      <div className="p-3.5 flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSectionId((prev) =>
                              prev === section.id ? null : section.id,
                            )
                          }
                          aria-expanded={isExpanded}
                          className="flex flex-col items-start text-left min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-slate-900">
                              {section.label}
                            </span>
                            <span
                              className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded-md border ${
                                isLatest
                                  ? 'bg-teal-50 border-teal-200 text-teal-900'
                                  : 'bg-amber-50 border-amber-200 text-amber-900'
                              }`}
                            >
                              {activeVersion}
                              {isLatest ? ' · latest' : ' · older'}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {section.category}
                            </span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 mt-0.5 truncate max-w-full">
                            prompts/{activeMeta?.file || `${section.id}/${activeVersion}.md`}
                          </div>
                        </button>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {hasMultipleVersions && (
                            <label className="sr-only" htmlFor={`prompt-ver-${section.id}`}>
                              Select version for {section.label}
                            </label>
                          )}
                          <select
                            id={`prompt-ver-${section.id}`}
                            disabled={saving || !hasMultipleVersions}
                            value={activeVersion}
                            onChange={(e) => void handleSelectVersion(section, e.target.value)}
                            className="rounded-xl glass-input px-2.5 py-1.5 text-xs font-mono disabled:opacity-65 cursor-pointer"
                          >
                            {[...section.versions].reverse().map((ver) => (
                              <option key={ver.version} value={ver.version}>
                                {ver.version} — {ver.name}
                              </option>
                            ))}
                          </select>

                          {!isLatest && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => void handleReset(section)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" aria-hidden="true" />
                              <span>Use {section.latestVersion}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedSectionId((prev) =>
                                prev === section.id ? null : section.id,
                              )
                            }
                            aria-label={`Toggle ${section.label} prompt preview`}
                            className="w-7 h-7 rounded-lg bg-white/75 hover:bg-white border border-slate-200/80 flex items-center justify-center text-slate-600 cursor-pointer"
                          >
                            {isExpanded ? (
                              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="px-3.5 pb-3.5 pt-1 border-t border-slate-200/60 flex flex-col gap-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                            <span className="inline-flex items-center gap-1.5">
                              <History className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                              <span>
                                <strong className="text-slate-800">{activeMeta?.name}</strong>
                                {activeMeta?.createdAt ? ` · ${activeMeta.createdAt}` : ''}
                                {activeMeta?.changelog ? ` — ${activeMeta.changelog}` : ''}
                              </span>
                            </span>
                          </div>

                          <div className="rounded-xl glass-code p-3 flex flex-col gap-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10.5px] font-mono uppercase tracking-wider text-slate-300 truncate">
                                prompts/{activeMeta?.file}
                              </span>
                              {previewData && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopy(previewKey, previewData.content)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/10 hover:bg-white/20 text-[11px] font-medium text-white cursor-pointer shrink-0"
                                >
                                  {copiedKey === previewKey ? (
                                    <>
                                      <Check className="w-3 h-3 text-teal-300" aria-hidden="true" />
                                      <span>Copied</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" aria-hidden="true" />
                                      <span>Copy</span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                            <pre className="text-[11.5px] font-mono text-slate-100 whitespace-pre-wrap leading-relaxed max-h-60 overflow-y-auto">
                              {loadingPreviewKey === previewKey
                                ? 'Loading template text...'
                                : previewData?.content || 'Unable to load template content.'}
                            </pre>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
};
