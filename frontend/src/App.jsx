import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";

import Sidebar from "./components/Sidebar";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import UccUpload from "./pages/UccUpload";
import UccRecords from "./pages/UccRecords";
import UccReport, { UccReportComplaints } from "./pages/UccReport";
import UccWebhook from "./pages/UccWebhook";

function App() {
  const [user, setUser] = useState(null);
  const [checkingSession, setCheckingSession] = useState(true);
  const [sessionError, setSessionError] = useState("");
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function restoreSession() {
      const token = sessionStorage.getItem("token");

      if (!token) {
        setCheckingSession(false);
        return;
      }

      setCheckingSession(true);
      setSessionError("");

      try {
        const response = await fetch(
          `${import.meta.env.VITE_API_URL}/profile`,
          {
            headers: {
              Authorization: `Bearer ${token}`,
            },
            signal: controller.signal,
          },
        );

        if (controller.signal.aborted) return;

        if (response.status === 401) {
          sessionStorage.removeItem("token");
          setUser(null);
          return;
        }

        if (!response.ok) {
          throw new Error("Session verification failed.");
        }

        const data = await response.json();

        if (!data.user) {
          throw new Error("Profile response mein user missing hai.");
        }

        if (!controller.signal.aborted) {
          setUser(data.user);
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setSessionError(error.message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setCheckingSession(false);
        }
      }
    }

    restoreSession();

    return () => controller.abort();
  }, [retry]);

  function handleLogin(loggedInUser) {
    setUser(loggedInUser);
  }

  function handleLogout() {
    sessionStorage.removeItem("token");
    setUser(null);
  }

  if (checkingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        Checking session...
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3">
        <p className="text-red-600">{sessionError}</p>

        <button
          type="button"
          onClick={() => {
            setCheckingSession(true);
            setRetry((value) => value + 1);
          }}
          className="rounded-lg bg-blue-700 px-4 py-2 text-white"
        >
          Retry
        </button>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={<Navigate to={user ? "/dashboard" : "/login"} replace />}
        />

        <Route
          path="/login"
          element={
            user ? (
              <Navigate to="/dashboard" replace />
            ) : (
              <Login onLogin={handleLogin} />
            )
          }
        />

        {/* Sidebar sabhi protected pages par rahega */}
        <Route
          element={
            user ? (
              <Sidebar user={user} onLogout={handleLogout} />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/ucc-upload" element={<UccUpload />} />
          <Route path="/ucc-report" element={<UccReport />} />

          <Route path="/webhook" element={<UccWebhook />} />

          <Route
            path="/ucc/numbers/:id"
            element={<UccRecords resolvedOnly={false} />}
          />

          <Route
            path="/ucc/resolved/:id"
            element={<UccRecords resolvedOnly />}
          />

          <Route
            path="/ucc/unresolved/:id"
            element={<UccRecords unresolvedOnly />}
          />

          <Route
            path="/ucc/report/complaints"
            element={<UccReportComplaints />}
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
