import { useState } from "react";

import {
  ShieldCheck,
  Eye,
  EyeOff,
  UserRound,
  LockKeyhole,
  ArrowRight,
  BarChart3,
  FileSpreadsheet,
  LoaderCircle,
} from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL;

const fieldBox =
  "flex h-12 items-center rounded-xl border border-slate-300 bg-white px-3 focus-within:border-blue-500 focus-within:ring-3 focus-within:ring-blue-100";

const fieldInput =
  "h-full min-w-0 w-full bg-transparent px-3 text-base font-medium text-slate-900 outline-none placeholder:font-normal placeholder:text-slate-400";

function Login({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();

    if (loading) return;

    setError("");
    setLoading(true);

    try {
      // Send login credentials to the backend
      const response = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username: username.trim(),
          password,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        setError(data.message || "Login failed");
        return;
      }

      // Save the token for authenticated requests
      sessionStorage.setItem("token", data.token);

      onLogin(data.user);
    } catch {
      setError("Unable to connect to the server");
    } finally {
      setLoading(false);
    }
  }

  return (
    // h-dvh = exact screen height. overflow-auto only kicks in on very short screens.
    <main className="h-dvh overflow-auto bg-slate-100 flex p-3 md:p-6">
      <div className="m-auto w-full max-w-5xl grid lg:grid-cols-2 overflow-hidden rounded-3xl bg-white shadow-2xl shadow-slate-900/10 lg:h-full lg:max-h-[600px]">
        {/* Branding panel */}
        <section className="relative overflow-hidden bg-slate-950 text-white px-6 py-4 lg:p-9 flex flex-col justify-between">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-32 -right-28 h-96 w-96 rounded-full bg-blue-600/30 blur-3xl"
          />

          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-32 -left-28 h-80 w-80 rounded-full bg-cyan-500/20 blur-3xl"
          />

          {/* Brand logo */}
          <div className="relative flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-500 shadow-lg shadow-blue-500/25">
              <ShieldCheck size={24} />
            </div>

            <div>
              <h1 className="text-xl font-bold tracking-tight">UCC Desk</h1>
              <p className="text-sm font-medium text-slate-400">
                Management Portal
              </p>
            </div>
          </div>

          {/* Main branding content (desktop only) */}
          <div className="relative hidden lg:block">
            <h2 className="text-4xl font-bold tracking-tight leading-tight">
              Complaint management,
              <span className="block text-blue-400">simplified.</span>
            </h2>

            <p className="mt-3 max-w-md text-base font-medium leading-7 text-slate-300">
              Upload UCC files, monitor complaint status, and manage resolution
              reports from one workspace.
            </p>

            {/* Feature cards: hidden on short screens */}
            <div className="grid grid-cols-2 gap-3 mt-6 [@media(max-height:620px)]:hidden">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <FileSpreadsheet size={22} className="text-blue-400" />
                <p className="mt-2 text-base font-semibold">UCC Uploads</p>
                <p className="text-sm text-slate-400">Excel file management</p>
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
                <BarChart3 size={22} className="text-cyan-400" />
                <p className="mt-2 text-base font-semibold">Dashboard</p>
                <p className="text-sm text-slate-400">Complaint overview</p>
              </div>
            </div>
          </div>

          <p className="relative hidden lg:block text-sm text-slate-500">
            UCC Desk · Internal Management Portal
          </p>
        </section>

        {/* Login form panel */}
        <section className="flex items-center justify-center px-6 py-6 sm:px-12">
          <form onSubmit={handleSubmit} className="w-full max-w-sm">
            <div className="mb-6">
              <h2 className="text-3xl font-bold tracking-tight text-slate-900">
                Welcome back
              </h2>
              <p className="mt-1 text-base font-medium text-slate-500">
                Sign in to access your UCC Desk account.
              </p>
            </div>

            {/* Username */}
            <div className="mb-4">
              <label
                htmlFor="username"
                className="mb-1.5 block text-base font-semibold text-slate-700"
              >
                Username
              </label>

              <div className={fieldBox}>
                <UserRound size={20} className="shrink-0 text-slate-400" />
                <input
                  id="username"
                  type="text"
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="Enter your username"
                  autoComplete="username"
                  required
                  className={fieldInput}
                />
              </div>
            </div>

            {/* Password */}
            <div className="mb-5">
              <label
                htmlFor="password"
                className="mb-1.5 block text-base font-semibold text-slate-700"
              >
                Password
              </label>

              <div className={fieldBox}>
                <LockKeyhole size={20} className="shrink-0 text-slate-400" />
                <input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Enter your password"
                  autoComplete="current-password"
                  required
                  className={fieldInput}
                />

                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="rounded-md p-1 text-slate-500 hover:text-blue-600 focus-visible:outline-blue-600"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            {/* Error message */}
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-base font-medium text-red-700"
              >
                {error}
              </div>
            )}

            {/* Login button */}
            <button
              type="submit"
              disabled={loading}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-base font-semibold text-white shadow-lg shadow-blue-600/20 transition hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <LoaderCircle size={20} className="animate-spin" />
                  Signing in...
                </>
              ) : (
                <>
                  Sign in
                  <ArrowRight size={19} />
                </>
              )}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}

export default Login;
