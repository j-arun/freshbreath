import React, { useMemo, useState } from 'react';
import {
  Brain,
  Check,
  Edit3,
  Pause,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { LocalLlmConfig, PrivateCoachNote } from '../types/planner';
import {
  LocalLlmPausedError,
  ProposedCoachNote,
  extractPrivateCoachNotesLocally,
} from '../utils/localLlm';
import { formatElapsedDuration, useElapsedSeconds } from '../utils/useElapsedTimer';

const DEFAULT_CATEGORIES = [
  'Commute & Travel',
  'Comfort & Pace',
  'Spending Style',
  'Shopping',
  'Food & Routine',
  'Decision Rules',
  'General Preference',
];

interface PrivateCoachViewProps {
  notes: PrivateCoachNote[];
  localLlmConfig: LocalLlmConfig;
  onSaveNotes: (nextNotes: PrivateCoachNote[]) => Promise<void>;
  onBack: () => void;
}

export const PrivateCoachView: React.FC<PrivateCoachViewProps> = ({
  notes,
  localLlmConfig,
  onSaveNotes,
  onBack,
}) => {
  const [rawThought, setRawThought] = useState('');
  const [extracting, setExtracting] = useState(false);
  const elapsedSec = useElapsedSeconds(extracting);
  const [reflection, setReflection] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [proposals, setProposals] = useState<
    Array<ProposedCoachNote & { tempId: string }>
  >([]);
  const abortRef = React.useRef<AbortController | null>(null);

  // Manual quick add
  const [manualCategory, setManualCategory] = useState(DEFAULT_CATEGORIES[0]);
  const [manualStatement, setManualStatement] = useState('');

  // Inline edit on saved notes
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCategory, setEditCategory] = useState('');
  const [editStatement, setEditStatement] = useState('');

  const groupedNotes = useMemo(() => {
    const groups = new Map<string, PrivateCoachNote[]>();
    for (const note of notes) {
      const key = note.category || 'General Preference';
      const arr = groups.get(key) ?? [];
      arr.push(note);
      groups.set(key, arr);
    }
    return Array.from(groups.entries());
  }, [notes]);

  const handleExtract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rawThought.trim()) return;
    setError(null);
    setReflection(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setExtracting(true);
    try {
      const result = await extractPrivateCoachNotesLocally(
        localLlmConfig,
        rawThought,
        notes.map((n) => n.statement),
        { signal: controller.signal },
      );
      setReflection(result.reflection);
      setProposals(
        result.notes.map((n, idx) => ({
          ...n,
          tempId: `prop-${Date.now()}-${idx}`,
        })),
      );
    } catch (err) {
      if (err instanceof LocalLlmPausedError) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Could not reach your local Private LLM. You can still add preferences manually below.',
      );
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setExtracting(false);
    }
  };

  const handleApproveProposal = async (tempId: string) => {
    const prop = proposals.find((p) => p.tempId === tempId);
    if (!prop || !prop.statement.trim()) return;
    const now = new Date().toISOString();
    const created: PrivateCoachNote = {
      id: `coach-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      category: prop.category.trim() || 'General Preference',
      statement: prop.statement.trim(),
      createdAt: now,
      updatedAt: now,
    };
    await onSaveNotes([created, ...notes]);
    setProposals((prev) => prev.filter((p) => p.tempId !== tempId));
  };

  const handleApproveAll = async () => {
    const valid = proposals.filter((p) => p.statement.trim().length > 0);
    if (valid.length === 0) return;
    const now = new Date().toISOString();
    const created: PrivateCoachNote[] = valid.map((p, idx) => ({
      id: `coach-${Date.now()}-${idx}`,
      category: p.category.trim() || 'General Preference',
      statement: p.statement.trim(),
      createdAt: now,
      updatedAt: now,
    }));
    await onSaveNotes([...created, ...notes]);
    setProposals([]);
    setRawThought('');
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualStatement.trim()) return;
    const now = new Date().toISOString();
    const created: PrivateCoachNote = {
      id: `coach-${Date.now()}`,
      category: manualCategory.trim() || 'General Preference',
      statement: manualStatement.trim(),
      createdAt: now,
      updatedAt: now,
    };
    await onSaveNotes([created, ...notes]);
    setManualStatement('');
  };

  const handleSaveEdit = async (id: string) => {
    if (!editStatement.trim()) return;
    const now = new Date().toISOString();
    await onSaveNotes(
      notes.map((n) =>
        n.id === id
          ? {
              ...n,
              category: editCategory.trim() || 'General Preference',
              statement: editStatement.trim(),
              updatedAt: now,
            }
          : n,
      ),
    );
    setEditingId(null);
  };

  const handleDeleteNote = async (id: string) => {
    await onSaveNotes(notes.filter((n) => n.id !== id));
  };

  return (
    <div className="w-full max-w-4xl flex flex-col gap-5">
      <div className="glass-panel rounded-2xl p-6 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/60">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-teal-700/12 border border-teal-700/25 flex items-center justify-center shrink-0">
              <Brain className="w-5 h-5 text-teal-800" aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900">Private Coach</h1>
              <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                Manually educate your local Private LLM. Nothing is inferred in the background—every preference is saved only when you approve or write it here.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onBack}
            className="text-xs font-semibold text-teal-800 hover:underline cursor-pointer"
          >
            ← Back to Workspace
          </button>
        </div>

        <div className="rounded-xl border border-teal-200/80 bg-teal-50/60 px-3.5 py-2.5 flex items-center gap-2 text-xs text-teal-900">
          <ShieldCheck className="w-4 h-4 text-teal-800 shrink-0" aria-hidden="true" />
          <span>
            Stored encrypted inside your vault and never sent to Gemini or Claude. Used strictly when you click{' '}
            <strong className="font-semibold">Ask Private LLM</strong> on a saved response.
          </span>
        </div>

        {/* Unstructured Daily Thought -> Draft Proposals */}
        <form onSubmit={handleExtract} className="glass-subpanel rounded-2xl p-4 flex flex-col gap-3">
          <label htmlFor="coach-raw-thought" className="text-xs font-bold uppercase tracking-wider text-slate-800">
            Share an Unstructured Thought or Update
          </label>
          <textarea
            id="coach-raw-thought"
            rows={4}
            readOnly={extracting}
            value={rawThought}
            onChange={(e) => setRawThought(e.target.value)}
            placeholder="Write freely in your own words — e.g., 'I prefer paying a bit more to avoid switching twice. After 6 PM I want calmer, quieter options. I dislike heavy crowds on weekends.'"
            className="w-full rounded-xl glass-input px-3.5 py-2.5 text-sm leading-relaxed"
          />
          <div className="flex flex-wrap items-center justify-end gap-2">
            {extracting && (
              <button
                type="button"
                onClick={() => abortRef.current?.abort()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-amber-950 bg-amber-50/90 hover:bg-amber-100 border border-amber-300/80 rounded-lg cursor-pointer"
              >
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Stop</span>
              </button>
            )}
            <button
              type="submit"
              disabled={extracting || !rawThought.trim()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="tabular-nums">
                {extracting
                  ? `Drafting updates... (${formatElapsedDuration(elapsedSec)})`
                  : 'Extract Updates for Review'}
              </span>
            </button>
          </div>
        </form>

        {error && (
          <div className="rounded-xl bg-red-50/80 border border-red-200/80 px-3.5 py-2.5 text-xs text-red-800">
            {error}
          </div>
        )}

        {reflection && (
          <div className="rounded-xl bg-white/70 border border-white/85 px-3.5 py-2.5 text-xs text-slate-700">
            {reflection}
          </div>
        )}

        {/* Proposed Updates awaiting explicit approval */}
        {proposals.length > 0 && (
          <div className="rounded-2xl border border-amber-300/80 bg-amber-50/65 p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-amber-950">
                Review Proposed Updates ({proposals.length})
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProposals([])}
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Discard All
                </button>
                <button
                  type="button"
                  onClick={() => void handleApproveAll()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Approve All</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              {proposals.map((prop) => (
                <div
                  key={prop.tempId}
                  className="rounded-xl bg-white/85 border border-amber-200/80 p-3 flex flex-col sm:flex-row sm:items-center gap-2.5"
                >
                  <input
                    type="text"
                    value={prop.category}
                    aria-label="Proposed preference category"
                    onChange={(e) =>
                      setProposals((prev) =>
                        prev.map((item) =>
                          item.tempId === prop.tempId
                            ? { ...item, category: e.target.value }
                            : item,
                        ),
                      )
                    }
                    className="sm:w-40 shrink-0 rounded-lg glass-input px-2.5 py-1.5 text-xs font-semibold"
                  />
                  <input
                    type="text"
                    value={prop.statement}
                    aria-label="Proposed preference statement"
                    onChange={(e) =>
                      setProposals((prev) =>
                        prev.map((item) =>
                          item.tempId === prop.tempId
                            ? { ...item, statement: e.target.value }
                            : item,
                        ),
                      )
                    }
                    className="flex-1 rounded-lg glass-input px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleApproveProposal(prop.tempId)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                    >
                      <Check className="w-3 h-3" aria-hidden="true" />
                      <span>Save</span>
                    </button>
                    <button
                      type="button"
                      aria-label="Discard proposed update"
                      onClick={() =>
                        setProposals((prev) => prev.filter((item) => item.tempId !== prop.tempId))
                      }
                      className="p-1.5 text-slate-500 hover:text-red-700 rounded-lg cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Quick Direct Add (works without LLM) */}
        <form onSubmit={handleAddManual} className="glass-subpanel rounded-2xl p-4 flex flex-col gap-2.5">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Add a Preference Directly
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <select
              aria-label="Category"
              value={manualCategory}
              onChange={(e) => setManualCategory(e.target.value)}
              className="sm:w-44 rounded-xl glass-input px-3 py-2 text-xs font-medium"
            >
              {DEFAULT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={manualStatement}
              onChange={(e) => setManualStatement(e.target.value)}
              placeholder="e.g., Always favor fewer transfers over saving a small fare"
              className="flex-1 rounded-xl glass-input px-3 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={!manualStatement.trim()}
              className="inline-flex items-center justify-center gap-1 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-45 rounded-xl cursor-pointer shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Add</span>
            </button>
          </div>
        </form>
      </div>

      {/* Saved Manual Memory */}
      <div className="glass-panel rounded-2xl p-6 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-bold text-slate-900">
            Saved Private Memory ({notes.length})
          </h2>
          <span className="text-[11px] text-slate-500">
            Edit or delete anytime
          </span>
        </div>

        {notes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/75 bg-white/35 px-4 py-6 text-center text-xs text-slate-600">
            No manual preferences saved yet. Share a thought above or add a preference directly to begin educating your Private LLM.
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {groupedNotes.map(([category, items]) => (
              <div key={category} className="flex flex-col gap-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-teal-900">
                  {category}
                </div>
                <div className="divide-y divide-white/60 glass-subpanel rounded-xl">
                  {items.map((note) => {
                    const isEditing = editingId === note.id;
                    return (
                      <div key={note.id} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        {isEditing ? (
                          <div className="flex-1 flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={editCategory}
                              onChange={(e) => setEditCategory(e.target.value)}
                              className="sm:w-40 rounded-lg glass-input px-2.5 py-1.5 text-xs font-semibold"
                            />
                            <input
                              type="text"
                              value={editStatement}
                              onChange={(e) => setEditStatement(e.target.value)}
                              className="flex-1 rounded-lg glass-input px-2.5 py-1.5 text-xs"
                            />
                          </div>
                        ) : (
                          <p className="text-xs text-slate-800 leading-relaxed flex-1">
                            {note.statement}
                          </p>
                        )}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {isEditing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void handleSaveEdit(note.id)}
                                className="px-2.5 py-1 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="px-2 py-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                aria-label={`Edit preference: ${note.statement}`}
                                onClick={() => {
                                  setEditingId(note.id);
                                  setEditCategory(note.category);
                                  setEditStatement(note.statement);
                                }}
                                className="p-1.5 text-slate-500 hover:text-teal-800 rounded-lg cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Delete preference: ${note.statement}`}
                                onClick={() => void handleDeleteNote(note.id)}
                                className="p-1.5 text-slate-500 hover:text-red-700 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
