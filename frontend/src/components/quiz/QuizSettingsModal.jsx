import { useState } from "react";
import { IconX } from "@tabler/icons-react";
import { Button } from "../ui";
import { updateQuizSettings } from "../../api/quizzes";
import QuizSettingsFields from "./QuizSettingsFields";
import { quizToSettings, settingsToPayload } from "./quizWindow";

/** Edit an existing quiz's availability window / shuffle flags. */
export default function QuizSettingsModal({ quiz, onClose, onSaved }) {
  const [settings, setSettings] = useState(() => quizToSettings(quiz));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function handleSave() {
    setSaving(true);
    setError("");
    try {
      const updated = await updateQuizSettings(quiz._id, settingsToPayload(settings));
      onSaved?.(updated);
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save quiz settings");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-[100] animate-[fadeIn_0.15s_ease-in]"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white rounded-card w-[92%] max-w-[520px] shadow-[0_20px_60px_rgba(0,0,0,0.2)] overflow-hidden">
        <div className="flex items-center justify-between px-[22px] py-4 border-b border-line">
          <h3 className="text-[13px] font-bold text-navy">Quiz settings — {quiz.title}</h3>
          <button onClick={onClose} className="text-text-muted hover:text-navy transition-colors duration-150" aria-label="Close">
            <IconX size={18} />
          </button>
        </div>
        <div className="p-[22px] space-y-3">
          <QuizSettingsFields value={settings} onChange={setSettings} />
          <p className="text-[10px] text-text-muted">Shuffle changes apply to attempts started after saving.</p>
          {error && <div className="bg-badge-red-bg text-badge-red-text text-xs rounded-card px-3 py-2">{error}</div>}
        </div>
        <div className="px-[22px] py-3.5 border-t border-line flex gap-2.5 justify-end">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </div>
  );
}
