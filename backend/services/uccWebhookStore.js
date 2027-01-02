// MySQL-backed storage and coordination for UCC webhook processing.
// Uses a server-wide MySQL named lock (safe across backend instances) plus
// transactional row claiming with FOR UPDATE SKIP LOCKED and job-id fencing.

// Keep the legacy dedupe-key format so existing report rows remain deduplicated.
// The key is only a uniqueness identifier; it does not control report status.
const { buildReportDedupeKey } = require("../utils/uccDedupe");

const PROCESSING_LOCK_NAME = "ucc_desk_webhook_processing";

async function fetchWebhookEndpoints(pool) {
  const [rows] = await pool.execute(
    "SELECT id, webhook_url FROM tbl_ucc_webhook ORDER BY id ASC",
  );

  return rows.map((row) => ({ id: row.id, url: row.webhook_url }));
}

function wasInserted(result) {
  // MySQL can report affectedRows=1 for a no-op ON DUPLICATE KEY update.
  // A new auto-increment insert has a non-zero insertId; a duplicate does not.
  if (result.insertId === undefined) return result.affectedRows === 1;
  return result.affectedRows === 1 && Number(result.insertId) > 0;
}

function createWebhookStore(pool) {
  return {
    // Acquire the exclusive processing lock without waiting. Returns a lease
    // or null when another job (in this or another backend instance) runs.
    async tryAcquireJobLock() {
      const connection = await pool.getConnection();

      try {
        const [rows] = await connection.query(
          "SELECT GET_LOCK(?, 0) AS acquired",
          [PROCESSING_LOCK_NAME],
        );

        if (Number(rows[0]?.acquired) !== 1) {
          connection.release();
          return null;
        }

        let released = false;

        return {
          async verify() {
            if (released) return false;

            const [check] = await connection.query(
              "SELECT IS_USED_LOCK(?) = CONNECTION_ID() AS held",
              [PROCESSING_LOCK_NAME],
            );

            return Number(check[0]?.held) === 1;
          },
          async release() {
            if (released) return;
            released = true;

            try {
              await connection.query("SELECT RELEASE_LOCK(?)", [
                PROCESSING_LOCK_NAME,
              ]);
            } finally {
              connection.release();
            }
          },
        };
      } catch (error) {
        connection.release();
        throw error;
      }
    },

    async createJob({ jobId, triggerType, triggeredBy, startedAt }) {
      await pool.execute(
        `INSERT INTO tbl_ucc_processing_job
           (job_id, trigger_type, triggered_by, status, started_at)
         VALUES (?, ?, ?, 'running', ?)`,
        [jobId, triggerType, triggeredBy ?? null, startedAt],
      );
    },

    async finishJob(jobId, status, completedAt, summary) {
      await pool.execute(
        `UPDATE tbl_ucc_processing_job
         SET status = ?, completed_at = ?, summary = ?
         WHERE job_id = ?`,
        [status, completedAt, summary ? JSON.stringify(summary) : null, jobId],
      );
    },

    async getWebhookEndpoints() {
      return fetchWebhookEndpoints(pool);
    },

    async getWebhookUrls() {
      const endpoints = await fetchWebhookEndpoints(pool);
      return endpoints.map((endpoint) => endpoint.url);
    },

    // Called only after acquiring the exclusive job lock, so any row still
    // marked in_progress belongs to a dead/abandoned run and is retryable.
    async recoverStaleInProgress() {
      const [result] = await pool.execute(
        `UPDATE tbl_ucc_number
         SET status = 'not_updated',
             processing_job_id = NULL,
             processing_started_at = NULL
         WHERE status = 'in_progress'`,
      );

      return result.affectedRows;
    },

    async claimBatch(jobId, afterId, limit) {
      const connection = await pool.getConnection();

      try {
        await connection.beginTransaction();

        const [rows] = await connection.execute(
          `SELECT id, ucc_file_id, mobile_number, ucc_date, status
           FROM tbl_ucc_number
           WHERE status = 'not_updated'
             AND id > ?
           ORDER BY id ASC
           LIMIT ?
           FOR UPDATE SKIP LOCKED`,
          [afterId, limit],
        );

        if (rows.length > 0) {
          const placeholders = rows.map(() => "?").join(",");
          const ids = rows.map((row) => row.id);

          const [result] = await connection.execute(
            `UPDATE tbl_ucc_number
             SET status = 'in_progress',
                 processing_job_id = ?,
                 processing_started_at = NOW()
             WHERE id IN (${placeholders})
               AND status = 'not_updated'`,
            [jobId, ...ids],
          );

          if (result.affectedRows !== rows.length) {
            throw new Error("UCC batch claim conflict");
          }
        }

        await connection.commit();

        return rows.map((row) => ({
          ...row,
          status: "in_progress",
          processing_job_id: jobId,
        }));
      } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
      } finally {
        connection.release();
      }
    },

    async deferNumber(jobId, numberId) {
      const [result] = await pool.execute(
        `UPDATE tbl_ucc_number
         SET status = 'not_updated',
             processing_job_id = NULL,
             processing_started_at = NULL
         WHERE id = ?
           AND status = 'in_progress'
           AND processing_job_id = ?`,
        [numberId, jobId],
      );

      return result.affectedRows > 0;
    },

    // Persist matching reports and the final source state atomically. Successful
    // records are retained even when another webhook has a technical failure;
    // the source is then returned to not_updated for a safe retry.
    async finalizeNumber({
      jobId,
      row,
      normalizedDate,
      records = [],
      allWebhooksSucceeded,
    }) {
      const connection = await pool.getConnection();

      try {
        await connection.beginTransaction();

        const [sourceRows] = await connection.execute(
          `SELECT id, ucc_file_id, did_number, mobile_number, ucc_date, status, processing_job_id
           FROM tbl_ucc_number
           WHERE id = ?
           FOR UPDATE`,
          [row.id],
        );

        const source = sourceRows[0];

        if (
          !source ||
          source.status !== "in_progress" ||
          source.processing_job_id !== jobId
        ) {
          await connection.rollback();
          return {
            outcome: "lost",
            insertedRows: 0,
            insertedNotResolved: 0,
          };
        }

        let insertedNotResolved = 0;

        // did_number is the DNID source. Duplicate retries only fill a missing
        // DNID; they never overwrite an existing report's value.
        for (const record of records) {
          const dedupeKey = buildReportDedupeKey(
            source,
            normalizedDate,
            record,
          );

          const [result] = await connection.execute(
            `INSERT INTO tbl_ucc_report
               (ucc_file_id, ucc_id, mobile_number, dnid, ucc_date,
                username, email_id, user_id, server_name, status, dedupe_key)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_resolved', ?)
             ON DUPLICATE KEY UPDATE
               id = id,
               dnid = COALESCE(dnid, ?)`,
            [
              source.ucc_file_id,
              source.id,
              source.mobile_number,
              source.did_number ?? null,
              normalizedDate,
              record.username,
              record.emailid,
              record.userId,
              record.servernumber,
              dedupeKey,
              source.did_number ?? null,
            ],
          );

          if (wasInserted(result)) {
            insertedNotResolved += 1;
          }
        }

        const finalStatus = !allWebhooksSucceeded
          ? "not_updated"
          : records.length > 0
            ? "updated"
            : "not_found";

        const [updateResult] = await connection.execute(
          `UPDATE tbl_ucc_number
           SET status = ?,
               processing_job_id = NULL,
               processing_started_at = NULL
           WHERE id = ?
             AND status = 'in_progress'
             AND processing_job_id = ?`,
          [finalStatus, source.id, jobId],
        );

        if (updateResult.affectedRows !== 1) {
          throw new Error("Failed to update UCC number status");
        }

        await connection.commit();

        return {
          outcome: finalStatus === "not_updated" ? "deferred" : finalStatus,
          insertedRows: insertedNotResolved,
          insertedNotResolved,
        };
      } catch (error) {
        await connection.rollback().catch(() => {});
        throw error;
      } finally {
        connection.release();
      }
    },
  };
}

module.exports = { createWebhookStore, PROCESSING_LOCK_NAME };
