import api from "./axios";

// Role-scoped upcoming deadlines + weekly schedule (student or teacher).
// Returns { range, items, schedule, pendingGrading }.
export function getUpcoming(days = 30) {
  return api.get("/calendar/upcoming", { params: { days } }).then((r) => r.data.data);
}
