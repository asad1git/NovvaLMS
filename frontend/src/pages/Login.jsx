import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { Button } from "../components/ui";
import {
  IconMail,
  IconLock,
  IconEye,
  IconEyeOff,
  IconAlertCircle,
  IconLogin2,
} from "@tabler/icons-react";
import NovvaLogo from "../components/ui/NovvaLogo";

const inputClass =
  "w-full pl-10 pr-10 py-[11px] text-sm border-[1.5px] border-line rounded-input bg-[#fafbfc] text-text-main " +
  "placeholder:text-[#bdc5cf] outline-none transition-[border-color,box-shadow,background] duration-150 " +
  "focus:border-navy-light focus:bg-white focus:ring-[3px] focus:ring-navy-light/[0.13]";

export default function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (!email || !password) {
      setError("Please enter both email and password.");
      return;
    }

    setLoading(true);
    try {
      const { role, mustChangePassword } = await login(email, password);
      navigate(mustChangePassword ? "/set-password" : `/${role}`);
    } catch (err) {
      if (!err.response) {
        // No response at all: the backend is down/unreachable or the browser
        // blocked the request. Don't blame the user's password for that.
        setError("Can't reach the Novva server. Make sure the backend is running, then try again.");
      } else {
        setError(err.response.data?.message || "Invalid email or password. Please try again.");
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="h-screen flex overflow-hidden bg-bg-page">
      {/* Left half IS the brand mark: the navy panel plays the logo's tile, and the
          tilted N fills it, its stems running off the panel's top and bottom edges
          exactly like the stems run off the tile in the small logo. Same geometry as
          components/ui/NovvaLogo.jsx; "slice" scales it to cover any panel shape. */}
      <div className="hidden md:block w-1/2 bg-navy flex-shrink-0 overflow-hidden" aria-hidden="true">
        <svg viewBox="0 0 512 512" preserveAspectRatio="xMidYMid slice" className="w-full h-full block">
          <g transform="translate(256 256) skewX(-14) translate(-256 -256)">
            <rect x="132" y="126" width="74" height="500" fill="#FFFFFF" />
            <rect x="306" y="-114" width="74" height="500" fill="#FFFFFF" />
            <polygon points="132,126 206,126 380,386 306,386" fill="#CADCFC" />
          </g>
        </svg>
      </div>

      {/* Right form panel */}
      <div className="flex-1 flex items-center justify-center px-6 md:px-12 overflow-y-auto">
        <div className="w-full max-w-[380px]">
          <div className="mb-[30px]">
            <NovvaLogo size={44} className="md:hidden mb-5" />
            <h1 className="text-[26px] font-bold text-text-main mb-1.5">Welcome back 👋</h1>
            <p className="text-sm text-text-muted">Sign in to your Novva LMS account to continue</p>
          </div>

          {error && (
            <div className="flex items-center gap-2.5 bg-badge-red-bg border border-[#f5c2c2] rounded-input px-3.5 py-2.5 text-[13px] text-badge-red-text mb-[18px] animate-[fadeIn_0.15s_ease-in]">
              <IconAlertCircle size={17} className="flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-[18px]">
            <div>
              <label className="block text-[13px] font-medium text-text-main mb-[7px]">Email Address</label>
              <div className="relative">
                <IconMail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a0aec0] pointer-events-none" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@ucp.edu.pk"
                  autoComplete="email"
                  className={inputClass}
                />
              </div>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-text-main mb-[7px]">Password</label>
              <div className="relative">
                <IconLock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#a0aec0] pointer-events-none" />
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#a0aec0] p-1 rounded transition-colors duration-150 hover:text-navy"
                  tabIndex={-1}
                >
                  {showPassword ? <IconEyeOff size={17} /> : <IconEye size={17} />}
                </button>
              </div>
            </div>

            <div className="flex justify-end -mt-2">
              <Link to="/forgot-password" className="text-xs font-medium text-navy-light hover:underline">
                Forgot password?
              </Link>
            </div>

            <Button
              type="submit"
              size="lg"
              disabled={loading}
              className="w-full justify-center shadow-[0_2px_8px_rgba(31,56,100,0.25)] hover:shadow-[0_4px_16px_rgba(31,56,100,0.3)]"
            >
              {loading ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  Signing in…
                </>
              ) : (
                <>
                  <IconLogin2 size={17} />
                  Sign In
                </>
              )}
            </Button>
          </form>

          <hr className="my-6 border-line" />
          <p className="text-[11px] text-[#9aa5b1] text-center">
            University of Central Punjab — Faculty of IT &amp; CS
          </p>
        </div>
      </div>
    </div>
  );
}

