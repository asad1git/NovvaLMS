const mongoose = require("mongoose");

const quizSchema = new mongoose.Schema(
  {
    courseOffering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseOffering",
      required: [true, "Course offering is required"],
    },
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true,
      maxlength: [150, "Title cannot exceed 150 characters"],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    durationMinutes: {
      type: Number,
      required: [true, "Duration is required"],
      min: [1, "Duration must be at least 1 minute"],
    },
    isPublished: {
      type: Boolean,
      default: false,
    },
    // Optional availability window — null means "no limit" on that side, so
    // every pre-existing quiz stays always-open. Enforced server-side when a
    // student STARTS an attempt (quizController.startOrResumeAttempt); an
    // attempt already started inside the window may still be finished within
    // its own durationMinutes, even if availableUntil passes meanwhile.
    availableFrom: {
      type: Date,
      default: null,
    },
    availableUntil: {
      type: Date,
      default: null,
      validate: {
        validator: function (v) {
          return !v || !this.availableFrom || v > this.availableFrom;
        },
        message: "availableUntil must be after availableFrom",
      },
    },
    // Per-attempt shuffling (utils/quizShuffle.js). Off by default so
    // existing quizzes behave exactly as before. Snapshotted onto each
    // QuizAttempt at creation, so toggling these later never re-orders an
    // attempt already in progress.
    shuffleQuestions: {
      type: Boolean,
      default: false,
    },
    shuffleOptions: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: { createdAt: "createdAt", updatedAt: false } }
);

module.exports = mongoose.model("Quiz", quizSchema);
