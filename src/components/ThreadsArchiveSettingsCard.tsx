import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type { PayloadUpdater } from '../App';
import type { ChallengeItem, EncryptedVaultPayload } from '../types/planner';
import {
  exportThreadsArchiveToServerFolder,
  fetchDefaultThreadArchiveFolder,
  listThreadArchiveFiles,
  loadThreadArchiveFromServerFolder,
  type ThreadArchiveFileEntry,
} from '../utils/gatewayApi';
import {
  base64ToUint8Array,
  buildThreadsArchiveBlob,
  mergeImportedThreads,
  parseThreadsArchiveZip,
  triggerBlobDownload,
} from '../utils/threadArchive';

interface ThreadsArchiveSettingsCardProps {
  payload: EncryptedVaultPayload;
  username: string;
  isTestMode: boolean;
  onUpdatePayload: (next: PayloadUpdater) => Promise<void>;
  embedded?: boolean;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ThreadsArchiveSettingsCard: React.FC<ThreadsArchiveSettingsCardProps> = ({
  payload,
  username,
  isTestMode,
  onUpdatePayload,
  embedded = false,
}) => {
  const savedConfig = payload.threadBackupConfig;
  const [folderDraft, setFolderDraft] = useState(savedConfig?.folderPath ?? '');
  const [defaultFolderPath, setDefaultFolderPath] = useState('');
  const [folderFiles, setFolderFiles] = useState<ThreadArchiveFileEntry[]>([]);
  const [loadingFolder, setLoadingFolder] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [replaceExisting, setReplaceExisting] = useState(false);
  const [copiedPath, setCopiedPath] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof savedConfig?.folderPath === 'string' && savedConfig.folderPath !== folderDraft) {
      setFolderDraft(savedConfig.folderPath);
    }
    // Only sync when persisted value changes externally
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [savedConfig?.folderPath]);

  const refreshFolderListing = useCallback(
    async (overridePath?: string) => {
      setLoadingFolder(true);
      try {
        const target = (overridePath ?? folderDraft).trim();
        if (!target) {
          const info = await fetchDefaultThreadArchiveFolder();
          setDefaultFolderPath(info.defaultFolderPath);
          setFolderFiles(info.files);
        } else {
          const info = await listThreadArchiveFiles(target);
          setFolderFiles(info.files);
        }
      } catch (err) {
        setFolderFiles([]);
        if ((overridePath ?? folderDraft).trim()) {
          setErrorMessage(err instanceof Error ? err.message : 'Could not read folder.');
        }
      } finally {
        setLoadingFolder(false);
      }
    },
    [folderDraft],
  );

  useEffect(() => {
    void fetchDefaultThreadArchiveFolder()
      .then((info) => {
        setDefaultFolderPath(info.defaultFolderPath);
        if (!savedConfig?.folderPath?.trim()) {
          setFolderFiles(info.files);
        }
      })
      .catch(() => {});

    if (savedConfig?.folderPath?.trim()) {
      void refreshFolderListing(savedConfig.folderPath);
    }
    // Initial mount load only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveFolder = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    const trimmed = folderDraft.trim();
    try {
      await onUpdatePayload((prev) => ({
        ...prev,
        threadBackupConfig: {
          ...prev.threadBackupConfig,
          folderPath: trimmed || undefined,
        },
        updatedAt: new Date().toISOString(),
      }));
      await refreshFolderListing(trimmed);
      setStatusMessage(
        trimmed
          ? `Export folder saved: ${trimmed}`
          : `Using default export folder: ${defaultFolderPath || '~/freshbreath/data/thread-exports'}`,
      );
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Could not save folder path.');
    }
  };

  const handleExportAllThreads = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    setExporting(true);
    const sourceLabel = isTestMode ? 'Test Mode' : username;
    const requestedFolder = folderDraft.trim();
    const challenges = payload.challenges;

    try {
      const serverResult = await exportThreadsArchiveToServerFolder({
        folderPath: requestedFolder || undefined,
        sourceLabel,
        challenges,
      });

      const bytes = base64ToUint8Array(serverResult.zipBase64);
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/zip' });
      triggerBlobDownload(blob, serverResult.fileName);

      setFolderFiles(serverResult.files);
      await onUpdatePayload((prev) => ({
        ...prev,
        threadBackupConfig: {
          ...prev.threadBackupConfig,
          folderPath: requestedFolder || undefined,
          lastExportPath: serverResult.fullPath,
          lastExportFileName: serverResult.fileName,
          lastExportedAt: serverResult.exportedAt,
          lastExportThreadCount: serverResult.threadCount,
        },
        updatedAt: new Date().toISOString(),
      }));

      setStatusMessage(
        `Exported ${serverResult.threadCount} thread${serverResult.threadCount === 1 ? '' : 's'} to ${serverResult.fullPath} and started browser download.`,
      );
    } catch {
      // Fallback: still download unlocked portable ZIP directly in the browser
      try {
        const { blob, fileName, manifest } = await buildThreadsArchiveBlob(
          challenges,
          sourceLabel,
        );
        triggerBlobDownload(blob, fileName);
        await onUpdatePayload((prev) => ({
          ...prev,
          threadBackupConfig: {
            ...prev.threadBackupConfig,
            folderPath: requestedFolder || undefined,
            lastExportPath: requestedFolder ? `${requestedFolder} (browser download)` : fileName,
            lastExportFileName: fileName,
            lastExportedAt: manifest.exportedAt,
            lastExportThreadCount: manifest.threadCount,
          },
          updatedAt: new Date().toISOString(),
        }));
        setStatusMessage(
          `Downloaded ${manifest.threadCount} thread${manifest.threadCount === 1 ? '' : 's'} as ${fileName} (server folder write was unavailable).`,
        );
      } catch (fallbackErr) {
        setErrorMessage(
          fallbackErr instanceof Error ? fallbackErr.message : 'Failed to export threads ZIP.',
        );
      }
    } finally {
      setExporting(false);
    }
  };

  const applyParsedChallenges = async (
    incoming: ChallengeItem[],
    sourceName: string,
  ) => {
    let summaryText = '';
    await onUpdatePayload((prev) => {
      const merged = mergeImportedThreads(
        prev.challenges,
        incoming,
        replaceExisting ? 'replace' : 'merge',
      );
      summaryText = replaceExisting
        ? `Replaced workspace with ${merged.addedCount} thread${merged.addedCount === 1 ? '' : 's'} from ${sourceName}.`
        : `Imported from ${sourceName}: ${merged.addedCount} new, ${merged.mergedCount} merged${merged.skippedCount > 0 ? `, ${merged.skippedCount} already up to date` : ''}.`;
      return {
        ...prev,
        challenges: merged.challenges,
        updatedAt: new Date().toISOString(),
      };
    });
    setStatusMessage(summaryText);
  };

  const handleFileInputChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setStatusMessage(null);
    setImporting(true);
    try {
      const parsed = await parseThreadsArchiveZip(file, file.name);
      await applyParsedChallenges(parsed.challenges, file.name);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not read this ZIP thread archive.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleImportFromFolder = async (fileName?: string) => {
    setErrorMessage(null);
    setStatusMessage(null);
    setImporting(true);
    try {
      const loaded = await loadThreadArchiveFromServerFolder({
        folderPath: folderDraft.trim() || undefined,
        fileName,
      });
      const bytes = base64ToUint8Array(loaded.zipBase64);
      const parsed = await parseThreadsArchiveZip(bytes, loaded.fileName);
      await applyParsedChallenges(parsed.challenges, loaded.fileName);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not import ZIP backup from folder.',
      );
    } finally {
      setImporting(false);
    }
  };

  const handleCopyLastPath = async () => {
    if (!savedConfig?.lastExportPath) return;
    try {
      await navigator.clipboard.writeText(savedConfig.lastExportPath);
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const activeFolderLabel = folderDraft.trim() || defaultFolderPath || '~/freshbreath/data/thread-exports';

  return (
    <div
      className={
        embedded
          ? 'px-5 py-4 sm:px-6 flex flex-col gap-4'
          : 'glass-panel rounded-2xl p-5 sm:p-6 flex flex-col gap-4'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-0.5 min-w-0">
          <h2 className="text-base font-bold text-slate-900">
            Export &amp; Import Threads (Portable ZIP)
          </h2>
          <p className="text-xs text-slate-600 leading-relaxed">
            Unlocked plain ZIP backup — no passphrase or user lock. Works in Test Mode, any logged-in user, and across desktops.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11px] font-mono font-semibold text-slate-800 bg-white/55 border border-white/80 px-2.5 py-1 rounded-lg tabular-nums whitespace-nowrap">
            {payload.challenges.length} thread{payload.challenges.length === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-subpanel hover:bg-white/80 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
          >
            <span>{expanded ? 'Shrink' : 'Expand'}</span>
            {expanded ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="flex flex-col gap-4">
      {/* Store threads in folder */}
      <div className="rounded-2xl glass-subpanel p-4 flex flex-col gap-2.5 border border-white/75">
        <label
          htmlFor="thread-backup-folder"
          className="text-xs font-bold text-slate-900"
        >
          Store threads in folder
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id="thread-backup-folder"
            type="text"
            value={folderDraft}
            onChange={(e) => setFolderDraft(e.target.value)}
            placeholder={defaultFolderPath || '~/freshbreath/data/thread-exports'}
            className="flex-1 rounded-xl glass-input px-3.5 py-2 text-xs font-mono text-slate-900"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSaveFolder()}
              className="px-3.5 py-2 rounded-xl bg-white/85 hover:bg-white border border-slate-200/90 text-xs font-semibold text-slate-900 cursor-pointer whitespace-nowrap"
            >
              Save Folder
            </button>
            <button
              type="button"
              disabled={loadingFolder}
              onClick={() => void refreshFolderListing()}
              aria-label="Refresh ZIP backups list"
              title="Refresh folder"
              className="p-2 rounded-xl bg-white/85 hover:bg-white border border-slate-200/90 text-slate-700 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingFolder ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>
        <div className="text-[11px] text-slate-500 font-mono break-all">
          Active folder: {activeFolderLabel}
        </div>
      </div>

      {/* Export & Import Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={exporting}
          onClick={() => void handleExportAllThreads()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-55 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{exporting ? 'Exporting ZIP…' : 'Export All Threads (ZIP)'}</span>
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept=".zip,application/zip"
          onChange={(e) => void handleFileInputChange(e)}
          className="hidden"
        />
        <button
          type="button"
          disabled={importing}
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-55 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Upload className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{importing ? 'Importing…' : 'Import Threads (ZIP)'}</span>
        </button>

        {folderFiles.length > 0 && (
          <button
            type="button"
            disabled={importing}
            onClick={() => void handleImportFromFolder()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/85 hover:bg-white border border-slate-200/90 disabled:opacity-55 text-slate-900 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>Import Latest from Folder</span>
          </button>
        )}
      </div>

      {/* Merge vs Replace option */}
      <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none self-start">
        <input
          type="checkbox"
          checked={replaceExisting}
          onChange={(e) => setReplaceExisting(e.target.checked)}
          className="rounded border-slate-300 text-teal-700"
        />
        <span>
          Replace all existing threads on import (leave unchecked to safely merge with existing threads)
        </span>
      </label>

      {/* Last dump exported summary */}
      {savedConfig?.lastExportPath && (
        <div className="rounded-xl bg-teal-50/75 border border-teal-200/80 p-3.5 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-teal-900">
              Last Dump Exported
            </span>
            <button
              type="button"
              onClick={() => void handleCopyLastPath()}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/85 hover:bg-white border border-teal-200/90 text-[11px] font-semibold text-teal-900 cursor-pointer"
            >
              {copiedPath ? (
                <>
                  <Check className="w-3 h-3" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  <span>Copy Path</span>
                </>
              )}
            </button>
          </div>
          <div className="text-xs font-mono text-slate-900 break-all">
            {savedConfig.lastExportPath}
          </div>
          <div className="text-[11px] text-slate-600 tabular-nums">
            {savedConfig.lastExportThreadCount ?? 0} thread
            {(savedConfig.lastExportThreadCount ?? 0) === 1 ? '' : 's'}
            {savedConfig.lastExportedAt
              ? ` · ${new Date(savedConfig.lastExportedAt).toLocaleString()}`
              : ''}
          </div>
        </div>
      )}

      {/* Existing ZIP dumps in folder */}
      {folderFiles.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            ZIP Dumps in Folder ({folderFiles.length})
          </span>
          <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto pr-1">
            {folderFiles.map((file) => (
              <div
                key={file.fullPath}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/75 border border-slate-200/80 px-3 py-2 text-xs"
              >
                <div className="flex flex-col min-w-0">
                  <span className="font-mono font-semibold text-slate-900 truncate">
                    {file.fileName}
                  </span>
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {formatBytes(file.sizeBytes)} · {new Date(file.modifiedAt).toLocaleString()}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleImportFromFolder(file.fileName)}
                  className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                >
                  Import
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {statusMessage && (
        <div className="rounded-xl bg-emerald-50/85 border border-emerald-200/90 px-3.5 py-2.5 text-xs text-emerald-950 font-medium break-all">
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div className="rounded-xl bg-red-50/85 border border-red-200/90 px-3.5 py-2.5 text-xs text-red-900 font-medium">
          {errorMessage}
        </div>
      )}
        </div>
      )}
    </div>
  );
};
