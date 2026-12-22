import { useEffect, useState } from "react";
import {
  IconBook,
  IconBulb,
  IconCards,
  IconFileText,
  IconInfoCircle,
  IconRefresh,
  IconSparkles,
  IconAlertTriangle,
} from "@tabler/icons-react";
import { listCourses } from "../api/courses";
import { generateStudyPlan } from "../api/studyPlan";
import { Badge, Button, Card, EmptyState, LoadingState } from "../components/ui";

// Same deterministic chip palette as ChatBot.jsx's course switcher.
const CHIP_COLORS = ["#2E75B6", "#1E8449", "#f39c12", "#8b6ac8", "#c0392b"];

/**
 * One flippable flashcard. A real <button> so it's focusable and Enter/Space
 * flip it natively; aria-pressed + a visually-hidden label tell a screen
 * reader which side is showing. The flip is pure CSS (3D rotateY with
 * hidden backfaces), respecting reduced-motion via motion-reduce.
 */
function Flashcard({ card, index }) {
  const [flipped, setFlipped] = useState(false);

  return (
    <button
      type="button"
      onClick={() => setFlipped((f) => !f)}
      aria-pressed={flipped}
      aria-label={`Flashcard ${index + 1}: ${flipped ? `answer — ${card.back}` : `question — ${card.front}`}. Press to flip.`}
      className="group relative h-[150px] w-full text-left [perspective:1000px] rounded-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-light focus-visible:ring-offset-2"
    >
      <div
        className={`relative h-full w-full transition-transform duration-500 motion-reduce:transition-none [transform-style:preserve-3d] ${
          flipped ? "[transform:rotateY(180deg)]" : ""
        }`}
      >
        <div className="absolute inset-0 flex flex-col rounded-card border-[1.5px] border-line bg-white p-4 shadow-card [backface-visibility:hidden] group-hover:shadow-card-hover">
          <div className="text-[10px] font-bold uppercase tracking-wide text-navy-light mb-1.5">Question {index + 1}</div>
          <div className="flex-1 overflow-y-auto text-[13px] font-semibold leading-[1.5] text-navy">{card.front}</div>
          <div className="text-[10px] text-text-muted mt-1.5">Click or press Enter to reveal</div>
        </div>
        <div className="absolute inset-0 flex flex-col rounded-card border-[1.5px] border-navy-light bg-badge-blue-bg p-4 shadow-card [backface-visibility:hidden] [transform:rotateY(180deg)]">
          <div className="text-[10px] font-bold uppercase tracking-wide text-success mb-1.5">Answer</div>
          <div className="flex-1 overflow-y-auto text-[13px] leading-[1.55] text-text-main">{card.back}</div>
          <div className="text-[10px] text-text-muted mt-1.5">Click to flip back</div>
        </div>
      </div>
    </button>
  );
}

function TopicCard({ entry, weak }) {
  return (
    <Card>
      <div className="flex items-start justify-between gap-3 mb-2 flex-wrap">
        <div className="flex items-center gap-2">
          <IconBulb size={17} className="text-navy-light" />
          <h2 className="text-[15px] font-bold text-navy">{entry.topic}</h2>
        </div>
        {weak && <Badge variant="red">Quiz score {weak.percentage}%</Badge>}
      </div>

      {entry.focusNote && <p className="text-[13px] leading-[1.6] text-text-main mb-3">{entry.focusNote}</p>}

      <div className="mb-4">
        <div className="text-[11px] font-semibold uppercase tracking-wide text-text-muted mb-1.5">Revise</div>
        {entry.revisionMaterials.length === 0 ? (
          <p className="text-xs text-text-muted">No specific material matched — review your course materials.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {entry.revisionMaterials.map((title) => (
              <span
                key={title}
                className="inline-flex items-center gap-1 bg-badge-blue-bg text-navy-light text-[11px] font-medium px-2.5 py-1 rounded-input border border-navy-light/20"
              >
                <IconFileText size={13} />
                {title}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-text-muted mb-2">
        <IconCards size={14} />
        Flashcards ({entry.flashcards.length})
      </div>
      {entry.flashcards.length === 0 ? (
        <p className="text-xs text-text-muted">
          The uploaded material doesn't cover this topic yet, so no flashcards could be made from it.
        </p>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {entry.flashcards.map((card, i) => (
            <Flashcard key={`${entry.topic}-${i}`} card={card} index={i} />
          ))}
        </div>
      )}
    </Card>
  );
}

export default function StudyPlan() {
  const [courses, setCourses] = useState([]);
  const [courseId, setCourseId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Plans are kept per course for this visit only — nothing is persisted,
  // so switching back to a course shows the plan already generated.
  const [plans, setPlans] = useState({});
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const list = await listCourses();
        setCourses(list);
        if (list.length > 0) setCourseId(list[0]._id);
      } catch (err) {
        setError(err.response?.data?.message || "Failed to load courses");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function handleGenerate() {
    if (!courseId) return;
    const forCourse = courseId;
    setGenerating(true);
    setError("");
    try {
      const plan = await generateStudyPlan(forCourse);
      setPlans((prev) => ({ ...prev, [forCourse]: plan }));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to generate your study plan. Please try again.");
    } finally {
      setGenerating(false);
    }
  }

  function selectCourse(id) {
    if (generating) return;
    setCourseId(id);
    setError("");
  }

  if (loading) return <LoadingState />;

  const selectedCourse = courses.find((c) => c._id === courseId);
  const plan = plans[courseId];
  const weakByTopic = new Map((plan?.weakTopics || []).map((t) => [t.topic, t]));

  return (
    <div className="flex flex-col lg:flex-row -m-3 sm:-m-6 lg:h-[calc(100vh-58px)]">
      {/* Course picker */}
      <div className="w-full lg:w-[220px] lg:min-w-[220px] bg-white border-r border-line flex flex-col flex-shrink-0 max-h-[280px] lg:max-h-none overflow-y-auto lg:overflow-visible">
        <div className="px-[18px] pt-4 pb-3.5 border-b border-line flex-shrink-0">
          <div className="text-[13px] font-bold text-navy mb-0.5">My Courses</div>
          <div className="text-[11px] text-text-muted">Pick a course to study</div>
        </div>
        <div className="flex-1 overflow-y-auto p-2.5">
          {courses.length === 0 && <p className="text-xs text-text-muted px-2 py-3">No enrolled courses.</p>}
          {courses.map((c, i) => {
            const active = c._id === courseId;
            return (
              <button
                type="button"
                key={c._id}
                onClick={() => selectCourse(c._id)}
                aria-pressed={active}
                disabled={generating && !active}
                className={`w-full text-left flex items-start gap-2.5 p-3 rounded-card transition-colors duration-150 border-[1.5px] mb-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-light disabled:opacity-50 disabled:cursor-not-allowed ${
                  active ? "bg-badge-blue-bg border-navy-light" : "border-transparent hover:bg-bg-page"
                }`}
              >
                <div
                  className="w-9 h-9 rounded-[8px] flex items-center justify-center flex-shrink-0 text-white"
                  style={{ background: CHIP_COLORS[i % CHIP_COLORS.length] }}
                >
                  <IconBook size={17} stroke={1.8} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-navy truncate">{c.code}</div>
                  <div className="text-[11px] text-text-muted leading-[1.35] truncate">{c.title}</div>
                  {plans[c._id] && <div className="text-[10px] font-semibold text-success mt-1">Plan ready</div>}
                </div>
              </button>
            );
          })}
        </div>
        <div className="px-3.5 py-3 border-t border-line flex-shrink-0">
          <div className="flex items-start gap-1.5 text-[11px] text-text-muted leading-[1.5]">
            <IconInfoCircle size={14} className="text-navy-light flex-shrink-0 mt-px" />
            <span>Plans use your quiz results and this course's uploaded lecture material only.</span>
          </div>
        </div>
      </div>

      {/* Plan */}
      <div className="flex-1 overflow-y-auto p-6 min-w-0">
        {!selectedCourse ? (
          <EmptyState icon={<IconBook size={30} />} title="No course selected" subtitle="Enroll in a course to generate a study plan." />
        ) : (
          <div className="space-y-5">
            <Card variant="info" className="flex items-center justify-between gap-4 flex-wrap">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-[44px] h-[44px] bg-navy rounded-card flex items-center justify-center flex-shrink-0">
                  <IconSparkles size={21} className="text-white" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-[15px] font-bold text-navy">{selectedCourse.code} Study Plan</h1>
                  <p className="text-xs text-text-muted mt-0.5">
                    A short AI plan for your weakest topics in {selectedCourse.title}, with flashcards made from your
                    lecture material.
                  </p>
                </div>
              </div>
              <Button onClick={handleGenerate} disabled={generating} size="lg">
                {generating ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    Generating…
                  </>
                ) : plan ? (
                  <>
                    <IconRefresh size={16} />
                    Regenerate
                  </>
                ) : (
                  <>
                    <IconSparkles size={16} />
                    Generate my study plan
                  </>
                )}
              </Button>
            </Card>

            {error && (
              <Card variant="danger" className="flex items-start gap-2 animate-[fadeIn_0.15s_ease-in]" padding="p-3.5">
                <IconAlertTriangle size={16} className="text-badge-red-text flex-shrink-0 mt-px" />
                <p className="text-xs text-badge-red-text" role="alert">
                  {error}
                </p>
              </Card>
            )}

            {generating && !plan && <LoadingState label="Reading your lecture material and building your plan…" />}

            {!generating && !plan && !error && (
              <EmptyState
                icon={<IconCards size={30} />}
                title="No study plan yet"
                subtitle="Generate one to get focus notes, the materials to revise, and flashcards for this course."
              />
            )}

            {plan && (
              <div className={`space-y-4 ${generating ? "opacity-60" : ""}`} aria-busy={generating}>
                <Card variant={plan.mode === "revision" ? "success" : "warning"} padding="p-3.5">
                  <p className="text-xs text-text-main">
                    {plan.note}
                    {plan.mode === "weak_topics" && plan.weakTopics.length > 0 && (
                      <> Focus topics: {plan.weakTopics.map((t) => t.topic).join(", ")}.</>
                    )}
                  </p>
                </Card>
                {plan.plan.map((entry) => (
                  <TopicCard key={entry.topic} entry={entry} weak={weakByTopic.get(entry.topic)} />
                ))}
                <p className="text-[11px] text-text-muted">
                  Generated {new Date(plan.generatedAt).toLocaleString()} · AI-generated from your course material —
                  double-check anything that looks off with your teacher.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
