const mongoose = require("mongoose");

// A course-wide notice posted by the offering's Teacher (or an Admin) —
// "Midterm moved to Thursday", "Room changed this week". One document per
// post, attached to a CourseOffering like every other course-scoped
// collection (Material, Quiz, Assignment, AttendanceSession).
const announcementSchema = new mongoose.Schema(
  {
    courseOffering: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CourseOffering",
      required: [true, "Course offering is required"],
    },
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Author is required"],
    },
    title: {
      type: String,
      required: [true, "Title is required"],
      trim: true,
      maxlength: [150, "Title cannot exceed 150 characters"],
    },
    message: {
      type: String,
      required: [true, "Message is required"],
      trim: true,
      maxlength: [2000, "Message cannot exceed 2000 characters"],
    },
  },
  { timestamps: { createdAt: "createdAt", updatedAt: false } }
);

announcementSchema.index({ courseOffering: 1, createdAt: -1 });

module.exports = mongoose.model("Announcement", announcementSchema);
