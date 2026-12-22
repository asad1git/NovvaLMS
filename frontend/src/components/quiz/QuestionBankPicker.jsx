import { useEffect, useState } from "react";
import { IconX, IconListCheck, IconWriting, IconDatabase } from "@tabler/icons-react";
import { Button, Badge, EmptyState, LoadingState, SearchInput } from "../ui";
import { getQuestionBank } from "../../api/quizzes";

/**
 * "Add from question bank" picker. Lists questions from every quiz in the
 * offerings this teacher manages (GET /courses/:id/question-bank, manager
 * only) and hands the chosen ones back as plain question-builder objects —
 * COPIES, so editing them in the new quiz never touches the source quiz.
 */
export default function QuestionBankPicker({ courseId, onAdd, onClose }) {
  const [search, setSearch] = useState("");
  const [topic, setTopic] = useState("");
  const [topics, setTopics] = useState([]);
  const [questions, setQuestions] = useState([]);
  const [selected, setSelected] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const data = await getQuestionBank(courseId, { q: search.trim(), topic });
        if (cancelled) return;
        setQuestions(data.questions);
        if (!topic && !search.trim()) setTopics(data.topics);
        setError("");
      } catch (err) {
        if (!cancelled) setError(err.response?.data?.message || "Failed to load question bank");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [courseId, search, topic]);

  function toggle(q) {
    setSelected((prev) => {
      const next = { ...prev };
      if (next[q._id]) delete next[q._id];
      else next[q._id] = q;
      return next;
    });
  }

  function handleAdd() {
    const copies = Object.values(selected).map((q) => ({
      type: q.type,
      text: q.text,
      options: q.type === "subjective" ? ["", "", "", ""] : [...q.options],
      correctOptionIndex: q.type === "subjective" ? 0 : q.correctOptionIndex,
      maxScore: q.type === "subjective" ? q.maxScore || 5 : 1,
      topic: q.topic || "",
      explanation: q.explanation || "",
      modelAnswer: q.modelAnswer || "",
      useRubricForGrading: !!q.useRubricForGrading,
    }));
    onAdd(copies);
    onClose();
  }

  const selectedCount = Object.keys(selected).length;

  return (
    <div
      className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-[100] animate-[fadeIn_0.15s_ease-in]"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="bg-white rounded-card w-[94%] max-w-[720px] max-h-[85vh] flex flex-col shadow-[0_20px_60px_rgba(0,0,0,0.2)] overflow-hidden">
        <div className="flex items-center justify-between px-[22px] py-4 border-b border-line">
          <h3 className="flex items-center gap-2 text-[13px] font-bold text-navy">
            <IconDatabase size={16} className="text-navy-light" /> Add from question bank
          </h3>
          <button onClick={onClose} className="text-text-muted hover:text-navy transition-colors duration-150" aria-label="Close">
            <IconX size={18} />
          </button>
        </div>

        <div className="px-[22px] pt-3.5 pb-2 flex flex-col sm:flex-row gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Search question text…" className="flex-1" />
          <select
            className="border border-line rounded-input px-2.5 py-1.5 text-xs bg-white focus:outline-none focus:border-navy-light"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          >
            <option value="">All topics</option>
            {topics.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto px-[22px] pb-3 space-y-2">
          {error && <div className="bg-badge-red-bg text-badge-red-text text-xs rounded-card px-3 py-2">{error}</div>}
          {loading ? (
            <LoadingState label="Loading questions…" />
          ) : questions.length === 0 ? (
            <EmptyState
              icon={<IconDatabase size={32} className="text-text-muted" />}
              title={search || topic ? "No questions match." : "No earlier questions yet — create a quiz first."}
            />
          ) : (
            questions.map((q) => {
              const isSel = !!selected[q._id];
              return (
                <label
                  key={q._id}
                  className={`flex items-start gap-2.5 border rounded-[6px] p-2.5 cursor-pointer transition-colors duration-150 ${
                    isSel ? "border-navy-light bg-badge-blue-bg" : "border-line hover:bg-bg-page"
                  }`}
                >
                  <input type="checkbox" className="mt-0.5" checked={isSel} onChange={() => toggle(q)} />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium text-text-main">{q.text}</div>
                    {q.type !== "subjective" && (
                      <div className="text-[11px] text-text-muted mt-0.5">
                        {q.options.map((o, i) => (
                          <span key={i} className={i === q.correctOptionIndex ? "text-success font-medium" : ""}>
                            {String.fromCharCode(65 + i)}. {o}
                            {i < q.options.length - 1 ? "  ·  " : ""}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      <Badge variant={q.type === "subjective" ? "amber" : "blue"}>
                        {q.type === "subjective" ? <IconWriting size={11} /> : <IconListCheck size={11} />}
                        {q.type === "subjective" ? "Subjective" : "MCQ"}
                      </Badge>
                      {q.topic && <Badge>{q.topic}</Badge>}
                      {q.sourceQuiz && (
                        <span className="text-[10px] text-text-muted">
                          from {q.sourceCourse?.code ? `${q.sourceCourse.code} · ` : ""}
                          {q.sourceQuiz.title}
                        </span>
                      )}
                    </div>
                  </div>
                </label>
              );
            })
          )}
        </div>

        <div className="px-[22px] py-3.5 border-t border-line flex items-center justify-between gap-2.5">
          <span className="text-xs text-text-muted">{selectedCount} selected</span>
          <div className="flex gap-2.5">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button onClick={handleAdd} disabled={selectedCount === 0}>
              Add {selectedCount || ""} to quiz
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
