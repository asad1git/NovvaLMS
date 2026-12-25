import { useEffect, useMemo, useRef, useState } from "react";
import { IconLink, IconUsers, IconUserQuestion, IconUserOff, IconX, IconCheck, IconSchool } from "@tabler/icons-react";
import { listUsers } from "../api/users";
import { listParentLinks, linkParent, unlinkParent } from "../api/parentLinks";
import { Card, Button, Badge, StatCard, SearchInput, EmptyState, LoadingState } from "../components/ui";

const RELATIONS = [
  { value: "father", label: "Father" },
  { value: "mother", label: "Mother" },
  { value: "guardian", label: "Guardian" },
  { value: "other", label: "Other" },
];
const relationLabel = (r) => RELATIONS.find((x) => x.value === r)?.label || "Guardian";

const inputClass =
  "w-full border border-line rounded-input px-3 py-2 text-xs bg-white transition-colors duration-150 " +
  "focus:outline-none focus:border-navy-light focus:ring-1 focus:ring-navy-light/30";

const initials = (name = "") =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

const matches = (u, q) => !q || `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase());

/**
 * Type-to-search account picker: a long <select> of every student doesn't
 * scale, so this filters by name/email as you type (top 8 matches shown).
 */
function UserPicker({ label, users, value, onChange, placeholder, hint }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef(null);
  const selected = users.find((u) => u._id === value);

  useEffect(() => {
    const close = (e) => boxRef.current && !boxRef.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const list = users.filter((u) => matches(u, query)).slice(0, 8);

  return (
    <div ref={boxRef} className="relative">
      <label className="block text-[11px] text-text-muted mb-1">{label}</label>
      {selected ? (
        <div className="flex items-center justify-between gap-2 border border-navy-light/40 bg-badge-blue-bg/40 rounded-input px-3 py-[7px]">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-text-main truncate">{selected.name}</div>
            <div className="text-[10px] text-text-muted truncate">{selected.email}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              onChange("");
              setQuery("");
              setOpen(true);
            }}
            className="text-text-muted hover:text-badge-red-text"
            aria-label={`Clear ${label}`}
          >
            <IconX size={14} />
          </button>
        </div>
      ) : (
        <input
          className={inputClass}
          value={query}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            if (e.key === "Enter" && list.length > 0 && open) {
              e.preventDefault();
              onChange(list[0]._id);
              setQuery("");
              setOpen(false);
            }
          }}
          aria-label={label}
        />
      )}
      {open && !selected && (
        <div className="absolute z-20 left-0 right-0 mt-1 bg-white border border-line rounded-card shadow-card-hover max-h-64 overflow-y-auto animate-[slideDown_0.15s_ease-out]">
          {list.length === 0 ? (
            <div className="px-3 py-3 text-[11px] text-text-muted">No matching accounts.</div>
          ) : (
            list.map((u) => (
              <button
                type="button"
                key={u._id}
                onClick={() => {
                  onChange(u._id);
                  setQuery("");
                  setOpen(false);
                }}
                className="w-full text-left px-3 py-2 hover:bg-bg-page focus:bg-bg-page focus:outline-none flex items-center justify-between gap-2"
              >
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-text-main truncate">{u.name}</span>
                  <span className="block text-[10px] text-text-muted truncate">{u.email}</span>
                </span>
                {hint?.(u)}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

export default function AdminParentLinks() {
  const [parents, setParents] = useState([]);
  const [students, setStudents] = useState([]);
  const [links, setLinks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ parentId: "", studentId: "", relation: "father" });
  const [search, setSearch] = useState("");
  const [confirmId, setConfirmId] = useState("");

  async function refresh() {
    const [p, s, l] = await Promise.all([listUsers("parent"), listUsers("student"), listParentLinks()]);
    setParents(p);
    setStudents(s);
    setLinks(l.filter((x) => x.parent && x.student));
  }

  useEffect(() => {
    (async () => {
      try {
        await refresh();
      } catch (err) {
        setError(err.response?.data?.message || "Failed to load parent links");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Group links by parent: one card per parent, children as chips.
  const groups = useMemo(() => {
    const byParent = new Map();
    for (const l of links) {
      const key = l.parent._id;
      if (!byParent.has(key)) byParent.set(key, { parent: l.parent, links: [] });
      byParent.get(key).links.push(l);
    }
    return [...byParent.values()].sort((a, b) => a.parent.name.localeCompare(b.parent.name));
  }, [links]);

  const linkedStudentIds = useMemo(() => new Set(links.map((l) => l.student._id)), [links]);
  const linkedParentIds = useMemo(() => new Set(links.map((l) => l.parent._id)), [links]);
  const childCountByParent = useMemo(() => {
    const m = new Map();
    links.forEach((l) => m.set(l.parent._id, (m.get(l.parent._id) || 0) + 1));
    return m;
  }, [links]);
  const studentsWithoutParent = students.filter((s) => !linkedStudentIds.has(s._id));
  const parentsWithoutChild = parents.filter((p) => !linkedParentIds.has(p._id));

  const visibleGroups = groups.filter((g) => matches(g.parent, search) || g.links.some((l) => matches(l.student, search)));
  const alreadyLinked = links.some((l) => l.parent._id === form.parentId && l.student._id === form.studentId);

  async function handleLink(e) {
    e.preventDefault();
    if (!form.parentId || !form.studentId) {
      setError("Choose both a parent and a student.");
      return;
    }
    setCreating(true);
    setError("");
    setNotice("");
    try {
      await linkParent(form.parentId, form.studentId, form.relation);
      const p = parents.find((x) => x._id === form.parentId);
      const s = students.find((x) => x._id === form.studentId);
      setNotice(`${p?.name} is now linked to ${s?.name} as ${relationLabel(form.relation).toLowerCase()}.`);
      setForm({ parentId: "", studentId: "", relation: "father" });
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to link parent to student");
    } finally {
      setCreating(false);
    }
  }

  async function handleUnlink(link) {
    setError("");
    setNotice("");
    try {
      await unlinkParent(link._id);
      setConfirmId("");
      setNotice(`${link.parent.name} is no longer linked to ${link.student.name}.`);
      await refresh();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to unlink");
    }
  }

  if (loading) return <LoadingState label="Loading parent links…" />;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Parent Accounts" value={parents.length} icon={IconUsers} tone="navy" />
        <StatCard label="Linked Students" value={linkedStudentIds.size} icon={IconLink} tone="success" />
        <StatCard
          label="Students Without a Parent"
          value={studentsWithoutParent.length}
          icon={IconUserQuestion}
          tone={studentsWithoutParent.length ? "amber" : "success"}
        />
        <StatCard
          label="Parents Without a Child"
          value={parentsWithoutChild.length}
          icon={IconUserOff}
          tone={parentsWithoutChild.length ? "amber" : "success"}
        />
      </div>

      {error && (
        <div className="bg-badge-red-bg text-badge-red-text text-xs rounded-card px-4 py-2 animate-[fadeIn_0.15s_ease-in]">{error}</div>
      )}
      {notice && (
        <div className="bg-badge-green-bg text-badge-green-text text-xs rounded-card px-4 py-2 animate-[fadeIn_0.15s_ease-in] flex items-center gap-2">
          <IconCheck size={14} /> {notice}
        </div>
      )}

      <Card>
        <h2 className="text-[13px] font-bold text-navy mb-1">Link a Parent to a Student</h2>
        <p className="text-[11px] text-text-muted mb-4">
          Search by name or email. A linked parent sees that student's results, attendance, assignments, fees and deadlines.
        </p>
        {parents.length === 0 ? (
          <p className="text-xs text-text-muted">No parent accounts yet. Create one under "Manage Users" (role: Parent) first.</p>
        ) : (
          <form onSubmit={handleLink} className="grid grid-cols-1 md:grid-cols-[1fr_1fr_160px_auto] gap-3 items-end">
            <UserPicker
              label="Parent"
              users={parents}
              value={form.parentId}
              onChange={(parentId) => setForm({ ...form, parentId })}
              placeholder="Type a parent's name or email…"
              hint={(u) =>
                childCountByParent.get(u._id) ? (
                  <Badge variant="blue">{childCountByParent.get(u._id)} linked</Badge>
                ) : (
                  <Badge variant="gray">No child yet</Badge>
                )
              }
            />
            <UserPicker
              label="Student"
              users={students}
              value={form.studentId}
              onChange={(studentId) => setForm({ ...form, studentId })}
              placeholder="Type a student's name or email…"
              hint={(u) => (linkedStudentIds.has(u._id) ? <Badge variant="green">Has parent</Badge> : <Badge variant="amber">No parent</Badge>)}
            />
            <div>
              <label className="block text-[11px] text-text-muted mb-1" htmlFor="relation">
                Relation
              </label>
              <select
                id="relation"
                className={inputClass}
                value={form.relation}
                onChange={(e) => setForm({ ...form, relation: e.target.value })}
              >
                {RELATIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <Button type="submit" disabled={creating || !form.parentId || !form.studentId || alreadyLinked}>
              <IconLink size={14} /> {creating ? "Linking…" : alreadyLinked ? "Already linked" : "Link"}
            </Button>
          </form>
        )}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-[13px] font-bold text-navy">
            Linked Families ({groups.length} parent{groups.length === 1 ? "" : "s"}, {links.length} link{links.length === 1 ? "" : "s"})
          </h2>
          {groups.length > 0 && (
            <SearchInput value={search} onChange={setSearch} placeholder="Search parent or student…" className="w-full sm:w-64" />
          )}
        </div>

        {groups.length === 0 ? (
          <EmptyState icon={<IconLink size={32} className="text-text-muted" />} title="No parent-student links yet" subtitle="Use the form above to link the first parent." />
        ) : visibleGroups.length === 0 ? (
          <p className="text-xs text-text-muted py-4 text-center">No parent or student matches "{search}".</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {visibleGroups.map((g) => (
              <div key={g.parent._id} className="border border-line rounded-card p-4 hover:shadow-card transition-shadow duration-150">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-9 h-9 rounded-full bg-navy text-white text-xs font-bold flex items-center justify-center flex-shrink-0">
                    {initials(g.parent.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-text-main truncate">{g.parent.name}</div>
                    <div className="text-[11px] text-text-muted truncate">{g.parent.email}</div>
                  </div>
                  <Badge variant="blue" className="ml-auto flex-shrink-0">
                    {g.links.length} {g.links.length === 1 ? "child" : "children"}
                  </Badge>
                </div>

                <div className="space-y-2">
                  {g.links.map((l) => (
                    <div key={l._id} className="flex items-center gap-2 bg-bg-page rounded-input px-3 py-2">
                      <IconSchool size={15} className="text-navy-light flex-shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium text-text-main truncate">{l.student.name}</div>
                        <div className="text-[10px] text-text-muted truncate">
                          {l.student.email}
                          {l.linkedAt && ` · linked ${new Date(l.linkedAt).toLocaleDateString()}`}
                        </div>
                      </div>
                      <Badge variant="gray" className="flex-shrink-0">
                        {relationLabel(l.relation)}
                      </Badge>
                      {confirmId === l._id ? (
                        <span className="flex items-center gap-1 flex-shrink-0">
                          <Button size="sm" variant="danger" onClick={() => handleUnlink(l)}>
                            Unlink
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setConfirmId("")}>
                            Cancel
                          </Button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmId(l._id)}
                          className="text-text-muted hover:text-badge-red-text p-1 rounded flex-shrink-0"
                          title={`Unlink ${l.student.name}`}
                          aria-label={`Unlink ${l.student.name} from ${g.parent.name}`}
                        >
                          <IconX size={14} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {studentsWithoutParent.length > 0 && (
        <Card>
          <h2 className="text-[13px] font-bold text-navy mb-1">Students Without a Linked Parent ({studentsWithoutParent.length})</h2>
          <p className="text-[11px] text-text-muted mb-3">Click a name to pick that student in the form above.</p>
          <div className="flex flex-wrap gap-2">
            {studentsWithoutParent.slice(0, 30).map((s) => (
              <button
                type="button"
                key={s._id}
                onClick={() => {
                  setForm((f) => ({ ...f, studentId: s._id }));
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
                className="text-[11px] font-medium px-3 py-1 rounded-full border border-line bg-white text-text-main hover:border-navy-light hover:text-navy-light transition-colors"
              >
                {s.name}
              </button>
            ))}
            {studentsWithoutParent.length > 30 && (
              <span className="text-[11px] text-text-muted self-center">+{studentsWithoutParent.length - 30} more</span>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
