import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckSquare,
  Lock,
  ShieldCheck,
  Square,
  X,
} from 'lucide-react';
import {
  GoogleTasksSyncPlan,
  InboundGoogleTaskAddition,
  OutboundGoogleTaskChange,
} from '../utils/googleTasksApi';

interface GoogleTasksSyncModalProps {
  plan: GoogleTasksSyncPlan;
  syncing: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (finalPlan: {
    outbound: OutboundGoogleTaskChange[];
    inbound: InboundGoogleTaskAddition[];
  }) => Promise<void>;
}

export const GoogleTasksSyncModal: React.FC<GoogleTasksSyncModalProps> = ({
  plan,
  syncing,
  error,
  onCancel,
  onConfirm,
}) => {
  const [outbound, setOutbound] = useState<OutboundGoogleTaskChange[]>(plan.outboundChanges);
  const [inbound, setInbound] = useState<InboundGoogleTaskAddition[]>(plan.inboundAdditions);

  const selectedOutboundCount = outbound.filter((item) => item.includeItem).length;
  const selectedInboundCount = inbound.filter((item) => item.includeItem).length;
  const hasAnySelection = selectedOutboundCount > 0 || selectedInboundCount > 0;

  const toggleOutbound = (taskId: string) => {
    setOutbound((prev) =>
      prev.map((item) =>
        item.taskId === taskId ? { ...item, includeItem: !item.includeItem } : item,
      ),
    );
  };

  const updateOutboundTitle = (taskId: string, nextTitle: string) => {
    setOutbound((prev) =>
      prev.map((item) =>
        item.taskId === taskId ? { ...item, outboundTitle: nextTitle } : item,
      ),
    );
  };

  const toggleInbound = (googleTaskId: string) => {
    setInbound((prev) =>
      prev.map((item) =>
        item.googleTaskId === googleTaskId
          ? { ...item, includeItem: !item.includeItem }
          : item,
      ),
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 glass-overlay flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-tasks-sync-title"
    >
      <div className="glass-modal rounded-2xl max-w-2xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-white/70 flex items-start justify-between gap-4">
          <div>
            <h2
              id="google-tasks-sync-title"
              className="text-base font-bold text-slate-900"
            >
              Confirm Sync with Google Tasks
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Target list: <span className="font-semibold text-slate-800">{plan.taskListTitle}</span> ·{' '}
              <span className="tabular-nums">{selectedOutboundCount} outbound update(s)</span> ·{' '}
              <span className="tabular-nums">{selectedInboundCount} inbound import(s)</span>
            </p>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={onCancel}
            aria-label="Close Google Tasks confirmation dialog"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto flex flex-col gap-5 text-xs">
          {/* Privacy & Transport Honesty Banner */}
          <div className="rounded-xl bg-teal-50/75 border border-teal-200/80 p-3.5 flex items-start gap-2.5 text-teal-950">
            <ShieldCheck className="w-4 h-4 text-teal-800 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="leading-relaxed">
              <span className="font-semibold">Transport &amp; Zero-PII Safeguard: </span>
              Sync traffic travels over encrypted HTTPS directly from your browser to Google Tasks (preventing network middlemen). Only the sanitized task title and completion checkbox below are sent—your private how-to steps, Do&apos;s/Don&apos;ts, and vault answers never leave Fresh Breath.
            </div>
          </div>

          {/* Outbound: Fresh Breath Daily Focus -> Google Tasks */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
              <ArrowUpRight className="w-3.5 h-3.5 text-teal-800" aria-hidden="true" />
              <span>Push from Daily Focus to Google Tasks ({outbound.length})</span>
            </div>

            {outbound.length === 0 ? (
              <div className="rounded-xl glass-subpanel px-3.5 py-3 text-slate-600">
                All current Daily Focus items are already up to date in {plan.taskListTitle}.
              </div>
            ) : (
              <div className="divide-y divide-white/70 glass-subpanel rounded-xl">
                {outbound.map((item) => (
                  <div key={item.taskId} className="p-3 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => toggleOutbound(item.taskId)}
                        className="inline-flex items-start gap-2 text-left cursor-pointer"
                      >
                        {item.includeItem ? (
                          <CheckSquare className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <div className="font-semibold text-slate-900">
                            {item.operation === 'create' ? 'Create in Google Tasks' : 'Update status in Google Tasks'} ·{' '}
                            <span className="font-normal text-slate-600">
                              {item.completed ? 'Completed' : 'Needs action'}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Source thread: {item.challengeTitle}
                            {item.wasSanitized && ` · Masked: ${item.redactionNotes.join(', ')}`}
                          </div>
                        </div>
                      </button>
                    </div>

                    {item.includeItem && (
                      <div className="pl-6">
                        <label
                          htmlFor={`outbound-title-${item.taskId}`}
                          className="sr-only"
                        >
                          Task title sent to Google Tasks
                        </label>
                        <input
                          id={`outbound-title-${item.taskId}`}
                          type="text"
                          value={item.outboundTitle}
                          onChange={(e) => updateOutboundTitle(item.taskId, e.target.value)}
                          className="w-full rounded-lg glass-input px-3 py-1.5 text-xs font-medium text-slate-900"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Inbound: Google Tasks -> Fresh Breath Daily Focus */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-slate-900">
              <ArrowDownLeft className="w-3.5 h-3.5 text-teal-800" aria-hidden="true" />
              <span>Pull from Google Tasks into Daily Focus ({inbound.length})</span>
            </div>

            {inbound.length === 0 ? (
              <div className="rounded-xl glass-subpanel px-3.5 py-3 text-slate-600">
                No new tasks found in {plan.taskListTitle} to import into Daily Focus.
              </div>
            ) : (
              <div className="divide-y divide-white/70 glass-subpanel rounded-xl max-h-52 overflow-y-auto">
                {inbound.map((item) => (
                  <button
                    key={item.googleTaskId}
                    type="button"
                    onClick={() => toggleInbound(item.googleTaskId)}
                    className="w-full p-3 flex items-start gap-2.5 text-left hover:bg-white/60 transition-colors cursor-pointer"
                  >
                    {item.includeItem ? (
                      <CheckSquare className="w-4 h-4 text-teal-700 shrink-0 mt-0.5" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0">
                      <div
                        className={`font-medium ${
                          item.completed ? 'line-through text-slate-500' : 'text-slate-900'
                        }`}
                      >
                        {item.title}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Will be stored encrypted in your Fresh Breath vault ·{' '}
                        {item.completed ? 'Completed' : 'Open'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-xl bg-red-50/80 border border-red-200 px-3.5 py-2.5 text-xs font-medium text-red-800">
              {error}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-white/70 flex flex-wrap items-center justify-between gap-3 bg-white/40">
          <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-600">
            <Lock className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>Imported tasks are encrypted inside your vault</span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={syncing}
              onClick={onCancel}
              className="px-4 py-2 text-xs font-medium text-slate-700 hover:text-slate-900 cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={syncing || !hasAnySelection}
              onClick={() => void onConfirm({ outbound, inbound })}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer whitespace-nowrap"
            >
              {syncing
                ? 'Syncing with Google Tasks...'
                : `Confirm & Sync (${selectedOutboundCount + selectedInboundCount})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
