const express = require("express");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/rbacMiddleware");
const {
  listAnnouncements,
  createAnnouncement,
  deleteAnnouncement,
} = require("../controllers/announcementController");

// Mounted at /api (see server.js) so the course-scoped paths read naturally
// as sub-resources of /api/courses/:id without editing courseRoutes.js.
// protect is applied per-route, never via router.use — a router mounted at
// /api must not put a JWT gate in front of unrelated public routes.
const router = express.Router();

router.get("/courses/:id/announcements", protect, listAnnouncements);
router.post("/courses/:id/announcements", protect, authorize("admin", "teacher"), createAnnouncement);
router.delete("/announcements/:id", protect, authorize("admin", "teacher"), deleteAnnouncement);

module.exports = router;
