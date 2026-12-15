import React, { useState } from 'react';
import { Lock, ShieldAlert, ShieldCheck, SkipForward, RotateCcw, Check, Plus } from 'lucide-react';
import { AnswerValue, PrivacyPolicy, ProfileQuestion } from '../types/profile';
import { isQuestionAnswered } from '../utils/profileContext';

interface QuestionCardProps {
  question: ProfileQuestion;
  value: AnswerValue | undefined;
  isSkipped: boolean;
  onChange: (questionId: string, nextValue: AnswerValue) => void;
  onToggleSkip: (questionId: string) => void;
}

function getPrivacyMeta(policy: PrivacyPolicy) {
  switch (policy) {
    case 'private_only':
      return {
        label: 'Private local only',
        textClass: 'text-amber-800',
        Icon: Lock,
      };
    case 'generalize_on_escalate':
      return {
        label: 'Masked on escalation',
        textClass: 'text-slate-600',
        Icon: ShieldAlert,
      };
    case 'abstract_safe':
      return {
        label: 'Abstract constraint',
        textClass: 'text-teal-800',
        Icon: ShieldCheck,
      };
  }
}

export const QuestionCard: React.FC<QuestionCardProps> = ({
  question,
  value,
  isSkipped,
  onChange,
  onToggleSkip,
}) => {
  const [customItemInput, setCustomItemInput] = useState('');

  const privacy = getPrivacyMeta(question.privacyPolicy);
  const PrivacyIcon = privacy.Icon;

  const isAnswered = isQuestionAnswered(
    question.id,
    { [question.id]: value ?? '' },
    isSkipped ? [question.id] : [],
  );

  const selectedArray = Array.isArray(value) ? value : [];
  const customSelectedItems =
    question.options
      ? selectedArray.filter((item) => !question.options?.includes(item))
      : [];
  const allMultiOptions = question.options
    ? [...question.options, ...customSelectedItems]
    : customSelectedItems;

  const handleMultiSelectToggle = (option: string) => {
    if (selectedArray.includes(option)) {
      onChange(
        question.id,
        selectedArray.filter((item) => item !== option),
      );
    } else {
      onChange(question.id, [...selectedArray, option]);
    }
  };

  const handleAddCustomChip = () => {
    const trimmed = customItemInput.trim();
    if (!trimmed) return;
    if (!selectedArray.includes(trimmed)) {
      onChange(question.id, [...selectedArray, trimmed]);
    }
    setCustomItemInput('');
  };

  const groupValue =
    value && typeof value === 'object' && !Array.isArray(value) ? value : {};

  const handleGroupChange = (subId: string, option: string) => {
    const current = groupValue[subId];
    onChange(question.id, {
      ...groupValue,
      [subId]: current === option ? '' : option,
    });
  };

  return (
    <article
      className={`rounded-xl border transition-colors duration-150 p-5 ${
        isSkipped
          ? 'bg-slate-50/80 border-slate-200/80'
          : isAnswered
            ? 'bg-white border-teal-700/30'
            : 'bg-white border-slate-200'
      }`}
    >
      {/* Top unboxed metadata row — zero pills */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span className="font-mono font-medium tabular-nums text-slate-700">
            Q{String(question.number).padStart(2, '0')}
          </span>
          <span aria-hidden="true">·</span>
          <span className={`inline-flex items-center gap-1.5 font-medium ${privacy.textClass}`}>
            <PrivacyIcon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{privacy.label}</span>
          </span>
          {isAnswered && (
            <>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 font-medium text-teal-700">
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Fed to local profile</span>
              </span>
            </>
          )}
          {isSkipped && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-slate-500">Skipped</span>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={() => onToggleSkip(question.id)}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
        >
          {isSkipped ? (
            <>
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Answer this</span>
            </>
          ) : (
            <>
              <SkipForward className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Skip</span>
            </>
          )}
        </button>
      </div>

      {/* Question Prompt & Helper */}
      <div className={isSkipped ? 'opacity-50 pointer-events-none select-none' : ''}>
        <label
          htmlFor={`input-${question.id}`}
          className="block text-[15px] font-semibold text-slate-900 leading-snug mb-1"
        >
          {question.prompt}
        </label>
        <p className="text-xs text-slate-500 leading-relaxed mb-3.5">{question.helperText}</p>

        {/* Text */}
        {question.inputType === 'text' && (
          <input
            id={`input-${question.id}`}
            type="text"
            disabled={isSkipped}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(question.id, e.target.value)}
            placeholder={question.placeholder}
            className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-teal-700 focus:outline-none transition-colors"
          />
        )}

        {/* Number */}
        {question.inputType === 'number' && (
          <input
            id={`input-${question.id}`}
            type="number"
            min={0}
            max={50}
            disabled={isSkipped}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(question.id, e.target.value)}
            placeholder={question.placeholder}
            className="w-40 rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-teal-700 focus:outline-none transition-colors"
          />
        )}

        {/* Textarea */}
        {question.inputType === 'textarea' && (
          <textarea
            id={`input-${question.id}`}
            rows={2}
            disabled={isSkipped}
            value={typeof value === 'string' ? value : ''}
            onChange={(e) => onChange(question.id, e.target.value)}
            placeholder={question.placeholder}
            className="w-full rounded-lg border border-slate-200 bg-slate-50/50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-teal-700 focus:outline-none transition-colors resize-y"
          />
        )}

        {/* Single Select */}
        {question.inputType === 'select' && question.options && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="radiogroup" aria-label={question.prompt}>
            {question.options.map((opt) => {
              const selected = value === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={isSkipped}
                  onClick={() => onChange(question.id, selected ? '' : opt)}
                  className={`flex items-center justify-between gap-2 text-left px-3.5 py-2.5 rounded-lg border text-sm transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                    selected
                      ? 'border-teal-700 bg-teal-50/60 text-teal-950 font-medium'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="leading-snug">{opt}</span>
                  {selected && <Check className="w-4 h-4 text-teal-700 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        )}

        {/* Multi-Select (with optional inline custom item adder for Household Items) */}
        {question.inputType === 'multi-select' && allMultiOptions.length > 0 && (
          <div className="flex flex-col gap-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" role="group" aria-label={question.prompt}>
              {allMultiOptions.map((opt) => {
                const selected = selectedArray.includes(opt);
                return (
                  <button
                    key={opt}
                    type="button"
                    disabled={isSkipped}
                    onClick={() => handleMultiSelectToggle(opt)}
                    className={`flex items-center justify-between gap-2 text-left px-3.5 py-2.5 rounded-lg border text-sm transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                      selected
                        ? 'border-teal-700 bg-teal-50/60 text-teal-950 font-medium'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="leading-snug">{opt}</span>
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" aria-hidden="true" />}
                    </span>
                  </button>
                );
              })}
            </div>

            {question.allowCustomChip && (
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  disabled={isSkipped}
                  value={customItemInput}
                  onChange={(e) => setCustomItemInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomChip();
                    }
                  }}
                  placeholder={question.customChipPlaceholder ?? 'Add another item...'}
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-teal-700 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isSkipped || !customItemInput.trim()}
                  onClick={handleAddCustomChip}
                  className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200/80 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Add item</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Group Select (separate rows for Aadhaar, Bank, PAN inside single card) */}
        {question.inputType === 'group-select' && question.subFields && (
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
            {question.subFields.map((sub) => {
              const currentSubVal = groupValue[sub.id] ?? '';
              return (
                <div key={sub.id} className="p-3.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800">{sub.label}</span>
                    {currentSubVal && (
                      <span className="text-xs font-medium text-teal-700">{currentSubVal}</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sub.options.map((opt) => {
                      const active = currentSubVal === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={isSkipped}
                          onClick={() => handleGroupChange(sub.id, opt)}
                          className={`px-3 py-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
                            active
                              ? 'border-teal-700 bg-teal-50 text-teal-950 font-medium'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Footer note explaining why Private LLM asks this & privacy boundary */}
      <div className="mt-3.5 pt-3 border-t border-slate-100 flex flex-col gap-1 text-xs text-slate-500">
        <div>
          <span className="font-medium text-slate-700">How this feeds planning: </span>
          <span>{question.llmUsageHint}</span>
        </div>
        <div>
          <span className="font-medium text-slate-700">Escalation rule: </span>
          <span>{question.privacyNote}</span>
        </div>
      </div>
    </article>
  );
};
