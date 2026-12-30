const assert = require("node:assert/strict");
const test = require("node:test");
const cron = require("node-cron");

const {
  loadWebhookSchedulerConfig,
} = require("../config/webhookProcessing");
const {
  SCHEDULE_NAME,
  startWebhookScheduler,
} = require("../services/uccWebhookScheduler");
const {
  triggerUccWebhookProcessing,
} = require("../controller/uccProcessingController");

function captureLogger() {
  const entries = [];
  const capture = (level) => (message) => entries.push({ level, message });

  return {
    entries,
    info: capture("info"),
    warn: capture("warn"),
    error: capture("error"),
  };
}

function registeredSchedulers() {
  return [...cron.getTasks().values()].filter(
    (task) => task.name === SCHEDULE_NAME,
  );
}

function trackTask(t, task) {
  t.after(async () => {
    if (task) await task.destroy();
  });
  return task;
}

const runner = {
  startJob: async () => ({ started: false, reason: "already_running" }),
};

test("scheduler config: default schedule is enabled at 22:00 Asia/Kolkata", (t) => {
  const config = loadWebhookSchedulerConfig({});
  assert.deepEqual(config, {
    schedulerEnabled: true,
    scheduleCron: "0 22 * * *",
    scheduleTimezone: "Asia/Kolkata",
  });

  const task = trackTask(
    t,
    startWebhookScheduler({ runner, config, logger: captureLogger() }),
  );
  assert.equal(task.getPattern(), "0 22 * * *");
  assert.equal(registeredSchedulers().length, 1);
});

test("scheduler config: custom cron expression is used", (t) => {
  const config = loadWebhookSchedulerConfig({
    WEBHOOK_SCHEDULE_CRON: "*/15 * * * *",
  });
  const task = trackTask(
    t,
    startWebhookScheduler({ runner, config, logger: captureLogger() }),
  );

  assert.equal(config.scheduleCron, "*/15 * * * *");
  assert.equal(task.getPattern(), "*/15 * * * *");
});

test("scheduler config: custom timezone is used for the next run", (t) => {
  const timezone = "America/New_York";
  const config = loadWebhookSchedulerConfig({
    WEBHOOK_SCHEDULE_TIMEZONE: timezone,
  });
  const task = trackTask(
    t,
    startWebhookScheduler({ runner, config, logger: captureLogger() }),
  );
  const nextRun = task.getNextRun();
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    hour12: false,
  }).format(nextRun);
  const minute = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    minute: "2-digit",
  }).format(nextRun);

  assert.equal(config.scheduleTimezone, timezone);
  assert.equal(hour, "22");
  assert.equal(minute.padStart(2, "0"), "00");
});

test("scheduler config: disabled scheduler does not register a task", () => {
  const before = registeredSchedulers().length;
  const logger = captureLogger();
  const config = loadWebhookSchedulerConfig({
    WEBHOOK_SCHEDULER_ENABLED: "false",
    WEBHOOK_SCHEDULE_CRON: "0 6 * * *",
    WEBHOOK_SCHEDULE_TIMEZONE: "UTC",
  });
  const task = startWebhookScheduler({ runner, config, logger });

  assert.equal(config.schedulerEnabled, false);
  assert.equal(task, null);
  assert.equal(registeredSchedulers().length, before);
  assert.ok(
    logger.entries.some(
      (entry) =>
        entry.message.includes("scheduler disabled") &&
        entry.message.includes("0 6 * * *") &&
        entry.message.includes("UTC"),
    ),
  );
});

test("scheduler config: invalid cron expression fails clearly", () => {
  assert.throws(
    () =>
      loadWebhookSchedulerConfig({
        WEBHOOK_SCHEDULE_CRON: "not-a-cron",
      }),
    (error) => {
      assert.equal(error.code, "ERR_WEBHOOK_CONFIG");
      assert.match(error.message, /WEBHOOK_SCHEDULE_CRON/);
      assert.match(error.message, /configuration error/i);
      return true;
    },
  );
});

test("scheduler config: invalid timezone fails clearly", () => {
  assert.throws(
    () =>
      loadWebhookSchedulerConfig({
        WEBHOOK_SCHEDULE_TIMEZONE: "Not/A_Real_Zone",
      }),
    (error) => {
      assert.equal(error.code, "ERR_WEBHOOK_CONFIG");
      assert.match(error.message, /WEBHOOK_SCHEDULE_TIMEZONE/);
      assert.match(error.message, /configuration error/i);
      return true;
    },
  );
});

test("manual trigger still works when automatic scheduling is disabled", async () => {
  const config = loadWebhookSchedulerConfig({
    WEBHOOK_SCHEDULER_ENABLED: "false",
  });
  assert.equal(
    startWebhookScheduler({ runner, config, logger: captureLogger() }),
    null,
  );

  const calls = [];
  const manualRunner = {
    startJob: async (args) => {
      calls.push(args);
      return { started: true, jobId: "manual-job", status: "running" };
    },
  };
  const req = {
    app: { locals: { webhookRunner: manualRunner } },
    user: { username: "admin" },
  };
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  await triggerUccWebhookProcessing(req, res);

  assert.equal(res.statusCode, 202);
  assert.equal(res.body.job_id, "manual-job");
  assert.deepEqual(calls, [
    { triggerType: "manual", triggeredBy: "admin" },
  ]);
});

test("scheduler registration is idempotent", (t) => {
  const config = loadWebhookSchedulerConfig({});
  const logger = captureLogger();
  const first = trackTask(
    t,
    startWebhookScheduler({ runner, config, logger }),
  );
  const second = startWebhookScheduler({ runner, config, logger });

  assert.strictEqual(second, first);
  assert.equal(registeredSchedulers().length, 1);
  assert.ok(
    logger.entries.some((entry) =>
      entry.message.includes("scheduler already registered"),
    ),
  );
});
