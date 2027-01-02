const cron = require("node-cron");

const DEFAULT_SCHEDULER_ENABLED = true;
const DEFAULT_SCHEDULE_CRON = "0 22 * * *";
const DEFAULT_SCHEDULE_TIMEZONE = "Asia/Kolkata";

function configurationError(message) {
  const error = new Error(`UCC webhook configuration error: ${message}`);
  error.code = "ERR_WEBHOOK_CONFIG";
  return error;
}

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

function isValidTimezone(timezone) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

function validateWebhookSchedulerConfig(config = {}) {
  const schedulerEnabled =
    config.schedulerEnabled ?? DEFAULT_SCHEDULER_ENABLED;
  const scheduleCron = String(
    config.scheduleCron ?? DEFAULT_SCHEDULE_CRON,
  ).trim();
  const scheduleTimezone = String(
    config.scheduleTimezone ?? DEFAULT_SCHEDULE_TIMEZONE,
  ).trim();

  if (typeof schedulerEnabled !== "boolean") {
    throw configurationError(
      `WEBHOOK_SCHEDULER_ENABLED must be true or false; received "${schedulerEnabled}".`,
    );
  }

  if (!cron.validate(scheduleCron)) {
    throw configurationError(
      `Invalid WEBHOOK_SCHEDULE_CRON "${scheduleCron}"; expected a valid node-cron expression.`,
    );
  }

  if (!isValidTimezone(scheduleTimezone)) {
    throw configurationError(
      `Invalid WEBHOOK_SCHEDULE_TIMEZONE "${scheduleTimezone}"; expected an IANA timezone such as "Asia/Kolkata".`,
    );
  }

  return { schedulerEnabled, scheduleCron, scheduleTimezone };
}

function loadWebhookSchedulerConfig(env = process.env) {
  const enabledValue = env.WEBHOOK_SCHEDULER_ENABLED;
  let schedulerEnabled = DEFAULT_SCHEDULER_ENABLED;

  if (
    enabledValue !== undefined &&
    enabledValue !== null &&
    String(enabledValue).trim() !== ""
  ) {
    const normalized = String(enabledValue).trim().toLowerCase();

    if (normalized === "true") {
      schedulerEnabled = true;
    } else if (normalized === "false") {
      schedulerEnabled = false;
    } else {
      throw configurationError(
        `WEBHOOK_SCHEDULER_ENABLED must be true or false; received "${enabledValue}".`,
      );
    }
  }

  const cronValue = env.WEBHOOK_SCHEDULE_CRON;
  const timezoneValue = env.WEBHOOK_SCHEDULE_TIMEZONE;

  return validateWebhookSchedulerConfig({
    schedulerEnabled,
    scheduleCron:
      cronValue === undefined ||
      cronValue === null ||
      String(cronValue).trim() === ""
        ? DEFAULT_SCHEDULE_CRON
        : cronValue,
    scheduleTimezone:
      timezoneValue === undefined ||
      timezoneValue === null ||
      String(timezoneValue).trim() === ""
        ? DEFAULT_SCHEDULE_TIMEZONE
        : timezoneValue,
  });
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

module.exports = {
  DEFAULT_SCHEDULER_ENABLED,
  DEFAULT_SCHEDULE_CRON,
  DEFAULT_SCHEDULE_TIMEZONE,
  loadWebhookProcessingConfig,
  loadWebhookSchedulerConfig,
  validateWebhookSchedulerConfig,
};
