const crypto = require("crypto");
const User = require("../models/User");
const sendEmail = require("./sendEmail");

/**
 * Shared helpers for every admin account-creation path (POST /api/users
 * today; any bulk/CSV user import should use these too), so all of them
 * behave identically:
 *   - an auto-generated temporary password, bcrypt-hashed via setPassword
 *   - mustChangePassword: true, so the user is forced to choose their own
 *     password on first login
 *   - the same credential email
 *
 * Callers do their own validation (role, duplicate email, department/program
 * lookups) first, then call provisionUser, then sendCredentialEmail.
 */

function generateTempPassword() {
  return crypto.randomBytes(6).toString("base64url"); // e.g. "Xk9pQr2b"
}

/**
 * Creates and saves an admin-provisioned User.
 * @param {object} fields  name, email, role, plus optional department/program
 * @returns {Promise<{ user: User, tempPassword: string }>}
 */
async function provisionUser(fields) {
  const tempPassword = generateTempPassword();
  const user = new User({
    ...fields,
    email: String(fields.email).toLowerCase(),
    mustChangePassword: true,
  });
  await user.setPassword(tempPassword);
  await user.save();
  return { user, tempPassword };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function sendCredentialEmail(user, tempPassword) {
  return sendEmail({
    to: user.email,
    subject: "Your Novva LMS account has been created",
    html: `
      <p>Hello ${escapeHtml(user.name)},</p>
      <p>An account has been created for you on Novva LMS as a <b>${user.role}</b>.</p>
      <p><b>Email:</b> ${user.email}<br/>
         <b>Temporary Password:</b> ${tempPassword}</p>
      <p>Please log in and you will be prompted to change this password.</p>
    `,
  });
}

module.exports = { provisionUser, sendCredentialEmail, generateTempPassword };
