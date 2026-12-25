import { useEffect, useState } from "react";
import { IconCalendarEvent, IconClockExclamation, IconMapPin } from "@tabler/icons-react";
import { getUpcoming } from "../api/calendar";
import { Card, Badge, EmptyState, LoadingState } from "../components/ui";

// Monday-first week, matching a university timetable. dayOfWeek follows
// JS Date#getDay (0 = Sunday), the same convention CourseOffering.schedule uses.
const WEEK = [
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
  { day: 0, label: "Sun" },
];

const TYPE_META = {
  assignment_due: { label: "Assignment", variant: "blue" },
  quiz_opens: { label: "Quiz opens", variant: "green" },
  quiz_closes: { label: "Quiz closes", variant: "amber" },
  fee_due: { label: "Fee due", variant: "red" },
};

function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayHeading(date) {
  const d = new Date(date);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 864e5);
  if (dayKey(d) === dayKey(today)) return "Today";
  if (dayKey(d) === dayKey(tomorrow)) return "Tomorrow";
  return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
}

function itemDetail(item) {
  if (item.type === "assignment_due") {
    if (item.submitted === true) return "Submitted";
    if (item.submitted === false) return "Not submitted";
    if (item.submittedCount !== undefined) return `${item.submittedCount} submitted`;
  }
  if (item.type === "fee_due") return `Rs. ${Number(item.amount).toLocaleString()}`;
  return null;
}

/**
 * "Calendar" nav item (Student + Teacher): a this-week timetable built from
 * the caller's current-term CourseOffering schedules, and an "Upcoming"
 * list of deadlines for the next 30 days grouped by day — all from
 * GET /api/calendar/upcoming, which is role-scoped server-side.
 */
export default function Calendar({ load = getUpcoming, title = "Calendar" }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // `load` lets the parent portal reuse this page for a linked child's feed.
  useEffect(() => {
    setLoading(true);
    setError("");
    load(30)
      .then(setData)
      .catch((err) => setError(err.response?.data?.message || "Failed to load calendar"))
      .finally(() => setLoading(false));
  }, [load]);

  if (loading) return <LoadingState label="Loading calendar…" />;
  if (error) return <p className="text-xs text-badge-red-text">{error}</p>;

  const { items, schedule, pendingGrading } = data;
  const todayDow = new Date().getDay();
  // Hide the weekend columns unless something is actually scheduled on them.
  const days = WEEK.filter((w) => (w.day >= 1 && w.day <= 5) || schedule.some((s) => s.dayOfWeek === w.day));

  const groups = [];
  for (const item of items) {
    const key = dayKey(item.date);
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, date: item.date, items: [item] });
  }

  return (
    <div className="space-y-5">
      <h2 className="text-[15px] font-bold text-navy">{title}</h2>

      {pendingGrading && pendingGrading.total > 0 && (
        <Card variant="warning">
          <div className="flex items-center gap-2 mb-2">
            <IconClockExclamation size={17} className="text-badge-amber-text" />
            <h3 className="text-[13px] font-bold text-badge-amber-text">{pendingGrading.total} submissions awaiting your review</h3>
          </div>
          <div className="flex flex-wrap gap-2">
            {pendingGrading.byCourse.map((c) => (
              <span key={c.courseId} className="text-xs font-medium bg-white text-badge-amber-text px-3 py-1 rounded shadow-sm">
                {c.courseCode}: {c.quizAnswers} quiz answer{c.quizAnswers === 1 ? "" : "s"}, {c.assignmentSubmissions} assignment
                {c.assignmentSubmissions === 1 ? "" : "s"}
              </span>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <h3 className="text-[13px] font-bold text-navy mb-3">This Week</h3>
        {schedule.length === 0 ? (
          <EmptyState
            icon={<IconCalendarEvent size={32} className="text-text-muted" />}
            title="No weekly class times set for your current courses."
          />
        ) : (
          <div className="overflow-x-auto">
            <div
              className="grid gap-2 min-w-[640px]"
              style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
            >
              {days.map((w) => {
                const slots = schedule.filter((s) => s.dayOfWeek === w.day);
                const isToday = w.day === todayDow;
                return (
                  <div key={w.day} className={`rounded-card p-2 min-h-[120px] ${isToday ? "bg-badge-blue-bg" : "bg-bg-page"}`}>
                    <div className={`text-[11px] font-bold uppercase tracking-wide mb-2 ${isToday ? "text-navy" : "text-text-muted"}`}>
                      {w.label}
                      {isToday && <span className="ml-1 normal-case font-semibold">(today)</span>}
                    </div>
                    <div className="space-y-1.5">
                      {slots.map((s, i) => (
                        <div key={`${s.courseId}-${i}`} className="bg-white border-l-[3px] border-navy-light rounded px-2 py-1.5 shadow-sm">
                          <div className="text-[11px] font-bold text-navy">{s.courseCode}</div>
                          <div className="text-[11px] text-text-main">
                            {s.startTime}–{s.endTime}
                          </div>
                          {s.room && (
                            <div className="text-[10px] text-text-muted flex items-center gap-0.5">
                              <IconMapPin size={11} />
                              {s.room}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>

      <Card>
        <h3 className="text-[13px] font-bold text-navy mb-3">Upcoming (next 30 days)</h3>
        {groups.length === 0 ? (
          <EmptyState icon={<IconCalendarEvent size={32} className="text-text-muted" />} title="Nothing due in the next 30 days." />
        ) : (
          <div className="space-y-4">
            {groups.map((g) => (
              <div key={g.key}>
                <div className="text-[11px] font-bold uppercase tracking-wide text-text-muted mb-1.5">{dayHeading(g.date)}</div>
                <div className="space-y-1">
                  {g.items.map((item) => {
                    const meta = TYPE_META[item.type] || { label: item.type, variant: "gray" };
                    const detail = itemDetail(item);
                    return (
                      <div
                        key={`${item.type}-${item.refId}`}
                        className="flex items-center justify-between gap-3 text-xs border-b border-line last:border-b-0 py-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                          <div className="min-w-0">
                            <div className="text-text-main font-medium truncate">{item.title}</div>
                            <div className="text-[11px] text-text-muted">
                              {item.courseCode ? `${item.courseCode} · ` : ""}
                              {new Date(item.date).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
                            </div>
                          </div>
                        </div>
                        {detail && (
                          <span
                            className={`text-[11px] whitespace-nowrap ${
                              item.submitted === false ? "text-badge-red-text font-semibold" : "text-text-muted"
                            }`}
                          >
                            {detail}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
