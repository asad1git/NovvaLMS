import { useCallback, useEffect, useRef, useState } from "react";
import { IconFileCheck, IconChartLine, IconAlertTriangle, IconUsers, IconNotes, IconChartBar } from "@tabler/icons-react";
import DashboardShell from "../components/DashboardShell";
import AccountSettings from "./AccountSettings";
import { getMyChildren, getChildAnalytics, getChildUpcoming } from "../api/parentLinks";
import { ChildAttendance, ChildAssignments, ChildFees } from "../components/parent/ParentChildViews";
import Calendar from "./Calendar";
import { getMessages, sendMessageStream } from "../api/parentChat";
import { StatCard, Card, Button, EmptyState, LoadingState } from "../components/ui";

const NAV_ITEMS = ["Dashboard", "Attendance", "Assignments", "Fees", "Upcoming", "Novva Assistant", "Account Settings"];

function scoreBadgeClass(pct) {
  if (pct === null) return "bg-bg-page text-text-muted";
  if (pct >= 80) return "bg-badge-green-bg text-badge-green-text";
  if (pct >= 50) return "bg-badge-blue-bg text-badge-blue-text";
  return "bg-badge-red-bg text-badge-red-text";
}

function barColor(pct) {
  if (pct >= 80) return "bg-badge-green-text";
  if (pct >= 60) return "bg-badge-blue-text";
  return "bg-badge-red-text";
}

function ChildPicker({ children, selectedId, setSelectedId }) {
  if (children.length <= 1) return null;
  return (
    <div className="flex gap-2 mb-4">
      {children.map((c) => (
        <button
          key={c._id}
          onClick={() => setSelectedId(c._id)}
          className={`text-xs font-medium px-4 py-2 rounded-card border transition-all duration-150 ${
            c._id === selectedId
              ? "bg-navy text-white border-navy shadow-card"
              : "bg-white text-text-main border-line hover:border-navy-light hover:shadow-card"
          }`}
        >
          {c.name}
        </button>
      ))}
    </div>
  );
}

function NoLinkedChildren() {
  return (
    <Card>
      <EmptyState
        icon={<IconUsers size={32} className="text-text-muted" />}
        title="No students linked to your account yet"
        subtitle="Contact your institution's admin to get linked to your child's account."
      />
    </Card>
  );
}

function ChildAnalytics({ child, analytics }) {
  const { attempts, topics, overall } = analytics;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard label="Quizzes Taken" value={overall.totalAttempts} icon={IconFileCheck} tone="success" />
        <StatCard
          label="Average Score"
          value={overall.averagePercentage !== null ? `${overall.averagePercentage}%` : "—"}
          icon={IconChartLine}
          tone="navy"
        />
        <StatCard
          label="Weak Topics"
          value={overall.weakTopics.length}
          icon={IconAlertTriangle}
          tone={overall.weakTopics.length > 0 ? "danger" : "success"}
        />
      </div>

      {overall.weakTopics.length > 0 && (
        <Card variant="danger">
          <h2 className="text-sm font-semibold text-badge-red-text mb-2">
            {child.name} is scoring below 60% on these topics
          </h2>
          <div className="flex flex-wrap gap-2">
            {overall.weakTopics.map((t) => (
              <span key={t.topic} className="text-xs font-medium bg-white text-badge-red-text px-3 py-1 rounded shadow-sm">
                {t.topic} — {t.percentage}%
              </span>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <h2 className="text-[13px] font-bold text-navy mb-3">Quiz Results ({attempts.length})</h2>
        {attempts.length === 0 ? (
          <EmptyState icon={<IconNotes size={32} className="text-text-muted" />} title="No submitted quizzes yet" />
        ) : (
          <div className="space-y-1">
            {attempts.map((r) => (
              <div key={r.attemptId} className="flex items-center justify-between text-xs border-b border-line py-2">
                <div>
                  <div className="text-text-main font-medium">{r.quizTitle}</div>
                  <div className="text-[11px] text-text-muted">
                    {r.courseTitle} · submitted {new Date(r.submittedAt).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  {!r.gradingComplete && (
                    <span className="text-[10px] px-2 py-0.5 rounded bg-badge-amber-bg text-badge-amber-text">
                      Awaiting review
                    </span>
                  )}
                  <span className={`text-[10px] px-2 py-0.5 rounded font-medium ${scoreBadgeClass(r.percentage)}`}>
                    {r.score}/{r.maxScore ?? "?"}
                    {r.percentage !== null ? ` (${r.percentage}%)` : ""}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <h2 className="text-[13px] font-bold text-navy mb-3">Performance by Topic</h2>
        {topics.length === 0 ? (
          <EmptyState icon={<IconChartBar size={32} className="text-text-muted" />} title="No topic breakdown yet" subtitle="This appears once quizzes are scored." />
        ) : (
          <div className="space-y-3">
            {topics.map((t) => (
              <div key={t.topic}>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-text-main font-medium">{t.topic}</span>
                  <span className="text-text-muted">
                    {t.pointsEarned}/{t.pointsPossible} ({t.percentage}%)
                  </span>
                </div>
                <div className="w-full h-1.5 bg-bg-page rounded overflow-hidden">
                  <div
                    className={`h-1.5 rounded transition-[width] duration-500 ease-out ${barColor(t.percentage)}`}
                    style={{ width: `${Math.min(100, t.percentage)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function ParentOverview({ children, selectedId, setSelectedId }) {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!selectedId) return;
    setLoading(true);
    setError("");
    getChildAnalytics(selectedId)
      .then(setAnalytics)
      .catch((err) => setError(err.response?.data?.message || "Failed to load analytics"))
      .finally(() => setLoading(false));
  }, [selectedId]);

  if (children.length === 0) return <NoLinkedChildren />;

  const selectedChild = children.find((c) => c._id === selectedId);

  return (
    <div>
      <ChildPicker children={children} selectedId={selectedId} setSelectedId={setSelectedId} />
      {error && <p className="text-xs text-badge-red-text mb-3">{error}</p>}
      {loading || !analytics ? <LoadingState label={`Loading ${selectedChild?.name}'s progress…`} /> : <ChildAnalytics child={selectedChild} analytics={analytics} />}
    </div>
  );
}

function ParentChat({ children, selectedId, setSelectedId }) {
  const [messages, setMessages] = useState([]);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const bottomRef = useRef(null);
  const inputRef = useRef(null);

  const selectedChild = children.find((c) => c._id === selectedId);

  useEffect(() => {
    if (!selectedId) return;
    setError("");
    setMessages([]);
    getMessages(selectedId)
      .then(setMessages)
      .catch((err) => setError(err.response?.data?.message || "Failed to load chat history"));
  }, [selectedId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending, streamingText]);

  async function handleSend(e) {
    e.preventDefault();
    if (sending || !draft.trim() || !selectedId) return;
    const question = draft.trim();
    setDraft("");
    setSending(true);
    setError("");
    setStreamingText("");
    const pendingUserId = `pending-${Date.now()}`;
    setMessages((prev) => [...prev, { _id: pendingUserId, role: "user", content: question }]);

    try {
      await sendMessageStream(selectedId, question, {
        onStart: (userMessage) => {
          setMessages((prev) => [...prev.filter((m) => m._id !== pendingUserId), userMessage]);
        },
        onDelta: (text) => {
          setStreamingText((prev) => prev + text);
        },
        onDone: (assistantMessage) => {
          setMessages((prev) => [...prev, assistantMessage]);
          setStreamingText("");
        },
        onError: (message) => {
          throw new Error(message);
        },
      });
    } catch (err) {
      setError(err.message || "The chatbot failed to respond");
      setMessages((prev) => prev.filter((m) => m._id !== pendingUserId));
      setStreamingText("");
      setDraft(question);
    } finally {
      setSending(false);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }

  if (children.length === 0) return <NoLinkedChildren />;

  return (
    <div className="max-w-2xl mx-auto flex flex-col" style={{ height: "calc(100vh - 130px)" }}>
      <ChildPicker children={children} selectedId={selectedId} setSelectedId={setSelectedId} />
      {error && (
        <div className="bg-badge-red-bg text-badge-red-text text-xs rounded-card px-4 py-2 mb-3 animate-[fadeIn_0.15s_ease-in]">{error}</div>
      )}

      <Card padding="p-4" className="mb-3">
        <p className="text-[10px] text-text-muted">
          Ask about {selectedChild?.name}'s quiz scores, weak topics, or overall progress. Answers
          are drawn only from {selectedChild?.name}'s recorded performance data.
        </p>
      </Card>

      <Card padding="p-4" className="flex-1 overflow-y-auto mb-3 space-y-3">
        {messages.length === 0 && (
          <p className="text-xs text-text-muted">
            Ask a question, e.g. "Where is {selectedChild?.name} struggling?" or "How is the average score trending?"
          </p>
        )}
        {messages.map((m) => (
          <div key={m._id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"} animate-[fadeIn_0.2s_ease-in]`}>
            <div
              className={`max-w-[80%] rounded-card px-3 py-2 text-xs shadow-sm ${
                m.role === "user" ? "bg-navy text-white" : "bg-badge-blue-bg text-text-main"
              }`}
            >
              <p className="whitespace-pre-wrap">{m.content}</p>
            </div>
          </div>
        ))}
        {sending && (
          <div className="flex justify-start">
            {streamingText ? (
              <div className="max-w-[80%] rounded-card px-3 py-2 text-xs shadow-sm bg-badge-blue-bg text-text-main">
                <p className="whitespace-pre-wrap">{streamingText}</p>
              </div>
            ) : (
              <div className="bg-badge-blue-bg text-text-muted rounded-card px-3 py-2 text-xs italic">Thinking…</div>
            )}
          </div>
        )}
        <div ref={bottomRef} />
      </Card>

      <form onSubmit={handleSend} className="flex gap-2">
        <input
          ref={inputRef}
          className="flex-1 border border-line rounded px-3 py-2 text-xs transition-colors duration-150 focus:outline-none focus:border-navy-light focus:ring-1 focus:ring-navy-light/30"
          placeholder={`Ask about ${selectedChild?.name || "your child"}'s performance…`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={!selectedId}
        />
        <Button type="submit" disabled={sending || !draft.trim() || !selectedId}>
          Send
        </Button>
      </form>
    </div>
  );
}

/** Child picker + one per-child view (attendance, assignments, fees, upcoming). */
function ChildSection({ children, selectedId, setSelectedId, render }) {
  if (children.length === 0) return <NoLinkedChildren />;
  const child = children.find((c) => c._id === selectedId);
  return (
    <div>
      <ChildPicker children={children} selectedId={selectedId} setSelectedId={setSelectedId} />
      {child && <div key={child._id}>{render(child)}</div>}
    </div>
  );
}

function ChildUpcoming({ child }) {
  const load = useCallback((days) => getChildUpcoming(child._id, days), [child._id]);
  return <Calendar load={load} title={`${child.name}'s Upcoming`} />;
}

export default function ParentDashboard() {
  const [activeNav, setActiveNav] = useState("Dashboard");
  const [children, setChildren] = useState([]);
  const [selectedId, setSelectedId] = useState("");
  const [loadingChildren, setLoadingChildren] = useState(true);

  useEffect(() => {
    getMyChildren()
      .then((list) => {
        setChildren(list);
        if (list.length > 0) setSelectedId(list[0]._id);
      })
      .finally(() => setLoadingChildren(false));
  }, []);

  return (
    <DashboardShell role="Parent" navItems={NAV_ITEMS} activeNav={activeNav} onNavClick={setActiveNav}>
      {loadingChildren ? (
        <LoadingState />
      ) : activeNav === "Account Settings" ? (
        <AccountSettings />
      ) : ["Attendance", "Assignments", "Fees", "Upcoming"].includes(activeNav) ? (
        <ChildSection
          children={children}
          selectedId={selectedId}
          setSelectedId={setSelectedId}
          render={(child) =>
            activeNav === "Attendance" ? (
              <ChildAttendance child={child} />
            ) : activeNav === "Assignments" ? (
              <ChildAssignments child={child} />
            ) : activeNav === "Fees" ? (
              <ChildFees child={child} />
            ) : (
              <ChildUpcoming child={child} />
            )
          }
        />
      ) : activeNav === "Novva Assistant" ? (
        <ParentChat children={children} selectedId={selectedId} setSelectedId={setSelectedId} />
      ) : (
        <ParentOverview children={children} selectedId={selectedId} setSelectedId={setSelectedId} />
      )}
    </DashboardShell>
  );
}
