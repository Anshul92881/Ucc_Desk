import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import DataTable from "datatables.net-react";
import DtCore from "datatables.net-dt";
import "datatables.net-buttons-dt";
import "datatables.net-buttons/js/buttons.html5.mjs";
import JSZip from "jszip";
import "datatables.net-dt/css/dataTables.dataTables.css";
import "datatables.net-buttons-dt/css/buttons.dataTables.css";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";

DataTable.use(DtCore);
DtCore.Buttons.jszip(JSZip);

const API = `${import.meta.env.VITE_API_URL}/ucc`;

// DataTables styling
const tableStyles = `
  .ucc-table .dt-container { font-size: 14px; color: #334155; }
  .ucc-table .dt-layout-row { padding: 0 20px; margin: 14px 0 !important; }
  .ucc-table .dt-layout-row.dt-layout-table { padding: 0; }
  .ucc-table .dt-search input {
    border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 10px;
    background: #fff; color: #0f172a; outline: none;
  }
  .ucc-table .dt-search input:focus { border-color: #2563eb; box-shadow: 0 0 0 3px #dbeafe; }
  .ucc-table .dt-search label { margin-right: 4px; font-weight: 500; }
  .ucc-table .dt-buttons .dt-button {
    background: #059669 !important; border: 1px solid #059669 !important;
    border-radius: 8px !important; color: #fff !important;
    padding: 8px 16px !important; margin: 0; font-weight: 600;
  }
  .ucc-table .dt-buttons .dt-button:hover { background: #047857 !important; }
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

// Status colors
function statusClass(status) {
  const value = status.toLowerCase();

  if (["updated", "resolved"].includes(value))
    return "bg-emerald-50 text-emerald-700 ring-emerald-200";

  if (["pending", "in_progress"].includes(value))
    return "bg-amber-50 text-amber-700 ring-amber-200";

  if (["failed", "error", "rejected"].includes(value))
    return "bg-red-50 text-red-700 ring-red-200";

  if (["pending", "in_progress", "not_resolved"].includes(value))
    return "bg-amber-50 text-amber-700 ring-amber-200";
}

// Format status
function renderStatus(value, type) {
  const status = String(value ?? "").trim();

  if (type !== "display" || !status) return status;

  const label = status
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/^./, (letter) => letter.toUpperCase());

  return `<span class="inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${statusClass(status)}">${DtCore.util.escapeHtml(label)}</span>`;
}

export default function UccRecords({
  resolvedOnly = false,
  unresolvedOnly = false,
}) {
  const { id } = useParams();

  const recordType = unresolvedOnly
    ? "unresolved"
    : resolvedOnly
      ? "resolved"
      : "numbers";

  const reportMode = resolvedOnly || unresolvedOnly;

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Fetch complaints
  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      setRows([]);

      try {
        // Select API based on page
        const endpoint = `${API}/files/${encodeURIComponent(id)}/${recordType}`;

        const response = await fetch(endpoint, {
          headers: {
            Authorization: `Bearer ${sessionStorage.getItem("token")}`,
          },
          signal: controller.signal,
        });

        if (
          !(response.headers.get("content-type") || "").includes(
            "application/json",
          )
        ) {
          throw new Error(
            `API returned an invalid response (HTTP ${response.status}).`,
          );
        }

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load records");
        }

        if (!Array.isArray(data)) {
          throw new Error("Invalid records response");
        }

        if (!controller.signal.aborted) {
          setRows(data);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    load();

    return () => controller.abort();
  }, [id, recordType]);

  // Common columns
  const columns = [
    {
      title: "Complaint Number",
      data: "mobile_number",
      defaultContent: "",
      render: DtCore.render.text(),
    },
    {
      title: "UCC Date",
      data: "ucc_date",
      defaultContent: "",
      render: DtCore.render.text(),
    },
    {
      title: "Complaint ID",
      data: "complaint_id",
      defaultContent: "",
      render: DtCore.render.text(),
    },
  ];

  // Additional columns for resolved complaints
  if (reportMode) {
    columns.push(
      {
        title: "Username",
        data: "username",
        defaultContent: "",
        render: DtCore.render.text(),
      },
      {
        title: "Email ID",
        data: "email_id",
        defaultContent: "",
        render: DtCore.render.text(),
      },
      {
        title: "User ID",
        data: "user_id",
        defaultContent: "",
        render: DtCore.render.text(),
      },
      {
        title: "Server Name",
        data: "server_name",
        defaultContent: "",
        render: DtCore.render.text(),
      },
    );
  }

  // Status column
  columns.push({
    title: "Status",
    data: "status",
    defaultContent: "",
    render: renderStatus,
  });

  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-800 sm:p-6 lg:p-8">
      <style>{tableStyles}</style>

      <div className="mx-auto max-w-7xl">
        <Link
          to="/ucc-upload"
          className="mb-4 inline-flex items-center gap-2 rounded text-sm font-medium text-slate-500 hover:text-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600"
        >
          <ArrowLeft size={16} />
          Back to UCC Upload
        </Link>

        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          {unresolvedOnly
            ? "Unresolved Complaints"
            : resolvedOnly
              ? "Resolved Complaints"
              : "All Complaints"}
        </h1>

        <p className="mt-1 text-sm text-slate-500">UCC file #{id}</p>

        <section className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <h2 className="text-lg font-semibold">Complaint records</h2>

            {!loading && !error && (
              <span className="text-sm text-slate-500">
                {rows.length} {rows.length === 1 ? "record" : "records"}
              </span>
            )}
          </div>

          <div className="ucc-table overflow-x-auto">
            {loading ? (
              <p className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
                <Loader2 size={18} className="animate-spin" />
                Loading complaints...
              </p>
            ) : error ? (
              <p
                role="alert"
                className="m-5 flex items-center gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                <AlertCircle size={18} className="shrink-0" />
                {error}
              </p>
            ) : (
              <DataTable
                key={`${id}-${recordType}`}
                data={rows}
                columns={columns}
                className="w-full"
                options={{
                  pageLength: 10,
                  lengthMenu: [10, 25, 50],
                  order: [],
                  autoWidth: false,
                  layout: {
                    topStart: {
                      buttons: [
                        {
                          extend: "excelHtml5",
                          text: "Export Excel",
                          filename: `UCC_${recordType}_${id}`,
                        },
                      ],
                    },
                  },
                  language: {
                    emptyTable: unresolvedOnly
                      ? "No unresolved complaints found"
                      : resolvedOnly
                        ? "No resolved complaints found"
                        : "No complaints found",
                    search: "Search:",
                    searchPlaceholder: "Search complaints",
                  },
                }}
              />
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
