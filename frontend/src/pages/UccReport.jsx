import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import DataTable from "datatables.net-react";
import DtCore from "datatables.net-dt";
import "datatables.net-dt/css/dataTables.dataTables.css";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FileBarChart,
  Loader2,
} from "lucide-react";

DataTable.use(DtCore);

const API = `${import.meta.env.VITE_API_URL}/ucc/report`;

const months = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const currentYear = new Date().getFullYear();
const years = Array.from(
  { length: currentYear - 2020 + 1 },
  (_, index) => currentYear - index,
);

const tableStyles = `
  .ucc-report-table .dt-container { color: #334155; font-size: 14px; }
  .ucc-report-table .dt-layout-row { margin: 14px 0 !important; padding: 0 20px; }
  .ucc-report-table .dt-layout-table { padding: 0; }
  .ucc-report-table .dt-search input,
  .ucc-report-table .dt-length select {
    border: 1px solid #cbd5e1; border-radius: 8px;
    padding: 6px 10px; background: #fff; color: #0f172a;
  }
  .ucc-report-table table.dataTable { width: 100% !important; }
  .ucc-report-table table.dataTable thead th {
    background: #f8fafc; color: #475569; font-size: 13px;
    font-weight: 600; white-space: nowrap; padding: 12px 16px;
    border-bottom: 1px solid #e2e8f0;
  }
  .ucc-report-table table.dataTable tbody td {
    padding: 12px 16px; border-bottom: 1px solid #f1f5f9;
    white-space: nowrap; box-shadow: none !important;
  }
  .ucc-report-table table.dataTable tbody tr:hover td { background: #f8fafc; }
  .ucc-report-table table.dataTable tbody td.dt-empty {
    color: #64748b; padding: 48px 16px;
  }
  .ucc-report-table .dt-info { color: #64748b; font-size: 13px; }
  .ucc-report-table .dt-paging .dt-paging-button { border-radius: 8px; }
  .ucc-report-table .dt-paging .dt-paging-button.current {
    background: #2563eb !important; color: white !important;
    border-color: #2563eb !important;
  }
`;

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

// Send authenticated API requests
async function request(path, options = {}) {
  const response = await fetch(API + path, {
    ...options,
    headers: {
      Authorization: `Bearer ${sessionStorage.getItem("token")}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
  });

  if (
    !(response.headers.get("content-type") || "").includes("application/json")
  ) {
    throw new Error(`Invalid API response (HTTP ${response.status})`);
  }

  const data = await response.json();
  if (!response.ok) throw new Error(data.message || "Request failed");
  return data;
}

function UccReportContent() {
  const [params] = useSearchParams();
  const [month, setMonth] = useState(() => {
    const savedMonth = params.get("month");
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(savedMonth || "") &&
      years.includes(Number(savedMonth.slice(0, 4)))
      ? savedMonth
      : currentMonth();
  });
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      setRows([]);
      try {
        const data = await request(
          `/report?month=${encodeURIComponent(month)}`,
          { signal: controller.signal },
        );
        if (!Array.isArray(data)) throw new Error("Invalid report response");
        if (!controller.signal.aborted) setRows(data);
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    load();
    return () => controller.abort();
  }, [month]);

  function openRow(row, view) {
    const query = new URLSearchParams({
      month,
      user_id: String(row.user_id),
      server_name: String(row.server_name),
      view,
    });
    navigate(`/ucc/report/complaints?${query}`);
  }

  const columns = [
    {
      title: "Username",
      data: "username",
      defaultContent: "—",
      render: DtCore.render.text(),
    },
    {
      title: "Email ID",
      data: "email_id",
      defaultContent: "—",
      render: DtCore.render.text(),
    },
    {
      title: "User ID",
      data: "user_id",
      defaultContent: "—",
      render: DtCore.render.text(),
    },
    {
      title: "Server Name",
      data: "server_name",
      defaultContent: "—",
      render: DtCore.render.text(),
    },
    {
      title: "Complaints",
      data: "complaint_count",
      name: "complaints",
      className: "dt-center",
      type: "num",
      defaultContent: 0,
    },
    {
      title: "Resolved",
      data: "resolved_count",
      name: "resolved",
      className: "dt-center",
      type: "num",
      defaultContent: 0,
    },
  ];

  const slots = {
    complaints: (count, type, row) =>
      type === "display" ? (
        <button
          type="button"
          onClick={() => openRow(row, "pending")}
          className="inline-flex min-w-16 items-center justify-center gap-1.5 rounded-lg bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-700 hover:bg-blue-100"
          aria-label={`View unresolved complaints for ${row.username || row.user_id}`}
        >
          {Number(count || 0).toLocaleString()}
          <ArrowUpRight size={14} />
        </button>
      ) : (
        Number(count || 0)
      ),
    resolved: (count, type, row) =>
      type === "display" ? (
        <button
          type="button"
          onClick={() => openRow(row, "resolved")}
          className="inline-flex min-w-16 items-center justify-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-100"
          aria-label={`View resolved complaints for ${row.username || row.user_id}`}
        >
          {Number(count || 0).toLocaleString()}
          <ArrowUpRight size={14} />
        </button>
      ) : (
        Number(count || 0)
      ),
  };

  return (
    <main className="mx-auto min-w-0 max-w-[1600px] p-4 text-slate-800 sm:p-6 lg:p-8">
      <style>{tableStyles}</style>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div>
            <h1 className="text-3xl font-medium tracking-tight text-slate-950">
              UCC Report
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              User-wise complaint summary
            </p>
          </div>
        </div>

        {/* Month and year filters */}
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
          <CalendarDays size={19} className="text-slate-500" />
          <select
            aria-label="Select month"
            value={month.slice(5, 7)}
            onChange={(e) => setMonth(`${month.slice(0, 4)}-${e.target.value}`)}
            className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500"
          >
            {months.map((name, index) => (
              <option key={name} value={String(index + 1).padStart(2, "0")}>
                {name}
              </option>
            ))}
          </select>
          <select
            aria-label="Select year"
            value={month.slice(0, 4)}
            onChange={(e) => setMonth(`${e.target.value}-${month.slice(5, 7)}`)}
            className="cursor-pointer rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-500"
          >
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Complaint summary</h2>
          {!loading && !error && (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">
              {rows.length} users
            </span>
          )}
        </div>

        {loading ? (
          <p className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 size={18} className="animate-spin" /> Loading report...
          </p>
        ) : error ? (
          <p
            role="alert"
            className="m-5 rounded-lg bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        ) : (
          <div className="ucc-report-table overflow-x-auto">
            <DataTable
              key={month}
              data={rows}
              columns={columns}
              slots={slots}
              className="w-full"
              options={{
                pageLength: 10,
                lengthMenu: [10, 25, 50],
                order: [],
                autoWidth: false,
                language: {
                  emptyTable: "No reports found for the selected month",
                  search: "Search:",
                  searchPlaceholder: "Search users",
                },
              }}
            />
          </div>
        )}
      </section>
    </main>
  );
}

function UccReportComplaintsContent() {
  const [params] = useSearchParams();
  const month = params.get("month") || "";
  const userId = params.get("user_id") || "";
  const serverName = params.get("server_name") || "";
  const view = params.get("view") === "resolved" ? "resolved" : "pending";
  const isPending = view === "pending";

  const [rows, setRows] = useState([]);
  const [selected, setSelected] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError("");
      setSelected([]);
      setRows([]);

      if (!month || !userId || !serverName) {
        setError("Missing report filters.");
        setLoading(false);
        return;
      }

      try {
        const query = new URLSearchParams({
          month,
          user_id: userId,
          server_name: serverName,
          view,
        });
        const data = await request(`/report/complaints?${query}`, {
          signal: controller.signal,
        });
        if (!Array.isArray(data))
          throw new Error("Invalid complaints response");
        if (!controller.signal.aborted) setRows(data);
      } catch (err) {
        if (!controller.signal.aborted) setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    load();
    return () => controller.abort();
  }, [month, userId, serverName, view, revision]);

  function toggle(id) {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  }

  async function resolve() {
    if (!isPending || !selected.length || selected.length > 1000 || saving)
      return;
    setSaving(true);
    setError("");
    setMessage("");

    try {
      const data = await request("/report/resolve", {
        method: "PATCH",
        body: JSON.stringify({
          month,
          user_id: userId,
          server_name: serverName,
          ids: selected,
        }),
      });

      setMessage(`${data.updated_count} complaints resolved.`);
      setRevision((x) => x + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const HeadingIcon = isPending ? ClipboardList : CheckCircle2;

  return (
    <main className="mx-auto min-w-0 max-w-[1600px] p-4 text-slate-800 sm:p-6 lg:p-8">
      <Link
        to={`/ucc-report?month=${encodeURIComponent(month)}`}
        className="mb-5 inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-blue-700"
      >
        <ArrowLeft size={16} /> Back to UCC Report
      </Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl ${isPending ? "bg-blue-50 text-blue-700" : "bg-emerald-50 text-emerald-700"}`}
          >
            <HeadingIcon size={24} />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">
              {isPending ? "Unresolved" : "Resolved"} Complaints
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {month} · User ID: {userId} · Server: {serverName}
            </p>
          </div>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </p>
      )}

      {message && (
        <p
          role="status"
          className="mb-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700"
        >
          <CheckCircle2 size={18} /> {message}
        </p>
      )}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <h2 className="font-semibold text-slate-900">Complaint records</h2>
          {!loading && (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">
              {rows.length} records
            </span>
          )}
        </div>

        {loading ? (
          <p className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 size={18} className="animate-spin" /> Loading complaints...
          </p>
        ) : rows.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">
            No complaints found.
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="whitespace-nowrap bg-slate-50 text-slate-600">
                  <tr>
                    {isPending && (
                      <th className="px-4 py-3 text-center font-medium">
                        Select
                      </th>
                    )}
                    <th className="px-4 py-3 font-medium">Complaint Number</th>
                    <th className="px-4 py-3 font-medium">UCC Date</th>
                    <th className="px-4 py-3 font-medium">Username</th>
                    <th className="px-4 py-3 font-medium">Email ID</th>
                    <th className="px-4 py-3 font-medium">User ID</th>
                    <th className="px-4 py-3 font-medium">Server Name</th>
                    <th className="px-4 py-3 text-center font-medium">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      className="whitespace-nowrap hover:bg-slate-50"
                    >
                      {isPending && (
                        <td className="px-4 py-3 text-center">
                          <input
                            type="checkbox"
                            aria-label={`Select complaint ${row.id}`}
                            checked={selected.includes(Number(row.id))}
                            disabled={saving}
                            onChange={() => toggle(Number(row.id))}
                            className="h-4 w-4 cursor-pointer accent-blue-700 disabled:cursor-not-allowed"
                          />
                        </td>
                      )}
                      <td className="px-4 py-3 font-medium">
                        {row.mobile_number}
                      </td>
                      <td className="px-4 py-3">{row.ucc_date || "—"}</td>
                      <td className="px-4 py-3">{row.username || "—"}</td>
                      <td className="px-4 py-3">{row.email_id || "—"}</td>
                      <td className="px-4 py-3">{row.user_id || "—"}</td>
                      <td className="px-4 py-3">{row.server_name || "—"}</td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-block rounded-full px-3 py-1 text-xs font-medium ${row.status === "resolved" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}
                        >
                          {row.status === "resolved"
                            ? "Resolved"
                            : "Not resolved"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {isPending && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-5 py-4">
                <span className="text-sm text-slate-500">
                  {selected.length} selected
                  {selected.length > 1000 && (
                    <span className="ml-2 text-red-700">
                      Select at most 1,000 complaints.
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={resolve}
                  disabled={
                    !selected.length || saving || selected.length > 1000
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={16} />
                  )}
                  {saving
                    ? "Resolving..."
                    : `Resolve selected (${selected.length})`}
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </main>
  );
}

// Enable the report once webhook processing is ready.
const REPORT_ENABLED = false;

function ReportInProgress() {
  return (
    <main className="mx-auto w-full max-w-[1600px] p-4 text-slate-800 sm:p-6 lg:p-8">
      <section className="flex min-h-[60vh] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-sm">
        <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
          <FileBarChart size={32} strokeWidth={1.7} />
        </div>

        <h1 className="text-2xl font-semibold text-slate-900">UCC Report</h1>

        <span className="mt-3 inline-flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-700">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          In Progress
        </span>

        <p className="mt-4 text-sm text-slate-500">
          This section is currently under development.
        </p>
      </section>
    </main>
  );
}

export default function UccReport() {
  return REPORT_ENABLED ? <UccReportContent /> : <ReportInProgress />;
}

export function UccReportComplaints() {
  return REPORT_ENABLED ? <UccReportComplaintsContent /> : <ReportInProgress />;
}
