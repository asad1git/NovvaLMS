import api from "./axios";

export function listAnnouncements(courseId) {
  return api.get(`/courses/${courseId}/announcements`).then((r) => r.data.data);
}

export function createAnnouncement(courseId, payload) {
  return api.post(`/courses/${courseId}/announcements`, payload).then((r) => r.data.data);
}

export function deleteAnnouncement(announcementId) {
  return api.delete(`/announcements/${announcementId}`).then((r) => r.data.data);
}
