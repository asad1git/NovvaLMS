const jwt = require("jsonwebtoken");
const generateToken = require("../../utils/generateToken");
const { formatAnalyticsSummary } = require("../../utils/formatAnalyticsSummary");

describe("PII protection", () => {
  test("JWT payload carries only id + role, never name/email", () => {
    const token = generateToken({ _id: "64b000000000000000000001", role: "student", name: "Ali", email: "ali@x.com" });
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    expect(Object.keys(payload).sort()).toEqual(["exp", "iat", "id", "role"]);
  });

  test("analytics summary sent to the AI contains no name or email", () => {
    const text = formatAnalyticsSummary({
      overall: { totalAttempts: 2, averagePercentage: 70 },
      topics: [{ topic: "Recursion", pointsEarned: 3, pointsPossible: 5, percentage: 60 }],
      attempts: [{ quizTitle: "Quiz 1", courseTitle: "CS201", score: 7, maxScore: 10, percentage: 70 }],
      student: { name: "Ali Raza", email: "ali@ucp.edu.pk" },
    });
    expect(text).toContain("Recursion: 3/5 points (60%)");
    expect(text).not.toMatch(/Ali|@/);
  });

  test("analytics summary handles a student with no history honestly", () => {
    const text = formatAnalyticsSummary({
      overall: { totalAttempts: 0, averagePercentage: null },
      topics: [],
      attempts: [],
    });
    expect(text).toContain("not yet available");
    expect(text).toContain("(no quizzes submitted yet)");
  });
});
