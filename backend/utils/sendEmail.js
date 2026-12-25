const nodemailer = require("nodemailer");

let transporter = null;

function getTransporter() {
  if (transporter) return transporter;

  // EMAIL_DISABLED=true forces console-only mode even when SMTP is configured,
  // e.g. for a live demo where visitors create accounts with made-up addresses.
  if (process.env.EMAIL_DISABLED === "true" || !process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    return null; // not configured (or deliberately off) — caller should handle gracefully
  }

  const port = Number(process.env.EMAIL_PORT) || 465;

  transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST || "smtp.gmail.com",
    port,
    // 465 is implicit TLS; 587 (and most other ports) use STARTTLS, which
    // nodemailer only negotiates when `secure` is false. Hardcoding `true`
    // silently breaks any provider (e.g. Brevo, port 587) that isn't 465.
    secure: port === 465,
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });

  return transporter;
}

/**
 * Sends an email. If EMAIL_USER/EMAIL_PASS are not configured (e.g. during
 * local development before SMTP is set up), this logs the intended email
 * to the console instead of throwing — so the rest of the signup flow
 * (user creation, RBAC, etc.) can still be developed and tested.
 */
// Addresses that must never receive real mail: the seeded demo accounts use
// @novva.demo, and tests/examples use reserved domains. Mail to these is
// logged, never sent, so demo notifications can't reach a real inbox or burn
// the SMTP quota. Extra domains can be added with EMAIL_SKIP_DOMAINS (comma-separated).
const BUILTIN_SKIP_DOMAINS = ["novva.demo", "example.com", "example.org", "example.net", "test.local"];

function isUndeliverable(address) {
  const domain = String(address || "").trim().toLowerCase().split("@")[1] || "";
  const extra = (process.env.EMAIL_SKIP_DOMAINS || "")
    .split(",")
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean);
  return [...BUILTIN_SKIP_DOMAINS, ...extra].some((d) => domain === d || domain.endsWith(`.${d}`));
}

async function sendEmail({ to, subject, html }) {
  const skip = isUndeliverable(to);
  const t = skip ? null : getTransporter();

  if (!t) {
    console.log("─────────────────────────────────────────");
    console.log(
      skip
        ? "[Email] Demo/test address — logging instead of sending:"
        : "[Email] SMTP not configured — logging instead of sending:"
    );
    console.log(`  To: ${to}`);
    console.log(`  Subject: ${subject}`);
    console.log(`  Body: ${html.replace(/<[^>]+>/g, " ").trim()}`);
    console.log("─────────────────────────────────────────");
    return { simulated: true };
  }

  const info = await t.sendMail({
    from: process.env.EMAIL_FROM || process.env.EMAIL_USER,
    to,
    subject,
    html,
  });

  return info;
}

module.exports = sendEmail;
module.exports.isUndeliverable = isUndeliverable;
