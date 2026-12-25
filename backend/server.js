require("dotenv").config();

const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const morgan = require("morgan");

const connectDB = require("./config/db");
const authRoutes = require("./routes/authRoutes");
const userRoutes = require("./routes/userRoutes");
const courseRoutes = require("./routes/courseRoutes");
const materialRoutes = require("./routes/materialRoutes");
const quizRoutes = require("./routes/quizRoutes");
const attemptRoutes = require("./routes/attemptRoutes");
const gradingRoutes = require("./routes/gradingRoutes");
const feeChallanRoutes = require("./routes/feeChallanRoutes");
const salarySlipRoutes = require("./routes/salarySlipRoutes");
const analyticsRoutes = require("./routes/analyticsRoutes");
const parentLinkRoutes = require("./routes/parentLinkRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const attendanceRoutes = require("./routes/attendanceRoutes");
const assignmentRoutes = require("./routes/assignmentRoutes");
const termRoutes = require("./routes/termRoutes");
const offeringRoutes = require("./routes/offeringRoutes");
const transcriptRoutes = require("./routes/transcriptRoutes");
const registrationRoutes = require("./routes/registrationRoutes");
const departmentRoutes = require("./routes/departmentRoutes");
const advisorLinkRoutes = require("./routes/advisorLinkRoutes");
const programRoutes = require("./routes/programRoutes");
const degreeAuditRoutes = require("./routes/degreeAuditRoutes");
const calendarRoutes = require("./routes/calendarRoutes");
const announcementRoutes = require("./routes/announcementRoutes");
const { notFound, errorHandler } = require("./middleware/errorMiddleware");

const app = express();

// Behind a reverse proxy (Render), req.ip is the proxy's address unless
// Express is told to trust X-Forwarded-For — and the rate limiters key on
// req.ip. Opt-in via env (e.g. TRUST_PROXY=1), never on by default: trusting
// the header with no proxy in front would let a client spoof its own IP.
if (process.env.TRUST_PROXY) {
  const hops = Number(process.env.TRUST_PROXY);
  app.set("trust proxy", Number.isFinite(hops) ? hops : process.env.TRUST_PROXY);
}

// ─── Core middleware ───
// Security headers. Defaults are kept except Cross-Origin-Resource-Policy:
// the API is always called cross-origin by the SPA (localhost:5173 in dev, a
// separate Render static site in production), so the default "same-origin"
// would get in the way of the authenticated blob downloads (material files,
// fee-challan / salary-slip PDFs). CORS still decides who may read them.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
// Allowed browser origins: CLIENT_URL (comma-separated for several). Outside
// production, localhost and 127.0.0.1 are both allowed: they are the same
// machine, but a browser treats them as different origins, so opening the app
// at http://127.0.0.1:5173 used to fail every request with a CORS block.
const allowedOrigins = new Set(
  (process.env.CLIENT_URL || "http://localhost:5173")
    .split(",")
    .map((o) => o.trim().replace(/\/$/, ""))
    .filter(Boolean)
);
if (process.env.NODE_ENV !== "production") {
  for (const port of [5173, 4173]) {
    allowedOrigins.add(`http://localhost:${port}`);
    allowedOrigins.add(`http://127.0.0.1:${port}`);
  }
}
app.use(
  cors({
    // No Origin header = not a browser cross-origin call (curl, server-to-server).
    origin: (origin, cb) => cb(null, !origin || allowedOrigins.has(origin)),
    credentials: true,
  })
);
app.use(express.json());
if (process.env.NODE_ENV !== "test") {
  app.use(morgan("dev"));
}

// ─── Health check (useful for confirming the server booted at all) ───
app.get("/api/health", (req, res) => {
  res.status(200).json({ success: true, message: "Novva LMS API is running" });
});

// ─── Feature routes ───
app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/api/courses", courseRoutes);
app.use("/api/materials", materialRoutes);
app.use("/api/quizzes", quizRoutes);
app.use("/api/attempts", attemptRoutes);
app.use("/api/grading", gradingRoutes);
app.use("/api/fee-challans", feeChallanRoutes);
app.use("/api/salary-slips", salarySlipRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/parent-links", parentLinkRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/attendance", attendanceRoutes);
app.use("/api/assignments", assignmentRoutes);
app.use("/api/terms", termRoutes);
app.use("/api/offerings", offeringRoutes);
app.use("/api/transcript", transcriptRoutes);
app.use("/api/registration", registrationRoutes);
app.use("/api/departments", departmentRoutes);
app.use("/api/advisor-links", advisorLinkRoutes);
app.use("/api/programs", programRoutes);
app.use("/api/degree-audit", degreeAuditRoutes);
app.use("/api/calendar", calendarRoutes);
// Mounted at /api: serves /api/courses/:id/announcements and /api/announcements/:id
app.use("/api", announcementRoutes);

// ─── Error handling (must be last) ───
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

// Only connect + listen when run directly (`node server.js`). When required
// by the Jest/Supertest suite, the test harness owns the DB connection (an
// isolated test database) and Supertest binds an ephemeral port itself — so
// tests never collide with a running dev server on PORT.
if (require.main === module) {
  connectDB().then(() => {
    app.listen(PORT, () => {
      console.log(`[Server] Novva LMS API listening on port ${PORT} (${process.env.NODE_ENV || "development"})`);
    });
  });
}

module.exports = app;
