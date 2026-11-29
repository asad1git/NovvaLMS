const { percentageToGrade, SCALE } = require("../../utils/gradeScale");

describe("gradeScale.percentageToGrade (GPA module)", () => {
  test.each([
    [100, "A", 4.0],
    [93, "A", 4.0],
    [92.9, "A-", 3.7],
    [90, "A-", 3.7],
    [85, "B", 3.0],
    [80, "B-", 2.7],
    [73, "C", 2.0],
    [60, "D", 1.0],
    [59.99, "F", 0.0],
    [0, "F", 0.0],
  ])("%p%% maps to %s (%p grade points)", (pct, letter, points) => {
    expect(percentageToGrade(pct)).toEqual({ letter, points });
  });

  test("null/undefined means 'not graded yet', never an F", () => {
    expect(percentageToGrade(null)).toBeNull();
    expect(percentageToGrade(undefined)).toBeNull();
  });

  test("scale is ordered strictly descending so the first match wins", () => {
    for (let i = 1; i < SCALE.length; i++) {
      expect(SCALE[i].min).toBeLessThan(SCALE[i - 1].min);
    }
  });
});
