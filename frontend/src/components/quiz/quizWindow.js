// Shared helpers for a quiz's optional availability window
// (Quiz.availableFrom / availableUntil — null means "no limit").
// The server is the real gate (quizController.startOrResumeAttempt); these
// only drive labels and the disabled state of the Start button.

export function formatQuizDate(value) {
  return new Date(value).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "upcoming" | "open" | "closed" plus a short label for the student list. */
export function quizAvailability(quiz, now = Date.now()) {
  const from = quiz.availableFrom ? new Date(quiz.availableFrom).getTime() : null;
  const until = quiz.availableUntil ? new Date(quiz.availableUntil).getTime() : null;
  if (from && now < from) return { state: "upcoming", label: `Opens ${formatQuizDate(from)}` };
  if (until && now > until) return { state: "closed", label: "Closed" };
  if (until) return { state: "open", label: `Due ${formatQuizDate(until)}` };
  return { state: "open", label: "" };
}

// <input type="datetime-local"> works in local time without a zone suffix.
export function toLocalInputValue(value) {
  if (!value) return "";
  const d = new Date(value);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Form state -> API payload (empty input clears the bound). */
export function settingsToPayload(settings) {
  return {
    availableFrom: settings.availableFrom ? new Date(settings.availableFrom).toISOString() : null,
    availableUntil: settings.availableUntil ? new Date(settings.availableUntil).toISOString() : null,
    shuffleQuestions: !!settings.shuffleQuestions,
    shuffleOptions: !!settings.shuffleOptions,
  };
}

export const BLANK_QUIZ_SETTINGS = () => ({
  availableFrom: "",
  availableUntil: "",
  shuffleQuestions: false,
  shuffleOptions: false,
});

export function quizToSettings(quiz) {
  return {
    availableFrom: toLocalInputValue(quiz.availableFrom),
    availableUntil: toLocalInputValue(quiz.availableUntil),
    shuffleQuestions: !!quiz.shuffleQuestions,
    shuffleOptions: !!quiz.shuffleOptions,
  };
}
