import { useState } from "react";
import { IconX, IconCalendarTime } from "@tabler/icons-react";
import { Button } from "./ui";
import { updateAssignment } from "../api/assignments";

const inputClass =
  "w-full border-[1.5px] border-line rounded-input px-3 py-2 text-[13px] transition-colors duration-150 " +
  "focus:outline-none focus:border-navy-light";

// <input type="datetime-local"> wants local time as "YYYY-MM-DDTHH:mm", not ISO/UTC.
function toLocalInput(date) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const QUICK_EXTENSIONS = [
  { label: "+1 day", days: 1 },
  { label: "+3 days", days: 3 },
  { label: "+1 week", days: 7 },
];

/**
 * Change or extend an assignment's deadline. Quick buttons extend from the
 * current deadline, or from now if it has already passed (extending a past
 * deadline by a day should give students a real extra day, not a date that's
 * still in the past).
 */
export default function DeadlineEditor({ assignment, onClose, onSaved }) {
  const [value, setValue] = useState(() => toLocalInput(assignment.dueDate));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function extend(days) {
    const base = Math.max(new Date(assignment.dueDate).getTime(), Date.now());
    setValue(toLocalInput(base + days * 24 * 60 * 60 * 1000));
  }

  async function handleSave() {
    if (!value) {
      setError("Pick a date and time.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const result = await updateAssignment(assignment._id, { dueDate: new Date(value).toISOString() });
      onSaved?.(result);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to update the deadline");
    } finally {
      setSaving(false);
    }
  }

  const isPast = new Date(assignment.dueDate).getTime() < Date.now();

  return (
    <div
      className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-[100] animate-[fadeIn_0.15s_ease-in]"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white rounded-card w-[92%] max-w-[440px] shadow-[0_20px_60px_rgba(0,0,0,0.2)] overflow-hidden">
        <div className="flex items-center justify-between px-[22px] py-4 border-b border-line">
          <h3 className="flex items-center gap-2 text-[13px] font-bold text-navy">
            <IconCalendarTime size={16} className="text-navy-light" />
            Change deadline — {assignment.title}
          </h3>
          <button onClick={onClose} className="text-text-muted hover:text-navy transition-colors duration-150" aria-label="Close">
            <IconX size={18} />
          </button>
        </div>

        <div className="p-[22px] space-y-3.5">
          <div className="text-xs text-text-muted">
            Current deadline:{" "}
            <span className={`font-semibold ${isPast ? "text-badge-red-text" : "text-text-main"}`}>
              {new Date(assignment.dueDate).toLocaleString()}
              {isPast && " (passed)"}
            </span>
          </div>

          <div>
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-text-main mb-1.5">New deadline</label>
            <input type="datetime-local" className={inputClass} value={value} onChange={(e) => setValue(e.target.value)} />
          </div>

          <div className="flex flex-wrap gap-2">
            {QUICK_EXTENSIONS.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => extend(q.days)}
                className="px-3 py-1.5 bg-bg-page border-[1.5px] border-line rounded-full text-xs font-medium text-text-main transition-colors duration-150 hover:bg-badge-blue-bg hover:border-navy-light hover:text-navy-light"
              >
                {q.label}
              </button>
            ))}
          </div>

          <p className="text-[11px] text-text-muted leading-relaxed">
            Students are notified of the change. Anyone who submitted before the new deadline is no longer marked late.
          </p>
          {error && <div className="bg-badge-red-bg text-badge-red-text text-xs rounded-card px-3 py-2">{error}</div>}
        </div>

        <div className="px-[22px] py-3.5 border-t border-line flex gap-2.5 justify-end">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : "Save deadline"}
          </Button>
        </div>
      </div>
    </div>
  );
}
