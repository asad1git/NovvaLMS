const express = require("express");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/rbacMiddleware");
const { aiLimiter } = require("../middleware/rateLimitMiddleware");
const {
  linkParent,
  listParentLinks,
  unlinkParent,
  getMyChildren,
  getChildAnalytics,
} = require("../controllers/parentLinkController");
const { getMessages: getChatMessages, sendMessage: sendChatMessage } = require("../controllers/parentChatController");
const { getChildAttendance, getChildAssignments, getChildFees, getChildUpcoming } = require("../controllers/parentChildController");

const router = express.Router();

router.use(protect);

router.get("/my-children", authorize("parent"), getMyChildren);
router.get("/:studentId/analytics", authorize("parent"), getChildAnalytics);
router.get("/:studentId/attendance", authorize("parent"), getChildAttendance);
router.get("/:studentId/assignments", authorize("parent"), getChildAssignments);
router.get("/:studentId/fees", authorize("parent"), getChildFees);
router.get("/:studentId/upcoming", authorize("parent"), getChildUpcoming);
router.get("/:studentId/chat/messages", authorize("parent"), getChatMessages);
router.post("/:studentId/chat/messages", authorize("parent"), aiLimiter, sendChatMessage);

router.post("/", authorize("admin"), linkParent);
router.get("/", authorize("admin"), listParentLinks);
router.delete("/:id", authorize("admin"), unlinkParent);

module.exports = router;
