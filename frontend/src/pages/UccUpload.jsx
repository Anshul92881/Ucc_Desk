import { useEffect, useRef, useState } from "react";
import DataTable, { Column } from "datatables.net-react";
import DtCore from "datatables.net-dt";
import "datatables.net-buttons-dt";
import "datatables.net-buttons/js/buttons.html5.mjs";
import JSZip from "jszip";

import "datatables.net-dt/css/dataTables.dataTables.css";
import "datatables.net-buttons-dt/css/buttons.dataTables.css";

import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from "lucide-react";

import { Link, useNavigate } from "react-router-dom";

DataTable.use(DtCore);
DtCore.Buttons.jszip(JSZip);

const API = `${import.meta.env.VITE_API_URL}/ucc`;

// DataTables ki default styling ko override karne ke liye
const tableStyles = `
  .ucc-table .dt-container { font-size: 14px; color: #334155; }
  .ucc-table .dt-layout-row { padding: 0 20px; margin: 14px 0 !important; }
  .ucc-table .dt-layout-row.dt-layout-table { padding: 0; }
  .ucc-table .dt-search input,
  .ucc-table .dt-length select {
    border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 10px;
    background: #fff; color: #0f172a; outline: none;
  }
  .ucc-table .dt-search input:focus,
  .ucc-table .dt-length select:focus { border-color: #2563eb; box-shadow: 0 0 0 3px #dbeafe; }
  .ucc-table .dt-length label { margin-left: 6px; }
  .ucc-table .dt-search label { margin-right: 4px; font-weight: 500; }
  .ucc-table table.dataTable { width: 100% !important; border-collapse: collapse; }
  .ucc-table table.dataTable thead th {
    background: #f8fafc; border-top: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0;
    padding: 12px 20px; font-size: 13px; font-weight: 600; color: #475569;
    text-align: left; white-space: nowrap;
  }
  .ucc-table table.dataTable tbody td {
    padding: 12px 20px; border-bottom: 1px solid #f1f5f9;
    text-align: left; vertical-align: middle; box-shadow: none !important;
  }
  .ucc-table table.dataTable tbody tr:hover td { background: #f8fafc; }
  .ucc-table table.dataTable tbody td.dt-empty { text-align: center; padding: 48px 20px; color: #64748b; }
  .ucc-table .dt-info { color: #64748b; font-size: 13px; }
  .ucc-table .dt-paging .dt-paging-button { border-radius: 8px !important; }
  .ucc-table .dt-paging .dt-paging-button.current,
  .ucc-table .dt-paging .dt-paging-button.current:hover {
    background: #2563eb !important; border-color: #2563eb !important; color: #fff !important;
  }
`;

function authHeaders() {
  return {
    Authorization: `Bearer ${sessionStorage.getItem("token")}`,
  };
}

async function getResponse(response) {
  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    throw new Error(
      `API error (HTTP ${response.status}). Check backend URL and route.`,
    );
  }

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }

  return data;
}

function formatDate(value) {
  if (!value) return "";

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
}

function statusClass(status) {
  const value = status.toLowerCase();

  if (["completed", "success", "uploaded", "resolved"].includes(value))
    return "bg-emerald-50 text-emerald-700 ring-emerald-200";
  if (["pending", "processing", "in progress"].includes(value))
    return "bg-amber-50 text-amber-700 ring-amber-200";
  if (["failed", "error", "rejected"].includes(value))
    return "bg-red-50 text-red-700 ring-red-200";

  return "bg-slate-100 text-slate-700 ring-slate-200";
}

function UccUpload() {
  const navigate = useNavigate();
  const fileInput = useRef(null);
  const [name, setName] = useState("");
  const [file, setFile] = useState(null);
  const [dragging, setDragging] = useState(false);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [gridLoading, setGridLoading] = useState(false);
  const [notice, setNotice] = useState(null);

  async function loadFiles() {
    setGridLoading(true);

    try {
      const response = await fetch(`${API}/files`, {
        headers: authHeaders(),
      });

      const data = await getResponse(response);
      setRows(data);
    } catch (error) {
      setNotice({
        error: true,
        text: error.message,
      });
    } finally {
      setGridLoading(false);
    }
  }

  useEffect(() => {
    loadFiles();
  }, []);

  function clearFile() {
    setFile(null);
    if (fileInput.current) fileInput.current.value = "";
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragging(false);

    const dropped = event.dataTransfer.files[0];
    if (dropped && !loading) setFile(dropped);
  }

  async function handleUpload(event) {
    event.preventDefault();

    if (!name.trim() || !file || loading) return;

    const extension = file.name.split(".").pop().toLowerCase();

    if (!["xls", "xlsx"].includes(extension)) {
      setNotice({
        error: true,
        text: "Only XLS and XLSX files are allowed.",
      });
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      setNotice({
        error: true,
        text: "File size must be 10 MB or less.",
      });
      return;
    }

    setLoading(true);
    setNotice(null);

    try {
      const body = new FormData();

      body.append("ucc_name", name.trim());
      body.append("file", file);

      const response = await fetch(`${API}/upload`, {
        method: "POST",
        headers: authHeaders(),
        body,
      });

      const data = await getResponse(response);

      setNotice({
        error: false,
        text: data.message || "File uploaded successfully.",
      });

      setName("");
      clearFile();

      await loadFiles();
    } catch (error) {
      setNotice({
        error: true,
        text: error.message,
      });
    } finally {
      setLoading(false);
    }
  }

  async function downloadFile(row) {
    try {
      const response = await fetch(`${API}/files/${row.id}/download`, {
        headers: authHeaders(),
      });

      if (!response.ok) {
        throw new Error("Download failed");
      }

      const blob = await response.blob();
      const url = URL.createObjectURL(blob);

      const link = document.createElement("a");

      link.href = url;
      link.download = row.file_name;

      document.body.appendChild(link);
      link.click();
      link.remove();

      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setNotice({
        error: true,
        text: error.message,
      });
    }
  }

  const findRow = (id) => rows.find((item) => String(item.id) === String(id));

  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-800 sm:p-6 lg:p-8">
      <style>{tableStyles}</style>

      <div className="mx-auto max-w-7xl">
        <h1 className="text-3xl font-medium tracking-tight text-slate-950">
          UCC Upload
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Upload complaint files and review their records.
        </p>

        {/* Success and error messages */}
        {notice && (
          <div
            role="alert"
            className={`mt-5 flex items-center gap-3 rounded-xl border px-4 py-3 text-sm ${
              notice.error
                ? "border-red-200 bg-red-50 text-red-700"
                : "border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
          >
            {notice.error ? (
              <AlertCircle size={18} className="shrink-0" />
            ) : (
              <CheckCircle2 size={18} className="shrink-0" />
            )}
            <span className="flex-1">{notice.text}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="rounded p-1 hover:bg-black/5"
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* Upload form */}
        <form
          onSubmit={handleUpload}
          className="my-6 grid items-end gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:grid-cols-[1.4fr_1fr_auto]"
        >
          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                setDragging(false);
            }}
            onDrop={handleDrop}
            className={`relative flex h-11 min-w-0 items-center justify-center rounded-lg border-2 border-dashed px-3 text-center transition-colors focus-within:border-blue-500 ${
              dragging
                ? "border-blue-500 bg-blue-50"
                : "border-slate-300 bg-slate-50"
            }`}
          >
            <input
              ref={fileInput}
              id="ucc-file"
              type="file"
              accept=".xls,.xlsx"
              disabled={loading}
              onChange={(event) => setFile(event.target.files[0] || null)}
              className="sr-only"
            />

            {file ? (
              <div className="flex w-full min-w-0 items-center gap-2 text-left">
                <FileSpreadsheet
                  className="shrink-0 text-emerald-600"
                  size={20}
                />
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <p className="truncate text-sm font-medium">{file.name}</p>
                  <p className="shrink-0 text-xs text-slate-500">
                    {file.size < 1024 * 1024
                      ? `${Math.ceil(file.size / 1024)} KB`
                      : `${(file.size / (1024 * 1024)).toFixed(1)} MB`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={clearFile}
                  disabled={loading}
                  aria-label="Remove selected file"
                  className="rounded-md p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                >
                  <X size={16} />
                </button>
              </div>
            ) : (
              <label
                htmlFor="ucc-file"
                className="absolute inset-0 flex cursor-pointer items-center justify-center gap-2 overflow-hidden whitespace-nowrap px-3"
              >
                <Upload className="shrink-0 text-blue-600" size={18} />
                <span className="text-sm font-medium">
                  Drag Excel file or{" "}
                  <span className="text-blue-700 underline">browse</span>
                </span>
                <span className="truncate text-xs text-slate-500">
                  .xls or .xlsx, up to 10 MB
                </span>
              </label>
            )}
          </div>

          <label className="text-sm font-medium">
            UCC Name
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={200}
              placeholder="Enter unique UCC name"
              required
              className="mt-2 block h-11 w-full rounded-lg border border-slate-300 px-3 font-normal outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
            />
          </label>

          <button
            type="submit"
            disabled={loading || !file || !name.trim()}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 text-sm font-semibold text-white hover:bg-blue-700 focus-visible:ring-4 focus-visible:ring-blue-200 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500"
          >
            {loading ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <Upload size={18} />
            )}
            {loading ? "Uploading..." : "Upload file"}
          </button>
        </form>

        {/* Uploaded files DataTable */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">Uploaded files</h2>
            {!gridLoading && (
              <span className="text-sm text-slate-500">
                {rows.length} {rows.length === 1 ? "file" : "files"}
              </span>
            )}
          </div>

          <div className="ucc-table overflow-x-auto">
            {gridLoading ? (
              <p className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                <Loader2 size={18} className="animate-spin" />
                Loading files...
              </p>
            ) : (
              <DataTable
                data={rows}
                className="w-full"
                options={{
                  pageLength: 10,
                  lengthMenu: [10, 25, 50],
                  order: [],
                  autoWidth: false,
                  language: {
                    emptyTable: "No files yet. Upload an Excel file above.",
                    search: "Search file:",
                    searchPlaceholder: "Enter name",
                  },
                }}
              >
                <Column
                  title="UCC Name"
                  data="ucc_name"
                  render={DtCore.render.text()}
                />

                <Column
                  title="File Name"
                  data="id"
                  options={{ orderable: false, searchable: false }}
                >
                  {(id) => {
                    const row = findRow(id);
                    if (!row) return null;
                    return (
                      <div className="flex items-center gap-2">
                        <FileSpreadsheet
                          size={16}
                          className="shrink-0 text-emerald-600"
                        />
                        <span>{row.file_name}</span>
                        <button
                          type="button"
                          title="Download file"
                          aria-label={`Download ${row.file_name}`}
                          onClick={() => downloadFile(row)}
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-blue-50 hover:text-blue-700"
                        >
                          <Download size={16} />
                        </button>
                      </div>
                    );
                  }}
                </Column>

                <Column
                  title="Uploaded At"
                  data="uploaded_at"
                  defaultContent=""
                  render={(value, type) =>
                    type === "display" ? formatDate(value) : value || ""
                  }
                />

                <Column title="Status" data="status" defaultContent="">
                  {(value) => {
                    const status = String(value ?? "").trim();
                    if (!status) return null;
                    return (
                      <span
                        className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium capitalize ring-1 ring-inset ${statusClass(status)}`}
                      >
                        {status.toLowerCase()}
                      </span>
                    );
                  }}
                </Column>

                <Column
                  title="Numbers"
                  data="id"
                  options={{ orderable: false, searchable: false }}
                >
                  {(id) => {
                    const row = findRow(id);
                    return row ? (
                      <button
                        type="button"
                        onClick={() => navigate(`/ucc/numbers/${id}`)}
                        aria-label={`View ${row.uploaded_count} numbers`}
                        className="min-w-[3rem] rounded-lg bg-blue-50 px-3 py-1.5 font-semibold tabular-nums text-blue-700 hover:bg-blue-100"
                      >
                        {row.uploaded_count}
                      </button>
                    ) : null;
                  }}
                </Column>

                <Column
                  title="Resolved"
                  data="id"
                  options={{ orderable: false, searchable: false }}
                >
                  {(id) => (
                    <button
                      type="button"
                      onClick={() => navigate(`/ucc/resolved/${id}`)}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700"
                    >
                      <Eye size={16} /> View
                    </button>
                  )}
                </Column>

                <Column
                  title="Unresolved"
                  data="id"
                  options={{ orderable: false, searchable: false }}
                >
                  {(id) => (
                    <button
                      type="button"
                      onClick={() => navigate(`/ucc/unresolved/${id}`)}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:border-amber-300 hover:bg-amber-50 hover:text-amber-700"
                    >
                      <Eye size={16} /> View
                    </button>
                  )}
                </Column>
              </DataTable>
            )}
          </div>
        </section>
      </div>
    </main>
  );
}

export default UccUpload;
