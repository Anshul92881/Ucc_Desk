const { normalizeUccDate } = require("../utils/uccDate");
const { callWebhook } = require("./webhookClient");
const { logEvent } = require("../utils/logEvent");

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));

  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;

      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  });

  await Promise.all(workers);
  return results;
}

function emptyDelta() {
  return {
    resolved: 0,
    notFound: 0,
    failedDeferred: 0,
    reportsInserted: 0,
    resolvedReportsInserted: 0,
    notResolvedReportsInserted: 0,
    webhookFailures: 0,
    webhookTimeouts: 0,
    invalidDates: 0,
  };
}

async function runWebhookJob({
  jobId,
  store,
  fetchImpl = globalThis.fetch,
  config = {},
  logger = console,
  sleep = defaultSleep,
  lease = null,
  isAborted = () => false,
}) {
  const cfg = {
    batchSize: 100,
    concurrency: 2,
    timeoutMs: 15000,
    maxRetries: 2,
    retryDelayMs: 500,
    requestDelayMs: 250,
    ...config,
  };

  const summary = {
    webhookCount: 0,
    selected: 0,
    resolved: 0,
    notFound: 0,
    failedDeferred: 0,
    batches: 0,
    reportsInserted: 0,
    resolvedReportsInserted: 0,
    notResolvedReportsInserted: 0,
    webhookFailures: 0,
    webhookTimeouts: 0,
    invalidDates: 0,
  };

  // Check webhook availability before touching any statuses (including stale
  // in_progress recovery and row claims).
  const webhooks = await store.getWebhookUrls();
  summary.webhookCount = webhooks.length;

  if (webhooks.length === 0) {
    logEvent(
      logger,
      "warn",
      "[ucc-webhook] no webhook URLs configured; exiting without changing statuses",
      { jobId },
    );
    return summary;
  }

  const recoveredRows = await store.recoverStaleInProgress();

  if (recoveredRows > 0) {
    logEvent(logger, "warn", "[ucc-webhook] recovered stale in_progress rows", {
      jobId,
      recoveredRows,
    });
  }

  async function processRow(row) {
    const delta = emptyDelta();
    const dateResult = normalizeUccDate(row.ucc_date);

    if (!dateResult.valid) {
      try {
        await store.deferNumber(jobId, row.id);
      } catch (error) {
        logEvent(logger, "error", "[ucc-webhook] failed to defer row", {
          jobId,
          numberId: row.id,
          errorCode: error?.code ?? null,
        });
      }

      logEvent(
        logger,
        "warn",
        "[ucc-webhook] invalid UCC date; row left retryable",
        { jobId, numberId: row.id, reason: dateResult.reason },
      );

      delta.invalidDates += 1;
      delta.failedDeferred += 1;
      return delta;
    }

    const mobileNumber = String(row.mobile_number ?? "").trim();

    if (!mobileNumber) {
      try {
        await store.deferNumber(jobId, row.id);
      } catch (error) {
        logEvent(logger, "error", "[ucc-webhook] failed to defer row", {
          jobId,
          numberId: row.id,
          errorCode: error?.code ?? null,
        });
      }

      logEvent(
        logger,
        "warn",
        "[ucc-webhook] missing mobile number; row left retryable",
        { jobId, numberId: row.id },
      );

      delta.failedDeferred += 1;
      return delta;
    }

    const records = [];
    let allWebhooksSucceeded = true;

    for (let index = 0; index < webhooks.length; index += 1) {
      if (cfg.requestDelayMs > 0) {
        await sleep(cfg.requestDelayMs);
      }

      const callResult = await callWebhook({
        url: webhooks[index],
        number: mobileNumber,
        uccDate: dateResult.normalized,
        fetchImpl,
        timeoutMs: cfg.timeoutMs,
        maxRetries: cfg.maxRetries,
        retryDelayMs: cfg.retryDelayMs,
        sleep,
      });

      if (!callResult.ok) {
        allWebhooksSucceeded = false;
        delta.webhookFailures += 1;
        delta.webhookTimeouts += callResult.timeoutCount || 0;

        logEvent(logger, "warn", "[ucc-webhook] webhook request failed", {
          jobId,
          numberId: row.id,
          webhookIndex: index,
          errorType: callResult.errorType,
          httpStatus: callResult.httpStatus ?? null,
          attempts: callResult.attempts,
          timeoutCount: callResult.timeoutCount || 0,
        });
      } else {
        records.push(...callResult.records);
      }
    }

    const outcome = await store.finalizeNumber({
      jobId,
      row,
      normalizedDate: dateResult.normalized,
      records,
      allWebhooksSucceeded,
    });

    if (outcome.outcome === "resolved") {
      delta.resolved += 1;
    } else if (outcome.outcome === "not_found") {
      delta.notFound += 1;
    } else if (outcome.outcome === "deferred") {
      delta.failedDeferred += 1;
    } else if (outcome.outcome === "lost") {
      logEvent(
        logger,
        "warn",
        "[ucc-webhook] row ownership lost; result discarded",
        { jobId, numberId: row.id },
      );
    }

    delta.reportsInserted += outcome.insertedRows || 0;
    delta.resolvedReportsInserted += outcome.insertedResolved || 0;
    delta.notResolvedReportsInserted += outcome.insertedNotResolved || 0;
    return delta;
  }

  async function safeProcessRow(row) {
    try {
      return await processRow(row);
    } catch (error) {
      try {
        await store.deferNumber(jobId, row.id);
      } catch {
        // Row stays in_progress and is recovered by the next job that holds
        // the exclusive processing lock.
      }

      logEvent(
        logger,
        "error",
        "[ucc-webhook] row processing failed; left retryable",
        {
          jobId,
          numberId: row.id,
          errorCode: error?.code ?? null,
          errorName: error?.name ?? null,
        },
      );

      const delta = emptyDelta();
      delta.failedDeferred += 1;
      return delta;
    }
  }

  let afterId = 0;

  while (true) {
    if (isAborted()) {
      logEvent(logger, "warn", "[ucc-webhook] job aborted before next batch", {
        jobId,
      });
      break;
    }

    if (lease && typeof lease.verify === "function") {
      const held = await lease.verify();

      if (!held) {
        const error = new Error("Processing lock lost");
        error.code = "LOCK_LOST";
        throw error;
      }
    }

    const batch = await store.claimBatch(jobId, afterId, cfg.batchSize);

    if (batch.length === 0) break;

    summary.batches += 1;
    summary.selected += batch.length;

    const batchResults = await runWithConcurrency(
      batch,
      cfg.concurrency,
      safeProcessRow,
    );

    for (const delta of batchResults) {
      summary.resolved += delta.resolved;
      summary.notFound += delta.notFound;
      summary.failedDeferred += delta.failedDeferred;
      summary.reportsInserted += delta.reportsInserted;
      summary.resolvedReportsInserted += delta.resolvedReportsInserted;
      summary.notResolvedReportsInserted += delta.notResolvedReportsInserted;
      summary.webhookFailures += delta.webhookFailures;
      summary.webhookTimeouts += delta.webhookTimeouts;
      summary.invalidDates += delta.invalidDates;
    }

    afterId = batch[batch.length - 1].id;

    logEvent(logger, "info", "[ucc-webhook] batch complete", {
      jobId,
      batch: summary.batches,
      claimed: batch.length,
      selected: summary.selected,
      resolved: summary.resolved,
      notFound: summary.notFound,
      failedDeferred: summary.failedDeferred,
      reportsInserted: summary.reportsInserted,
      webhookFailures: summary.webhookFailures,
      invalidDates: summary.invalidDates,
    });
  }

  return summary;
}

module.exports = { runWebhookJob, runWithConcurrency };
