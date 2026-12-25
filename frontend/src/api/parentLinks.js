import api from "./axios";

export function listParentLinks() {
  return api.get("/parent-links").then((r) => r.data.data);
}

export function linkParent(parentId, studentId, relation) {
  return api.post("/parent-links", { parentId, studentId, relation }).then((r) => r.data.data);
}

export function unlinkParent(id) {
  return api.delete(`/parent-links/${id}`).then((r) => r.data.data);
}

export function getMyChildren() {
  return api.get("/parent-links/my-children").then((r) => r.data.data);
}

export function getChildAnalytics(studentId) {
  return api.get(`/parent-links/${studentId}/analytics`).then((r) => r.data.data);
}

export function getChildAttendance(studentId) {
  return api.get(`/parent-links/${studentId}/attendance`).then((r) => r.data.data);
}

export function getChildAssignments(studentId) {
  return api.get(`/parent-links/${studentId}/assignments`).then((r) => r.data.data);
}

export function getChildFees(studentId) {
  return api.get(`/parent-links/${studentId}/fees`).then((r) => r.data.data);
}

export function getChildUpcoming(studentId, days = 30) {
  return api.get(`/parent-links/${studentId}/upcoming`, { params: { days } }).then((r) => r.data.data);
}
