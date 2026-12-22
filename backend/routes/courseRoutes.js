const express = require("express");
const { protect } = require("../middleware/authMiddleware");
const { authorize } = require("../middleware/rbacMiddleware");
const { uploadMaterialFile, uploadCSV, uploadAssignmentQuestionFile } = require("../middleware/uploadMiddleware");
const {
  createCourse,
  listCatalogCourses,
  getCourses,
  getCourseById,
  bulkEnrollFromCSV,
  getEnrollments,
} = require("../controllers/courseController");
const { uploadMaterial, getMaterials } = require("../controllers/materialController");
const { createQuiz, generateQuizQuestions, getQuizzesForCourse } = require("../controllers/quizController");
const { getMessages, sendMessage, clearMessages } = require("../controllers/chatController");
const { generateStudyPlan } = require("../controllers/studyPlanController");
const { createSession, listSessions } = require("../controllers/attendanceController");
const { createAssignment, getAssignmentsForCourse } = require("../controllers/assignmentController");
const { getOfferingGrades, finalizeGrade } = require("../controllers/transcriptController");

const router = express.Router();

// Every route below requires a valid JWT; role scoping happens per-route
// (list/get are role-scoped inside the controller since all three roles
// can read courses, just different slices of them).
router.use(protect);

router.post("/", authorize("admin", "registrar"), createCourse);
router.get("/", getCourses);
// Must be registered before "/:id" — otherwise "catalog" itself would be
// captured as an :id value by the wildcard route below.
router.get("/catalog", authorize("admin", "registrar"), listCatalogCourses);
router.get("/:id", getCourseById);

router.post("/:id/enroll/csv", authorize("admin", "registrar"), uploadCSV.single("file"), bulkEnrollFromCSV);
router.get("/:id/enrollments", authorize("admin", "teacher", "registrar"), getEnrollments);

router.post(
  "/:id/materials",
  authorize("admin", "teacher"),
  uploadMaterialFile.single("file"),
  uploadMaterial
);
router.get("/:id/materials", getMaterials);

router.post("/:id/quizzes", authorize("admin", "teacher"), createQuiz);
router.post("/:id/quizzes/generate", authorize("admin", "teacher"), generateQuizQuestions);
router.get("/:id/quizzes", getQuizzesForCourse);

router.get("/:id/chat/messages", authorize("student"), getMessages);
router.post("/:id/chat/messages", authorize("student"), sendMessage);
router.delete("/:id/chat/messages", authorize("student"), clearMessages);

router.post("/:id/study-plan", authorize("student"), generateStudyPlan);

router.post("/:id/attendance", authorize("admin", "teacher"), createSession);
router.get("/:id/attendance", listSessions);

router.post(
  "/:id/assignments",
  authorize("admin", "teacher"),
  uploadAssignmentQuestionFile.single("file"),
  createAssignment
);
router.get("/:id/assignments", getAssignmentsForCourse);

router.get("/:id/grades", authorize("admin", "teacher"), getOfferingGrades);
router.put("/:id/grades/:studentId", authorize("admin", "teacher"), finalizeGrade);

module.exports = router;
