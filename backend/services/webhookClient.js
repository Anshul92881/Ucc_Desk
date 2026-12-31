// HTTP client + response validation for UCC webhook providers.
// Kept dependency-free (uses Node's built-in fetch) and injectable for tests.

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function toNonEmptyString(value) {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed || null;
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }

  return null;
}

function validateWebhookPayload(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, errorType: "unexpected_structure" };
  }

  if (payload.status === false) {
    if (
      payload.data !== undefined &&
      (!Array.isArray(payload.data) || payload.data.length > 0)
    ) {
      return { ok: false, errorType: "unexpected_structure" };
    }

    return { ok: true, records: [] };
  }

  if (payload.status !== true) {
    return { ok: false, errorType: "unexpected_structure" };
  }

  if (!Array.isArray(payload.data)) {
    return { ok: false, errorType: "unexpected_structure" };
  }

  const records = [];

  for (const item of payload.data) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, errorType: "unexpected_structure" };
    }

    const userId = toNonEmptyString(item.userId);
    const username = toNonEmptyString(item.username);
    const emailid = toNonEmptyString(item.emailid);
    const servernumber = toNonEmptyString(item.servernumber);

    if (!userId || !username || !emailid || !servernumber) {
      return { ok: false, errorType: "unexpected_structure" };
    }

    let number = null;

    if (item.number !== undefined && item.number !== null) {
      number = toNonEmptyString(item.number);

      if (number === null) {
        return { ok: false, errorType: "unexpected_structure" };
      }
    }

    records.push({
      userId,
      username,
      emailid,
      servernumber,
      number,
    });
  }

  return { ok: true, records };
}

function parseWebhookResponseText(text) {
  if (typeof text !== "string" || !text.trim()) {
    return { ok: false, errorType: "invalid_json" };
  }

  let payload;

  try {
    payload = JSON.parse(text);
  } catch {
    return { ok: false, errorType: "invalid_json" };
  }

  return validateWebhookPayload(payload);
}

async function callWebhook({
  url,
  number,
  uccDate,
  fetchImpl = globalThis.fetch,
  timeoutMs = 15000,
  maxRetries = 2,
  retryDelayMs = 500,
  sleep = defaultSleep,
  onRetry,
}) {
  let attempts = 0;
  let timeoutCount = 0;
  let lastErrorType = "unknown";
  let lastHttpStatus = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (attempt > 0 && retryDelayMs > 0) {
      await sleep(retryDelayMs);
    }

    attempts += 1;
    lastHttpStatus = null;

    const controller = new AbortController();
    let timedOut = false;
    let timer;

    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
        const error = new Error("Webhook request timed out");
        error.code = "WEBHOOK_TIMEOUT";
        reject(error);
      }, timeoutMs);
    });

    async function performRequest() {
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ number, uccDate }),
        signal: controller.signal,
      });

      if (!response || !response.ok) {
        return {
          kind: "http_error",
          httpStatus: response ? response.status : null,
        };
      }

      const text = await response.text();
      return { kind: "response", text, httpStatus: response.status };
    }

    try {
      const result = await Promise.race([performRequest(), timeoutPromise]);
      lastHttpStatus = result.httpStatus ?? null;

      if (result.kind === "http_error") {
        lastErrorType = "http_status";
      } else {
        const parsed = parseWebhookResponseText(result.text);

        if (parsed.ok) {
          return {
            ok: true,
            records: parsed.records,
            attempts,
            timeoutCount,
          };
        }

        lastErrorType = parsed.errorType;
      }
    } catch (error) {
      if (
        timedOut ||
        error?.code === "WEBHOOK_TIMEOUT" ||
        error?.name === "AbortError" ||
        error?.name === "TimeoutError"
      ) {
        timeoutCount += 1;
        lastErrorType = "timeout";
      } else {
        lastErrorType = "network_error";
      }
    } finally {
      clearTimeout(timer);
    }

    if (attempt < maxRetries && typeof onRetry === "function") {
      onRetry({
        attempt: attempts,
        errorType: lastErrorType,
        httpStatus: lastHttpStatus,
      });
    }
  }

  return {
    ok: false,
    errorType: lastErrorType,
    httpStatus: lastHttpStatus,
    attempts,
    timeoutCount,
  };
}

module.exports = {
  callWebhook,
  parseWebhookResponseText,
  validateWebhookPayload,
};
