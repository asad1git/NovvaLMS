const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Name is required"],
      trim: true,
      maxlength: [100, "Name cannot exceed 100 characters"],
    },
    email: {
      type: String,
      required: [true, "Email is required"],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, "Enter a valid email address"],
    },
    passwordHash: {
      type: String,
      required: true,
      select: false, // never returned by default in queries
    },
    role: {
      type: String,
      enum: {
        values: ["admin", "teacher", "student", "parent", "registrar", "hod", "advisor"],
        message: "Role must be admin, teacher, student, parent, registrar, hod, or advisor",
      },
      required: true,
    },
    // Only meaningful for role "hod" — which Department this user heads,
    // scoping their department-report view. Admin-assigned at user-creation
    // time (see authController.createUser); null for every other role.
    department: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Department",
      default: null,
    },
    // Only meaningful for role "student" — which Program they're pursuing,
    // powering their degree audit (required-course checklist, credit-hour
    // progress, graduation readiness). Admin-assignable at creation or
    // later via PUT /api/users/:id; null means no degree audit is possible
    // yet, not an error.
    program: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Program",
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    // True for every account an admin provisions (it starts with an emailed
    // temporary password). The frontend blocks the dashboards until the user
    // sets their own password; cleared by PUT /api/auth/me/password or a
    // completed reset. Default false so seeded/bootstrap accounts and older
    // documents are unaffected.
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    // Forgot-password flow. Only the SHA-256 hash of the reset token is ever
    // stored (mirrors passwordHash's philosophy) — the raw token exists only
    // in the emailed link, so a DB read alone can never forge a reset.
    passwordResetTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    passwordResetExpires: {
      type: Date,
      default: null,
      select: false,
    },
  },
  { timestamps: { createdAt: "createdAt", updatedAt: false } }
);

// Hash the password automatically whenever it changes.
userSchema.methods.setPassword = async function setPassword(plainPassword) {
  const saltRounds = 10;
  this.passwordHash = await bcrypt.hash(plainPassword, saltRounds);
};

userSchema.methods.comparePassword = async function comparePassword(plainPassword) {
  return bcrypt.compare(plainPassword, this.passwordHash);
};

// Never leak the hash even if someone forgets `.select("-passwordHash")`.
userSchema.set("toJSON", {
  transform: (_doc, ret) => {
    delete ret.passwordHash;
    return ret;
  },
});

module.exports = mongoose.model("User", userSchema);
