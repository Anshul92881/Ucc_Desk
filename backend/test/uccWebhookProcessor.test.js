const assert = require("node:assert");
const test = require("node:test");
const { runWebhookJob } = require("../services/uccWebhookProcessor");
const { createMockStore } = require("./helpers/mockStore");
const { SCHEDULE_EXPRESSION, SCHEDULE_TIMEZONE, startWebhookScheduler } = require("../services/uccWebhookScheduler");
const { createWebhookJobRunner } = require("../services/uccWebhookJobRunner");
const cron = require("node-cron");

class MockResponse {
  constructor(status, body) {
    this.status = status;
    this.ok = status >= 200 && status < 300;
    this._body = body;
  }
  async text() {
    return this._body;
  }
}

function jsonBody(payload) {
  return JSON.stringify(payload);
}

function captureLogger() {
  const logs = { info: [], warn: [], error: [] };
  return {
    logs,
    info: (m, f) => logs.info.push({ m, f }),
    warn: (m, f) => logs.warn.push({ m, f }),
    error: (m, f) => logs.error.push({ m, f }),
  };
}

function makeFetch(responses) {
  let i = 0;
  return (url, opts) => {
    const resp = responses[i] || { status: 200, body: jsonBody({ status: true, data: [] }) };
    i += 1;
    return Promise.resolve(new MockResponse(resp.status, resp.body));
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const baseRow = (id, uccDate = "01-01-2026") => ({
  id,
  ucc_file_id: 10,
  mobile_number: `9999999${String(id).padStart(2, "0")}`,
  ucc_date: uccDate,
  status: "not_updated",
});

async function runProcessorScenario(store, fetchImpl, opts = {}) {
  const logger = captureLogger();
  const summary = await runWebhookJob({
    jobId: "test-job",
    store,
    fetchImpl,
    config: opts.config || { batchSize: 100, concurrency: 2, timeoutMs: 5000, maxRetries: 0, retryDelayMs: 0, requestDelayMs: 0 },
    logger,
    sleep,
    lease: { verify: async () => true, release: async () => {} },
    isAborted: () => false,
  });
  return { summary, logger, calls: store.calls };
}

test("scheduler: daily at 22:00 Asia/Kolkata, noOverlap", () => {
  assert.strictEqual(SCHEDULE_EXPRESSION, "0 22 * * *");
  assert.strictEqual(SCHEDULE_TIMEZONE, "Asia/Kolkata");
  assert.ok(cron.validate(SCHEDULE_EXPRESSION));

  const task = cron.schedule(SCHEDULE_EXPRESSION, () => {}, {
    timezone: SCHEDULE_TIMEZONE,
    noOverlap: true,
    name: "ucc-webhook-daily",
  });
  assert.strictEqual(task.getPattern(), SCHEDULE_EXPRESSION);
  task.destroy();
});

test("scheduler: next run lands at 22:00 Asia/Kolkata wall clock", () => {
  // Today Dec 30 2026 22:00 IST = 16:30 UTC (already passed), so next run is tomorrow 22:00 IST.
  const task = cron.schedule("0 22 * * *", () => {}, { timezone: "Asia/Kolkata" });
  const next = task.getNextRun();
  assert.ok(next);
  const istStr = next.toLocaleString("en-GB", { timeZone: "Asia/Kolkata", hour12: false });
  assert.ok(/\d{2}\/\d{2}\/\d{4}, 22:00:\d{2}/.test(istStr), `got ${istStr}`);
  task.destroy();
});

test("scenario 2: empty webhook table exits without changing statuses", async () => {
  const store = createMockStore({ webhooks: [] });
  const { summary, calls } = await runProcessorScenario(store, makeFetch([]));

  assert.strictEqual(summary.webhookCount, 0);
  assert.strictEqual(summary.selected, 0);
  assert.strictEqual(calls.deferNumber.length, 0);
  assert.strictEqual(calls.finalizeNumber.length, 0);
  assert.strictEqual(calls.recoverStaleInProgress.length, 0);
});

test("scenario 14: stale in_progress rows recovered before claiming", async () => {
  const store = createMockStore({ webhooks: ["https://w.example.com"], recoverCount: 3 });
  const { summary, calls } = await runProcessorScenario(store, makeFetch([]));

  assert.strictEqual(calls.recoverStaleInProgress.length, 1);
  assert.strictEqual(summary.selected, 0);
});

test("scenario 3: claims only not_updated numbers in batches", async () => {
  const store = createMockStore({
    webhooks: ["https://w.example.com"],
    claimBatches: [
      [baseRow(1), baseRow(2)],
      [],
    ],
  });
  const fetchImpl = makeFetch([{ status: 200, body: jsonBody({ status: true, data: [] }) }]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.selected, 2);
  assert.strictEqual(calls.claimBatch.length, 2);
  assert.deepStrictEqual(
    { jobId: calls.claimBatch[0].jobId, afterId: calls.claimBatch[0].afterId, limit: calls.claimBatch[0].limit },
    { jobId: "test-job", afterId: 0, limit: 100 },
  );
  // Second claim starts after last claimed id
  assert.deepStrictEqual(
    { jobId: calls.claimBatch[1].jobId, afterId: calls.claimBatch[1].afterId, limit: calls.claimBatch[1].limit },
    { jobId: "test-job", afterId: 2, limit: 100 },
  );
});

test("scenario 6: every webhook false -> no report, source not_found", async () => {
  const store = createMockStore({
    webhooks: ["https://w1.example.com", "https://w2.example.com"],
    claimBatches: [[baseRow(1)], []],
  });
  const fetchImpl = makeFetch([
    { status: 200, body: jsonBody({ status: false }) },
    { status: 200, body: jsonBody({ status: false, data: [] }) },
  ]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.notFound, 1);
  assert.strictEqual(summary.updated, 0);
  assert.strictEqual(summary.notResolvedReportsInserted, 0);
  assert.strictEqual(calls.finalizeNumber.length, 1);
  assert.strictEqual(calls.finalizeNumber[0].allWebhooksSucceeded, true);
  assert.deepStrictEqual(calls.finalizeNumber[0].records, []);
});

test("scenario 7: single record -> not_resolved report, source updated", async () => {
  const recordBody = jsonBody({
    status: true,
    data: [{ userId: 1, username: "alice", emailid: "a@x.com", servernumber: "S1", number: "9999999999" }],
  });
  const store = createMockStore({ webhooks: ["https://w.example.com"], claimBatches: [[baseRow(1)], []] });
  const fetchImpl = makeFetch([{ status: 200, body: recordBody }]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.updated, 1);
  assert.strictEqual(summary.notResolvedReportsInserted, 1);
  assert.strictEqual(calls.finalizeNumber[0].records.length, 1);
  assert.strictEqual(calls.finalizeNumber[0].records[0].userId, "1");
});

test("scenario 8: multiple records -> all inserted, source updated, no early stop", async () => {
  const recordBody = jsonBody({
    status: true,
    data: [
      { userId: 1, username: "alice", emailid: "a@x.com", servernumber: "S1", number: "111" },
      { userId: 2, username: "bob", emailid: "b@x.com", servernumber: "S2", number: "222" },
    ],
  });
  const store = createMockStore({ webhooks: ["https://w.example.com"], claimBatches: [[baseRow(1)], []] });
  const fetchImpl = makeFetch([{ status: 200, body: recordBody }]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.updated, 1);
  assert.strictEqual(summary.notResolvedReportsInserted, 2);
  assert.strictEqual(calls.finalizeNumber[0].records.length, 2);
});

test("scenario 9: multi-URL collects records from every webhook", async () => {
  const store = createMockStore({
    webhooks: ["https://w1.example.com", "https://w2.example.com"],
    claimBatches: [[baseRow(1)], []],
  });
  const fetchImpl = makeFetch([
    { status: 200, body: jsonBody({ status: true, data: [{ userId: 1, username: "a", emailid: "a@x.com", servernumber: "S1", number: "1" }] }) },
    { status: 200, body: jsonBody({ status: true, data: [{ userId: 2, username: "b", emailid: "b@x.com", servernumber: "S2", number: "2" }] }) },
  ]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  // Both webhooks succeeded and records from both were collected
  assert.strictEqual(calls.finalizeNumber[0].records.length, 2);
  assert.strictEqual(calls.finalizeNumber[0].allWebhooksSucceeded, true);
  assert.strictEqual(summary.updated, 1);
});

test("scenario 10: any webhook failure keeps number retryable (not not_found)", async () => {
  const store = createMockStore({
    webhooks: ["https://w1.example.com", "https://w2.example.com"],
    claimBatches: [[baseRow(1)], []],
  });
  // w1 succeeds with a record, w2 fails with 500
  const fetchImpl = makeFetch([
    { status: 200, body: jsonBody({ status: true, data: [{ userId: 1, username: "a", emailid: "a@x.com", servernumber: "S1", number: "1" }] }) },
    { status: 500, body: "server error" },
  ]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  // Not not_found: deferred for retry
  assert.strictEqual(summary.failedDeferred, 1);
  assert.strictEqual(summary.notFound, 0);
  assert.strictEqual(summary.updated, 0);
  assert.strictEqual(calls.finalizeNumber[0].allWebhooksSucceeded, false);
  // The defer is performed atomically inside finalizeNumber (status fenced by
  // jobId), not via the standalone deferNumber method.
});

test("scenario 5: invalid date is not sent and not marked not_found", async () => {
  const store = createMockStore({
    webhooks: ["https://w.example.com"],
    claimBatches: [[baseRow(1, "not-a-date")], []],
  });
  const fetchImpl = makeFetch([]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.invalidDates, 1);
  assert.strictEqual(summary.failedDeferred, 1);
  assert.strictEqual(summary.notFound, 0);
  assert.strictEqual(calls.finalizeNumber.length, 0);
  assert.strictEqual(calls.deferNumber.length, 1);
  // No webhook call was made for an invalid date
  assert.strictEqual(summary.webhookFailures, 0);
});

test("scenario 11: timeout/retries marks webhook failure, defers number", async () => {
  const store = createMockStore({
    webhooks: ["https://w.example.com"],
    claimBatches: [[baseRow(1)], []],
  });
  const fetchImpl = () => new Promise(() => {}); // hangs

  const { summary, calls } = await runProcessorScenario(store, fetchImpl, {
    config: { batchSize: 100, concurrency: 1, timeoutMs: 20, maxRetries: 1, retryDelayMs: 5, requestDelayMs: 0 },
  });

  assert.strictEqual(summary.webhookFailures, 1);
  assert.strictEqual(summary.webhookTimeouts, 2);
  assert.strictEqual(summary.failedDeferred, 1);
  assert.strictEqual(summary.notFound, 0);
});

test("scenario 12: partial success retry preserves results without duplicates", async () => {
  const store = createMockStore({
    webhooks: ["https://w1.example.com", "https://w2.example.com"],
    claimBatches: [[baseRow(1)], [], []],
  });
  const fetchImpl = makeFetch([
    // Run 1: w1 succeeds with a record, w2 fails -> deferred (retryable).
    { status: 200, body: jsonBody({ status: true, data: [{ userId: 1, username: "a", emailid: "a@x.com", servernumber: "S1", number: "1" }] }) },
    { status: 500, body: "fail" },
    // Run 2: both succeed with the same record -> dedupe, no duplicate row.
    { status: 200, body: jsonBody({ status: true, data: [{ userId: 1, username: "a", emailid: "a@x.com", servernumber: "S1", number: "1" }] }) },
    { status: 200, body: jsonBody({ status: true, data: [] }) },
  ]);

  const run1 = await runProcessorScenario(store, fetchImpl);
  assert.strictEqual(run1.summary.failedDeferred, 1);
  assert.strictEqual(run1.summary.notResolvedReportsInserted, 1);

  store.reset();
  const run2 = await runProcessorScenario(store, fetchImpl);
  assert.strictEqual(run2.summary.updated, 1);
  // The same durable report key is reused on retry.
  assert.strictEqual(run2.summary.notResolvedReportsInserted, 0);
  assert.strictEqual(store.reportKeys.size, 1);
});

test("scenario 13: concurrent prevention - second startJob rejected", async () => {
  const pool = {};
  const store = {
    tryAcquireJobLock: async () => ({ verify: async () => true, release: async () => {} }),
    createJob: async () => {},
    finishJob: async () => {},
    getWebhookUrls: async () => [],
    recoverStaleInProgress: async () => 0,
    claimBatch: async () => [],
    deferNumber: async () => true,
    finalizeNumber: async () => ({ outcome: "not_found", insertedRows: 0, insertedNotResolved: 0 }),
  };

  const runner = createWebhookJobRunner({ pool, store });

  const r1 = await runner.startJob({ triggerType: "manual", triggeredBy: "admin" });
  assert.strictEqual(r1.started, true);
  assert.ok(r1.jobId);

  const r2 = await runner.startJob({ triggerType: "manual", triggeredBy: "admin" });
  assert.strictEqual(r2.started, false);
  assert.strictEqual(r2.reason, "already_running");

  await runner.abort();
});

test("scenario 4/15: date formats flow through processor to webhook payload", async () => {
  const store = createMockStore({
    webhooks: ["https://w.example.com"],
    claimBatches: [
      [baseRow(1, "31-12-2025"), baseRow(2, "2025-12-31T23:59:59Z")],
      [],
    ],
  });
  const bodies = [];
  const fetchImpl = (url, opts) => {
    bodies.push(JSON.parse(opts.body));
    return Promise.resolve(new MockResponse(200, jsonBody({ status: true, data: [] })));
  };

  const { summary } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.selected, 2);
  assert.strictEqual(bodies[0].uccDate, "31-12-2025 00:00:00");
  assert.strictEqual(bodies[1].uccDate, "31-12-2025 23:59:59");
});

test("scenario: MM/DD/YY dates are normalized in every webhook payload", async () => {
  const samples = [
    ["12/25/26", "25-12-2026 00:00:00"],
    ["12/23/26", "23-12-2026 00:00:00"],
    ["12/24/26", "24-12-2026 00:00:00"],
    ["12/22/26", "22-12-2026 00:00:00"],
    ["12/13/26", "13-12-2026 00:00:00"],
    ["12/17/26", "17-12-2026 00:00:00"],
    ["12/18/26", "18-12-2026 00:00:00"],
  ];
  const rows = samples.map(([date], index) => baseRow(index + 1, date));
  const store = createMockStore({
    webhooks: ["https://w1.example.com", "https://w2.example.com"],
    claimBatches: [rows, []],
  });
  const requests = [];
  const fetchImpl = (url, opts) => {
    requests.push({ url, body: JSON.parse(opts.body) });
    return Promise.resolve(new MockResponse(200, jsonBody({ status: true, data: [] })));
  };

  const { summary } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.selected, rows.length);
  assert.strictEqual(summary.invalidDates, 0);
  assert.strictEqual(requests.length, rows.length * 2);

  const expectedByNumber = new Map(
    rows.map((row, index) => [row.mobile_number, samples[index][1]]),
  );
  const urls = new Set();

  for (const request of requests) {
    urls.add(request.url);
    assert.ok(expectedByNumber.has(request.body.number));
    assert.strictEqual(
      request.body.uccDate,
      expectedByNumber.get(request.body.number),
    );
  }

  assert.deepStrictEqual([...urls].sort(), [
    "https://w1.example.com",
    "https://w2.example.com",
  ]);
});

test("scenario: false from one webhook and records from another -> updated", async () => {
  const firstUrl = "https://first.example.com";
  const secondUrl = "https://second.example.com";
  const record = {
    userId: "1",
    username: "alice",
    emailid: "a@x.com",
    servernumber: "S1",
    number: "9999999999",
  };
  const store = createMockStore({
    webhooks: [firstUrl, secondUrl],
    claimBatches: [[baseRow(1)], []],
  });
  const requests = [];
  const fetchImpl = (url) => {
    requests.push(url);
    const payload = url === firstUrl
      ? { status: false }
      : { status: true, data: [record] };
    return Promise.resolve(new MockResponse(200, jsonBody(payload)));
  };

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.updated, 1);
  assert.strictEqual(summary.notFound, 0);
  assert.strictEqual(summary.notResolvedReportsInserted, 1);
  assert.strictEqual(summary.webhookFailures, 0);
  assert.strictEqual(calls.finalizeNumber[0].allWebhooksSucceeded, true);
  assert.strictEqual(calls.finalizeNumber[0].records.length, 1);
  assert.deepStrictEqual(new Set(requests), new Set([firstUrl, secondUrl]));
});

test("scenario: true with empty records is a valid no-match", async () => {
  const store = createMockStore({
    webhooks: ["https://w1.example.com", "https://w2.example.com"],
    claimBatches: [[baseRow(1)], []],
  });
  const fetchImpl = makeFetch([
    { status: 200, body: jsonBody({ status: true, data: [] }) },
    { status: 200, body: jsonBody({ status: false }) },
  ]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.notFound, 1);
  assert.strictEqual(summary.notResolvedReportsInserted, 0);
  assert.strictEqual(summary.failedDeferred, 0);
  assert.deepStrictEqual(calls.finalizeNumber[0].records, []);
});

test("scenario: all technical failures keep the source retryable", async () => {
  const store = createMockStore({
    webhooks: ["https://w1.example.com", "https://w2.example.com"],
    claimBatches: [[baseRow(1)], []],
  });
  const fetchImpl = makeFetch([
    { status: 500, body: "first failure" },
    { status: 500, body: "second failure" },
  ]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.failedDeferred, 1);
  assert.strictEqual(summary.notFound, 0);
  assert.strictEqual(summary.webhookFailures, 2);
  assert.strictEqual(calls.finalizeNumber[0].allWebhooksSucceeded, false);
  assert.deepStrictEqual(calls.finalizeNumber[0].records, []);
});

test("scenario: malformed response remains retryable", async () => {
  const store = createMockStore({
    webhooks: ["https://w1.example.com", "https://w2.example.com"],
    claimBatches: [[baseRow(1)], []],
  });
  const fetchImpl = makeFetch([
    { status: 200, body: jsonBody({ status: true, data: [{}] }) },
    { status: 200, body: jsonBody({ status: false }) },
  ]);

  const { summary, calls } = await runProcessorScenario(store, fetchImpl);

  assert.strictEqual(summary.failedDeferred, 1);
  assert.strictEqual(summary.webhookFailures, 1);
  assert.strictEqual(calls.finalizeNumber[0].allWebhooksSucceeded, false);
});




