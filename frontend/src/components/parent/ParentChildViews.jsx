import { useEffect, useState } from "react";
import { IconCalendarStats, IconFileText, IconReceipt2, IconDownload, IconAlertTriangle, IconCircleCheck, IconClockExclamation } from "@tabler/icons-react";
import { getChildAttendance, getChildAssignments, getChildFees } from "../../api/parentLinks";
import { downloadFeeChallanPdf } from "../../api/finance";
import { StatCard, Card, Badge, Button, EmptyState, LoadingState } from "../ui";

/**
 * Parent portal: read-only views of one linked child. Each view loads its own
 * data for `studentId`; the backend checks the ParentLink on every request.
 */

function useChildData(loader, studentId) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!studentId) return;
    let alive = true;
    setLoading(true);
    setError("");
    loader(studentId)
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(err.response?.data?.message || "Failed to load"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [loader, studentId]);
  return { data, loading, error };
}

const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const fmtMoney = (n) => `Rs. ${Number(n || 0).toLocaleString()}`;

function attendanceTone(pct) {
  if (pct === null) return "gray";
  if (pct >= 85) return "green";
  if (pct >= 75) return "blue";
  return "red";
}

const STATUS_BADGE = {
  present: ["green", "Present"],
  late: ["amber", "Late"],
  absent: ["red", "Absent"],
  excused: ["gray", "Excused"],
};

export function ChildAttendance({ child }) {
  const { data, loading, error } = useChildData(getChildAttendance, child._id);
  if (loading) return <LoadingState label={`Loading ${child.name}'s attendance…`} />;
  if (error) return <p className="text-xs text-badge-red-text">{error}</p>;

  const { courses, overall } = data;
  const low = courses.filter((c) => c.percentage !== null && c.percentage < 75);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Overall Attendance"
          value={overall.percentage !== null ? `${overall.percentage}%` : "—"}
          icon={IconCalendarStats}
          tone={overall.percentage !== null && overall.percentage < 75 ? "danger" : "success"}
        />
        <StatCard label="Classes Marked" value={overall.totalSessions} icon={IconCircleCheck} tone="navy" />
        <StatCard label="Courses Below 75%" value={low.length} icon={IconAlertTriangle} tone={low.length ? "danger" : "success"} />
      </div>

      {low.length > 0 && (
        <Card variant="danger">
          <h2 className="text-sm font-semibold text-badge-red-text mb-2">{child.name}'s attendance is below 75% in</h2>
          <div className="flex flex-wrap gap-2">
            {low.map((c) => (
              <span key={c.offeringId} className="text-xs font-medium bg-white text-badge-red-text px-3 py-1 rounded shadow-sm">
                {c.courseCode} — {c.percentage}%
              </span>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <h2 className="text-[13px] font-bold text-navy mb-3">Attendance by Course</h2>
        {courses.length === 0 ? (
          <EmptyState icon={<IconCalendarStats size={32} className="text-text-muted" />} title="No courses yet" />
        ) : (
          <div className="divide-y divide-line">
            {courses.map((c) => (
              <div key={c.offeringId} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-text-main">
                      {c.courseCode} · {c.courseTitle}
                    </div>
                    <div className="text-[11px] text-text-muted">
                      {c.teacherName && `${c.teacherName} · `}
                      {c.termName}
                      {!c.isCurrentTerm && " (past term)"}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {c.totalSessions > 0 && (
                      <span className="text-[11px] text-text-muted">
                        {c.present} present · {c.late} late · {c.absent} absent{c.excused ? ` · ${c.excused} excused` : ""}
                      </span>
                    )}
                    <Badge variant={attendanceTone(c.percentage)}>{c.percentage !== null ? `${c.percentage}%` : "No classes yet"}</Badge>
                  </div>
                </div>
                {c.totalSessions > 0 && (
                  <>
                    <div className="w-full h-1.5 bg-bg-page rounded overflow-hidden mt-2">
                      <div
                        className={`h-1.5 rounded ${c.percentage >= 75 ? "bg-success" : "bg-badge-red-text"}`}
                        style={{ width: `${Math.min(100, c.percentage)}%` }}
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {c.recent.map((s, i) => {
                        const [variant, label] = STATUS_BADGE[s.status] || ["gray", s.status];
                        return (
                          <Badge key={i} variant={variant} title={s.topic || undefined}>
                            {fmtDate(s.date)} · {label}
                          </Badge>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

const ASSIGNMENT_BADGE = {
  graded: ["green", "Graded"],
  submitted: ["blue", "Submitted"],
  submitted_late: ["amber", "Submitted late"],
  missing: ["red", "Missing"],
  not_submitted: ["gray", "Not submitted yet"],
};

export function ChildAssignments({ child }) {
  const { data, loading, error } = useChildData(getChildAssignments, child._id);
  if (loading) return <LoadingState label={`Loading ${child.name}'s assignments…`} />;
  if (error) return <p className="text-xs text-badge-red-text">{error}</p>;

  const { assignments, summary } = data;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <StatCard label="Total" value={summary.total} icon={IconFileText} tone="navy" />
        <StatCard label="Graded" value={summary.graded} icon={IconCircleCheck} tone="success" />
        <StatCard label="To Submit" value={summary.upcoming} icon={IconClockExclamation} tone="amber" />
        <StatCard label="Missing" value={summary.missing} icon={IconAlertTriangle} tone={summary.missing ? "danger" : "success"} />
      </div>

      <Card>
        <h2 className="text-[13px] font-bold text-navy mb-3">Assignments ({assignments.length})</h2>
        {assignments.length === 0 ? (
          <EmptyState icon={<IconFileText size={32} className="text-text-muted" />} title="No assignments posted yet" />
        ) : (
          <div className="divide-y divide-line">
            {assignments.map((a) => {
              const [variant, label] = ASSIGNMENT_BADGE[a.status] || ["gray", a.status];
              return (
                <div key={a._id} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-text-main">{a.title}</div>
                    <div className="text-[11px] text-text-muted">
                      {a.courseCode} · {a.courseTitle} · due {fmtDate(a.dueDate)}
                      {a.submittedAt && ` · submitted ${fmtDate(a.submittedAt)}`}
                    </div>
                    {a.status === "graded" && a.feedback && (
                      <div className="text-[11px] text-text-main mt-1">
                        <span className="text-text-muted">Teacher feedback:</span> {a.feedback}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {a.status === "graded" && (
                      <span className="text-[12px] font-semibold text-navy">
                        {a.score}/{a.maxScore}
                      </span>
                    )}
                    <Badge variant={variant}>{label}</Badge>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="text-[11px] text-text-muted mt-3">Marks appear here only after the teacher has reviewed and approved them.</p>
      </Card>
    </div>
  );
}

export function ChildFees({ child }) {
  const { data, loading, error } = useChildData(getChildFees, child._id);
  const [downloading, setDownloading] = useState("");
  const [dlError, setDlError] = useState("");
  if (loading) return <LoadingState label={`Loading ${child.name}'s fees…`} />;
  if (error) return <p className="text-xs text-badge-red-text">{error}</p>;

  const { challans, summary } = data;

  async function download(c) {
    setDownloading(c._id);
    setDlError("");
    try {
      await downloadFeeChallanPdf(c._id, c.challanNumber);
    } catch {
      setDlError("Could not download the challan. Please try again.");
    } finally {
      setDownloading("");
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Outstanding Amount" value={fmtMoney(summary.unpaidAmount)} icon={IconReceipt2} tone={summary.unpaidAmount ? "amber" : "success"} />
        <StatCard label="Unpaid Challans" value={summary.unpaidCount} icon={IconClockExclamation} tone={summary.unpaidCount ? "amber" : "success"} />
        <StatCard label="Overdue" value={summary.overdueCount} icon={IconAlertTriangle} tone={summary.overdueCount ? "danger" : "success"} />
      </div>

      {summary.overdueCount > 0 && (
        <Card variant="danger">
          <p className="text-sm font-semibold text-badge-red-text">
            {summary.overdueCount} challan{summary.overdueCount > 1 ? "s are" : " is"} past the due date. Please pay at the bank or contact the accounts office.
          </p>
        </Card>
      )}

      <Card>
        <h2 className="text-[13px] font-bold text-navy mb-3">Fee Challans ({challans.length})</h2>
        {dlError && <p className="text-xs text-badge-red-text mb-2">{dlError}</p>}
        {challans.length === 0 ? (
          <EmptyState icon={<IconReceipt2 size={32} className="text-text-muted" />} title="No fee challans yet" />
        ) : (
          <div className="divide-y divide-line">
            {challans.map((c) => {
              const overdue = c.status === "unpaid" && new Date(c.dueDate).getTime() < Date.now();
              return (
                <div key={c._id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-text-main">
                      {c.challanNumber} · {fmtMoney(c.amount)}
                    </div>
                    <div className="text-[11px] text-text-muted">
                      {c.description ? `${c.description} · ` : ""}due {fmtDate(c.dueDate)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={c.status === "paid" ? "green" : overdue ? "red" : "amber"}>
                      {c.status === "paid" ? "Paid" : overdue ? "Overdue" : "Unpaid"}
                    </Badge>
                    <Button size="sm" variant="secondary" onClick={() => download(c)} disabled={downloading === c._id}>
                      <IconDownload size={14} /> {downloading === c._id ? "Downloading…" : "PDF"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
