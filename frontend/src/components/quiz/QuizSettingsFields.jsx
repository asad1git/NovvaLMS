import { IconCalendarTime, IconArrowsShuffle } from "@tabler/icons-react";

const inputClass =
  "border-[1.5px] border-line rounded-input px-3 py-2 text-[13px] bg-white transition-colors duration-150 " +
  "focus:outline-none focus:border-navy-light";

/**
 * Availability window + shuffle toggles for a quiz. Controlled: `value` is
 * the shape from quizWindow.js#BLANK_QUIZ_SETTINGS. Used by both the quiz
 * builder (creation) and QuizSettingsModal (editing an existing quiz).
 */
export default function QuizSettingsFields({ value, onChange }) {
  const set = (patch) => onChange({ ...value, ...patch });
  const inverted =
    value.availableFrom && value.availableUntil && new Date(value.availableUntil) <= new Date(value.availableFrom);

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-main">
        <IconCalendarTime size={14} className="text-navy-light" />
        Availability (optional)
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <label className="block">
          <span className="block text-[11px] text-text-muted mb-1">Opens</span>
          <input
            type="datetime-local"
            className={`w-full ${inputClass}`}
            value={value.availableFrom}
            onChange={(e) => set({ availableFrom: e.target.value })}
          />
        </label>
        <label className="block">
          <span className="block text-[11px] text-text-muted mb-1">Closes</span>
          <input
            type="datetime-local"
            className={`w-full ${inputClass}`}
            value={value.availableUntil}
            onChange={(e) => set({ availableUntil: e.target.value })}
          />
        </label>
      </div>
      {inverted ? (
        <p className="text-[11px] text-badge-red-text">The closing time must be after the opening time.</p>
      ) : (
        <p className="text-[10px] text-text-muted">
          Leave blank for no limit. Students can't start outside this window; anyone who started before it closes still
          gets their full time limit.
        </p>
      )}

      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-main pt-1">
        <IconArrowsShuffle size={14} className="text-navy-light" />
        Shuffling
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1.5">
        <label className="flex items-center gap-1.5 text-[11px] text-text-main">
          <input
            type="checkbox"
            checked={!!value.shuffleQuestions}
            onChange={(e) => set({ shuffleQuestions: e.target.checked })}
          />
          Shuffle question order per student
        </label>
        <label className="flex items-center gap-1.5 text-[11px] text-text-main">
          <input
            type="checkbox"
            checked={!!value.shuffleOptions}
            onChange={(e) => set({ shuffleOptions: e.target.checked })}
          />
          Shuffle multiple-choice options per student
        </label>
      </div>
    </div>
  );
}
