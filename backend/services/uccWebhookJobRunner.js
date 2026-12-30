const crypto = require("crypto");

const {
  loadWebhookProcessingConfig,
} = require("../config/webhookProcessing");
const { createWebhookStore } = require("./uccWebhookStore");
const { runWebhookJob } = require("./uccWebhookProcessor");
const { logEvent } = require("../utils/logEvent");

function createWebhookJobRunner({
  pool,
  store = null,
  fetchImpl = globalThis.fetch,
  config = loadWebhookProcessingConfig(),
  logger = console,
  sleep,
  randomUUID = () => crypto.randomUUID(),
} = {}) {
  const webhookStore = store || createWebhookStore(pool);
  let activeJob = null;

  async function runJobLifecycle(jobState) {
    const { jobId, startedAt, lease } = jobState;
    let finalStatus = "completed";
    let summary = null;

    try {
      try {
        summary = await runWebhookJob({
          jobId,
          store: webhookStore,
          fetchImpl,
          config,
          logger,
          sleep,
          lease,
          isAborted: () => jobState.aborted,
        });
      } catch (error) {
        finalStatus = "failed";
        logEvent(logger, "error", "[ucc-webhook] job failed", {
          jobId,
          errorCode: error?.code ?? null,
          errorName: error?.name ?? null,
        });
      }

      const completedAt = new Date();

      try {
        await webhookStore.finishJob(jobId, finalStatus, completedAt, summary);
      } catch (error) {
        logEvent(
          logger,
          "error",
          "[ucc-webhook] failed to record job completion",
          { jobId, errorCode: error?.code ?? null },
        );
      }

      logEvent(
        logger,
        finalStatus === "completed" ? "info" : "error",
        "[ucc-webhook] job completed",
        {
          jobId,
          status: finalStatus,
          startedAt: startedAt.toISOString(),
          completedAt: completedAt.toISOString(),
          durationMs: completedAt.getTime() - startedAt.getTime(),
          webhookCount: summary?.webhookCount ?? 0,
          selected: summary?.selected ?? 0,
          resolved: summary?.resolved ?? 0,
          notFound: summary?.notFound ?? 0,
          failedDeferred: summary?.failedDeferred ?? 0,
          reportsInserted: summary?.reportsInserted ?? 0,
          resolvedReportsInserted: summary?.resolvedReportsInserted ?? 0,
          notResolvedReportsInserted:
            summary?.notResolvedReportsInserted ?? 0,
          webhookFailures: summary?.webhookFailures ?? 0,
          webhookTimeouts: summary?.webhookTimeouts ?? 0,
          invalidDates: summary?.invalidDates ?? 0,
          batches: summary?.batches ?? 0,
        },
      );
    } finally {
      try {
        await lease.release();
      } catch (error) {
        logEvent(
          logger,
          "error",
          "[ucc-webhook] failed to release processing lock",
          { jobId, errorCode: error?.code ?? null },
        );
      }

      if (activeJob && activeJob.jobId === jobId) {
        activeJob = null;
      }
    }
  }

  async function startJob({ triggerType, triggeredBy = null }) {
    if (activeJob) {
      return { started: false, reason: "already_running" };
    }

    const lease = await webhookStore.tryAcquireJobLock();

    if (!lease) {
      return { started: false, reason: "already_running" };
    }

    // Re-check in case another caller in this process won the race while the
    // DB lock request was pending.
    if (activeJob) {
      await lease.release().catch(() => {});
      return { started: false, reason: "already_running" };
    }

    const jobId = randomUUID();
    const startedAt = new Date();

    try {
      await webhookStore.createJob({ jobId, triggerType, triggeredBy, startedAt });
    } catch (error) {
      await lease.release().catch(() => {});
      throw error;
    }

    const jobState = {
      jobId,
      startedAt,
      lease,
      aborted: false,
      promise: null,
    };

    activeJob = jobState;

    logEvent(logger, "info", "[ucc-webhook] job started", {
      jobId,
      triggerType,
      triggeredBy: triggeredBy ?? null,
      startedAt: startedAt.toISOString(),
      batchSize: config.batchSize,
      concurrency: config.concurrency,
    });

    jobState.promise = runJobLifecycle(jobState).catch((error) => {
      logEvent(logger, "error", "[ucc-webhook] unexpected job lifecycle error", {
        jobId,
        errorCode: error?.code ?? null,
      });

      if (activeJob && activeJob.jobId === jobId) {
        activeJob = null;
      }
    });

    return { started: true, jobId, status: "running" };
  }

  function abort() {
    if (!activeJob) return Promise.resolve();
    activeJob.aborted = true;
    return activeJob.promise || Promise.resolve();
  }

  return {
    startJob,
    abort,
    isRunning: () => Boolean(activeJob),
  };
}

module.exports = { createWebhookJobRunner };
