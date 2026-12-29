const pool = require("../db");

// 1. Get user-wise UCC report
async function getUccReport(req, res) {
  try {
    const { month } = req.query;

    if (!month || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({
        message: "Select valid month and year",
      });
    }

    const startDate = `${month}-01`;

    const [rows] = await pool.execute(
      `SELECT
          MAX(r.username) AS username,
          MAX(r.email_id) AS email_id,
          r.user_id,
          r.server_name,
          COUNT(CASE WHEN r.status = 'not_resolved' THEN 1 END)
            AS complaint_count,
          COUNT(CASE WHEN r.status = 'resolved' THEN 1 END)
            AS resolved_count
       FROM tbl_ucc_report r
       INNER JOIN tbl_ucc_data d
         ON r.ucc_file_id = d.id
       WHERE d.uploaded_at >= ?
         AND d.uploaded_at < DATE_ADD(?, INTERVAL 1 MONTH)
       GROUP BY r.user_id, r.server_name
       ORDER BY complaint_count DESC`,
      [startDate, startDate],
    );

    return res.json(rows);
  } catch (error) {
    console.error("UCC report error:", error.message);

    return res.status(500).json({
      message: "Unable to load UCC report",
    });
  }
}

// 2. Get selected user's complaints
async function getUserComplaints(req, res) {
  try {
    const { month, user_id, server_name, view } = req.query;

    if (
      !month ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      !user_id ||
      !server_name ||
      !["pending", "resolved"].includes(view)
    ) {
      return res.status(400).json({
        message: "Invalid report filters",
      });
    }

    const startDate = `${month}-01`;

    const status = view === "resolved" ? "resolved" : "not_resolved";

    const [rows] = await pool.execute(
      `SELECT r.*
       FROM tbl_ucc_report r
       INNER JOIN tbl_ucc_data d
         ON r.ucc_file_id = d.id
       WHERE r.user_id = ?
         AND r.server_name = ?
         AND r.status = ?
         AND d.uploaded_at >= ?
         AND d.uploaded_at < DATE_ADD(?, INTERVAL 1 MONTH)
       ORDER BY r.id DESC`,
      [user_id, server_name, status, startDate, startDate],
    );

    return res.json(rows);
  } catch (error) {
    console.error("User complaints error:", error.message);

    return res.status(500).json({
      message: "Unable to load complaints",
    });
  }
}

// 3. Resolve selected complaints
async function resolveComplaints(req, res) {
  try {
    const { month, user_id, server_name, ids } = req.body || {};

    if (
      !month ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) ||
      !user_id ||
      !server_name
    ) {
      return res.status(400).json({
        message: "Invalid report filters",
      });
    }

    if (
      !Array.isArray(ids) ||
      ids.length === 0 ||
      ids.some((id) => !Number.isInteger(id) || id <= 0)
    ) {
      return res.status(400).json({
        message: "Select complaints to resolve",
      });
    }

    const startDate = `${month}-01`;
    const placeholders = ids.map(() => "?").join(",");

    const [result] = await pool.execute(
      `UPDATE tbl_ucc_report r
       INNER JOIN tbl_ucc_data d
         ON r.ucc_file_id = d.id
       SET r.status = 'resolved'
       WHERE r.id IN (${placeholders})
         AND r.user_id = ?
         AND r.server_name = ?
         AND r.status = 'not_resolved'
         AND d.uploaded_at >= ?
         AND d.uploaded_at < DATE_ADD(?, INTERVAL 1 MONTH)`,
      [...ids, user_id, server_name, startDate, startDate],
    );

    return res.json({
      message: "Complaints resolved successfully",
      updated_count: result.affectedRows,
    });
  } catch (error) {
    console.error("Resolve complaints error:", error.message);

    return res.status(500).json({
      message: "Unable to resolve complaints",
    });
  }
}

// Export controllers
module.exports = {
  getUccReport,
  getUserComplaints,
  resolveComplaints,
};
