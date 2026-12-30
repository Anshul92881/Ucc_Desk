// Runtime configuration for daily UCC webhook processing.
// All values are read from environment variables so Docker deployments can
// tune behaviour without code changes. The schedule itself is fixed to
// 22:00 Asia/Kolkata in services/uccWebhookScheduler.js.

function positiveInt(
  value,
  fallback,
  { min = 1, max = Number.MAX_SAFE_INTEGER } = {},
) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);

  if (!Number.isFinite(parsed) || parsed < min) return fallback;
  return Math.min(parsed, max);
}

function loadWebhookProcessingConfig(env = process.env) {
  return {
    batchSize: positiveInt(env.WEBHOOK_BATCH_SIZE, 100, { min: 1, max: 1000 }),
    concurrency: positiveInt(env.WEBHOOK_CONCURRENCY, 2, { min: 1, max: 20 }),
    timeoutMs: positiveInt(env.WEBHOOK_TIMEOUT_MS, 15000, {
      min: 1,
      max: 300000,
    }),
    maxRetries: positiveInt(env.WEBHOOK_MAX_RETRIES, 2, { min: 0, max: 10 }),
    retryDelayMs: positiveInt(env.WEBHOOK_RETRY_DELAY_MS, 500, {
      min: 0,
      max: 60000,
    }),
    requestDelayMs: positiveInt(env.WEBHOOK_REQUEST_DELAY_MS, 250, {
      min: 0,
      max: 60000,
    }),
  };
}

module.exports = { loadWebhookProcessingConfig };
