const asyncHandler = require("express-async-handler");
const Announcement = require("../models/Announcement");
const CourseOffering = require("../models/CourseOffering");
const Enrollment = require("../models/Enrollment");
const { assertCourseAccess, assertCourseManager } = require("../utils/courseAccess");
const { notifyUsers } = require("../utils/notify");

/**
 * GET /api/courses/:id/announcements — anyone with access to the offering
 * (Admin, its Teacher, an enrolled Student), newest first.
 */
const listAnnouncements = asyncHandler(async (req, res) => {
  const offering = await assertCourseAccess(req.user, res, req.params.id);
  const announcements = await Announcement.find({ courseOffering: offering._id })
    .populate("author", "name role")
    .sort({ createdAt: -1 });
  res.status(200).json({ success: true, data: announcements });
});

/**
 * POST /api/courses/:id/announcements (Admin or the offering's Teacher)
 * Saves the announcement, then notifies every enrolled student through the
 * shared notifyUsers helper (in-app row awaited, email fire-and-forget).
 */
const createAnnouncement = asyncHandler(async (req, res) => {
  const offering = await assertCourseAccess(req.user, res, req.params.id);
  assertCourseManager(req.user, res, offering);

  const title = (req.body.title || "").trim();
  const message = (req.body.message || "").trim();
  if (!title || !message) {
    res.status(400);
    throw new Error("Title and message are required");
  }

  const announcement = await Announcement.create({
    courseOffering: offering._id,
    author: req.user._id,
    title,
    message,
  });

  const enrollments = await Enrollment.find({ courseOffering: offering._id }).select("student");
  const code = offering.course?.code || "Course";
  const preview = message.length > 400 ? `${message.slice(0, 400)}…` : message;
  await notifyUsers(
    enrollments.map((e) => e.student),
    {
      type: "announcement_posted",
      title: `${code}: ${title}`.slice(0, 150),
      message: preview,
    }
  );

  await announcement.populate("author", "name role");
  res.status(201).json({ success: true, data: announcement });
});

/**
 * DELETE /api/announcements/:id (Admin or the offering's Teacher)
 */
const deleteAnnouncement = asyncHandler(async (req, res) => {
  const announcement = await Announcement.findById(req.params.id);
  if (!announcement) {
    res.status(404);
    throw new Error("Announcement not found");
  }
  const offering = await CourseOffering.findById(announcement.courseOffering);
  if (!offering) {
    res.status(404);
    throw new Error("Course not found");
  }
  assertCourseManager(req.user, res, offering);

  await announcement.deleteOne();
  res.status(200).json({ success: true, data: { _id: announcement._id } });
});

module.exports = { listAnnouncements, createAnnouncement, deleteAnnouncement };
