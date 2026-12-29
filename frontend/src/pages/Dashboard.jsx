import { useEffect, useState } from "react";

import {
  BarChart3,
  CheckCircle2,
  ClipboardList,
  CalendarDays,
  UsersRound,
} from "lucide-react";

const API = `${import.meta.env.VITE_API_URL}/ucc/dashboard`;

// Month options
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

// Year options
const currentYear = new Date().getFullYear();

const years = Array.from(
  { length: currentYear - 2020 + 1 },
  (_, index) => currentYear - index,
);

function Dashboard() {
  const today = new Date();

  const currentMonth = `${today.getFullYear()}-${String(
    today.getMonth() + 1,
  ).padStart(2, "0")}`;

  const [month, setMonth] = useState(currentMonth);

  const [summary, setSummary] = useState({
    total_complaints: 0,
    updated_complaints: 0,
    resolved_complaints: 0,
    top_users: [],
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Fetch dashboard data when month changes
  useEffect(() => {
    const controller = new AbortController();

    async function loadDashboard() {
      setLoading(true);
      setError("");

      try {
        const response = await fetch(`${API}?month=${month}`, {
          headers: {
            Authorization: `Bearer ${sessionStorage.getItem("token")}`,
          },
          signal: controller.signal,
        });

        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load dashboard");
        }

        setSummary(data);
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(error.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    loadDashboard();

    return () => controller.abort();
  }, [month]);

  // Dashboard summary cards
  const summaryCards = [
    {
      title: "UCC Complaints",
      count: summary.total_complaints,
      icon: ClipboardList,
      style: "bg-blue-50 text-blue-600",
    },
    {
      title: "Complaints Updated",
      count: summary.updated_complaints,
      icon: BarChart3,
      style: "bg-amber-50 text-amber-600",
    },
    {
      title: "Resolved",
      count: summary.resolved_complaints,
      icon: CheckCircle2,
      style: "bg-emerald-50 text-emerald-600",
    },
  ];

  // Static top 10 users
  const topUsers = [
    { id: 1, username: "Rahul", complaints: 100, resolved: 75 },
    { id: 2, username: "Amit", complaints: 80, resolved: 60 },
    { id: 3, username: "Neha", complaints: 65, resolved: 50 },
    { id: 4, username: "Priya", complaints: 55, resolved: 40 },
    { id: 5, username: "Vikas", complaints: 50, resolved: 30 },
    { id: 6, username: "Anjali", complaints: 40, resolved: 20 },
    { id: 7, username: "Rohit", complaints: 35, resolved: 15 },
    { id: 8, username: "Pooja", complaints: 30, resolved: 5 },
    { id: 9, username: "Karan", complaints: 25, resolved: 3 },
    { id: 10, username: "Sneha", complaints: 20, resolved: 2 },
  ];

  return (
    <main className="mx-auto w-full max-w-[1600px] p-4 text-slate-900 sm:p-6 lg:p-8">
      {/* Heading and month filter */}
      <div className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="mb-1 text-xs font-medium uppercase tracking-widest text-blue-600">
            Overview
          </p>

          <h1 className="text-3xl font-medium tracking-tight text-slate-950">
            Dashboard
          </h1>

          <p className="mt-1 text-sm text-slate-500">
            Monitor UCC complaints and resolution activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-sm">
          <CalendarDays size={19} className="text-slate-500" />

          {/* Month filter */}
          <select
            aria-label="Select month"
            value={month.slice(5, 7)}
            onChange={(event) =>
              setMonth(`${month.slice(0, 4)}-${event.target.value}`)
            }
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none"
          >
            {months.map((name, index) => (
              <option key={name} value={String(index + 1).padStart(2, "0")}>
                {name}
              </option>
            ))}
          </select>

          {/* Year filter */}
          <select
            aria-label="Select year"
            value={month.slice(0, 4)}
            onChange={(event) =>
              setMonth(`${event.target.value}-${month.slice(5, 7)}`)
            }
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none"
          >
            {years.map((year) => (
              <option key={year} value={year}>
                {year}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Error message */}
      {error && (
        <div
          role="alert"
          className="mb-5 rounded-lg bg-red-50 p-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {/* Summary cards */}
      <section className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-3">
        {summaryCards.map((card) => {
          const Icon = card.icon;

          return (
            <article
              key={card.title}
              className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-slate-500">
                  {card.title}
                </span>

                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${card.style}`}
                >
                  <Icon size={22} strokeWidth={1.8} />
                </div>
              </div>

              <p className="mt-3 text-4xl font-medium tracking-tight text-slate-950">
                {loading || error ? "—" : Number(card.count).toLocaleString()}
              </p>
            </article>
          );
        })}
      </section>

      {/* Top users section */}
      <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-5 sm:px-6">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
              <UsersRound size={24} strokeWidth={1.8} />
            </div>

            <div>
              <h2 className="text-xl font-medium tracking-tight text-slate-900">
                Top 10 Users
              </h2>

              <p className="mt-1 text-sm text-slate-500">
                Users with the highest complaint count
              </p>
            </div>
          </div>

          <span className="rounded-full bg-slate-100 px-3 py-1.5 text-sm font-medium text-slate-600">
            {loading || error ? "—" : topUsers.length} users
          </span>
        </div>

        {/* Top users table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-slate-600">
              <tr>
                <th className="px-5 py-4 text-center font-medium">Rank</th>

                <th className="px-5 py-4 text-left font-medium">Username</th>

                <th className="px-5 py-4 text-center font-medium">
                  Complaints
                </th>

                <th className="px-5 py-4 text-center font-medium">Resolved</th>
              </tr>
            </thead>

            <tbody>
              {topUsers.map((user, index) => (
                <tr
                  key={user.id}
                  className="border-b border-slate-100 hover:bg-slate-50"
                >
                  <td className="px-5 py-4 text-center">
                    {String(index + 1).padStart(2, "0")}
                  </td>

                  <td className="px-5 py-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-100 font-medium text-indigo-700">
                        {user.username.charAt(0).toUpperCase()}
                      </div>

                      <span className="font-medium">{user.username}</span>
                    </div>
                  </td>

                  <td className="px-5 py-4 text-center">
                    <span className="rounded-lg bg-blue-50 px-3 py-1.5 text-blue-700">
                      {user.complaints}
                    </span>
                  </td>

                  <td className="px-5 py-4 text-center">
                    <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-700">
                      {user.resolved}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

export default Dashboard;
