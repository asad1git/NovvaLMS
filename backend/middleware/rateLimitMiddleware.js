const { rateLimit, ipKeyGenerator } = require("express-rate-limit");

/**
 * Rate limiting, in two tiers:
 *
 * - loginLimiter / authLimiter: public credential endpoints (login,
 *   forgot/reset password).
 *   Keyed by IP, since there is no authenticated user yet. Slows down
 *   password guessing and reset-email spam.
 * - aiLimiter: routes that make a paid/quota-limited AI call (chat send,
 *   parent chat send, AI quiz generation). Mounted AFTER `protect`, so it is
 *   keyed per user (falling back to IP), and one student can't use up the
 *   whole institution's Gemini quota.
 *
 * Both are configurable via env vars and return the project's standard
 * `{ success: false, message }` shape with a 429.
 *
 * Disabled under NODE_ENV=test so the integration suite (which logs in many
 * times from one IP) isn't throttled. A test can opt back in by setting
 * RATE_LIMIT_IN_TESTS=true; `skip` is evaluated per request, so toggling
 * that env var inside a test takes effect immediately.
 */

function envInt(name, fallback) {
  const n = parseInt(process.env[name], 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function isDisabled() {
  if (process.env.RATE_LIMIT_DISABLED === "true") return true;
  return process.env.NODE_ENV === "test" && process.env.RATE_LIMIT_IN_TESTS !== "true";
}

/** Per-user key when authenticated (after `protect`), otherwise per-IP. */
function userOrIpKey(req) {
  if (req.user?._id) return `user:${req.user._id}`;
  return ipKeyGenerator(req.ip);
}

/**
 * Factory, exported so tests (or a future route) can build a limiter with
 * their own limits instead of the env-driven defaults below.
 */
function buildLimiter({ windowMs, limit, message, keyGenerator, skipSuccessfulRequests = false, alwaysOn = false }) {
  return rateLimit({
    windowMs,
    limit,
    skipSuccessfulRequests,
    standardHeaders: "draft-7", // RateLimit-* + Retry-After
    legacyHeaders: false,
    ...(keyGenerator ? { keyGenerator } : {}),
    skip: () => (alwaysOn ? false : isDisabled()),
    handler: (req, res) => {
      res.status(429).json({ success: false, message });
    },
  });
}

const AUTH_WINDOW_MS = envInt("AUTH_RATE_LIMIT_WINDOW_MS", 15 * 60 * 1000);
const AUTH_MAX = envInt("AUTH_RATE_LIMIT_MAX", 10);
const AUTH_MESSAGE = "Too many attempts. Please wait a few minutes and try again.";

// Login counts only FAILED attempts (a 4xx response): a whole campus lab can
// share one NAT'd IP, and successful logins from it must never lock the next
// student out. Guessing passwords still hits the cap.
const loginLimiter = buildLimiter({
  windowMs: AUTH_WINDOW_MS,
  limit: AUTH_MAX,
  message: AUTH_MESSAGE,
  skipSuccessfulRequests: true,
});

// Forgot/reset password always answer 200 (enumeration-safe), so every
// request counts, or the limiter would never trigger.
const authLimiter = buildLimiter({
  windowMs: AUTH_WINDOW_MS,
  limit: AUTH_MAX,
  message: AUTH_MESSAGE,
});

const aiLimiter = buildLimiter({
  windowMs: envInt("AI_RATE_LIMIT_WINDOW_MS", 60 * 1000),
  limit: envInt("AI_RATE_LIMIT_MAX", 20),
  message: "You're sending AI requests too quickly. Please wait a minute and try again.",
  keyGenerator: userOrIpKey,
});

module.exports = { loginLimiter, authLimiter, aiLimiter, buildLimiter };
