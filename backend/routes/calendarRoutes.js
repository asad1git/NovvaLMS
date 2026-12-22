const express = require("express");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/rbacMiddleware");
const { getUpcoming } = require("../controllers/calendarController");

const router = express.Router();

router.use(protect);

router.get("/upcoming", authorize("student", "teacher"), getUpcoming);

module.exports = router;
