const request = require("supertest");
const app = require("../../server");
const Assignment = require("../../models/Assignment");
const AssignmentSubmission = require("../../models/AssignmentSubmission");
const Notification = require("../../models/Notification");
const Quiz = require("../../models/Quiz");
const { connectTestDB, disconnectTestDB, makeUser, makeOpenTerm, makeCourse, makeOffering, enroll } = require("../helpers");

beforeAll(connectTestDB);
afterAll(disconnectTestDB);

const DAY = 864e5;

/** Teachers can change or extend an assignment deadline; quiz close-time changes notify students. */
describe("Editing deadlines", () => {
  let teacher, otherTeacher, student, lateStudent, offering, assignment, lateSub, onTimeSub;

  beforeAll(async () => {
    teacher = await makeUser("teacher");
    otherTeacher = await makeUser("teacher");
    student = await makeUser("student");
    lateStudent = await makeUser("student");
    const term = await makeOpenTerm("Deadline Term");
    const course = await makeCourse({ title: "Deadline Course", code: `DL${Date.now() % 100000}` });
    offering = await makeOffering({ course, term, teacher: teacher.user });
    await enroll(student.user, offering);
    await enroll(lateStudent.user, offering);

    const oldDue = new Date(Date.now() - 2 * DAY);
    assignment = await Assignment.create({
      courseOffering: offering._id, createdBy: teacher.user._id, title: "Essay 1", dueDate: oldDue, maxScore: 10,
      fileName: "q.pdf", fileUrl: "q.pdf", fileType: "pdf", fileSize: 10,
    });
    // submitted one day after the old deadline -> late under the old deadline
    lateSub = await AssignmentSubmission.create({
      assignment: assignment._id, student: lateStudent.user._id, fileName: "a.pdf", fileUrl: "a.pdf", fileType: "pdf",
      fileSize: 10, submittedAt: new Date(oldDue.getTime() + DAY), isLate: true,
    });
    onTimeSub = await AssignmentSubmission.create({
      assignment: assignment._id, student: student.user._id, fileName: "b.pdf", fileUrl: "b.pdf", fileType: "pdf",
      fileSize: 10, submittedAt: new Date(oldDue.getTime() - DAY), isLate: false,
    });
  });

  test("another teacher and a student cannot change the deadline", async () => {
    const newDue = new Date(Date.now() + 5 * DAY).toISOString();
    const other = await request(app).put(`/api/assignments/${assignment._id}`).set(otherTeacher.auth).send({ dueDate: newDue });
    expect(other.status).toBe(403);
    const stu = await request(app).put(`/api/assignments/${assignment._id}`).set(student.auth).send({ dueDate: newDue });
    expect(stu.status).toBe(403);
    const unchanged = await Assignment.findById(assignment._id);
    expect(unchanged.dueDate.getTime()).toBe(assignment.dueDate.getTime());
  });

  test("an invalid date is rejected", async () => {
    const res = await request(app).put(`/api/assignments/${assignment._id}`).set(teacher.auth).send({ dueDate: "not-a-date" });
    expect(res.status).toBe(400);
  });

  test("extending the deadline clears the late flag and notifies every enrolled student", async () => {
    const before = await Notification.countDocuments({ type: "deadline_changed" });
    const newDue = new Date(Date.now() + 5 * DAY);
    const res = await request(app).put(`/api/assignments/${assignment._id}`).set(teacher.auth).send({ dueDate: newDue.toISOString() });
    expect(res.status).toBe(200);
    expect(res.body.data.deadlineChanged).toBe(true);
    expect(res.body.data.lateRecomputed).toBe(1);
    expect(new Date(res.body.data.assignment.dueDate).getTime()).toBe(newDue.getTime());

    expect((await AssignmentSubmission.findById(lateSub._id)).isLate).toBe(false);
    expect((await AssignmentSubmission.findById(onTimeSub._id)).isLate).toBe(false);
    expect(await Notification.countDocuments({ type: "deadline_changed" })).toBe(before + 2);
  });

  test("moving the deadline earlier marks later submissions late again", async () => {
    const earlier = new Date(lateSub.submittedAt.getTime() - 60 * 1000);
    const res = await request(app).put(`/api/assignments/${assignment._id}`).set(teacher.auth).send({ dueDate: earlier.toISOString() });
    expect(res.status).toBe(200);
    expect((await AssignmentSubmission.findById(lateSub._id)).isLate).toBe(true);
    expect((await AssignmentSubmission.findById(onTimeSub._id)).isLate).toBe(false);
  });

  test("saving the same deadline sends no notification", async () => {
    const current = await Assignment.findById(assignment._id);
    const before = await Notification.countDocuments({ type: "deadline_changed" });
    const res = await request(app).put(`/api/assignments/${assignment._id}`).set(teacher.auth).send({ dueDate: current.dueDate.toISOString() });
    expect(res.status).toBe(200);
    expect(res.body.data.deadlineChanged).toBe(false);
    expect(await Notification.countDocuments({ type: "deadline_changed" })).toBe(before);
  });

  test("changing a published quiz's close time notifies students; a draft quiz does not", async () => {
    const published = await Quiz.create({ courseOffering: offering._id, title: "Q pub", createdBy: teacher.user._id, durationMinutes: 10, isPublished: true });
    const draft = await Quiz.create({ courseOffering: offering._id, title: "Q draft", createdBy: teacher.user._id, durationMinutes: 10, isPublished: false });
    const until = new Date(Date.now() + 3 * DAY).toISOString();

    let before = await Notification.countDocuments({ type: "deadline_changed" });
    let res = await request(app).put(`/api/quizzes/${draft._id}/settings`).set(teacher.auth).send({ availableUntil: until });
    expect(res.status).toBe(200);
    expect(await Notification.countDocuments({ type: "deadline_changed" })).toBe(before);

    res = await request(app).put(`/api/quizzes/${published._id}/settings`).set(teacher.auth).send({ availableUntil: until });
    expect(res.status).toBe(200);
    expect(await Notification.countDocuments({ type: "deadline_changed" })).toBe(before + 2);
  });
});
