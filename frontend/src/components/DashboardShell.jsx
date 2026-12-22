import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useNavigate } from "react-router-dom";
import {
  IconLayoutDashboard,
  IconBooks,
  IconChecklist,
  IconSettings,
  IconRobot,
  IconClipboardList,
  IconChartBar,
  IconCalendarStats,
  IconUsers,
  IconLink,
  IconReceipt2,
  IconCash,
  IconLogout,
  IconSchool,
  IconMenu2,
  IconX,
  IconFileCertificate,
  IconClipboardCheck,
  IconBuildingBank,
  IconUserCheck,
  IconReportAnalytics,
  IconCertificate,
  IconAward,
  IconCalendarEvent,
  IconCards,
} from "@tabler/icons-react";
import NotificationBell from "./NotificationBell";

// Exact spec from design-system/*.html's .sb-brand / .nav-link / .topbar —
// icon lookup keyed by label so every DashboardShell caller (which only
// ever passed plain label strings) keeps working unchanged.
const NAV_ICONS = {
  Dashboard: IconLayoutDashboard,
  "My Courses": IconBooks,
  "Manage Courses": IconBooks,
  "Grade Approvals": IconChecklist,
  "Manage Users": IconUsers,
  "Parent Links": IconLink,
  "Advisor Links": IconUserCheck,
  Departments: IconBuildingBank,
  "Department Report": IconReportAnalytics,
  "My Advisees": IconUsers,
  Programs: IconCertificate,
  "Degree Audit": IconAward,
  "Fee Challans": IconReceipt2,
  "Salary Slips": IconCash,
  "My Results": IconClipboardList,
  Analytics: IconChartBar,
  Attendance: IconCalendarStats,
  Transcript: IconFileCertificate,
  Register: IconClipboardCheck,
  "Novva Assistant": IconRobot,
  "AI Assistant": IconRobot,
  "Study Plan": IconCards,
  "Account Settings": IconSettings,
  Calendar: IconCalendarEvent,
};

// Visible keyboard-focus ring for controls on the dark navy sidebar. Only on
// :focus-visible, so mouse clicks look exactly as before.
const SIDEBAR_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/80";
// Same idea for the white header, using the shared Button's ring token.
const HEADER_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-navy-light focus-visible:ring-offset-1";

export default function DashboardShell({ role, navItems, activeNav, onNavClick, children }) {
  const { auth, logout } = useAuth();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // Escape closes the mobile drawer, like any other modal surface.
  useEffect(() => {
    if (!sidebarOpen) return undefined;
    function onKeyDown(e) {
      if (e.key === "Escape") setSidebarOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);

  function handleLogout() {
    logout();
    navigate("/login");
  }

  function handleNavClick(item) {
    onNavClick?.(item);
    setSidebarOpen(false); // a nav pick always closes the mobile drawer
  }

  const initials = (auth?.name || "?")
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="flex h-screen bg-bg-page text-sm text-text-main overflow-hidden">
      {/* Backdrop — mobile only, closes the drawer on tap outside it */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar — an off-canvas drawer below lg, a normal fixed-width column at lg and up */}
      <aside
        id="dashboard-sidebar"
        className={`fixed inset-y-0 left-0 z-50 w-[200px] min-w-[200px] bg-navy flex flex-col flex-shrink-0 overflow-y-auto transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center gap-2.5 px-4 pt-[18px] pb-4 border-b border-white/[0.08]">
          <div className="w-9 h-9 bg-navy-light rounded-lg flex items-center justify-center flex-shrink-0">
            <IconSchool size={19} stroke={2} className="text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-white leading-tight">Novva LMS</div>
            <div className="text-[11px] text-white/[0.42]">{role}</div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className={`ml-auto p-1 rounded-input text-white/65 hover:text-white lg:hidden ${SIDEBAR_FOCUS}`}
            aria-label="Close menu"
          >
            <IconX size={20} />
          </button>
        </div>

        <nav className="flex-1 py-2.5" aria-label="Main navigation">
          {navItems.map((item, i) => {
            const isActive = activeNav ? activeNav === item : i === 0;
            const Icon = NAV_ICONS[item];
            return (
              <button
                type="button"
                key={item}
                onClick={() => handleNavClick(item)}
                aria-current={isActive ? "page" : undefined}
                className={`w-full text-left flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium cursor-pointer select-none border-l-[3px] transition-colors duration-150 ${SIDEBAR_FOCUS} ${
                  isActive
                    ? "bg-white/10 text-white border-l-navy-light"
                    : "text-white/65 border-l-transparent hover:bg-white/[0.07] hover:text-white"
                }`}
              >
                {Icon && <Icon size={17} stroke={1.9} className="flex-shrink-0" aria-hidden="true" />}
                {item}
              </button>
            );
          })}
        </nav>

        <div className="py-2.5 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={handleLogout}
            className={`w-full text-left flex items-center gap-2.5 px-4 py-2.5 text-[13px] font-medium text-white/65 cursor-pointer select-none transition-colors duration-150 hover:bg-[#A32D2D]/20 hover:text-[#ff9999] ${SIDEBAR_FOCUS}`}
          >
            <IconLogout size={17} stroke={1.9} className="flex-shrink-0" aria-hidden="true" />
            Logout
          </button>
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0">
        <header className="h-[58px] flex-shrink-0 bg-white border-b border-line flex items-center justify-between px-3 sm:px-6 shadow-card z-10">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className={`p-1.5 -ml-1.5 rounded-input text-navy lg:hidden flex-shrink-0 ${HEADER_FOCUS}`}
              aria-label="Open menu"
              aria-expanded={sidebarOpen}
              aria-controls="dashboard-sidebar"
            >
              <IconMenu2 size={22} />
            </button>
            <span className="text-base sm:text-lg font-bold text-navy truncate">{activeNav || "Dashboard"}</span>
          </div>
          <div className="flex items-center gap-2 sm:gap-2.5 flex-shrink-0">
            <NotificationBell />
            <div className="text-right hidden sm:block">
              <div className="text-[13px] font-semibold text-text-main leading-tight">{auth?.name}</div>
              <div className="text-[11px] text-text-muted leading-tight">{role}</div>
            </div>
            <div
              className="w-9 h-9 bg-navy-light rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
              aria-hidden="true"
            >
              {initials}
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-3 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
