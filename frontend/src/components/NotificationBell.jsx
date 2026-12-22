import { useEffect, useRef, useState } from "react";
import { IconBell, IconBellOff } from "@tabler/icons-react";
import { listNotifications, markAsRead, markAllAsRead } from "../api/notifications";

const POLL_INTERVAL_MS = 30000;

function timeAgo(dateStr) {
  const seconds = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export default function NotificationBell() {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [open, setOpen] = useState(false);
  const panelRef = useRef(null);

  async function refresh() {
    try {
      const data = await listNotifications();
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      // Silent — a failed poll shouldn't disrupt the rest of the dashboard.
    }
  }

  useEffect(() => {
    refresh();
    const interval = setInterval(refresh, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    function handleClickOutside(e) {
      if (panelRef.current && !panelRef.current.contains(e.target)) setOpen(false);
    }
    function handleKeyDown(e) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  async function handleOpen() {
    setOpen((o) => !o);
  }

  async function handleNotificationClick(n) {
    if (n.read) return;
    setNotifications((prev) => prev.map((x) => (x._id === n._id ? { ...x, read: true } : x)));
    setUnreadCount((c) => Math.max(0, c - 1));
    try {
      await markAsRead(n._id);
    } catch {
      refresh(); // reconcile if the request failed
    }
  }

  async function handleMarkAllRead() {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    setUnreadCount(0);
    try {
      await markAllAsRead();
    } catch {
      refresh();
    }
  }

  return (
    <div className="relative" ref={panelRef}>
      <button
        type="button"
        onClick={handleOpen}
        aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : "Notifications"}
        aria-haspopup="true"
        aria-expanded={open}
        className="relative w-7 h-7 flex items-center justify-center rounded-full hover:bg-bg-page transition-colors duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-light focus-visible:ring-offset-1"
      >
        <IconBell size={19} stroke={1.9} aria-hidden="true" />
        {unreadCount > 0 && (
          <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 bg-badge-red-text text-white text-[9px] font-medium rounded-full min-w-[15px] h-[15px] flex items-center justify-center px-0.5 shadow-sm">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 mt-2 w-80 bg-white border border-line rounded-card shadow-card-hover z-50 max-h-96 overflow-y-auto"
          style={{ animation: "slideDown 0.15s ease-out" }}
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-line">
            <span className="text-xs font-medium text-text-main">Notifications</span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-[10px] text-navy-light hover:underline rounded-input focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-light"
              >
                Mark all as read
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <div className="text-center py-8 px-4">
              <IconBellOff size={26} stroke={1.6} className="opacity-40" />
              <p className="text-xs text-text-muted mt-2">No notifications yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-line">
              {notifications.map((n) => (
                <button
                  type="button"
                  key={n._id}
                  onClick={() => handleNotificationClick(n)}
                  aria-label={n.read ? undefined : `Unread: ${n.title}. Mark as read`}
                  className={`block w-full text-left px-3 py-2 cursor-pointer transition-colors duration-150 hover:bg-bg-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-navy-light ${n.read ? "" : "bg-badge-blue-bg/40"}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-medium text-text-main">{n.title}</p>
                    {!n.read && <span className="w-1.5 h-1.5 rounded-full bg-navy-light flex-shrink-0 mt-1" />}
                  </div>
                  <p className="text-[11px] text-text-muted mt-0.5">{n.message}</p>
                  <p className="text-[10px] text-text-muted mt-1">{timeAgo(n.createdAt)}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
