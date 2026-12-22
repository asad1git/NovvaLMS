import { useEffect, useState } from "react";
import {
  IconChartBar,
  IconChartLine,
  IconAlertTriangle,
  IconClockHour4,
  IconCalendarCheck,
  IconDownload,
  IconListDetails,
  IconUserExclamation,
  IconClipboardList,
  IconCircleCheck,
} from "@tabler/icons-react";
import { getClassAnalytics, downloadGradebookCsv } from "../api/classAnalytics";
import { Card, StatCard, Badge, Button, EmptyState, LoadingState } from "./ui";

// Same thresholds and colors as the student Analytics page (pages/Analytics.jsx).
function barColor(pct) {
  if (pct >= 70) return "linear-gradient(90deg,#27ae60,#1e8449)";
  if (pct >= 50) return "linear-gradient(90deg,#f39c12,#e67e22)";
  return "linear-gradient(90deg,#e74c3c,#a32d2d)";
}

function valueColor(pct) {
  if (pct >= 70) return "#1E8449";
  if (pct >= 50) return "#f39c12";
  return "#A32D2D";
}

function LegendChip({ color, label }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: color }} />
      <span className="text-[11px] text-text-muted">{label}</span>
    </div>
  );
}

function CardTitle({ icon: Icon, title, subtitle, right }) {
  return (
    <div className="flex items-start justify-between gap-2 mb-3.5 flex-wrap">
      <div>
        <div className="flex items-center gap-1.5 mb-1">
          <Icon size={15} className="text-navy-light" />
          <h2 className="text-[13px] font-bold text-navy">{title}</h2>
        </div>
        {subtitle && <p className="text-[11px] text-text-muted">{subtitle}</p>}
      </div>
      {right}
    </div>
  );
}

const TH = "text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2";
const TD = "px-3 py-2.5 border-b border-[#f1f3f6]";

const fmtPct = (v) => (v === null || v === undefined ? "—" : `${v}%`);

function PctValue({ value }) {
  if (value === null || value === undefined) return <span className="text-text-muted text-xs">—</span>;
  return (
    <span className="font-bold" style={{ color: valueColor(value) }}>
      {value}%
    </span>
  );
}

// An axios blob request surfaces a JSON error body as a Blob — unwrap it.
async function errorMessage(err, fallback) {
  const data = err.response?.data;
  if (data instanceof Blob) {
    try {
      return JSON.parse(await data.text()).message || fallback;
    } catch {
      return fallback;
    }
  }
  return data?.message || fallback;
}

/**
 * "Analytics" tab of the teacher's course detail (TeacherCourses.jsx).
 * Class-level counterpart of the student Analytics page, backed by
 * GET /api/courses/:id/analytics, plus the gradebook CSV export.
 */
export default function TeacherCourseAnalytics({ course }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    getClassAnalytics(course._id)
      .then((d) => !cancelled && setData(d))
      .catch((err) => !cancelled && setError(err.response?.data?.message || "Failed to load class analytics"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [course._id]);

  async function handleExport() {
    setExporting(true);
    setError("");
    try {
      await downloadGradebookCsv(course._id, `gradebook_${course.code || "course"}.csv`);
    } catch (err) {
      setError(await errorMessage(err, "Failed to export gradebook"));
    } finally {
      setExporting(false);
    }
  }

  const exportButton = (
    <Button variant="secondary" size="sm" onClick={handleExport} disabled={exporting}>
      <IconDownload size={14} />
      {exporting ? "Exporting…" : "Export gradebook (CSV)"}
    </Button>
  );

  if (loading) return <LoadingState label="Loading class analytics…" />;

  if (!data) {
    return (
      <Card>
        <p className="text-[13px] text-badge-red-text">{error || "Failed to load class analytics"}</p>
      </Card>
    );
  }

  const { overview, quizzes, items, topics, studentsNeedingAttention } = data;
  const pendingTotal = overview.pendingQuizGrading + overview.pendingAssignmentGrading;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-[13px] text-text-muted">
          {overview.enrolledStudents} enrolled · {overview.totalQuizzes} quiz{overview.totalQuizzes === 1 ? "" : "zes"} ·{" "}
          {overview.totalAssignments} assignment{overview.totalAssignments === 1 ? "" : "s"}
        </p>
        {exportButton}
      </div>

      {error && (
        <div className="text-[13px] text-badge-red-text bg-badge-red-bg border border-[#f5c2c2] rounded-input px-3 py-2 animate-[fadeIn_.2s_ease-out]">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatCard
          label="Class Average"
          value={fmtPct(overview.classAverage)}
          valueColor={overview.classAverage !== null ? valueColor(overview.classAverage) : undefined}
          icon={IconChartLine}
          tone="blue"
        />
        <StatCard
          label="Need Attention"
          value={studentsNeedingAttention.length}
          valueColor={studentsNeedingAttention.length ? "#A32D2D" : "#1E8449"}
          icon={studentsNeedingAttention.length ? IconAlertTriangle : IconCircleCheck}
          tone={studentsNeedingAttention.length ? "danger" : "success"}
        />
        <StatCard label="Pending Grading" value={pendingTotal} icon={IconClockHour4} tone="amber" />
        <StatCard
          label="Attendance Average"
          value={fmtPct(overview.attendanceAverage)}
          icon={IconCalendarCheck}
          tone={overview.attendanceAverage !== null && overview.attendanceAverage < 75 ? "danger" : "success"}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardTitle icon={IconChartBar} title="Topic-wise Class Performance" subtitle="Class average per topic across graded answers" />
          <div className="flex gap-3.5 mb-3.5 flex-wrap">
            <LegendChip color="#1E8449" label="≥70% Good" />
            <LegendChip color="#f39c12" label="50–69% Average" />
            <LegendChip color="#A32D2D" label="<50% Weak" />
          </div>
          {topics.length === 0 ? (
            <EmptyState icon={<IconChartBar size={28} />} title="No topic data yet" subtitle="This appears once quiz attempts are scored." />
          ) : (
            <div className="flex flex-col gap-2.5 pr-9">
              {topics.map((t) => (
                <div key={t.topic} className="flex items-center gap-2.5">
                  <div className="w-[130px] flex-shrink-0 text-xs font-medium text-text-main truncate" title={t.topic}>
                    {t.topic}
                  </div>
                  <div className="flex-1 h-3 bg-[#e9ecef] rounded-full overflow-visible relative">
                    <div
                      className="h-full rounded-full transition-[width] duration-500 ease-out"
                      style={{ width: `${Math.min(100, t.percentage)}%`, background: barColor(t.percentage) }}
                    />
                    <span
                      className="absolute -right-9 top-1/2 -translate-y-1/2 text-[11px] font-bold whitespace-nowrap"
                      style={{ color: valueColor(t.percentage) }}
                    >
                      {t.percentage}%
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardTitle
            icon={IconUserExclamation}
            title="Students Needing Attention"
            subtitle={`Overall below ${overview.attentionThreshold}% on graded work (same basis as the Grades tab)`}
          />
          {studentsNeedingAttention.length === 0 ? (
            <EmptyState
              icon={<IconCircleCheck size={28} />}
              title={overview.studentsWithGrades ? "Every graded student is at or above the threshold." : "No graded work yet."}
            />
          ) : (
            <div className="flex flex-col">
              {studentsNeedingAttention.map((s) => (
                <div
                  key={s.student._id}
                  className="flex items-center justify-between gap-3 py-2.5 border-b border-[#f1f3f6] last:border-b-0"
                >
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-text-main truncate">{s.student.name}</div>
                    <div className="text-[11px] text-text-muted truncate">{s.student.email}</div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {s.attendancePercentage !== null && (
                      <Badge variant={s.attendancePercentage < 75 ? "amber" : "gray"} title="Attendance">
                        <IconCalendarCheck size={12} />
                        {s.attendancePercentage}%
                      </Badge>
                    )}
                    <Badge variant="red">{s.percentage}%</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardTitle icon={IconClipboardList} title="Quiz Summary" subtitle="Averages include only fully graded attempts" />
        {quizzes.length === 0 ? (
          <EmptyState icon={<IconClipboardList size={28} />} title="No quizzes in this course yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr>
                  <th className={TH}>Quiz</th>
                  <th className={TH}>Attempts</th>
                  <th className={TH}>Average</th>
                  <th className={TH}>Highest</th>
                  <th className={TH}>Lowest</th>
                  <th className={TH}>Pending Grading</th>
                </tr>
              </thead>
              <tbody>
                {quizzes.map((q) => (
                  <tr key={q.quizId} className="hover:bg-bg-page">
                    <td className={TD}>
                      <div className="font-semibold text-text-main">{q.title}</div>
                      <div className="text-[11px] text-text-muted">
                        {q.questionCount} question{q.questionCount === 1 ? "" : "s"} · out of {q.maxScore}
                        {!q.isPublished && " · draft"}
                      </div>
                    </td>
                    <td className={TD}>{q.attempts}</td>
                    <td className={TD}>
                      <PctValue value={q.averagePercentage} />
                    </td>
                    <td className={TD}>{fmtPct(q.highestPercentage)}</td>
                    <td className={TD}>{fmtPct(q.lowestPercentage)}</td>
                    <td className={TD}>
                      {q.pendingGrading > 0 ? <Badge variant="amber">{q.pendingGrading} pending</Badge> : <Badge variant="green">None</Badge>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card>
        <CardTitle
          icon={IconListDetails}
          title="Item Analysis"
          subtitle="Hardest questions first — % correct for MCQ, average score for graded subjective answers"
        />
        {items.length === 0 ? (
          <EmptyState icon={<IconListDetails size={28} />} title="No questions to analyse yet." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-[13px]">
              <thead>
                <tr>
                  <th className={TH}>Question</th>
                  <th className={TH}>Type</th>
                  <th className={TH}>Score</th>
                  <th className={TH}>Most Common Wrong Answer</th>
                  <th className={TH}>Responses</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => (
                  <tr key={i.questionId} className="hover:bg-bg-page align-top">
                    <td className={`${TD} max-w-[380px]`}>
                      <div className="text-text-main line-clamp-2" title={i.text}>
                        {i.text}
                      </div>
                      <div className="text-[11px] text-text-muted mt-0.5">
                        {i.quizTitle} · {i.topic}
                      </div>
                    </td>
                    <td className={TD}>
                      <Badge variant={i.type === "subjective" ? "amber" : "blue"}>{i.type === "subjective" ? "Subjective" : "MCQ"}</Badge>
                    </td>
                    <td className={TD}>
                      <PctValue value={i.percentage} />
                      {i.type === "subjective" && i.averageScore !== null && (
                        <div className="text-[11px] text-text-muted">
                          avg {i.averageScore}/{i.maxScore}
                        </div>
                      )}
                    </td>
                    <td className={TD}>
                      {i.type === "subjective" ? (
                        <span className="text-text-muted text-xs">—</span>
                      ) : i.mostCommonWrongOption ? (
                        <div>
                          <span className="text-text-main">
                            {String.fromCharCode(65 + i.mostCommonWrongOption.index)}. {i.mostCommonWrongOption.text}
                          </span>
                          <div className="text-[11px] text-text-muted">
                            chosen by {i.mostCommonWrongOption.count}
                          </div>
                        </div>
                      ) : (
                        <span className="text-text-muted text-xs">—</span>
                      )}
                    </td>
                    <td className={TD}>
                      <div>{i.responses}</div>
                      {i.pendingGrading > 0 && <div className="text-[11px] text-badge-amber-text">{i.pendingGrading} awaiting review</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
