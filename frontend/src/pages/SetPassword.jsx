import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { IconSchool, IconAlertCircle, IconLock } from "@tabler/icons-react";
import { useAuth } from "../context/AuthContext";
import { changePassword } from "../api/account";
import { Button } from "../components/ui";

const inputClass =
  "w-full text-sm px-3 py-2 border-[1.5px] border-line rounded-input transition-colors duration-150 " +
  "focus:outline-none focus:border-navy-light focus:ring-2 focus:ring-navy-light/25";

/**
 * Forced first-login password change. Every admin-provisioned account starts
 * with an emailed temporary password and mustChangePassword: true;
 * ProtectedRoute sends such a user here and keeps every dashboard out of
 * reach until this succeeds. Same layout as Login / ResetPassword.
 */
export default function SetPassword() {
  const { auth, logout, clearMustChangePassword } = useAuth();
  const navigate = useNavigate();

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (!auth) return <Navigate to="/login" replace />;
  if (!auth.mustChangePassword) return <Navigate to={`/${auth.role}`} replace />;

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (newPassword !== confirmPassword) {
      setError("New password and confirmation do not match");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Choose a password different from your temporary one");
      return;
    }

    setSubmitting(true);
    try {
      await changePassword(currentPassword, newPassword);
      clearMustChangePassword();
      navigate(`/${auth.role}`, { replace: true });
    } catch (err) {
      setError(err.response?.data?.message || "Failed to update password");
      setSubmitting(false);
    }
  }

  function handleSignOut() {
    logout();
    navigate("/login", { replace: true });
  }

  return (
    <div
      className="min-h-screen flex items-center justify-center px-4"
      style={{
        background:
          "radial-gradient(circle at 20% 20%, rgba(31,56,100,0.06), transparent 45%), " +
          "radial-gradient(circle at 80% 80%, rgba(46,117,182,0.06), transparent 45%), " +
          "#F4F6F9",
      }}
    >
      <div className="w-full max-w-sm bg-white rounded-card border border-line shadow-card-hover px-8 py-10">
        <div className="flex items-center justify-center gap-2 mb-1">
          <div className="w-9 h-9 bg-navy-light rounded-lg flex items-center justify-center shadow-md">
            <IconSchool size={18} className="text-white" />
          </div>
          <span className="text-xl font-medium text-text-main tracking-tight">Novva LMS</span>
        </div>
        <p className="text-xs text-text-muted text-center mb-5">Set a new password</p>

        <div className="flex items-start gap-2 text-xs text-badge-blue-text bg-badge-blue-bg rounded-md px-3 py-2 mb-4">
          <IconLock size={15} className="flex-shrink-0 mt-px" />
          <span>
            Welcome{auth.name ? `, ${auth.name}` : ""}. Your account was created with a temporary password. Choose your
            own password to continue.
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div className="flex items-center gap-2 text-xs text-badge-red-text bg-badge-red-bg rounded-md px-3 py-2 animate-[fadeIn_0.15s_ease-in]">
              <IconAlertCircle size={15} className="flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}
          <div>
            <label className="block text-xs text-text-muted mb-1">Temporary Password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              required
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs text-text-muted mb-1">New Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
              className={inputClass}
            />
            <p className="text-[10px] text-text-muted mt-1">At least 8 characters.</p>
          </div>
          <div>
            <label className="block text-xs text-text-muted mb-1">Confirm New Password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
              className={inputClass}
            />
          </div>
          <Button
            type="submit"
            size="lg"
            disabled={submitting}
            className="w-full justify-center shadow-[0_2px_8px_rgba(31,56,100,0.25)] hover:shadow-[0_4px_16px_rgba(31,56,100,0.3)]"
          >
            {submitting ? "Saving…" : "Set Password and Continue"}
          </Button>
        </form>

        <div className="text-center mt-5">
          <button type="button" onClick={handleSignOut} className="text-xs text-navy-light hover:underline">
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
