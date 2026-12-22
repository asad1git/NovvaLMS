import api from "./axios";

/**
 * Generates (never persisted — regenerate any time) an AI study plan with
 * flashcards for one of the student's enrolled course offerings.
 */
export function generateStudyPlan(courseId) {
  return api.post(`/courses/${courseId}/study-plan`).then((r) => r.data.data);
}
