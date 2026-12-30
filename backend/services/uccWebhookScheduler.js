const cron = require("node-cron");

const { logEvent } = require("../utils/logEvent");

// Daily at 10:00 PM India Standard Time, independent of host timezone.
const SCHEDULE_EXPRESSION = "0 22 * * *";
const SCHEDULE_TIMEZONE = "Asia/Kolkata";
const SCHEDULE_NAME = "ucc-webhook-daily";

function startWebhookScheduler({ runner, logger = console }) {
  if (!cron.validate(SCHEDULE_EXPRESSION)) {
    throw new Error("Invalid UCC webhook schedule expression");
  }

  const task = cron.schedule(
    SCHEDULE_EXPRESSION,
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
      timezone: SCHEDULE_TIMEZONE,
      name: SCHEDULE_NAME,
      noOverlap: true,
    },
  );

  const nextRun = typeof task.getNextRun === "function" ? task.getNextRun() : null;

  logEvent(logger, "info", "[ucc-webhook] scheduler started", {
    schedule: SCHEDULE_EXPRESSION,
    timezone: SCHEDULE_TIMEZONE,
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
