import { useEffect, useState } from "react";
import { IconSpeakerphone, IconSend, IconTrash } from "@tabler/icons-react";
import { listAnnouncements, createAnnouncement, deleteAnnouncement } from "../api/announcements";
import { Card, Button, IconButton, EmptyState, LoadingState } from "./ui";

const inputClass =
  "w-full border-[1.5px] border-line rounded-input px-3 py-2 text-[13px] transition-colors duration-150 " +
  "focus:outline-none focus:border-navy-light";

/**
 * "Announcements" tab for a course offering. `canManage` (the owning
 * teacher/admin) shows the post form and delete buttons; students get the
 * read-only list. The backend enforces the same split independently.
 */
export default function CourseAnnouncements({ courseId, canManage = false }) {
  const [announcements, setAnnouncements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [message, setMessage] = useState("");
  const [posting, setPosting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setAnnouncements([]);
    listAnnouncements(courseId)
      .then((data) => !cancelled && setAnnouncements(data))
      .catch((err) => !cancelled && setError(err.response?.data?.message || "Failed to load announcements"))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [courseId]);

  async function handlePost(e) {
    e.preventDefault();
    if (!title.trim() || !message.trim()) return;
    setPosting(true);
    setError("");
    try {
      const created = await createAnnouncement(courseId, { title, message });
      setAnnouncements((prev) => [created, ...prev]);
      setTitle("");
      setMessage("");
    } catch (err) {
      setError(err.response?.data?.message || "Failed to post announcement");
    } finally {
      setPosting(false);
    }
  }

  async function handleDelete(id) {
    if (!window.confirm("Delete this announcement?")) return;
    setError("");
    try {
      await deleteAnnouncement(id);
      setAnnouncements((prev) => prev.filter((a) => a._id !== id));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to delete announcement");
    }
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="bg-badge-red-bg text-badge-red-text text-xs rounded-input px-4 py-2 animate-[fadeIn_0.15s_ease-in]">
          {error}
        </div>
      )}

      {canManage && (
        <Card>
          <h3 className="text-[13px] font-bold text-navy mb-3">Post an Announcement</h3>
          <form onSubmit={handlePost} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-text-main mb-1">Title</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={150}
                placeholder="e.g. Midterm moved to Thursday"
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-text-main mb-1">Message</label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                maxLength={2000}
                rows={4}
                placeholder="Every enrolled student will be notified."
                className={inputClass}
              />
            </div>
            <Button type="submit" disabled={posting || !title.trim() || !message.trim()}>
              <IconSend size={15} />
              {posting ? "Posting…" : "Post Announcement"}
            </Button>
          </form>
        </Card>
      )}

      <Card>
        <h3 className="text-[13px] font-bold text-navy mb-3">Announcements</h3>
        {loading ? (
          <LoadingState label="Loading announcements…" />
        ) : announcements.length === 0 ? (
          <EmptyState icon={<IconSpeakerphone size={32} className="text-text-muted" />} title="No announcements yet." />
        ) : (
          <div className="space-y-3">
            {announcements.map((a) => (
              <div key={a._id} className="border-b border-line pb-3 last:border-b-0 last:pb-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-text-main">{a.title}</div>
                    <div className="text-[11px] text-text-muted">
                      {a.author?.name || "Unknown"} · {new Date(a.createdAt).toLocaleString()}
                    </div>
                  </div>
                  {canManage && (
                    <IconButton danger title="Delete announcement" onClick={() => handleDelete(a._id)}>
                      <IconTrash size={15} />
                    </IconButton>
                  )}
                </div>
                <p className="text-xs text-text-main mt-1.5 whitespace-pre-wrap">{a.message}</p>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
