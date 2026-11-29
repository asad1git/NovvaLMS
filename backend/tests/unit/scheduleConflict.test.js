const { findScheduleConflict, describeSlot } = require("../../utils/scheduleConflict");

const slot = (dayOfWeek, startTime, endTime) => ({ dayOfWeek, startTime, endTime });

describe("scheduleConflict.findScheduleConflict (timetable clash detection)", () => {
  test("overlapping slots on the same day conflict", () => {
    const res = findScheduleConflict([slot(1, "09:00", "10:30")], [slot(1, "10:00", "11:00")]);
    expect(res).not.toBeNull();
  });

  test("back-to-back slots do NOT conflict (end == start boundary)", () => {
    expect(findScheduleConflict([slot(1, "10:00", "10:30")], [slot(1, "10:30", "11:30")])).toBeNull();
  });

  test("same time on different days does not conflict", () => {
    expect(findScheduleConflict([slot(1, "09:00", "10:00")], [slot(2, "09:00", "10:00")])).toBeNull();
  });

  test("a slot fully contained inside another conflicts", () => {
    expect(findScheduleConflict([slot(3, "08:00", "12:00")], [slot(3, "09:00", "09:30")])).not.toBeNull();
  });

  test("an empty or missing schedule never conflicts", () => {
    expect(findScheduleConflict([], [slot(1, "09:00", "10:00")])).toBeNull();
    expect(findScheduleConflict(undefined, [slot(1, "09:00", "10:00")])).toBeNull();
  });

  test("finds a conflict among several weekly slots", () => {
    const a = [slot(1, "09:00", "10:00"), slot(3, "14:00", "15:30")];
    const b = [slot(2, "09:00", "10:00"), slot(3, "15:00", "16:00")];
    expect(findScheduleConflict(a, b)).toEqual({ a: a[1], b: b[1] });
  });

  test("describeSlot renders a human-readable label", () => {
    expect(describeSlot(slot(1, "09:00", "10:30"))).toBe("Monday 09:00–10:30");
  });
});
