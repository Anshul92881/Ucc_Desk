// In-memory mock of uccWebhookStore for processor unit tests.
// Records all calls so tests can assert behaviour without MySQL.

function createMockStore(options = {}) {
  const {
    webhooks = [],
    recoverCount = 0,
    deferFailIds = new Set(),
    finalizeFailIds = new Set(),
    claimBatches = [],
  } = options;

  const calls = {
    getWebhookUrls: [],
    recoverStaleInProgress: [],
    claimBatch: [],
    deferNumber: [],
    finalizeNumber: [],
  };

  let claimIndex = 0;

  return {
    calls,
    reset() {
      calls.getWebhookUrls.length = 0;
      calls.recoverStaleInProgress.length = 0;
      calls.claimBatch.length = 0;
      calls.deferNumber.length = 0;
      calls.finalizeNumber.length = 0;
      claimIndex = 0;
    },

    async getWebhookUrls() {
      calls.getWebhookUrls.push({ at: Date.now() });
      return [...webhooks];
    },

    async recoverStaleInProgress() {
      calls.recoverStaleInProgress.push({ at: Date.now() });
      return recoverCount;
    },

    async claimBatch(jobId, afterId, limit) {
      calls.claimBatch.push({ jobId, afterId, limit, at: Date.now() });

      const batch = (claimBatches[claimIndex] || []).map((row) => ({
        ...row,
        status: "in_progress",
        processing_job_id: jobId,
      }));
      claimIndex += 1;
      return batch;
    },

    async deferNumber(jobId, numberId) {
      calls.deferNumber.push({ jobId, numberId, at: Date.now() });

      if (deferFailIds.has(numberId)) {
        throw new Error("defer failed");
      }

      return true;
    },

    async finalizeNumber(args) {
      calls.finalizeNumber.push({ ...args, at: Date.now() });

      if (finalizeFailIds.has(args.row.id)) {
        throw new Error("finalize failed");
      }

      const { records, allWebhooksSucceeded } = args;

      // Any webhook failure -> deferred (number stays retryable).
      if (!allWebhooksSucceeded) {
        return {
          outcome: "deferred",
          insertedRows: 0,
          insertedResolved: 0,
          insertedNotResolved: 0,
        };
      }

      const hasResolved = records.length > 0;

      return {
        outcome: hasResolved ? "resolved" : "not_found",
        insertedRows: records.length + (!hasResolved ? 1 : 0),
        insertedResolved: records.length,
        insertedNotResolved: !hasResolved ? 1 : 0,
      };
    },
  };
}

module.exports = { createMockStore };
