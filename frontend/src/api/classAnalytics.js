import api from "./axios";

// Teacher-side class analytics for one course offering (owning Teacher/Admin).
export function getClassAnalytics(courseId) {
  return api.get(`/courses/${courseId}/analytics`).then((r) => r.data.data);
}

// Same authenticated blob-download pattern as downloadMaterial / finance.js:
// the JWT lives in a header, so a plain <a href> can't carry it. The server
// names the file via Content-Disposition, but that header isn't readable
// cross-origin unless CORS exposes it, so fall back to a client-built name.
export async function downloadGradebookCsv(courseId, fallbackName = "gradebook.csv") {
  const res = await api.get(`/courses/${courseId}/gradebook.csv`, { responseType: "blob" });
  const disposition = res.headers?.["content-disposition"] || "";
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : fallbackName;

  const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(url);
}
