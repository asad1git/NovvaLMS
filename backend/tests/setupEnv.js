/**
 * Runs before every test file (Jest `setupFiles`), BEFORE server.js is
 * required — so these values win over backend/.env (dotenv never overrides
 * a variable that is already set, even to an empty string).
 *
 * - Isolated test database, never the dev DB (guarded in helpers.js too).
 * - Every AI key blanked: the providers throw "not configured" before any
 *   network call, so the suite is deterministic, free, and offline. The
 *   live-AI behaviour is covered by the documented manual verification.
 * - Email blanked: sendEmail() falls back to console logging, so no real
 *   SMTP traffic is ever sent by a test run.
 */
process.env.NODE_ENV = "test";
process.env.MONGODB_URI_TEST = process.env.MONGODB_URI_TEST || "mongodb://127.0.0.1:27017/novva-lms-test";
process.env.JWT_SECRET = "test-only-jwt-secret";
process.env.JWT_EXPIRES_IN = "1h";
process.env.AI_PROVIDER_CHAIN = "gemini";
process.env.GEMINI_API_KEY = "";
process.env.OPENAI_API_KEY = "";
process.env.NVIDIA_API_KEY = "";
process.env.EMAIL_HOST = "";
process.env.EMAIL_USER = "";
process.env.EMAIL_PASS = "";
