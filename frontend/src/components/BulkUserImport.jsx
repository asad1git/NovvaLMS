import { useRef, useState } from "react";
import { IconDownload, IconFileSpreadsheet, IconUpload } from "@tabler/icons-react";
import { bulkCreateUsersCSV } from "../api/users";
import { Card, Button, Badge } from "./ui";

// Example rows double as documentation of every allowed role. Admin is
// intentionally not importable — the backend rejects it per row.
const TEMPLATE_CSV =
  "name,email,role,program\n" +
  "Ayesha Khan,ayesha.khan@example.edu,student,BSCS\n" +
  "Bilal Ahmed,bilal.ahmed@example.edu,teacher,\n" +
  "Sara Malik,sara.malik@example.edu,parent,\n";

function downloadTemplate() {
  const url = URL.createObjectURL(new Blob([TEMPLATE_CSV], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "novva-users-template.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Admin "Import from CSV" card for Manage Users — POST /api/users/bulk.
 * Shows a per-row summary of what was skipped and why, so one bad row
 * never hides the rest of the import. `onImported` lets the parent page
 * reload its user list after a successful run.
 */
export default function BulkUserImport({ onImported }) {
  const fileRef = useRef(null);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function handleImport(e) {
    e.preventDefault();
    if (!file) return;
    setUploading(true);
    setError("");
    setResult(null);
    try {
      const data = await bulkCreateUsersCSV(file);
      setResult(data);
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      if (data.created > 0) onImported?.();
    } catch (err) {
      setError(err.response?.data?.message || "Import failed");
    } finally {
      setUploading(false);
    }
  }

  return (
    <Card>
      <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
        <h2 className="text-[13px] font-bold text-navy flex items-center gap-1.5">
          <IconFileSpreadsheet size={16} aria-hidden="true" />
          Import from CSV
        </h2>
        <Button variant="ghost" size="sm" onClick={downloadTemplate}>
          <IconDownload size={14} aria-hidden="true" />
          Download template
        </Button>
      </div>

      <form onSubmit={handleImport} className="flex items-end gap-3 flex-wrap">
        <div>
          <label htmlFor="bulk-user-csv" className="block text-[11px] text-text-muted mb-1">
            CSV file (name, email, role, program)
          </label>
          <input
            id="bulk-user-csv"
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="text-xs text-text-main file:mr-3 file:border file:border-line file:rounded-input file:bg-white file:px-3 file:py-1.5 file:text-xs file:text-text-main hover:file:bg-bg-page"
          />
        </div>
        <Button type="submit" disabled={!file || uploading}>
          <IconUpload size={14} aria-hidden="true" />
          {uploading ? "Importing…" : "Import Users"}
        </Button>
      </form>
      <p className="text-[11px] text-text-muted mt-2">
        Roles: student, teacher, parent, advisor, registrar, hod. Program (a program code) applies to students only.
        Admin accounts cannot be imported. Each new user is emailed a temporary password.
      </p>

      {error && (
        <div role="alert" className="mt-3 bg-badge-red-bg text-badge-red-text text-xs rounded-card px-4 py-2">
          {error}
        </div>
      )}

      {result && (
        <div className="mt-3 space-y-2" aria-live="polite">
          <div className="flex items-center gap-2 text-xs">
            <Badge variant="green">{result.created} created</Badge>
            <Badge variant={result.skipped.length ? "red" : "gray"}>{result.skipped.length} skipped</Badge>
          </div>
          {result.skipped.length > 0 && (
            <div className="border border-line rounded-card overflow-x-auto max-h-64 overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-bg-page text-text-muted">
                  <tr>
                    <th className="text-left font-medium px-3 py-1.5">Row</th>
                    <th className="text-left font-medium px-3 py-1.5">Email</th>
                    <th className="text-left font-medium px-3 py-1.5">Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {result.skipped.map((s) => (
                    <tr key={s.row} className="border-t border-line">
                      <td className="px-3 py-1.5 text-text-muted">{s.row}</td>
                      <td className="px-3 py-1.5 text-text-main">{s.email || "—"}</td>
                      <td className="px-3 py-1.5 text-badge-red-text">{s.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
