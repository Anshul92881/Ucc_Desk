// Idempotent, additive schema migration for daily UCC webhook processing.
// Runs automatically on backend startup; only adds columns/tables/indexes,
// updates the status column default, and backfills the new report dnid column.
// No other existing report values are modified.

const MIGRATION_LOCK_NAME = "ucc_desk_schema_migration";

async function columnExists(connection, tableName, columnName) {
  const [rows] = await connection.execute(
    `SELECT 1
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
     LIMIT 1`,
    [tableName, columnName],
  );

  return rows.length > 0;
}

async function indexExists(connection, tableName, indexName) {
  const [rows] = await connection.execute(
    `SELECT 1
     FROM information_schema.STATISTICS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND INDEX_NAME = ?
     LIMIT 1`,
    [tableName, indexName],
  );

  return rows.length > 0;
}

async function migrateSchema(pool, logger = console) {
  const connection = await pool.getConnection();

  try {
    const [lockRows] = await connection.query(
      "SELECT GET_LOCK(?, 30) AS acquired",
      [MIGRATION_LOCK_NAME],
    );

    if (Number(lockRows[0]?.acquired) !== 1) {
      throw new Error("Timed out waiting for schema migration lock");
    }

    try {
      await connection.query(`
        CREATE TABLE IF NOT EXISTS tbl_ucc_processing_job (
          job_id VARCHAR(64) PRIMARY KEY,
          trigger_type VARCHAR(20) NOT NULL,
          triggered_by VARCHAR(100) NULL,
          status VARCHAR(20) NOT NULL DEFAULT 'running',
          started_at DATETIME NOT NULL,
          completed_at DATETIME NULL,
          summary LONGTEXT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
      `);

      if (
        !(await columnExists(connection, "tbl_ucc_number", "processing_job_id"))
      ) {
        await connection.query(
          "ALTER TABLE tbl_ucc_number ADD COLUMN processing_job_id VARCHAR(64) NULL",
        );
      }

      if (
        !(await columnExists(
          connection,
          "tbl_ucc_number",
          "processing_started_at",
        ))
      ) {
        await connection.query(
          "ALTER TABLE tbl_ucc_number ADD COLUMN processing_started_at DATETIME NULL",
        );
      }

      if (!(await columnExists(connection, "tbl_ucc_report", "dedupe_key"))) {
        await connection.query(
          "ALTER TABLE tbl_ucc_report ADD COLUMN dedupe_key VARCHAR(64) NULL",
        );
      }

      if (!(await columnExists(connection, "tbl_ucc_report", "dnid"))) {
        await connection.query(
          "ALTER TABLE tbl_ucc_report ADD COLUMN dnid VARCHAR(20) NULL",
        );
      }

      // ucc_id references tbl_ucc_number.id. Also match ucc_file_id so a
      // malformed or legacy report can never be backfilled from another file.
      await connection.query(
        `UPDATE tbl_ucc_report r
         INNER JOIN tbl_ucc_number n
           ON n.id = r.ucc_id
          AND n.ucc_file_id = r.ucc_file_id
         SET r.dnid = n.did_number
         WHERE r.dnid IS NULL`,
      );

      if (
        !(await indexExists(
          connection,
          "tbl_ucc_report",
          "uq_tbl_ucc_report_dedupe",
        ))
      ) {
        await connection.query(
          "ALTER TABLE tbl_ucc_report ADD UNIQUE KEY uq_tbl_ucc_report_dedupe (dedupe_key)",
        );
      }

      const [statusColumns] = await connection.execute(
        `SELECT COLUMN_DEFAULT AS default_value
         FROM information_schema.COLUMNS
         WHERE TABLE_SCHEMA = DATABASE()
           AND TABLE_NAME = 'tbl_ucc_number'
           AND COLUMN_NAME = 'status'
         LIMIT 1`,
      );

      const currentDefault = String(
        statusColumns[0]?.default_value ?? "",
      ).replace(/^'|'$/g, "");

      if (currentDefault !== "not_updated") {
        await connection.query(
          "ALTER TABLE tbl_ucc_number MODIFY COLUMN status VARCHAR(50) NOT NULL DEFAULT 'not_updated'",
        );
      }

      logger.info?.("[ucc-webhook] schema migration verified");
    } finally {
      await connection
        .query("SELECT RELEASE_LOCK(?)", [MIGRATION_LOCK_NAME])
        .catch(() => {});
    }
  } finally {
    connection.release();
  }
}

module.exports = { migrateSchema, MIGRATION_LOCK_NAME };
