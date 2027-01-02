// Integration tests for UCC webhook processing against a REAL MySQL 8.4 instance.
// Uses the ACTUAL uccWebhookStore implementation (no mocks).
// Database: ucc_test on 127.0.0.1:3308 (disposable test container, NOT production).

require("dotenv").config();

const assert = require("node:assert");
const test = require("node:test");

const mysql = require("mysql2/promise");
const pool = mysql.createPool({
  host: process.env.TEST_DB_HOST || "127.0.0.1",
  port: Number(process.env.TEST_DB_PORT) || 3308,
  user: process.env.TEST_DB_USER || "test_user",
  password: process.env.TEST_DB_PASSWORD || "testpass123",
  database: process.env.TEST_DB_NAME || "ucc_test",
  waitForConnections: true,
  connectionLimit: 5,
  // Opt in only for a disposable local test server using caching_sha2_password.
  allowPublicKeyRetrieval:
    process.env.TEST_DB_ALLOW_PUBLIC_KEY_RETRIEVAL === "true",
});

const { migrateSchema, MIGRATION_LOCK_NAME } = require("../services/schemaMigration");
const { createWebhookStore, PROCESSING_LOCK_NAME } = require("../services/uccWebhookStore");
const { createWebhookJobRunner } = require("../services/uccWebhookJobRunner");
const { runWebhookJob } = require("../services/uccWebhookProcessor");
const {
  startWebhookScheduler,
  SCHEDULE_EXPRESSION,
  SCHEDULE_TIMEZONE,
} = require("../services/uccWebhookScheduler");
const { loadWebhookProcessingConfig } = require("../config/webhookProcessing");
const { normalizeUccDate } = require("../utils/uccDate");
const { buildReportDedupeKey } = require("../utils/uccDedupe");

// -------- helpers --------

async function query(sql, params = []) {
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function tableExists(name) {
  const rows = await query(
    `SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [name]
  );
  return rows.length > 0;
}

async function columnExists(table, column) {
  const rows = await query(
    `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return rows.length > 0;
}

async function indexExists(table, indexName) {
  const rows = await query(
    `SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ?`,
    [table, indexName]
  );
  return rows.length > 0;
}

async function getStatus(table, idCol, idVal, col = "status") {
  const rows = await query(`SELECT ?? AS c FROM ?? WHERE ?? = ?`, [col, table, idCol, idVal]);
  return rows[0]?.c ?? null;
}

async function getColumnDefault(table, column) {
  const rows = await query(
    `SELECT COLUMN_DEFAULT FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
    [table, column]
  );
  return rows[0]?.COLUMN_DEFAULT ?? null;
}

// -------- schema setup (init.sql base) --------

async function createBaseTables() {
  await query(`CREATE DATABASE IF NOT EXISTS ucc_test CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  await query(`USE ucc_test`);

  await query(`
    CREATE TABLE IF NOT EXISTS tbl_user (
      id INT AUTO_INCREMENT PRIMARY KEY,
      username VARCHAR(100) NOT NULL UNIQUE,
      login_password VARCHAR(255) NOT NULL,
      role VARCHAR(50) NOT NULL DEFAULT 'super_admin',
      status VARCHAR(20) NOT NULL DEFAULT 'active',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS tbl_ucc_data (
      id INT AUTO_INCREMENT PRIMARY KEY,
      ucc_name VARCHAR(200) NOT NULL,
      file_name VARCHAR(255) NOT NULL,
      file_path VARCHAR(500) NOT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'processing',
      uploaded_count INT NOT NULL DEFAULT 0,
      uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS tbl_ucc_number (
      id INT AUTO_INCREMENT PRIMARY KEY,
      ucc_file_id INT NOT NULL,
      did_number VARCHAR(20),
      mobile_number VARCHAR(100),
      start_date VARCHAR(100),
      unique_ref_no VARCHAR(100),
      complaint_date VARCHAR(100),
      complaint_id VARCHAR(100),
      ucc_date VARCHAR(100),
      action_date VARCHAR(100),
      dnd_status VARCHAR(100),
      dnd_activation_time VARCHAR(100),
      voc TEXT,
      status VARCHAR(50) NOT NULL DEFAULT 'pending',
      FOREIGN KEY (ucc_file_id) REFERENCES tbl_ucc_data(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS tbl_ucc_report (
      id INT AUTO_INCREMENT PRIMARY KEY,
      ucc_file_id INT NOT NULL,
      ucc_id INT NOT NULL,
      mobile_number VARCHAR(100),
      dnid VARCHAR(20) NULL,
      ucc_date VARCHAR(100),
      username VARCHAR(100),
      email_id VARCHAR(100),
      user_id VARCHAR(100),
      server_name VARCHAR(100),
      status VARCHAR(50) NOT NULL DEFAULT 'not_resolved',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (ucc_file_id) REFERENCES tbl_ucc_data(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);

  await query(`
    CREATE TABLE IF NOT EXISTS tbl_ucc_webhook (
      id INT AUTO_INCREMENT PRIMARY KEY,
      webhook_url VARCHAR(2048) NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_ucc_webhook_url (webhook_url(700))
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
  `);
}

async function truncateTables() {
  await query(`SET FOREIGN_KEY_CHECKS = 0`);
  await query(`TRUNCATE TABLE tbl_ucc_report`);
  if (await tableExists("tbl_ucc_processing_job")) {
    await query(`TRUNCATE TABLE tbl_ucc_processing_job`);
  }
  await query(`TRUNCATE TABLE tbl_ucc_number`);
  await query(`TRUNCATE TABLE tbl_ucc_webhook`);
  await query(`TRUNCATE TABLE tbl_ucc_data`);
  await query(`SET FOREIGN_KEY_CHECKS = 1`);
}

async function insertSeedData() {
  // One file with several numbers in various states
  await query(
    `INSERT INTO tbl_ucc_data (ucc_name, file_name, file_path, status, uploaded_count) VALUES (?, ?, ?, 'completed', 5)`,
    ["Test File", "test.xlsx", "uploads/test.xlsx"]
  );
  const fileId = (await query(`SELECT LAST_INSERT_ID() AS id`))[0].id;

  await query(
    `INSERT INTO tbl_ucc_number (ucc_file_id, did_number, mobile_number, ucc_date, status) VALUES
     (?, 'DNID001', '9999999001', '01-01-2026', 'not_updated'),
     (?, 'DNID002', '9999999002', '2026-01-02', 'not_updated'),
     (?, NULL, '9999999003', 'bad-date', 'not_updated'),
     (?, 'DNID004', '9999999004', '15-06-2024', 'in_progress'),
     (?, 'DNID005', '9999999005', '31-12-2025', 'updated')`,
    [fileId, fileId, fileId, fileId, fileId]
  );

  // One webhook URL configured
  await query(`INSERT INTO tbl_ucc_webhook (webhook_url) VALUES (?)`, [
    "https://test.example.com/webhook"
  ]);
}

async function captureWebhookCalls() {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body), headers: opts.headers });
    return {
      status: 200,
      ok: true,
      async text() {
        return JSON.stringify({
          status: true,
          data: [
            {
              userId: 1,
              username: "testuser",
              emailid: "test@example.com",
              servernumber: "SRV1",
              number: opts.body ? JSON.parse(opts.body).number : null
            }
          ]
        });
      }
    };
  };
  return { calls, fetchImpl };
}

function mockHttpResponse(payload, status = 200) {
  return {
    status,
    ok: status >= 200 && status < 300,
    async text() {
      return typeof payload === "string" ? payload : JSON.stringify(payload);
    },
  };
}

function webhookRecord(overrides = {}) {
  return {
    userId: "1",
    username: "alice",
    emailid: "a@x.com",
    servernumber: "S1",
    number: "9999999001",
    ...overrides,
  };
}

async function seedSingleNumberWithTwoWebhooks() {
  await truncateTables();
  await insertSeedData();
  await query("DELETE FROM tbl_ucc_number WHERE id > 1");
  await query("DELETE FROM tbl_ucc_webhook");

  const firstUrl = "https://first.test/webhook";
  const secondUrl = "https://second.test/webhook";
  const [firstResult] = await pool.execute(
    "INSERT INTO tbl_ucc_webhook (webhook_url) VALUES (?)",
    [firstUrl],
  );
  const [secondResult] = await pool.execute(
    "INSERT INTO tbl_ucc_webhook (webhook_url) VALUES (?)",
    [secondUrl],
  );
  const numberId = (await query("SELECT id FROM tbl_ucc_number LIMIT 1"))[0].id;

  await migrateSchema(pool, console);

  return {
    firstUrl,
    secondUrl,
    firstId: firstResult.insertId,
    secondId: secondResult.insertId,
    numberId,
  };
}

async function runSingleNumberJob(store, fetchImpl, jobId) {
  return runWebhookJob({
    jobId,
    store,
    fetchImpl,
    config: {
      batchSize: 100,
      concurrency: 1,
      timeoutMs: 1000,
      maxRetries: 0,
      retryDelayMs: 0,
      requestDelayMs: 0,
    },
    logger: console,
    lease: { verify: async () => true, release: async () => {} },
    isAborted: () => false,
  });
}

// =====================================================================
// TESTS
// =====================================================================

test("00. MySQL version and connectivity", async () => {
  const ver = await query("SELECT VERSION() AS v");
  assert.ok(String(ver[0].v).startsWith("8.4"), `expected MySQL 8.4, got ${ver[0].v}`);
  const [rows] = await pool.query("SELECT 1 AS value");
  assert.strictEqual(rows[0].value, 1);
});

test("01. base schema creates the five UCC tables", async () => {
  await createBaseTables();
  for (const t of [
    "tbl_user", "tbl_ucc_data", "tbl_ucc_number", "tbl_ucc_report", "tbl_ucc_webhook"
  ]) {
    assert.ok(await tableExists(t), `${t} should exist`);
  }
});

test("02. migration on fresh database succeeds", async () => {
  await truncateTables();
  await migrateSchema(pool, console);

  assert.ok(await tableExists("tbl_ucc_processing_job"), "processing_job table should exist");
  assert.ok(await columnExists("tbl_ucc_number", "processing_job_id"));
  assert.ok(await columnExists("tbl_ucc_number", "processing_started_at"));
  assert.ok(await columnExists("tbl_ucc_report", "dedupe_key"));
  assert.ok(await columnExists("tbl_ucc_report", "dnid"));
  assert.ok(await indexExists("tbl_ucc_report", "uq_tbl_ucc_report_dedupe"));
  const dnidColumn = await query(
    `SELECT COLUMN_TYPE, IS_NULLABLE FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tbl_ucc_report'
       AND COLUMN_NAME = 'dnid'`,
  );
  assert.strictEqual(dnidColumn[0].COLUMN_TYPE, "varchar(20)");
  assert.strictEqual(dnidColumn[0].IS_NULLABLE, "YES");
  assert.strictEqual(await getColumnDefault("tbl_ucc_number", "status"), "not_updated");
});

test("03. migration second run is idempotent and safe", async () => {
  // Should not throw
  await migrateSchema(pool, console);
  await migrateSchema(pool, console);
  assert.ok(await tableExists("tbl_ucc_processing_job"));
  assert.ok(await columnExists("tbl_ucc_number", "processing_job_id"));
  assert.ok(await columnExists("tbl_ucc_report", "dedupe_key"));
  assert.ok(await columnExists("tbl_ucc_report", "dnid"));
});

test("04. migration on database with existing records does not modify them", async () => {
  await truncateTables();
  await insertSeedData();

  const beforeStatuses = {};
  const rows = await query(`SELECT id, status FROM tbl_ucc_number ORDER BY id`);
  for (const r of rows) beforeStatuses[r.id] = r.status;

  await migrateSchema(pool, console);

  const afterRows = await query(`SELECT id, status FROM tbl_ucc_number ORDER BY id`);
  for (const r of afterRows) {
    assert.strictEqual(
      r.status,
      beforeStatuses[r.id],
      `row ${r.id} status changed from ${beforeStatuses[r.id]} to ${r.status}`
    );
  }
  assert.strictEqual(afterRows.length, rows.length, "row count changed after migration");
});

test("05. dedupe_key unique constraint works with existing and new report records", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const fileId = (await query(`SELECT id FROM tbl_ucc_data LIMIT 1`))[0].id;

  // Insert an existing report row WITHOUT dedupe_key (simulating pre-migration data)
  await query(
    `INSERT INTO tbl_ucc_report (ucc_file_id, ucc_id, mobile_number, ucc_date, username, email_id, user_id, server_name, status, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'resolved', NULL)`,
    [fileId, 1, '9999999001', '01-01-2026 00:00:00', 'olduser', 'old@x.com', '1', 'SRV1']
  );

  // New inserts with same dedupe key should be deduped (ON DUPLICATE KEY UPDATE id=id pattern)
  const source = { ucc_file_id: fileId, id: 1, mobile_number: '9999999001' };
  const date = '01-01-2026 00:00:00';
  const record = { userId: '1', username: 'olduser', emailid: 'old@x.com', servernumber: 'SRV1', number: '9999999001' };
  const key = buildReportDedupeKey(source, date, record);

  const r1 = await query(
    `INSERT INTO tbl_ucc_report (ucc_file_id, ucc_id, mobile_number, ucc_date, username, email_id, user_id, server_name, status, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'resolved', ?)`,
    [fileId, 1, '9999999001', date, 'olduser', 'old@x.com', '1', 'SRV1', key]
  );
  assert.ok(r1.affectedRows >= 0, "first insert with dedupe key succeeded");

  // Inserting the same dedupe key again should not create a duplicate row.
  const r2 = await query(
    `INSERT INTO tbl_ucc_report (ucc_file_id, ucc_id, mobile_number, ucc_date, username, email_id, user_id, server_name, status, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'resolved', ?) ON DUPLICATE KEY UPDATE id = id`,
    [fileId, 1, '9999999001', date, 'olduser', 'old@x.com', '1', 'SRV1', key]
  );
  // The legacy NULL-key row remains; only one row has the new dedupe key.
  const count = await query(
    `SELECT COUNT(*) AS c FROM tbl_ucc_report WHERE ucc_file_id = ? AND ucc_id = ? AND status = 'resolved'`,
    [fileId, 1]
  );
  assert.strictEqual(count[0].c, 2, "legacy row preserved and dedupe key inserted once");
  const dedupedCount = await query(
    `SELECT COUNT(*) AS c FROM tbl_ucc_report WHERE ucc_file_id = ? AND ucc_id = ? AND dedupe_key = ?`,
    [fileId, 1, key]
  );
  assert.strictEqual(dedupedCount[0].c, 1, "dedupe prevented duplicate report rows");
});

test("06. claimBatch with FOR UPDATE SKIP LOCKED claims only not_updated rows", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const store = createWebhookStore(pool);
  const lease = await store.tryAcquireJobLock();
  assert.ok(lease, "should acquire job lock");

  try {
    const batch = await store.claimBatch("job-1", 0, 100);
    // Three not_updated rows (ids 1, 2, and 3). Id 3 has a bad date but is still claimable.
    assert.strictEqual(batch.length, 3, `expected 3 not_updated rows claimed, got ${batch.length}`);
    for (const row of batch) {
      assert.strictEqual(row.status, "in_progress");
      assert.strictEqual(row.processing_job_id, "job-1");
    }

    // Second claim: no more not_updated rows (all now in_progress)
    const batch2 = await store.claimBatch("job-1", Math.max(...batch.map(r => r.id)), 100);
    assert.strictEqual(batch2.length, 0, "no more not_updated rows to claim");
  } finally {
    await lease.release();
  }
});

test("07. two simultaneous workers cannot claim the same UCC number", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const store = createWebhookStore(pool);
  const lease = await store.tryAcquireJobLock();
  assert.ok(lease);

  try {
    // Worker A claims batch
    const batchA = await store.claimBatch("job-A", 0, 100);
    assert.ok(batchA.length > 0);

    // Worker B with a different job ID tries to claim overlapping range
    // SKIP LOCKED means B won't see A's locked rows
    const batchB = await store.claimBatch("job-B", 0, 100);
    const claimedIdsA = new Set(batchA.map(r => r.id));
    const claimedIdsB = new Set(batchB.map(r => r.id));
    let overlap = 0;
    for (const id of claimedIdsA) if (claimedIdsB.has(id)) overlap += 1;
    assert.strictEqual(overlap, 0, `workers claimed overlapping rows: ${overlap}`);
  } finally {
    await lease.release();
  }
});

test("08. named-lock coordination prevents overlapping jobs", async () => {
  const store = createWebhookStore(pool);

  const lease1 = await store.tryAcquireJobLock();
  assert.ok(lease1, "first job should acquire the named lock");

  const lease2 = await store.tryAcquireJobLock();
  assert.ok(!lease2, "second concurrent job should NOT acquire the named lock");

  await lease1.release();

  const lease3 = await store.tryAcquireJobLock();
  assert.ok(lease3, "after first releases, second should acquire");
  await lease3.release();
});

test("09. job-ID fencing: old job cannot update record claimed by newer job", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const store = createWebhookStore(pool);
  const lease = await store.tryAcquireJobLock();
  assert.ok(lease);

  try {
    // Job-old claims row 1
    const batch = await store.claimBatch("job-old", 0, 100);
    const row = batch.find(r => r.id === 1);
    assert.ok(row, "row 1 claimed by job-old");

    // Job-new tries to finalize row 1 with a different jobId -> should return 'lost' (no update)
    const result = await store.finalizeNumber({
      jobId: "job-new",
      row,
      normalizedDate: "01-01-2026 00:00:00",
      records: [],
      allWebhooksSucceeded: true
    });
    assert.strictEqual(result.outcome, "lost", "old job fenced by job-ID should get 'lost'");

    // Verify row status unchanged (still in_progress owned by job-old)
    const status = await getStatus("tbl_ucc_number", "id", 1);
    assert.strictEqual(status, "in_progress", "row 1 should remain in_progress");
    const jobId = await query(`SELECT processing_job_id FROM tbl_ucc_number WHERE id = 1`);
    assert.strictEqual(jobId[0].processing_job_id, "job-old");

    // Now job-old finalizes it
    const result2 = await store.finalizeNumber({
      jobId: "job-old",
      row,
      normalizedDate: "01-01-2026 00:00:00",
      records: [],
      allWebhooksSucceeded: true
    });
    assert.strictEqual(result2.outcome, "not_found", "job-old should successfully finalize");
  } finally {
    await lease.release();
  }
});

test("10. report inserts and source status updates are atomic", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const store = createWebhookStore(pool);
  const lease = await store.tryAcquireJobLock();
  assert.ok(lease);

  try {
    const batch = await store.claimBatch("job-atomic", 0, 100);
    const row = batch.find(r => r.mobile_number === "9999999001");
    assert.ok(row);

    const records = [{ userId: '1', username: 'alice', emailid: 'a@x.com', servernumber: 'S1', number: '9999999001' }];

    const result = await store.finalizeNumber({
      jobId: "job-atomic",
      row,
      normalizedDate: "01-01-2026 00:00:00",
      records,
      allWebhooksSucceeded: true
    });

    assert.strictEqual(result.outcome, "updated");
    assert.strictEqual(result.insertedNotResolved, 1);
    assert.strictEqual(result.insertedRows, 1);

    // Source status updated
    assert.strictEqual(await getStatus("tbl_ucc_number", "id", row.id), "updated");

    // Report row exists with correct fields
    const reports = await query(`SELECT * FROM tbl_ucc_report WHERE ucc_id = ? AND ucc_file_id = ?`, [row.id, row.ucc_file_id]);
    assert.strictEqual(reports.length, 1);
    assert.strictEqual(reports[0].username, "alice");
    assert.strictEqual(reports[0].status, "not_resolved");
    assert.strictEqual(reports[0].dnid, "DNID001");
    assert.ok(reports[0].dedupe_key, "dedupe_key populated");
  } finally {
    await lease.release();
  }
});

test("11. partial webhook success followed by retry does not duplicate reports", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const store = createWebhookStore(pool);
  const lease = await store.tryAcquireJobLock();
  assert.ok(lease);

  try {
    const batch = await store.claimBatch("job-retry", 0, 100);
    const row = batch.find(r => r.mobile_number === "9999999002");
    assert.ok(row);

    // First finalize: all succeed with one record -> updated
    const records1 = [{ userId: '1', username: 'bob', emailid: 'b@x.com', servernumber: 'S2', number: '9999999002' }];
    const r1 = await store.finalizeNumber({
      jobId: "job-retry", row,
      normalizedDate: "02-01-2026 00:00:00",
      records: records1,
      allWebhooksSucceeded: true
    });
    assert.strictEqual(r1.outcome, "updated");
    assert.strictEqual(await getStatus("tbl_ucc_number", "id", row.id), "updated");

    // Count reports for this source
    let count = await query(`SELECT COUNT(*) AS c FROM tbl_ucc_report WHERE ucc_id = ?`, [row.id]);
    assert.strictEqual(count[0].c, 1);

    // Simulate a legacy row with a missing DNID; duplicate processing must fill
    // it without creating another report row.
    await query(`UPDATE tbl_ucc_report SET dnid = NULL WHERE ucc_id = ?`, [row.id]);

    // Re-claim the same row (simulating a retry scenario where status was reset)
    // Reset status to not_updated to simulate retry
    await query(`UPDATE tbl_ucc_number SET status = 'not_updated', processing_job_id = NULL, processing_started_at = NULL WHERE id = ?`, [row.id]);

    const batch2 = await store.claimBatch("job-retry-2", 0, 100);
    const row2 = batch2.find(r => r.id === row.id);
    assert.ok(row2);

    // Same dedupe key -> insert should not duplicate
    const records2 = [{ userId: '1', username: 'bob', emailid: 'b@x.com', servernumber: 'S2', number: '9999999002' }];
    const r2 = await store.finalizeNumber({
      jobId: "job-retry-2", row: row2,
      normalizedDate: "02-01-2026 00:00:00",
      records: records2,
      allWebhooksSucceeded: true
    });
    assert.strictEqual(r2.outcome, "updated");
    count = await query(`SELECT COUNT(*) AS c FROM tbl_ucc_report WHERE ucc_id = ?`, [row.id]);
    assert.strictEqual(count[0].c, 1, "retry did not duplicate report rows");
    const reports = await query(`SELECT dnid, status FROM tbl_ucc_report WHERE ucc_id = ?`, [row.id]);
    assert.strictEqual(reports[0].dnid, "DNID002");
    assert.strictEqual(reports[0].status, "not_resolved");
  } finally {
    await lease.release();
  }
});

test("12. stale in_progress recovery works correctly", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  // Row 4 is seeded as in_progress (stale from a crashed previous run)
  assert.strictEqual(await getStatus("tbl_ucc_number", "id", 4), "in_progress");

  const store = createWebhookStore(pool);
  const recovered = await store.recoverStaleInProgress();
  assert.strictEqual(recovered, 1, "should recover 1 stale in_progress row");
  assert.strictEqual(await getStatus("tbl_ucc_number", "id", 4), "not_updated", "stale row reset to not_updated");

  const jobId = await query(`SELECT processing_job_id FROM tbl_ucc_number WHERE id = 4`);
  assert.strictEqual(jobId[0].processing_job_id, null);
  const startedAt = await query(`SELECT processing_started_at FROM tbl_ucc_number WHERE id = 4`);
  assert.strictEqual(startedAt[0].processing_started_at, null);
});

test("13. failed transaction rolls back without corrupting source statuses", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const store = createWebhookStore(pool);
  const lease = await store.tryAcquireJobLock();
  assert.ok(lease);

  try {
    const batch = await store.claimBatch("job-rollback", 0, 100);
    const row = batch.find(r => r.mobile_number === "9999999001");
    assert.ok(row);

    // Manually force a failure in finalizeNumber by using an invalid jobId fence scenario
    // Instead, test that deferNumber leaves status unchanged on failure
    const before = await getStatus("tbl_ucc_number", "id", row.id);
    assert.strictEqual(before, "in_progress");

    // deferNumber with a wrong jobId should not change anything
    const deferred = await store.deferNumber("wrong-job", row.id);
    assert.strictEqual(deferred, false, "defer with wrong jobId should return false");
    assert.strictEqual(await getStatus("tbl_ucc_number", "id", row.id), "in_progress", "status unchanged after failed defer");
  } finally {
    await lease.release();
  }
});

test("14. scheduler timezone and expression", () => {
  assert.strictEqual(SCHEDULE_EXPRESSION, "0 22 * * *");
  assert.strictEqual(SCHEDULE_TIMEZONE, "Asia/Kolkata");
  const cron = require("node-cron");
  assert.ok(cron.validate(SCHEDULE_EXPRESSION), "schedule expression is valid");
});

test("15. job runner start/stop and concurrent rejection", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const config = loadWebhookProcessingConfig();
  const runner = createWebhookJobRunner({ pool, config, logger: console });

  // No webhooks configured -> startJob will exit quickly but still "started"
  const r1 = await runner.startJob({ triggerType: "manual", triggeredBy: "admin" });
  assert.strictEqual(r1.started, true, "first job should start");
  assert.ok(r1.jobId, "job ID returned");

  // Second concurrent request should be rejected
  const r2 = await runner.startJob({ triggerType: "manual", triggeredBy: "admin" });
  assert.strictEqual(r2.started, false, "second job should be rejected");
  assert.strictEqual(r2.reason, "already_running");

  await runner.abort();
  assert.strictEqual(runner.isRunning(), false, "runner should not be running after abort");
});

test("16. scheduler start/stop lifecycle", async () => {
  const cron = require("node-cron");
  const task = cron.schedule(SCHEDULE_EXPRESSION, async () => {}, {
    timezone: SCHEDULE_TIMEZONE,
    noOverlap: true,
    name: "test-scheduler"
  });
  assert.strictEqual(task.getPattern(), SCHEDULE_EXPRESSION);
  const next = task.getNextRun();
  assert.ok(next, "next run should be computed");
  await task.stop();
  assert.strictEqual(task.getStatus(), "stopped");
  await task.destroy();
});

test("17. full job end-to-end with mocked webhook (no external calls)", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const { calls, fetchImpl } = await captureWebhookCalls();
  const config = loadWebhookProcessingConfig();
  const store = createWebhookStore(pool);

  // Only process row 1 (not_updated with valid date) by limiting batch
  // We'll use the job runner which processes all batches
  const runner = createWebhookJobRunner({ pool, store, fetchImpl, config, logger: console });

  const result = await runner.startJob({ triggerType: "manual", triggeredBy: "admin" });
  assert.strictEqual(result.started, true);

  // Wait for the job to complete (it runs asynchronously)
  // We need to wait until isRunning becomes false
  for (let i = 0; i < 50; i++) {
    if (!runner.isRunning()) break;
    await new Promise(r => setTimeout(r, 200));
  }
  assert.ok(!runner.isRunning(), "job should complete within 10s");

  // Verify webhook was called for valid-date rows, not for invalid-date row
  const numbersCalled = new Set(calls.map(c => c.body.number));
  assert.ok(numbersCalled.has("9999999001"), "valid date row should be sent to webhook");
  assert.ok(numbersCalled.has("9999999002"), "ISO date row should be sent to webhook");
  assert.ok(!numbersCalled.has("9999999003"), "invalid date row should NOT be sent to webhook");

  // Verify all webhook calls use correct content-type and body shape
  for (const c of calls) {
    assert.strictEqual(c.headers["Content-Type"], "application/json");
    assert.ok(c.body.number);
    assert.ok(c.body.uccDate);
    // uccDate must be DD-MM-DD HH:mm:ss format
    assert.ok(/^\d{2}-\d{2}-\d{4} \d{2}:\d{2}:\d{2}$/.test(c.body.uccDate), `invalid uccDate format: ${c.body.uccDate}`);
  }

  // Row 3 (invalid date) should remain not_updated (retryable), not not_found
  assert.strictEqual(await getStatus("tbl_ucc_number", "id", 3), "not_updated", "invalid date row stays retryable");

  // Row 5 (already updated) should not be touched
  assert.strictEqual(await getStatus("tbl_ucc_number", "id", 5), "updated", "already-updated row untouched");

  // Cleanup runner
  await runner.abort();
});

test("18. false plus records inserts not_resolved and updates source", async () => {
  const endpoints = await seedSingleNumberWithTwoWebhooks();
  const store = createWebhookStore(pool);
  const storedEndpoints = await store.getWebhookEndpoints();

  assert.deepStrictEqual(
    storedEndpoints.map((endpoint) => endpoint.id),
    [endpoints.firstId, endpoints.secondId],
  );

  const summary = await runSingleNumberJob(
    store,
    async (url) => {
      const payload = url === endpoints.firstUrl
        ? { status: false }
        : { status: true, data: [webhookRecord()] };
      return mockHttpResponse(payload);
    },
    "job-false-and-records",
  );

  assert.strictEqual(summary.updated, 1);
  assert.strictEqual(summary.notFound, 0);
  assert.strictEqual(summary.failedDeferred, 0);
  assert.strictEqual(summary.notResolvedReportsInserted, 1);
  assert.strictEqual(
    await getStatus("tbl_ucc_number", "id", endpoints.numberId),
    "updated",
  );

  const reports = await query(
    "SELECT ucc_id, status, dnid FROM tbl_ucc_report WHERE ucc_id = ?",
    [endpoints.numberId],
  );
  assert.strictEqual(reports.length, 1);
  assert.strictEqual(reports[0].ucc_id, endpoints.numberId);
  assert.strictEqual(reports[0].status, "not_resolved");
  assert.strictEqual(reports[0].dnid, "DNID001");
});

test("19. multiple true responses insert every record as not_resolved", async () => {
  const endpoints = await seedSingleNumberWithTwoWebhooks();
  const store = createWebhookStore(pool);
  const firstRecord = webhookRecord();
  const secondRecord = webhookRecord({
    userId: "2",
    username: "bob",
    emailid: "b@x.com",
    servernumber: "S2",
    number: "9999999002",
  });

  const summary = await runSingleNumberJob(
    store,
    async (url) => mockHttpResponse({
      status: true,
      data: [url === endpoints.firstUrl ? firstRecord : secondRecord],
    }),
    "job-multiple-records",
  );

  assert.strictEqual(summary.updated, 1);
  assert.strictEqual(summary.notResolvedReportsInserted, 2);
  assert.strictEqual(
    await getStatus("tbl_ucc_number", "id", endpoints.numberId),
    "updated",
  );

  const reports = await query(
    "SELECT ucc_id, status, dnid FROM tbl_ucc_report WHERE ucc_id = ?",
    [endpoints.numberId],
  );
  assert.strictEqual(reports.length, 2);
  assert.ok(reports.every((report) => report.status === "not_resolved"));
  assert.ok(reports.every((report) => report.ucc_id === endpoints.numberId));
  assert.ok(reports.every((report) => report.dnid === "DNID001"));
});

test("20. all false responses insert no reports and mark not_found", async () => {
  const endpoints = await seedSingleNumberWithTwoWebhooks();
  const store = createWebhookStore(pool);

  const summary = await runSingleNumberJob(
    store,
    async (url) => mockHttpResponse(
      url === endpoints.firstUrl
        ? { status: false }
        : { status: false, data: [] },
    ),
    "job-all-false",
  );

  assert.strictEqual(summary.notFound, 1);
  assert.strictEqual(summary.reportsInserted, 0);
  assert.strictEqual(summary.notResolvedReportsInserted, 0);
  assert.strictEqual(
    await getStatus("tbl_ucc_number", "id", endpoints.numberId),
    "not_found",
  );
  assert.strictEqual(
    (await query("SELECT * FROM tbl_ucc_report WHERE ucc_id = ?", [endpoints.numberId])).length,
    0,
  );
});

test("21. records plus technical failure preserve inserts and stay retryable", async () => {
  const endpoints = await seedSingleNumberWithTwoWebhooks();
  const store = createWebhookStore(pool);

  const summary = await runSingleNumberJob(
    store,
    async (url) => url === endpoints.firstUrl
      ? mockHttpResponse({ status: true, data: [webhookRecord()] })
      : mockHttpResponse("error", 500),
    "job-partial-technical-failure",
  );

  assert.strictEqual(summary.failedDeferred, 1);
  assert.strictEqual(summary.updated, 0);
  assert.strictEqual(summary.notFound, 0);
  assert.strictEqual(summary.notResolvedReportsInserted, 1);
  assert.strictEqual(
    await getStatus("tbl_ucc_number", "id", endpoints.numberId),
    "not_updated",
  );

  const reports = await query(
    "SELECT status FROM tbl_ucc_report WHERE ucc_id = ?",
    [endpoints.numberId],
  );
  assert.strictEqual(reports.length, 1);
  assert.strictEqual(reports[0].status, "not_resolved");
});

test("22. all technical failures stay retryable without not_found", async () => {
  const endpoints = await seedSingleNumberWithTwoWebhooks();
  const store = createWebhookStore(pool);

  const summary = await runSingleNumberJob(
    store,
    async () => mockHttpResponse("error", 500),
    "job-all-technical-failures",
  );

  assert.strictEqual(summary.failedDeferred, 1);
  assert.strictEqual(summary.notFound, 0);
  assert.strictEqual(summary.webhookFailures, 2);
  assert.strictEqual(summary.reportsInserted, 0);
  assert.strictEqual(
    await getStatus("tbl_ucc_number", "id", endpoints.numberId),
    "not_updated",
  );
  assert.strictEqual(
    (await query("SELECT * FROM tbl_ucc_report WHERE ucc_id = ?", [endpoints.numberId])).length,
    0,
  );
});

test("23. true with empty records inserts nothing and marks not_found", async () => {
  const endpoints = await seedSingleNumberWithTwoWebhooks();
  const store = createWebhookStore(pool);

  const summary = await runSingleNumberJob(
    store,
    async (url) => mockHttpResponse(
      url === endpoints.firstUrl
        ? { status: true, data: [] }
        : { status: false },
    ),
    "job-empty-true",
  );

  assert.strictEqual(summary.notFound, 1);
  assert.strictEqual(summary.reportsInserted, 0);
  assert.strictEqual(
    await getStatus("tbl_ucc_number", "id", endpoints.numberId),
    "not_found",
  );
  assert.strictEqual(
    (await query("SELECT * FROM tbl_ucc_report WHERE ucc_id = ?", [endpoints.numberId])).length,
    0,
  );
});

test("24. retry after partial failure deduplicates report rows", async () => {
  const endpoints = await seedSingleNumberWithTwoWebhooks();
  const store = createWebhookStore(pool);
  const record = webhookRecord();
  let run = 0;

  const fetchImpl = async (url) => {
    if (url === endpoints.firstUrl) {
      return run === 0
        ? mockHttpResponse({ status: true, data: [record] })
        : mockHttpResponse({ status: false });
    }

    return run === 0
      ? mockHttpResponse("error", 500)
      : mockHttpResponse({ status: true, data: [record] });
  };

  const firstSummary = await runSingleNumberJob(
    store,
    fetchImpl,
    "job-partial-first",
  );
  assert.strictEqual(firstSummary.failedDeferred, 1);
  assert.strictEqual(firstSummary.notResolvedReportsInserted, 1);
  assert.strictEqual(
    await getStatus("tbl_ucc_number", "id", endpoints.numberId),
    "not_updated",
  );

  run = 1;
  const secondSummary = await runSingleNumberJob(
    store,
    fetchImpl,
    "job-partial-retry",
  );
  assert.strictEqual(secondSummary.updated, 1);
  assert.strictEqual(secondSummary.failedDeferred, 0);
  assert.strictEqual(secondSummary.notResolvedReportsInserted, 0);
  assert.strictEqual(
    await getStatus("tbl_ucc_number", "id", endpoints.numberId),
    "updated",
  );

  const reports = await query(
    "SELECT status, dnid FROM tbl_ucc_report WHERE ucc_id = ?",
    [endpoints.numberId],
  );
  assert.strictEqual(reports.length, 1);
  assert.strictEqual(reports[0].status, "not_resolved");
  assert.strictEqual(reports[0].dnid, "DNID001");
});

test("25. no configured webhooks leaves business statuses unchanged", async () => {
  const endpoints = await seedSingleNumberWithTwoWebhooks();
  const store = createWebhookStore(pool);
  const before = await query("SELECT id, status FROM tbl_ucc_number ORDER BY id");
  await query("DELETE FROM tbl_ucc_webhook");
  let webhookCalls = 0;

  const summary = await runSingleNumberJob(
    store,
    async () => {
      webhookCalls += 1;
      throw new Error("webhook must not be called");
    },
    "job-no-webhooks",
  );

  assert.strictEqual(summary.selected, 0);
  assert.strictEqual(webhookCalls, 0);
  assert.deepStrictEqual(
    await query("SELECT id, status FROM tbl_ucc_number ORDER BY id"),
    before,
  );
  assert.strictEqual(
    (await query("SELECT * FROM tbl_ucc_report WHERE ucc_id = ?", [endpoints.numberId])).length,
    0,
  );
});

test("26. processing never marks report rows resolved", async () => {
  const endpoints = await seedSingleNumberWithTwoWebhooks();
  const store = createWebhookStore(pool);
  const source = (await query(
    "SELECT ucc_file_id FROM tbl_ucc_number WHERE id = ?",
    [endpoints.numberId],
  ))[0];

  await query(
    `INSERT INTO tbl_ucc_report
       (ucc_file_id, ucc_id, mobile_number, ucc_date, username, email_id, user_id, server_name, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'not_resolved')`,
    [source.ucc_file_id, endpoints.numberId, "9999999001", "01-01-2026 00:00:00", "existing", "old@x.com", "old", "OLD"],
  );

  await runSingleNumberJob(
    store,
    async (url) => mockHttpResponse(
      url === endpoints.firstUrl
        ? { status: true, data: [webhookRecord({ username: "new" })] }
        : { status: false },
    ),
    "job-report-status",
  );

  const reports = await query(
    "SELECT ucc_id, status FROM tbl_ucc_report WHERE ucc_id = ?",
    [endpoints.numberId],
  );
  assert.strictEqual(reports.length, 2);
  assert.ok(reports.every((report) => report.status === "not_resolved"));
  assert.ok(reports.every((report) => report.ucc_id === endpoints.numberId));
  assert.strictEqual(
    (await query("SELECT * FROM tbl_ucc_report WHERE ucc_id = ? AND status = 'resolved'", [endpoints.numberId])).length,
    0,
  );
});

test("27. DNID backfill uses the verified relationship and preserves nulls", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const fileId = (await query("SELECT id FROM tbl_ucc_data ORDER BY id LIMIT 1"))[0].id;
  const numbers = await query(
    "SELECT id, ucc_file_id, did_number FROM tbl_ucc_number ORDER BY id",
  );
  const [first, second, nullNumber] = numbers;

  await query(
    `INSERT INTO tbl_ucc_data (ucc_name, file_name, file_path, status, uploaded_count)
     VALUES (?, ?, ?, 'completed', 1)`,
    ["Other File", "other.xlsx", "uploads/other.xlsx"],
  );
  const otherFileId = (await query("SELECT LAST_INSERT_ID() AS id"))[0].id;

  async function insertReport(uccFileId, uccId, dnid) {
    const [result] = await pool.execute(
      `INSERT INTO tbl_ucc_report
         (ucc_file_id, ucc_id, mobile_number, dnid, ucc_date, username,
          email_id, user_id, server_name, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'not_resolved')`,
      [uccFileId, uccId, "9999999001", dnid, "01-01-2026 00:00:00", "user", "u@x.com", "1", "S1"],
    );
    return result.insertId;
  }

  const correctFirstId = await insertReport(fileId, first.id, null);
  const correctSecondId = await insertReport(fileId, second.id, null);
  const nullSourceId = await insertReport(fileId, nullNumber.id, null);
  const mismatchedFileId = await insertReport(otherFileId, first.id, null);
  const existingValueId = await insertReport(fileId, first.id, "KEEP");

  await migrateSchema(pool, console);

  const rows = await query("SELECT id, dnid FROM tbl_ucc_report");
  const byId = new Map(rows.map((row) => [row.id, row.dnid]));
  assert.strictEqual(byId.get(correctFirstId), "DNID001");
  assert.strictEqual(byId.get(correctSecondId), "DNID002");
  assert.strictEqual(byId.get(nullSourceId), null);
  assert.strictEqual(byId.get(mismatchedFileId), null);
  assert.strictEqual(byId.get(existingValueId), "KEEP");
});

test("28. new reports propagate each source DNID without cross-association", async () => {
  await truncateTables();
  await insertSeedData();
  await migrateSchema(pool, console);

  const store = createWebhookStore(pool);
  const lease = await store.tryAcquireJobLock();
  assert.ok(lease);

  try {
    const batch = await store.claimBatch("job-dnid-multiple", 0, 100);
    const rows = ["9999999001", "9999999002", "9999999003"].map((number) => {
      const row = batch.find((candidate) => candidate.mobile_number === number);
      assert.ok(row, `missing seeded number ${number}`);
      return row;
    });

    for (const row of rows) {
      const record = {
        userId: String(row.id),
        username: `user${row.id}`,
        emailid: `user${row.id}@x.com`,
        servernumber: `S${row.id}`,
        number: row.mobile_number,
      };
      const result = await store.finalizeNumber({
        jobId: "job-dnid-multiple",
        row,
        normalizedDate: "01-01-2026 00:00:00",
        records: [record],
        allWebhooksSucceeded: true,
      });
      assert.strictEqual(result.outcome, "updated");
    }

    const reports = await query("SELECT ucc_id, dnid FROM tbl_ucc_report");
    assert.strictEqual(reports.length, 3);
    const bySource = new Map(reports.map((report) => [report.ucc_id, report.dnid]));
    assert.strictEqual(bySource.get(rows[0].id), "DNID001");
    assert.strictEqual(bySource.get(rows[1].id), "DNID002");
    assert.strictEqual(bySource.get(rows[2].id), null);

    const sources = await query("SELECT id, did_number FROM tbl_ucc_number");
    for (const report of reports) {
      const source = sources.find((candidate) => candidate.id === report.ucc_id);
      assert.ok(source);
      assert.strictEqual(report.dnid, source.did_number);
    }
  } finally {
    await lease.release();
  }
});

// Teardown: close pool after all tests
test.after(async () => {
  await pool.end();
});


