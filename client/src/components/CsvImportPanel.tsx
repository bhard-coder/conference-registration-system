import { useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { importSessionCsv } from '../api/registrations';
import type { CsvImportResult } from '../types/domain';

export function CsvImportPanel({
  sessionId,
  onImported,
}: {
  sessionId: string;
  onImported?: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CsvImportResult | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const report = await importSessionCsv(sessionId, file);
      setResult(report);
      if (onImported) onImported();
      window.dispatchEvent(new Event('alerts-updated'));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to import CSV');
    } finally {
      setUploading(false);
    }
  }

  return (
    <section className="card">
      <h2>Bulk Import Attendees (CSV)</h2>
      <p className="muted">
        Upload a CSV with <code>name</code> and <code>email</code> columns. Valid rows
        are reserved even if other rows are duplicates or invalid.
      </p>

      <form className="header-actions" onSubmit={handleSubmit}>
        <input
          type="file"
          accept=".csv,text/csv"
          aria-label="Select CSV file"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
        <button
          type="submit"
          className="btn btn-primary"
          disabled={!file || uploading}
        >
          {uploading ? 'Importing...' : 'Upload & Import CSV'}
        </button>
      </form>

      {error && (
        <div className="inline-error" role="alert" style={{ marginTop: '0.75rem' }}>
          {error}
        </div>
      )}

      {result && (
        <div className="subpanel">
          <h3>Import Report</h3>
          <div className="kpi-row">
            <span>Total rows: {result.summary.totalRows}</span>
            <span>Created: {result.summary.createdCount}</span>
            <span>Duplicates: {result.summary.duplicateCount}</span>
            <span>Rejected: {result.summary.rejectedCount}</span>
          </div>
          {result.rows.length > 0 && (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Row</th>
                    <th>Name</th>
                    <th>Email</th>
                    <th>Outcome</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row) => (
                    <tr key={`${row.rowNumber}-${row.email}`}>
                      <td>{row.rowNumber}</td>
                      <td>{row.name || '—'}</td>
                      <td>{row.email || '—'}</td>
                      <td>
                        <span className={`outcome-tag outcome-${row.outcome}`}>
                          {row.outcome}
                        </span>
                      </td>
                      <td>{row.reason ?? 'Reserved'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
