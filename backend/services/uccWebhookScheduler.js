const cron = require("node-cron");

const {
  DEFAULT_SCHEDULE_CRON,
  DEFAULT_SCHEDULE_TIMEZONE,
  loadWebhookSchedulerConfig,
  validateWebhookSchedulerConfig,
} = require("../config/webhookProcessing");
const { logEvent } = require("../utils/logEvent");

// Backwards-compatible names for the default schedule.
const SCHEDULE_EXPRESSION = DEFAULT_SCHEDULE_CRON;
const SCHEDULE_TIMEZONE = DEFAULT_SCHEDULE_TIMEZONE;
const SCHEDULE_NAME = "ucc-webhook-daily";

function findRegisteredScheduler() {
  for (const task of cron.getTasks().values()) {
    if (task.name === SCHEDULE_NAME) return task;
  }

  return null;
}

function startWebhookScheduler({
  runner,
  logger = console,
  config = loadWebhookSchedulerConfig(),
} = {}) {
  const { schedulerEnabled, scheduleCron, scheduleTimezone } =
    validateWebhookSchedulerConfig(config);

  if (!schedulerEnabled) {
    logEvent(logger, "info", "[ucc-webhook] scheduler disabled", {
      schedule: scheduleCron,
      timezone: scheduleTimezone,
    });
    return null;
  }

  const existingTask = findRegisteredScheduler();
  if (existingTask) {
    logEvent(logger, "warn", "[ucc-webhook] scheduler already registered", {
      schedule: scheduleCron,
      timezone: scheduleTimezone,
    });
    return existingTask;
  }

  const task = cron.schedule(
    scheduleCron,
    async () => {
      try {
        const result = await runner.startJob({
          triggerType: "scheduled",
          triggeredBy: null,
        });

        if (!result.started) {
          logEvent(
            logger,
            "warn",
            "[ucc-webhook] scheduled run skipped; job already running",
            { reason: result.reason ?? "already_running" },
          );
        }
      } catch (error) {
        logEvent(
          logger,
          "error",
          "[ucc-webhook] scheduled run failed to start",
          { errorCode: error?.code ?? null, errorName: error?.name ?? null },
        );
      }
    },
    {
      timezone: scheduleTimezone,
      name: SCHEDULE_NAME,
      noOverlap: true,
    },
  );

  const nextRun = typeof task.getNextRun === "function" ? task.getNextRun() : null;

  logEvent(logger, "info", "[ucc-webhook] scheduler started", {
    schedule: scheduleCron,
    timezone: scheduleTimezone,
    nextRun: nextRun ? nextRun.toISOString() : null,
  });

  return task;
}

module.exports = {
  startWebhookScheduler,
  SCHEDULE_EXPRESSION,
  SCHEDULE_TIMEZONE,
  SCHEDULE_NAME,
};
