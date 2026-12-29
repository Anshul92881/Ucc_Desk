import { useEffect, useState } from "react";
import { Webhook, Link2, Plus, Trash2, Globe, X } from "lucide-react";

const API = `${import.meta.env.VITE_API_URL}/ucc/webhooks`;

function authHeaders() {
  return {
    Authorization: `Bearer ${sessionStorage.getItem("token")}`,
    "Content-Type": "application/json",
  };
}

async function getResponse(response) {
  const contentType = response.headers.get("content-type") || "";

  if (!contentType.includes("application/json")) {
    throw new Error(`API error (HTTP ${response.status})`);
  }

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "Request failed");
  }

  return data;
}

function formatDate(value) {
  if (!value) return "—";

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function UccWebhook() {
  const [webhookUrl, setWebhookUrl] = useState("");
  const [webhooks, setWebhooks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  // Automatically hide delete success message
  useEffect(() => {
    if (notice && !notice.error) {
      const timer = setTimeout(() => {
        setNotice(null);
      }, 2000);

      return () => clearTimeout(timer);
    }
  }, [notice]);

  // Get registered webhooks
  async function loadWebhooks(signal) {
    setLoading(true);

    try {
      const response = await fetch(API, {
        headers: authHeaders(),
        signal,
      });

      const data = await getResponse(response);

      if (!Array.isArray(data)) {
        throw new Error("Invalid webhook list response");
      }

      if (!signal?.aborted) {
        setWebhooks(data);
      }
    } catch (error) {
      if (!signal?.aborted) {
        setNotice({
          error: true,
          text: error.message,
        });
      }
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    loadWebhooks(controller.signal);

    return () => controller.abort();
  }, []);

  // Add webhook
  async function handleAddWebhook(event) {
    event.preventDefault();

    if (!webhookUrl.trim() || saving) return;

    try {
      const url = new URL(webhookUrl.trim());

      if (!["http:", "https:"].includes(url.protocol)) {
        throw new Error("Only HTTP and HTTPS URLs are allowed");
      }

      if (url.username || url.password) {
        throw new Error("URL credentials are not allowed");
      }
    } catch {
      setNotice({
        error: true,
        text: "Please enter a valid HTTP or HTTPS URL without credentials.",
      });
      return;
    }

    setSaving(true);
    setNotice(null);

    try {
      const response = await fetch(API, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          webhook_url: webhookUrl.trim(),
        }),
      });

      const data = await getResponse(response);

      setNotice({
        error: false,
        type: "add",
        text: data.message || "Webhook added successfully",
      });

      setWebhookUrl("");

      await loadWebhooks();
    } catch (error) {
      setNotice({
        error: true,
        text: error.message,
      });
    } finally {
      setSaving(false);
    }
  }

  // Delete webhook
  async function handleDelete(id) {
    if (deletingId !== null) return;

    setConfirmDeleteId(null);
    setDeletingId(id);
    setNotice(null);

    try {
      const response = await fetch(`${API}/${id}`, {
        method: "DELETE",
        headers: authHeaders(),
      });

      const data = await getResponse(response);

      setWebhooks((previous) => previous.filter((item) => item.id !== id));

      setNotice({
        error: false,
        type: "delete",
        text: data.message || "Webhook deleted successfully",
      });
    } catch (error) {
      setNotice({
        error: true,
        text: error.message,
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-800 sm:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        {/* Page header */}
        <div className="mb-6 flex items-center gap-4">
          <div>
            <h1 className="text-3xl font-medium tracking-tight text-slate-950">
              Webhooks
            </h1>

            <p className="mt-1 text-sm text-slate-500">
              Manage operator webhook endpoints.
            </p>
          </div>
        </div>

        {/* Add webhook */}
        <form
          onSubmit={handleAddWebhook}
          className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="mb-5 flex items-center gap-3">
            <div className="rounded-xl bg-blue-50 p-2.5 text-blue-700">
              <Link2 size={20} />
            </div>

            <div>
              <h2 className="text-lg font-semibold">Add Webhook</h2>

              <p className="text-sm text-slate-500">
                Register an endpoint for complaint processing.
              </p>
            </div>
          </div>

          <div className="grid items-end gap-4 md:grid-cols-[1fr_auto]">
            <label className="min-w-0 text-sm font-medium">
              Webhook URL
              <input
                type="url"
                value={webhookUrl}
                onChange={(event) => setWebhookUrl(event.target.value)}
                placeholder="https://operator.example/api/lookup"
                required
                maxLength={2048}
                className="mt-2 block h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
              />
            </label>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Plus size={18} />
              {saving ? "Adding..." : "Add Webhook"}
            </button>
          </div>
        </form>

        {/* Delete Confirmation Toast */}
        {confirmDeleteId !== null && (
          <div className="fixed right-4 top-4 z-[70] w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 bg-white p-4 shadow-lg">
            <div className="flex items-center gap-2 text-red-600">
              <Trash2 size={20} />
              <h3 className="font-medium">Delete webhook?</h3>
            </div>

            <p className="mt-2 text-sm text-slate-600">
              Are you sure you want to delete this webhook?
            </p>

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-100"
              >
                Cancel
              </button>

              <button
                type="button"
                onClick={() => handleDelete(confirmDeleteId)}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        )}

        {/* Notification */}
        {notice && (
          <div
            role={notice.error ? "alert" : "status"}
            className={`fixed right-4 top-4 z-[60] flex items-center gap-3 rounded-lg border px-4 py-3 text-sm font-medium shadow-md ${
              notice.error || notice.type === "delete"
                ? "border-red-200 bg-red-100 text-red-700"
                : "border-green-200 bg-green-100 text-green-700"
            }`}
          >
            <span>{notice.text}</span>

            <button
              type="button"
              aria-label="Dismiss message"
              onClick={() => setNotice(null)}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* Webhook list */}
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 sm:px-6">
            <div>
              <h2 className="text-lg font-semibold">Registered Webhooks</h2>

              <p className="mt-1 text-sm text-slate-500">
                View and manage saved endpoints.
              </p>
            </div>

            <span className="rounded-full bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700">
              {webhooks.length} Total
            </span>
          </div>

          {loading ? (
            <p className="p-6 text-center text-sm text-slate-500">
              Loading webhooks...
            </p>
          ) : webhooks.length === 0 ? (
            <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
              <div className="rounded-2xl bg-slate-100 p-4 text-slate-500">
                <Globe size={28} />
              </div>

              <h3 className="font-medium">No webhooks registered</h3>

              <p className="text-sm text-slate-500">
                Add your first webhook URL using the form above.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100 text-slate-600">
                  <tr>
                    <th className="px-5 py-3 font-medium">S.No.</th>

                    <th className="px-5 py-3 font-medium">Webhook URL</th>

                    <th className="whitespace-nowrap px-5 py-3 font-medium">
                      Created At
                    </th>

                    <th className="px-5 py-3 font-medium">Action</th>
                  </tr>
                </thead>

                <tbody>
                  {webhooks.map((item, index) => (
                    <tr
                      key={item.id}
                      className="border-b border-slate-200 last:border-0 hover:bg-slate-50"
                    >
                      <td className="px-5 py-4">{index + 1}</td>

                      <td className="break-all px-5 py-4 text-blue-700">
                        {item.webhook_url}
                      </td>

                      <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                        {formatDate(item.created_at)}
                      </td>

                      <td className="px-5 py-4">
                        <button
                          type="button"
                          title="Delete webhook"
                          aria-label={`Delete webhook ${item.id}`}
                          disabled={deletingId !== null}
                          onClick={() => {
                            setNotice(null);
                            setConfirmDeleteId(item.id);
                          }}
                          className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          <Trash2 size={16} />
                          {deletingId === item.id ? "Deleting..." : "Delete"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

export default UccWebhook;
