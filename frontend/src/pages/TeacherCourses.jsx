import { useEffect, useRef, useState } from "react";
import {
  IconArrowLeft,
  IconFolderOpen,
  IconCloudUpload,
  IconFileTypePdf,
  IconFileTypeDoc,
  IconFileTypePpt,
  IconFileTypeTxt,
  IconFileTypeJpg,
  IconFileTypePng,
  IconFileTypeZip,
  IconTrash,
  IconDownload,
  IconRefresh,
  IconSparkles,
  IconEyeOff,
  IconSend,
  IconPlus,
  IconCalendarPlus,
  IconCalendarTime,
  IconSettings,
  IconDatabase,
} from "@tabler/icons-react";
import { listCourses, getMaterials, uploadMaterial, replaceMaterial, deleteMaterial, downloadMaterial } from "../api/courses";
import {
  listQuizzesForCourse,
  createQuiz,
  generateQuizQuestions,
  setQuizPublished,
  getAttemptsForQuiz,
} from "../api/quizzes";
import {
  listSessions as listAttendanceSessions,
  createSession as createAttendanceSession,
  getSessionDetail,
  updateSessionRecords,
} from "../api/attendance";
import {
  listAssignments,
  createAssignment as apiCreateAssignment,
  getSubmissionsForAssignment,
  gradeSubmission as apiGradeSubmission,
  downloadSubmissionFile,
} from "../api/assignments";
import { getOfferingGrades, finalizeGrade as apiFinalizeGrade } from "../api/courses";
import { Card, Button, IconButton, Badge, EmptyState, LoadingState, CourseCard, Tabs, SearchInput } from "../components/ui";
import TeacherCourseAnalytics from "../components/TeacherCourseAnalytics";
import TermGroupedCourseGrid from "../components/TermGroupedCourseGrid";
import CourseAnnouncements from "../components/CourseAnnouncements";
import DeadlineEditor from "../components/DeadlineEditor";
import QuizSettingsFields from "../components/quiz/QuizSettingsFields";
import QuizSettingsModal from "../components/quiz/QuizSettingsModal";
import QuestionBankPicker from "../components/quiz/QuestionBankPicker";
import { BLANK_QUIZ_SETTINGS, settingsToPayload, quizAvailability } from "../components/quiz/quizWindow";

const inputClass =
  "border-[1.5px] border-line rounded-input px-3 py-2 text-[13px] transition-colors duration-150 " +
  "focus:outline-none focus:border-navy-light";

const TABS = ["Materials", "Assignments", "Quizzes", "Attendance", "Results", "Grades", "Announcements", "Analytics"];

// Same "AI draft pre-fills, teacher's actual submit wins" resolution as
// GradeApprovals.jsx's resolveField — kept local since this screen doesn't
// otherwise share state with that one.
function resolveGradeField(draft, field, submission, aiField) {
  if (draft[field] !== undefined) return draft[field];
  if (submission[aiField] !== null && submission[aiField] !== undefined && submission[aiField] !== "") return submission[aiField];
  return "";
}

const BLANK_QUESTION = () => ({
  type: "mcq",
  text: "",
  options: ["", "", "", ""],
  correctOptionIndex: 0,
  maxScore: 5,
  topic: "",
  explanation: "",
  modelAnswer: "",
  useRubricForGrading: false,
});

const FILE_CHIP = {
  pdf: { icon: IconFileTypePdf, bg: "bg-[#fff0f0]", color: "text-[#c0392b]" },
  docx: { icon: IconFileTypeDoc, bg: "bg-[#e8f0fb]", color: "text-[#2980b9]" },
  pptx: { icon: IconFileTypePpt, bg: "bg-[#fff3e0]", color: "text-[#e67e22]" },
  txt: { icon: IconFileTypeTxt, bg: "bg-[#f2f4f0]", color: "text-[#4a6b3a]" },
  jpg: { icon: IconFileTypeJpg, bg: "bg-[#f0eefc]", color: "text-[#8b6ac8]" },
  jpeg: { icon: IconFileTypeJpg, bg: "bg-[#f0eefc]", color: "text-[#8b6ac8]" },
  png: { icon: IconFileTypePng, bg: "bg-[#f0eefc]", color: "text-[#8b6ac8]" },
  zip: { icon: IconFileTypeZip, bg: "bg-[#eef2f5]", color: "text-[#5a6b7a]" },
};

export default function TeacherCourses({ initialCourseId, onCourseOpened } = {}) {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedCourse, setSelectedCourse] = useState(null);
  const [activeTab, setActiveTab] = useState("Materials");
  const [materials, setMaterials] = useState([]);
  const [title, setTitle] = useState("");
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadWarning, setUploadWarning] = useState("");
  const [replacingId, setReplacingId] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [materialSearch, setMaterialSearch] = useState("");

  const [quizzes, setQuizzes] = useState([]);
  const [showQuizForm, setShowQuizForm] = useState(false);
  const [quizTitle, setQuizTitle] = useState("");
  const [deadlineAssignment, setDeadlineAssignment] = useState(null);
  const [deadlineNotice, setDeadlineNotice] = useState("");
  const [generateNotice, setGenerateNotice] = useState("");
  const quizFormRef = useRef(null);
  const [quizDuration, setQuizDuration] = useState(30);
  const [questions, setQuestions] = useState([BLANK_QUESTION()]);
  const [creatingQuiz, setCreatingQuiz] = useState(false);
  const [quizSettings, setQuizSettings] = useState(BLANK_QUIZ_SETTINGS());
  const [showQuestionBank, setShowQuestionBank] = useState(false);
  const [settingsQuiz, setSettingsQuiz] = useState(null);
  const [resultsQuizId, setResultsQuizId] = useState("");
  const [results, setResults] = useState([]);
  const [loadingResults, setLoadingResults] = useState(false);

  const [generateMaterialId, setGenerateMaterialId] = useState("");
  const [generateNumQuestions, setGenerateNumQuestions] = useState(5);
  const [generateIncludeSubjective, setGenerateIncludeSubjective] = useState(false);
  const [generating, setGenerating] = useState(false);

  const [attendanceSessions, setAttendanceSessions] = useState([]);
  const [attendanceOverall, setAttendanceOverall] = useState(null);
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [sessionDate, setSessionDate] = useState("");
  const [sessionTopic, setSessionTopic] = useState("");
  const [creatingSession, setCreatingSession] = useState(false);
  const [markingSession, setMarkingSession] = useState(null);
  const [markingRecords, setMarkingRecords] = useState([]);
  const [savingMarks, setSavingMarks] = useState(false);
  const [markingSearch, setMarkingSearch] = useState("");

  const [assignments, setAssignments] = useState([]);
  const [assignmentSearch, setAssignmentSearch] = useState("");
  const [showAssignmentForm, setShowAssignmentForm] = useState(false);
  const [assignmentTitle, setAssignmentTitle] = useState("");
  const [assignmentDescription, setAssignmentDescription] = useState("");
  const [assignmentDueDate, setAssignmentDueDate] = useState("");
  const [assignmentMaxScore, setAssignmentMaxScore] = useState(100);
  const [assignmentFile, setAssignmentFile] = useState(null);
  const [assignmentModelAnswer, setAssignmentModelAnswer] = useState("");
  const [assignmentUseRubric, setAssignmentUseRubric] = useState(false);
  const [creatingAssignment, setCreatingAssignment] = useState(false);
  const [viewingAssignment, setViewingAssignment] = useState(null);
  const [submissionsData, setSubmissionsData] = useState(null);
  const [loadingSubmissions, setLoadingSubmissions] = useState(false);
  const [gradeDrafts, setGradeDrafts] = useState({});
  const [savingGradeId, setSavingGradeId] = useState(null);

  const [offeringGrades, setOfferingGrades] = useState([]);
  const [loadingGrades, setLoadingGrades] = useState(false);
  const [finalGradeInputs, setFinalGradeInputs] = useState({});
  const [savingFinalGradeId, setSavingFinalGradeId] = useState(null);
  const [gradesSearch, setGradesSearch] = useState("");

  useEffect(() => {
    (async () => {
      try {
        setCourses(await listCourses());
      } catch (err) {
        setError(err.response?.data?.message || "Failed to load courses");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  async function openCourse(course) {
    setSelectedCourse(course);
    setActiveTab("Materials");
    setError("");
    setResultsQuizId("");
    setResults([]);
    setMarkingSession(null);
    setViewingAssignment(null);
    setSubmissionsData(null);
    setMaterials([]); // clear immediately so a course switch never shows the previous course's list
    setQuizzes([]);
    setAttendanceSessions([]);
    setAssignments([]);
    setMaterials(await getMaterials(course._id));
    const qs = await listQuizzesForCourse(course._id);
    setQuizzes(qs);
    const attendance = await listAttendanceSessions(course._id);
    setAttendanceSessions(attendance.sessions);
    setAttendanceOverall(attendance.overall);
    setAssignments(await listAssignments(course._id));
  }

  // Auto-open a course specified from outside this page (e.g. clicking a course
  // card on the Dashboard Overview) — without this, "My Courses" always mounted
  // fresh on the grid regardless of which course was clicked, requiring a second click.
  useEffect(() => {
    if (!initialCourseId || courses.length === 0) return;
    const match = courses.find((c) => c._id === initialCourseId);
    if (match) openCourse(match);
    onCourseOpened?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialCourseId, courses]);

  async function loadResults(quizId) {
    setResultsQuizId(quizId);
    if (!quizId) {
      setResults([]);
      return;
    }
    setLoadingResults(true);
    try {
      setResults(await getAttemptsForQuiz(quizId));
    } finally {
      setLoadingResults(false);
    }
  }

  function handleTabChange(tab) {
    setActiveTab(tab);
    if (tab === "Results" && !resultsQuizId && quizzes.length > 0) {
      loadResults(quizzes[0]._id);
    }
    if (tab === "Grades") {
      loadGrades();
    }
  }

  async function loadGrades() {
    setLoadingGrades(true);
    setError("");
    try {
      setOfferingGrades(await getOfferingGrades(selectedCourse._id));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load grades");
    } finally {
      setLoadingGrades(false);
    }
  }

  async function handleFinalizeGrade(studentId) {
    const row = offeringGrades.find((g) => g.student._id === studentId);
    const percentage = finalGradeInputs[studentId] ?? row?.finalPercentage ?? row?.computedPercentage;
    if (percentage === null || percentage === undefined || percentage === "") return;
    setSavingFinalGradeId(studentId);
    setError("");
    try {
      await apiFinalizeGrade(selectedCourse._id, studentId, Number(percentage));
      await loadGrades();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to finalize grade");
    } finally {
      setSavingFinalGradeId(null);
    }
  }

  async function refreshAttendance() {
    const attendance = await listAttendanceSessions(selectedCourse._id);
    setAttendanceSessions(attendance.sessions);
    setAttendanceOverall(attendance.overall);
  }

  async function handleCreateSession(e) {
    e.preventDefault();
    if (!sessionDate || !selectedCourse) return;
    setCreatingSession(true);
    setError("");
    try {
      await createAttendanceSession(selectedCourse._id, sessionDate, sessionTopic);
      setSessionDate("");
      setSessionTopic("");
      setShowSessionForm(false);
      await refreshAttendance();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to create session");
    } finally {
      setCreatingSession(false);
    }
  }

  async function handleOpenSession(sessionId) {
    setError("");
    try {
      const detail = await getSessionDetail(sessionId);
      setMarkingSession(detail.session);
      setMarkingRecords(detail.records);
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load session");
    }
  }

  function updateRecordStatus(studentId, status) {
    setMarkingRecords((recs) => recs.map((r) => (r.student._id === studentId ? { ...r, status } : r)));
  }

  async function handleSaveMarks() {
    setSavingMarks(true);
    setError("");
    try {
      await updateSessionRecords(
        markingSession._id,
        markingRecords.map((r) => ({ studentId: r.student._id, status: r.status }))
      );
      setMarkingSession(null);
      await refreshAttendance();
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save attendance");
    } finally {
      setSavingMarks(false);
    }
  }

  async function doUpload(chosenFile) {
    if (!chosenFile || !selectedCourse) return;
    setUploading(true);
    setError("");
    setUploadWarning("");
    try {
      const uploaded = await uploadMaterial(selectedCourse._id, chosenFile, title);
      if (uploaded.textExtractionWarning) {
        setUploadWarning(`"${uploaded.title}": ${uploaded.textExtractionWarning}`);
      }
      setTitle("");
      setFile(null);
      setMaterials(await getMaterials(selectedCourse._id));
    } catch (err) {
      setError(err.response?.data?.message || "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  function handleUpload(e) {
    e.preventDefault();
    doUpload(file);
    e.target.reset();
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragActive(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) doUpload(dropped);
  }

  async function handleDelete(materialId) {
    await deleteMaterial(materialId);
    setMaterials(await getMaterials(selectedCourse._id));
  }

  async function handleReplace(materialId, newFile) {
    if (!newFile) return;
    setReplacingId(materialId);
    setError("");
    setUploadWarning("");
    try {
      const updated = await replaceMaterial(materialId, newFile);
      if (updated.textExtractionWarning) {
        setUploadWarning(`"${updated.title}": ${updated.textExtractionWarning}`);
      }
      setMaterials(await getMaterials(selectedCourse._id));
    } catch (err) {
      setError(err.response?.data?.message || "Replace failed");
    } finally {
      setReplacingId(null);
    }
  }

  function updateQuestion(index, patch) {
    setQuestions((qs) => qs.map((q, i) => (i === index ? { ...q, ...patch } : q)));
  }

  function updateOption(qIndex, optIndex, value) {
    setQuestions((qs) =>
      qs.map((q, i) =>
        i === qIndex ? { ...q, options: q.options.map((o, oi) => (oi === optIndex ? value : o)) } : q
      )
    );
  }

  function addQuestion() {
    setQuestions((qs) => [...qs, BLANK_QUESTION()]);
  }

  function removeQuestion(index) {
    setQuestions((qs) => (qs.length > 1 ? qs.filter((_, i) => i !== index) : qs));
  }

  async function handleCreateQuiz(e) {
    e.preventDefault();
    setError("");
    setCreatingQuiz(true);
    try {
      await createQuiz(selectedCourse._id, {
        title: quizTitle,
        durationMinutes: Number(quizDuration),
        questions,
        ...settingsToPayload(quizSettings),
      });
      setQuizTitle("");
      setQuizDuration(30);
      setQuestions([BLANK_QUESTION()]);
      setQuizSettings(BLANK_QUIZ_SETTINGS());
      setShowQuizForm(false);
      setGenerateNotice("");
      setQuizzes(await listQuizzesForCourse(selectedCourse._id));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to create quiz");
    } finally {
      setCreatingQuiz(false);
    }
  }

  async function handleGenerate() {
    if (!generateMaterialId) return;
    setError("");
    setGenerateNotice("");
    setGenerating(true);
    try {
      const drafted = await generateQuizQuestions(
        selectedCourse._id,
        generateMaterialId,
        Number(generateNumQuestions),
        generateIncludeSubjective
      );
      const generated = drafted.map((q) => ({ ...q, maxScore: q.maxScore || 1 }));
      if (generated.length === 0) {
        setError("The AI did not return any questions. Try again, or pick a different material.");
        return;
      }
      // Same merge rule as the question bank: replace an untouched blank first
      // question, otherwise append, so questions the teacher already typed survive.
      setQuestions((qs) => {
        const untouched = qs.length === 1 && !qs[0].text.trim();
        return untouched ? generated : [...qs, ...generated];
      });
      if (!quizTitle.trim()) {
        const material = materials.find((m) => m._id === generateMaterialId);
        if (material) setQuizTitle(`Quiz: ${material.title}`);
      }
      // The drafts live in the New Quiz form, so open it and bring it into view;
      // before this, the form stayed closed and the generated questions looked lost.
      setShowQuizForm(true);
      setGenerateNotice(
        `${generated.length} question${generated.length === 1 ? "" : "s"} generated. Review and edit them below, then create the quiz.`
      );
      setTimeout(() => quizFormRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 50);
    } catch (err) {
      setError(err.response?.data?.message || "AI quiz generation failed");
    } finally {
      setGenerating(false);
    }
  }

  // Question-bank copies replace an untouched blank first question rather
  // than leaving an empty row the teacher would have to remove by hand.
  function handleAddFromBank(copies) {
    setQuestions((qs) => {
      const untouched = qs.length === 1 && !qs[0].text.trim();
      return untouched ? copies : [...qs, ...copies];
    });
  }

  async function handleTogglePublish(quiz) {
    setError("");
    try {
      await setQuizPublished(quiz._id, !quiz.isPublished);
      setQuizzes(await listQuizzesForCourse(selectedCourse._id));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to update quiz");
    }
  }

  async function handleCreateAssignment(e) {
    e.preventDefault();
    if (!assignmentFile || !selectedCourse) return;
    setCreatingAssignment(true);
    setError("");
    try {
      await apiCreateAssignment(selectedCourse._id, {
        title: assignmentTitle,
        description: assignmentDescription,
        dueDate: assignmentDueDate,
        maxScore: assignmentMaxScore,
        file: assignmentFile,
        modelAnswer: assignmentModelAnswer,
        useRubricForGrading: assignmentUseRubric,
      });
      setAssignmentTitle("");
      setAssignmentDescription("");
      setAssignmentDueDate("");
      setAssignmentMaxScore(100);
      setAssignmentFile(null);
      setAssignmentModelAnswer("");
      setAssignmentUseRubric(false);
      setShowAssignmentForm(false);
      setAssignments(await listAssignments(selectedCourse._id));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to post assignment");
    } finally {
      setCreatingAssignment(false);
    }
  }

  async function handleViewSubmissions(assignment) {
    setViewingAssignment(assignment);
    setSubmissionsData(null);
    setLoadingSubmissions(true);
    setError("");
    try {
      setSubmissionsData(await getSubmissionsForAssignment(assignment._id));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to load submissions");
    } finally {
      setLoadingSubmissions(false);
    }
  }

  function updateGradeDraft(submissionId, patch) {
    setGradeDrafts((prev) => ({ ...prev, [submissionId]: { ...prev[submissionId], ...patch } }));
  }

  async function handleGradeSubmission(submission) {
    const draft = gradeDrafts[submission._id] || {};
    const score = resolveGradeField(draft, "score", submission, "aiDraftScore");
    const feedback = resolveGradeField(draft, "feedback", submission, "aiDraftJustification");
    if (score === "") return;
    setSavingGradeId(submission._id);
    setError("");
    try {
      await apiGradeSubmission(submission._id, Number(score), feedback);
      setSubmissionsData(await getSubmissionsForAssignment(viewingAssignment._id));
      setAssignments(await listAssignments(selectedCourse._id));
    } catch (err) {
      setError(err.response?.data?.message || "Failed to save grade");
    } finally {
      setSavingGradeId(null);
    }
  }

  if (loading) return <LoadingState label="Loading courses…" />;

  const filteredMaterials = materials.filter((m) => m.title.toLowerCase().includes(materialSearch.trim().toLowerCase()));
  const filteredAssignments = assignments.filter((a) => a.title.toLowerCase().includes(assignmentSearch.trim().toLowerCase()));
  const filteredMarkingRecords = markingRecords.filter((r) =>
    r.student.name.toLowerCase().includes(markingSearch.trim().toLowerCase())
  );
  const filteredOfferingGrades = offeringGrades.filter((g) => {
    const q = gradesSearch.trim().toLowerCase();
    if (!q) return true;
    return g.student.name.toLowerCase().includes(q) || g.student.email.toLowerCase().includes(q);
  });

  const errorBanner = error && (
    <div className="bg-badge-red-bg text-badge-red-text text-xs rounded-input px-4 py-2 animate-[fadeIn_0.15s_ease-in]">
      {error}
    </div>
  );

  // ── Course grid (no course selected) ──
  if (!selectedCourse) {
    return (
      <div className="space-y-5">
        {errorBanner}
        <h2 className="text-[15px] font-bold text-navy">My Courses</h2>
        {courses.length === 0 ? (
          <Card>
            <EmptyState icon="📚" title="No courses assigned yet." />
          </Card>
        ) : (
          <TermGroupedCourseGrid
            courses={courses}
            renderCard={(c) => (
              <CourseCard
                key={c._id}
                code={c.code}
                name={c.title}
                subtitle={c.termName ? `${c.termName}${c.description ? ` · ${c.description}` : ""}` : c.description}
                onClick={() => openCourse(c)}
                actions={
                  <Button
                    size="sm"
                    className="w-full justify-center"
                    onClick={(e) => {
                      e.stopPropagation();
                      openCourse(c);
                    }}
                  >
                    <IconFolderOpen size={15} />
                    Open
                  </Button>
                }
              />
            )}
          />
        )}
      </div>
    );
  }

  // ── Course detail ──
  return (
    <div className="space-y-4">
      {errorBanner}

      <button
        onClick={() => setSelectedCourse(null)}
        className="flex items-center gap-1.5 text-[13px] font-medium text-text-muted hover:text-navy transition-colors duration-150"
      >
        <IconArrowLeft size={15} /> Back to My Courses
      </button>

      <div>
        <div className="flex items-center gap-3 mb-1">
          <code className="text-sm font-mono font-bold bg-[#f0f4fa] text-text-main px-2 py-0.5 rounded">
            {selectedCourse.code}
          </code>
          <h2 className="text-xl font-bold text-navy">{selectedCourse.title}</h2>
        </div>
        {selectedCourse.description && <p className="text-[13px] text-text-muted">{selectedCourse.description}</p>}
      </div>

      <Tabs tabs={TABS} active={activeTab} onChange={handleTabChange} />

      {activeTab === "Announcements" && <CourseAnnouncements courseId={selectedCourse._id} canManage />}

      {activeTab === "Materials" && (
        <Card>
          <form
            onSubmit={handleUpload}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`border-2 border-dashed rounded-card p-8 text-center mb-4 transition-colors duration-200 ${
              dragActive ? "border-navy-light bg-badge-blue-bg" : "border-line"
            }`}
          >
            <IconCloudUpload size={36} stroke={1.5} className="mx-auto text-text-muted mb-2" />
            <div className="text-sm font-semibold text-text-main mb-1">Drag &amp; drop lecture files here</div>
            <div className="text-xs text-text-muted mb-3">PDF, DOCX, PPTX, TXT, JPG, PNG, or ZIP up to 20MB</div>
            <div className="flex items-center justify-center gap-2">
              <input
                type="text"
                placeholder="Title (optional)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className={`${inputClass} py-1.5`}
              />
              <input
                type="file"
                accept=".pdf,.pptx,.docx,.txt,.jpg,.jpeg,.png,.zip"
                onChange={(e) => setFile(e.target.files[0])}
                className="text-xs"
              />
              <Button type="submit" size="sm" disabled={uploading || !file}>
                {uploading ? "Uploading…" : "Upload"}
              </Button>
            </div>
          </form>

          {uploadWarning && (
            <div className="bg-badge-amber-bg text-badge-amber-text text-[11px] rounded-input px-3 py-2 mb-3 animate-[fadeIn_0.15s_ease-in]">
              ⚠ {uploadWarning}
            </div>
          )}

          {materials.length > 0 && (
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <div className="text-[11px] text-text-muted">{filteredMaterials.length} of {materials.length} shown</div>
              <SearchInput value={materialSearch} onChange={setMaterialSearch} placeholder="Search materials…" className="w-56" />
            </div>
          )}
          {materials.length === 0 ? (
            <EmptyState icon="📄" title="No materials uploaded yet." />
          ) : filteredMaterials.length === 0 ? (
            <EmptyState icon="🔍" title="No matches." />
          ) : (
            <div>
              {filteredMaterials.map((m) => {
                const chip = FILE_CHIP[m.fileType] || FILE_CHIP.pdf;
                const ChipIcon = chip.icon;
                return (
                  <div key={m._id} className="flex items-center gap-3 px-3.5 py-2.5 rounded-[6px] border border-line mb-2 bg-white">
                    <div className={`w-9 h-9 rounded-[8px] flex items-center justify-center flex-shrink-0 ${chip.bg} ${chip.color}`}>
                      <ChipIcon size={18} stroke={1.8} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13px] font-medium text-text-main flex items-center gap-1.5 truncate">
                        {m.title}
                        {m.textExtractionWarning && (
                          <Badge variant="amber" title={m.textExtractionWarning} className="cursor-help flex-shrink-0">
                            ⚠ no readable text
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-text-muted uppercase">
                        {m.fileType} · {(m.fileSize / 1024).toFixed(0)} KB
                      </div>
                    </div>
                    <IconButton onClick={() => downloadMaterial(m._id, m.fileName)} title="Download">
                      <IconDownload size={16} />
                    </IconButton>
                    <label className="p-1.5 rounded-input text-text-muted hover:bg-bg-page hover:text-navy transition-colors duration-150 cursor-pointer inline-flex items-center justify-center">
                      <IconRefresh size={16} className={replacingId === m._id ? "animate-spin" : ""} />
                      <input
                        type="file"
                        accept=".pdf,.pptx,.docx,.txt,.jpg,.jpeg,.png,.zip"
                        className="hidden"
                        disabled={replacingId === m._id}
                        onChange={(e) => {
                          const selected = e.target.files[0];
                          e.target.value = "";
                          handleReplace(m._id, selected);
                        }}
                      />
                    </label>
                    <IconButton danger onClick={() => handleDelete(m._id)} title="Delete">
                      <IconTrash size={16} />
                    </IconButton>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {activeTab === "Assignments" && (
        viewingAssignment ? (
          <div className="space-y-4">
            <button
              onClick={() => {
                setViewingAssignment(null);
                setSubmissionsData(null);
              }}
              className="flex items-center gap-1.5 text-[13px] font-medium text-text-muted hover:text-navy transition-colors duration-150"
            >
              <IconArrowLeft size={15} /> Back to Assignments
            </button>
            <h3 className="text-[15px] font-bold text-navy">{viewingAssignment.title} — Submissions</h3>

            {loadingSubmissions || !submissionsData ? (
              <LoadingState label="Loading submissions…" />
            ) : (
              <Card>
                {submissionsData.submissions.length === 0 ? (
                  <EmptyState icon="📥" title="No submissions yet." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-[13px]">
                      <thead>
                        <tr>
                          <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">Student</th>
                          <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">Submitted</th>
                          <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">Status</th>
                          <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">File</th>
                          <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">Grade</th>
                        </tr>
                      </thead>
                      <tbody>
                        {submissionsData.submissions.map((s) => {
                          const draft = gradeDrafts[s._id] || {};
                          const scoreValue = resolveGradeField(draft, "score", s, "aiDraftScore");
                          const feedbackValue = resolveGradeField(draft, "feedback", s, "aiDraftJustification");
                          return (
                            <tr key={s._id} className="hover:bg-bg-page align-top">
                              <td className="px-3 py-2.5 border-b border-[#f1f3f6] font-semibold text-text-main whitespace-nowrap">
                                {s.student?.name}
                              </td>
                              <td className="px-3 py-2.5 border-b border-[#f1f3f6] text-text-muted whitespace-nowrap">
                                {new Date(s.submittedAt).toLocaleString()}
                              </td>
                              <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                                <Badge variant={s.isLate ? "red" : "green"}>{s.isLate ? "Late" : "On time"}</Badge>
                              </td>
                              <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                                <IconButton onClick={() => downloadSubmissionFile(s._id, s.fileName)} title="Download">
                                  <IconDownload size={16} />
                                </IconButton>
                              </td>
                              <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                                {s.gradeStatus === "graded" ? (
                                  <Badge variant="green">
                                    {s.score}/{viewingAssignment.maxScore}
                                  </Badge>
                                ) : (
                                  <div className="flex items-center gap-2 flex-wrap">
                                    {s.aiDraftScore !== null && s.aiDraftScore !== undefined && (
                                      <Badge variant="amber" title={s.aiDraftJustification}>
                                        AI: {s.aiDraftScore}/{viewingAssignment.maxScore}
                                      </Badge>
                                    )}
                                    <input
                                      type="number"
                                      min="0"
                                      max={viewingAssignment.maxScore}
                                      className={`w-16 ${inputClass} px-2 py-1`}
                                      value={scoreValue}
                                      onChange={(e) => updateGradeDraft(s._id, { score: e.target.value })}
                                    />
                                    <input
                                      type="text"
                                      placeholder="Feedback (optional)"
                                      className={`w-40 ${inputClass} px-2 py-1`}
                                      value={feedbackValue}
                                      onChange={(e) => updateGradeDraft(s._id, { feedback: e.target.value })}
                                    />
                                    <Button
                                      size="sm"
                                      onClick={() => handleGradeSubmission(s)}
                                      disabled={savingGradeId === s._id || scoreValue === ""}
                                    >
                                      {savingGradeId === s._id ? "Saving…" : "Grade"}
                                    </Button>
                                  </div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {submissionsData.notSubmitted.length > 0 && (
                  <div className="mt-4 pt-4 border-t border-line">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-text-muted mb-2">
                      Not submitted ({submissionsData.notSubmitted.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {submissionsData.notSubmitted.map((st) => (
                        <Badge key={st._id} variant="gray">
                          {st.name}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
            )}
          </div>
        ) : (
          <Card>
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="text-[13px] font-semibold text-text-main">Assignments</h3>
              <Button
                size="sm"
                variant={showAssignmentForm ? "secondary" : "primary"}
                onClick={() => setShowAssignmentForm((v) => !v)}
              >
                {!showAssignmentForm && <IconPlus size={14} />}
                {showAssignmentForm ? "Cancel" : "New Assignment"}
              </Button>
            </div>

            {showAssignmentForm && (
              <form onSubmit={handleCreateAssignment} className="border border-line rounded-card p-3.5 mb-4 space-y-3 animate-[fadeIn_0.15s_ease-in]">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-text-muted mb-1">Title</label>
                    <input
                      className={`w-full ${inputClass}`}
                      value={assignmentTitle}
                      onChange={(e) => setAssignmentTitle(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-text-muted mb-1">Max Score</label>
                    <input
                      type="number"
                      min="1"
                      className={`w-full ${inputClass}`}
                      value={assignmentMaxScore}
                      onChange={(e) => setAssignmentMaxScore(e.target.value)}
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-text-muted mb-1">Description (optional)</label>
                  <textarea
                    rows={2}
                    className={`w-full ${inputClass}`}
                    value={assignmentDescription}
                    onChange={(e) => setAssignmentDescription(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-text-muted mb-1">Due Date</label>
                    <input
                      type="datetime-local"
                      className={`w-full ${inputClass}`}
                      value={assignmentDueDate}
                      onChange={(e) => setAssignmentDueDate(e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-text-muted mb-1">Question File (PDF/DOCX/PPTX/TXT/JPG/PNG/ZIP)</label>
                    <input
                      type="file"
                      accept=".pdf,.pptx,.docx,.txt,.jpg,.jpeg,.png,.zip"
                      onChange={(e) => setAssignmentFile(e.target.files[0])}
                      className="text-xs mt-1.5"
                      required
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] text-text-muted mb-1">Model Answer (optional)</label>
                  <textarea
                    rows={2}
                    className={`w-full ${inputClass}`}
                    placeholder="A sample answer to guide AI grading. Never shown to students before their own submission is graded."
                    value={assignmentModelAnswer}
                    onChange={(e) => {
                      setAssignmentModelAnswer(e.target.value);
                      if (!e.target.value.trim()) setAssignmentUseRubric(false);
                    }}
                    maxLength={3000}
                  />
                  <label
                    className={`flex items-center gap-1.5 text-[11px] mt-1 ${
                      assignmentModelAnswer.trim() ? "text-text-main" : "text-text-muted"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={assignmentUseRubric}
                      disabled={!assignmentModelAnswer.trim()}
                      onChange={(e) => setAssignmentUseRubric(e.target.checked)}
                    />
                    Use this model answer as a grading rubric for AI drafts (instead of grading blind)
                  </label>
                </div>
                <Button type="submit" disabled={creatingAssignment}>
                  {creatingAssignment ? "Posting…" : "Post Assignment"}
                </Button>
              </form>
            )}

            {assignments.length > 0 && (
              <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                <div className="text-[11px] text-text-muted">{filteredAssignments.length} of {assignments.length} shown</div>
                <SearchInput value={assignmentSearch} onChange={setAssignmentSearch} placeholder="Search assignments…" className="w-56" />
              </div>
            )}
            {deadlineNotice && (
              <div className="mb-3 bg-badge-green-bg text-badge-green-text text-xs rounded-input px-3 py-2 animate-[fadeIn_0.15s_ease-in]">
                {deadlineNotice}
              </div>
            )}
            {deadlineAssignment && (
              <DeadlineEditor
                assignment={deadlineAssignment}
                onClose={() => setDeadlineAssignment(null)}
                onSaved={async ({ assignment, deadlineChanged, lateRecomputed }) => {
                  setAssignments(await listAssignments(selectedCourse._id));
                  if (deadlineChanged) {
                    setDeadlineNotice(
                      `Deadline for "${assignment.title}" is now ${new Date(assignment.dueDate).toLocaleString()}. ` +
                        "Students have been notified" +
                        (lateRecomputed ? `, and ${lateRecomputed} submission${lateRecomputed === 1 ? "" : "s"} had the late flag updated.` : ".")
                    );
                  }
                }}
              />
            )}
            {assignments.length === 0 ? (
              <EmptyState icon="📋" title="No assignments posted yet." />
            ) : filteredAssignments.length === 0 ? (
              <EmptyState icon="🔍" title="No matches." />
            ) : (
              <div className="space-y-2">
                {filteredAssignments.map((a) => (
                  <div
                    key={a._id}
                    onClick={() => handleViewSubmissions(a)}
                    className="flex items-center justify-between px-3.5 py-2.5 rounded-[6px] border border-line cursor-pointer hover:bg-bg-page transition-colors duration-150"
                  >
                    <div>
                      <div className="text-[13px] font-semibold text-text-main">{a.title}</div>
                      <div className="text-[11px] text-text-muted">
                        Due {new Date(a.dueDate).toLocaleString()} · Max {a.maxScore}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <IconButton
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeadlineNotice("");
                          setDeadlineAssignment(a);
                        }}
                        title="Change deadline"
                      >
                        <IconCalendarTime size={15} />
                      </IconButton>
                      <Badge variant="blue">
                        {a.submissionStats.submittedCount}/{a.submissionStats.totalEnrolled} submitted
                      </Badge>
                      {a.submissionStats.lateCount > 0 && <Badge variant="red">{a.submissionStats.lateCount} late</Badge>}
                      <Badge
                        variant={
                          a.submissionStats.submittedCount > 0 &&
                          a.submissionStats.gradedCount === a.submissionStats.submittedCount
                            ? "green"
                            : "amber"
                        }
                      >
                        {a.submissionStats.gradedCount}/{a.submissionStats.submittedCount} graded
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        )
      )}

      {activeTab === "Quizzes" && (
        <div className="space-y-5">
          <Card variant="info" padding="p-[18px]">
            <div className="flex items-center gap-2 text-[13px] font-bold text-navy mb-3.5">
              <IconSparkles size={16} className="text-navy-light" />
              AI Quiz Generation
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-text-main mb-1.5">
                  Source Material
                </label>
                <select
                  className={`w-full bg-white ${inputClass}`}
                  value={generateMaterialId}
                  onChange={(e) => setGenerateMaterialId(e.target.value)}
                >
                  <option value="">Select material…</option>
                  {materials.map((m) => (
                    <option key={m._id} value={m._id}>
                      {m.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wide text-text-main mb-1.5">
                  Questions
                </label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  className={`w-full ${inputClass}`}
                  value={generateNumQuestions}
                  onChange={(e) => setGenerateNumQuestions(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  onClick={handleGenerate}
                  disabled={generating || !generateMaterialId}
                  className="w-full justify-center"
                >
                  <IconSparkles size={15} />
                  {generating ? "Generating…" : "Generate with AI"}
                </Button>
              </div>
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-text-main mb-1">
              <input
                type="checkbox"
                checked={generateIncludeSubjective}
                onChange={(e) => setGenerateIncludeSubjective(e.target.checked)}
              />
              Include subjective (short-answer) questions, not just multiple-choice
            </label>
            {materials.length === 0 && (
              <p className="text-[11px] text-text-muted">Upload a material first to enable AI generation.</p>
            )}
          </Card>

          <Card>
            <div className="flex items-center justify-between mb-3.5">
              <h3 className="text-[13px] font-semibold text-text-main">Quizzes</h3>
              <Button
                size="sm"
                variant={showQuizForm ? "secondary" : "primary"}
                onClick={() => {
                  setShowQuizForm((v) => !v);
                  setGenerateNotice("");
                }}
              >
                {!showQuizForm && <IconPlus size={14} />}
                {showQuizForm ? "Cancel" : "New Quiz"}
              </Button>
            </div>

            {showQuizForm && (
              <form
                ref={quizFormRef}
                onSubmit={handleCreateQuiz}
                className="border border-line rounded-card p-3.5 mb-4 space-y-3 animate-[fadeIn_0.15s_ease-in] scroll-mt-4"
              >
                {generateNotice && (
                  <div className="flex items-center gap-2 bg-badge-green-bg text-badge-green-text text-xs rounded-input px-3 py-2">
                    <IconSparkles size={14} />
                    {generateNotice}
                  </div>
                )}
                <div className="flex gap-2">
                  <input
                    className={`flex-1 ${inputClass}`}
                    placeholder="Quiz title"
                    value={quizTitle}
                    onChange={(e) => setQuizTitle(e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    min="1"
                    className={`w-32 ${inputClass}`}
                    placeholder="Minutes"
                    value={quizDuration}
                    onChange={(e) => setQuizDuration(e.target.value)}
                    required
                  />
                </div>

                <div className="border border-line rounded-[6px] p-3 bg-white">
                  <QuizSettingsFields value={quizSettings} onChange={setQuizSettings} />
                </div>

                <div className="flex justify-end">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setShowQuestionBank(true)}>
                    <IconDatabase size={14} /> Add from question bank
                  </Button>
                </div>

                {questions.map((q, qi) => (
                  <div key={qi} className="border border-line rounded-[6px] p-3 space-y-2 bg-bg-page">
                    <div className="flex items-center gap-2">
                      <select
                        className={`bg-white ${inputClass}`}
                        value={q.type}
                        onChange={(e) => updateQuestion(qi, { type: e.target.value })}
                      >
                        <option value="mcq">Multiple choice</option>
                        <option value="subjective">Subjective (manually graded)</option>
                      </select>
                      <input
                        className={`flex-1 ${inputClass}`}
                        placeholder={`Question ${qi + 1}`}
                        value={q.text}
                        onChange={(e) => updateQuestion(qi, { text: e.target.value })}
                        required
                      />
                      {questions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeQuestion(qi)}
                          className="text-[11px] text-badge-red-text hover:underline"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <input
                      className={`w-48 ${inputClass} px-2 py-1 text-[11px]`}
                      placeholder="Topic (optional, e.g. Arrays)"
                      value={q.topic || ""}
                      onChange={(e) => updateQuestion(qi, { topic: e.target.value })}
                      maxLength={60}
                    />

                    {q.type === "subjective" ? (
                      <div className="flex items-center gap-2">
                        <label className="text-xs text-text-muted">Max score:</label>
                        <input
                          type="number"
                          min="1"
                          className={`w-20 ${inputClass} px-2 py-1`}
                          value={q.maxScore}
                          onChange={(e) => updateQuestion(qi, { maxScore: Number(e.target.value) })}
                          required
                        />
                        <p className="text-[10px] text-text-muted">
                          The student types a free-text answer; you'll grade it under Grade Approvals.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {q.options.map((opt, oi) => (
                            <label key={oi} className="flex items-center gap-2 text-xs">
                              <input
                                type="radio"
                                name={`correct-${qi}`}
                                checked={q.correctOptionIndex === oi}
                                onChange={() => updateQuestion(qi, { correctOptionIndex: oi })}
                              />
                              <input
                                className={`flex-1 ${inputClass} px-2 py-1`}
                                placeholder={`Option ${oi + 1}`}
                                value={opt}
                                onChange={(e) => updateOption(qi, oi, e.target.value)}
                                required
                              />
                            </label>
                          ))}
                        </div>
                        <p className="text-[10px] text-text-muted">Select the radio button next to the correct option.</p>
                      </>
                    )}

                    {q.type === "subjective" && (
                      <div className="space-y-1">
                        <textarea
                          className={`w-full ${inputClass} px-2 py-1.5 text-xs min-h-[60px]`}
                          placeholder="Model answer (optional) — a sample answer to guide grading. Never shown to the student before submission."
                          value={q.modelAnswer || ""}
                          onChange={(e) =>
                            updateQuestion(qi, {
                              modelAnswer: e.target.value,
                              useRubricForGrading: e.target.value.trim() ? q.useRubricForGrading : false,
                            })
                          }
                          maxLength={3000}
                        />
                        <label
                          className={`flex items-center gap-1.5 text-[11px] ${
                            (q.modelAnswer || "").trim() ? "text-text-main" : "text-text-muted"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={!!q.useRubricForGrading}
                            disabled={!(q.modelAnswer || "").trim()}
                            onChange={(e) => updateQuestion(qi, { useRubricForGrading: e.target.checked })}
                          />
                          Use this model answer as a grading rubric for AI drafts (instead of grading blind)
                        </label>
                      </div>
                    )}

                    <textarea
                      className={`w-full ${inputClass} px-2 py-1.5 text-xs min-h-[44px]`}
                      placeholder="Explanation (optional) — shown to the student after they submit, so they can learn from what they got wrong."
                      value={q.explanation || ""}
                      onChange={(e) => updateQuestion(qi, { explanation: e.target.value })}
                      maxLength={800}
                    />
                  </div>
                ))}

                <div className="flex items-center justify-between">
                  <button type="button" onClick={addQuestion} className="text-xs text-navy-light hover:underline">
                    + Add another question
                  </button>
                  <Button type="submit" disabled={creatingQuiz}>
                    {creatingQuiz ? "Creating…" : "Create Quiz"}
                  </Button>
                </div>
              </form>
            )}

            {quizzes.length === 0 ? (
              <EmptyState icon="📝" title="No quizzes yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr>
                      <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                        Quiz Title
                      </th>
                      <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                        Duration
                      </th>
                      <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                        Status
                      </th>
                      <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                        Availability
                      </th>
                      <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {quizzes.map((q) => (
                      <tr key={q._id} className="hover:bg-bg-page">
                        <td className="px-3 py-2.5 border-b border-[#f1f3f6] font-semibold text-text-main">{q.title}</td>
                        <td className="px-3 py-2.5 border-b border-[#f1f3f6] text-text-muted">{q.durationMinutes} min</td>
                        <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                          <Badge variant={q.isPublished ? "green" : "amber"}>{q.isPublished ? "Published" : "Draft"}</Badge>
                        </td>
                        <td className="px-3 py-2.5 border-b border-[#f1f3f6] text-[11px] text-text-muted">
                          {quizAvailability(q).label || "Always open"}
                          {(q.shuffleQuestions || q.shuffleOptions) && <span className="block">Shuffled</span>}
                        </td>
                        <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                          <div className="flex items-center gap-1">
                            <IconButton onClick={() => handleTogglePublish(q)} title={q.isPublished ? "Unpublish" : "Publish"}>
                              {q.isPublished ? <IconEyeOff size={16} /> : <IconSend size={16} />}
                            </IconButton>
                            <IconButton onClick={() => setSettingsQuiz(q)} title="Availability & shuffle settings">
                              <IconSettings size={16} />
                            </IconButton>
                            <button
                              onClick={() => {
                                setActiveTab("Results");
                                loadResults(q._id);
                              }}
                              className="text-xs text-navy-light hover:underline"
                            >
                              Results
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {showQuestionBank && (
            <QuestionBankPicker
              courseId={selectedCourse._id}
              onAdd={handleAddFromBank}
              onClose={() => setShowQuestionBank(false)}
            />
          )}
          {settingsQuiz && (
            <QuizSettingsModal
              quiz={settingsQuiz}
              onClose={() => setSettingsQuiz(null)}
              onSaved={(updated) => setQuizzes((qs) => qs.map((x) => (x._id === updated._id ? updated : x)))}
            />
          )}
        </div>
      )}

      {activeTab === "Attendance" && (
        <Card>
          <div className="flex items-center justify-between mb-3.5">
            <h3 className="text-[13px] font-semibold text-text-main">
              Sessions
              {attendanceOverall?.averageAttendanceRate != null && (
                <span className="text-xs text-text-muted font-normal ml-2">
                  ({attendanceOverall.averageAttendanceRate}% average)
                </span>
              )}
            </h3>
            <Button size="sm" variant={showSessionForm ? "secondary" : "primary"} onClick={() => setShowSessionForm((s) => !s)}>
              {!showSessionForm && <IconCalendarPlus size={14} />}
              {showSessionForm ? "Cancel" : "New Session"}
            </Button>
          </div>

          {showSessionForm && (
            <form onSubmit={handleCreateSession} className="flex items-center gap-2 mb-4 border border-line rounded-card p-3.5 animate-[fadeIn_0.15s_ease-in]">
              <input
                type="date"
                value={sessionDate}
                onChange={(e) => setSessionDate(e.target.value)}
                className={inputClass}
                required
              />
              <input
                type="text"
                placeholder="Topic (optional)"
                value={sessionTopic}
                onChange={(e) => setSessionTopic(e.target.value)}
                className={`flex-1 ${inputClass}`}
              />
              <Button type="submit" disabled={creatingSession} variant="secondary">
                {creatingSession ? "Creating…" : "Create"}
              </Button>
            </form>
          )}

          {markingSession ? (
            <div className="border border-line rounded-card p-3.5 animate-[fadeIn_0.15s_ease-in]">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-[13px] font-semibold text-text-main">
                  Mark attendance — {new Date(markingSession.date).toLocaleDateString()}
                  {markingSession.topic && ` (${markingSession.topic})`}
                </h4>
                <button onClick={() => setMarkingSession(null)} className="text-xs text-text-muted hover:underline">
                  Close
                </button>
              </div>
              {markingRecords.length > 5 && (
                <SearchInput
                  value={markingSearch}
                  onChange={setMarkingSearch}
                  placeholder="Search student…"
                  className="w-56 mb-2"
                />
              )}
              <div className="space-y-1 mb-3">
                {filteredMarkingRecords.length === 0 && <EmptyState icon="🔍" title="No matches." />}
                {filteredMarkingRecords.map((r) => (
                  <div key={r._id} className="flex items-center justify-between text-[13px] border-b border-[#f1f3f6] py-1.5">
                    <span className="text-text-main">{r.student.name}</span>
                    <select
                      value={r.status}
                      onChange={(e) => updateRecordStatus(r.student._id, e.target.value)}
                      className={`text-xs border rounded-input px-2 py-1 transition-colors duration-150 ${
                        r.status === "present"
                          ? "bg-badge-green-bg text-badge-green-text border-transparent"
                          : r.status === "absent"
                          ? "bg-badge-red-bg text-badge-red-text border-transparent"
                          : "bg-badge-amber-bg text-badge-amber-text border-transparent"
                      }`}
                    >
                      <option value="present">Present</option>
                      <option value="absent">Absent</option>
                      <option value="late">Late</option>
                      <option value="excused">Excused</option>
                    </select>
                  </div>
                ))}
              </div>
              <Button onClick={handleSaveMarks} disabled={savingMarks}>
                {savingMarks ? "Saving…" : "Save Attendance"}
              </Button>
            </div>
          ) : attendanceSessions.length === 0 ? (
            <EmptyState icon="🗓️" title="No sessions recorded yet." />
          ) : (
            <div className="space-y-1">
              {attendanceSessions.map((s) => (
                <div
                  key={s._id}
                  onClick={() => handleOpenSession(s._id)}
                  className="flex items-center justify-between text-[13px] border-b border-[#f1f3f6] py-2.5 cursor-pointer transition-colors duration-150 hover:bg-bg-page -mx-2 px-2 rounded"
                >
                  <div>
                    <div className="text-text-main font-semibold">{new Date(s.date).toLocaleDateString()}</div>
                    {s.topic && <div className="text-xs text-text-muted">{s.topic}</div>}
                  </div>
                  <span className="text-xs text-text-muted">
                    {s.presentCount}/{s.totalStudents} present
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {activeTab === "Results" && (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <label className="text-[13px] font-medium text-text-main whitespace-nowrap">Select Quiz:</label>
            <select
              className={`max-w-[300px] bg-white ${inputClass}`}
              value={resultsQuizId}
              onChange={(e) => loadResults(e.target.value)}
            >
              <option value="">Select a quiz…</option>
              {quizzes.map((q) => (
                <option key={q._id} value={q._id}>
                  {q.title}
                </option>
              ))}
            </select>
          </div>

          <Card>
            {loadingResults ? (
              <LoadingState label="Loading results…" />
            ) : !resultsQuizId ? (
              <EmptyState icon="🗒️" title="Select a quiz above to view results." />
            ) : results.length === 0 ? (
              <EmptyState icon="🗒️" title="No attempts yet." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr>
                      <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                        Student
                      </th>
                      <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                        Score
                      </th>
                      <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                        Percentage
                      </th>
                      <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r) => {
                      const pct = r.maxScore ? Math.round((r.score / r.maxScore) * 100) : null;
                      return (
                        <tr key={r._id} className="hover:bg-bg-page">
                          <td className="px-3 py-2.5 border-b border-[#f1f3f6] font-semibold text-text-main">
                            {r.student?.name}
                          </td>
                          <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                            {!r.submittedAt ? (
                              <span className="text-text-muted">In progress</span>
                            ) : (
                              <strong>
                                {r.score}/{r.maxScore}
                              </strong>
                            )}
                          </td>
                          <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                            {pct !== null && (
                              <div className="flex items-center gap-2 min-w-[120px]">
                                <div className="flex-1 h-1.5 bg-[#e9ecef] rounded-full overflow-hidden min-w-[60px]">
                                  <div
                                    className={`h-full rounded-full ${
                                      pct >= 70 ? "bg-success" : pct >= 50 ? "bg-[#f39c12]" : "bg-badge-red-text"
                                    }`}
                                    style={{ width: `${pct}%` }}
                                  />
                                </div>
                                <span className="text-xs text-text-muted">{pct}%</span>
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                            {!r.submittedAt ? (
                              <span className="text-text-muted text-xs">—</span>
                            ) : r.gradingComplete ? (
                              <Badge variant="green">Graded</Badge>
                            ) : (
                              <Badge variant="amber">Pending Review</Badge>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === "Grades" && (
        <Card>
          {!loadingGrades && offeringGrades.length > 0 && (
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <div className="text-[11px] text-text-muted">{filteredOfferingGrades.length} of {offeringGrades.length} shown</div>
              <SearchInput value={gradesSearch} onChange={setGradesSearch} placeholder="Search student…" className="w-56" />
            </div>
          )}
          {loadingGrades ? (
            <LoadingState label="Loading grades…" />
          ) : offeringGrades.length === 0 ? (
            <EmptyState icon="🎓" title="No enrolled students yet." />
          ) : filteredOfferingGrades.length === 0 ? (
            <EmptyState icon="🔍" title="No matches." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <thead>
                  <tr>
                    <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                      Student
                    </th>
                    <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                      System-Computed
                    </th>
                    <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                      Final Grade
                    </th>
                    <th className="text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted border-b border-line px-3 py-2">
                      Finalize (%)
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOfferingGrades.map((g) => {
                    const inputValue =
                      finalGradeInputs[g.student._id] ?? (g.finalPercentage ?? g.computedPercentage ?? "");
                    return (
                      <tr key={g.student._id} className="hover:bg-bg-page">
                        <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                          <div className="font-semibold text-text-main">{g.student.name}</div>
                          <div className="text-[11px] text-text-muted">{g.student.email}</div>
                        </td>
                        <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                          {g.computedPercentage !== null ? (
                            <Badge variant="blue">
                              {g.computedPercentage}% ({g.computedLetter})
                            </Badge>
                          ) : (
                            <span className="text-text-muted text-xs">No settled grades yet</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                          {g.finalLetter ? (
                            <Badge variant="green">
                              {g.finalLetter} ({g.finalPercentage}%)
                            </Badge>
                          ) : (
                            <Badge variant="gray">Not finalized</Badge>
                          )}
                        </td>
                        <td className="px-3 py-2.5 border-b border-[#f1f3f6]">
                          <div className="flex items-center gap-2">
                            <input
                              type="number"
                              min="0"
                              max="100"
                              className={`w-20 ${inputClass} px-2 py-1`}
                              value={inputValue}
                              onChange={(e) =>
                                setFinalGradeInputs((prev) => ({ ...prev, [g.student._id]: e.target.value }))
                              }
                            />
                            <Button
                              size="sm"
                              onClick={() => handleFinalizeGrade(g.student._id)}
                              disabled={savingFinalGradeId === g.student._id || inputValue === ""}
                            >
                              {savingFinalGradeId === g.student._id
                                ? "Saving…"
                                : g.finalLetter
                                ? "Update"
                                : "Finalize"}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === "Analytics" && <TeacherCourseAnalytics course={selectedCourse} />}
    </div>
  );
}
