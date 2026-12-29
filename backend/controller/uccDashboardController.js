const pool = require("../db");

// Get dashboard summary
async function getDashboardSummary(req, res) {
  try {
    const { month } = req.query;

    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
      return res.status(400).json({
        message: "Valid month and year are required",
      });
    }

    const startDate = `${month}-01`;

    // Total complaints and updated complaints
    const [complaints] = await pool.execute(
      `SELECT
          COUNT(n.id) AS total_complaints,
          COUNT(
            CASE WHEN n.status = 'updated' THEN 1 END
          ) AS updated_complaints
       FROM tbl_ucc_number n
       INNER JOIN tbl_ucc_data d
         ON n.ucc_file_id = d.id
       WHERE d.uploaded_at >= ?
         AND d.uploaded_at < DATE_ADD(?, INTERVAL 1 MONTH)`,
      [startDate, startDate],
    );

    // Resolved complaints
    const [resolved] = await pool.execute(
      `SELECT
          COUNT(DISTINCT r.ucc_id) AS resolved_complaints
       FROM tbl_ucc_report r
       INNER JOIN tbl_ucc_data d
         ON r.ucc_file_id = d.id
       WHERE r.status = 'resolved'
         AND d.uploaded_at >= ?
         AND d.uploaded_at < DATE_ADD(?, INTERVAL 1 MONTH)`,
      [startDate, startDate],
    );

    return res.json({
      total_complaints: complaints[0].total_complaints,
      updated_complaints: complaints[0].updated_complaints,
      resolved_complaints: resolved[0].resolved_complaints,
    });
  } catch (error) {
    console.error("Dashboard error:", error.message);

    return res.status(500).json({
      message: "Unable to load dashboard",
    });
  }
}

module.exports = {
  getDashboardSummary,
};
