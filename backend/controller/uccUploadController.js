const XLSX = require("xlsx");
const fs = require("fs/promises");
const path = require("path");
const { randomBytes } = require("crypto");

const pool = require("../db");

const uploadDirectory = path.join(__dirname, "../uploads");

// Required Excel columns
const excelColumns = [
  "did number",
  "complaint received number",
  "start date",
  "unique ref no",
  "complaint date",
  "complaint_id",
  "ucc date",
  "action date",
  "dnd status",
  "dnd activation time",
  "voc",
];

// Normalize Excel column names
function normalizeHeader(value) {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// 1. Upload Excel file
async function uploadUccFile(req, res) {
  let connection;
  let savedPath;
  let committed = false;

  try {
    const uccName = String(req.body?.ucc_name ?? "").trim();

    // Validate required fields
    if (!uccName || !req.file) {
      return res.status(400).json({
        message: "UCC name and Excel file are required",
      });
    }

    if (uccName.length > 200) {
      return res.status(400).json({
        message: "UCC name must not exceed 200 characters",
      });
    }

    // Validate file extension
    const ext = path.extname(req.file.originalname).toLowerCase();

    if (![".xls", ".xlsx"].includes(ext)) {
      return res.status(400).json({
        message: "Only XLS and XLSX files are allowed",
      });
    }

    // Check duplicate UCC name
    const [existing] = await pool.execute(
      "SELECT id FROM tbl_ucc_data WHERE ucc_name = ?",
      [uccName],
    );

    if (existing.length > 0) {
      return res.status(409).json({
        message: "UCC name already exists",
      });
    }

    // Read Excel workbook
    let workbook;

    try {
      workbook = XLSX.read(req.file.buffer, {
        type: "buffer",
        cellText: true,
        cellDates: false,
      });
    } catch {
      return res.status(400).json({
        message: "Invalid Excel file",
      });
    }

    // Get first worksheet
    const sheetName = workbook.SheetNames[0];

    if (!sheetName) {
      return res.status(400).json({
        message: "Excel worksheet not found",
      });
    }

    const sheet = workbook.Sheets[sheetName];

    // Convert Excel sheet into rows
    const sheetRows = XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      defval: "",
      raw: false,
      blankrows: false,
      range: 0,
    });

    if (!sheetRows.length) {
      return res.status(400).json({
        message: "Excel file is empty",
      });
    }

    // Read Excel column headers
    const headers = Object.create(null);

    sheetRows[0].forEach((value, index) => {
      const name = normalizeHeader(value);

      if (name) {
        headers[name] = index;
      }
    });

    // Check required columns
    const missing = excelColumns.filter((name) => headers[name] === undefined);

    if (missing.length > 0) {
      return res.status(400).json({
        message: `Missing Excel columns: ${missing.join(", ")}`,
      });
    }

    // Extract only required Excel columns
    const records = sheetRows
      .slice(1)
      .map((row) =>
        excelColumns.map((name) => String(row[headers[name]] ?? "").trim()),
      )
      .filter((row) => row.some(Boolean));

    if (!records.length) {
      return res.status(400).json({
        message: "Excel file has no data rows",
      });
    }

    // Check complaint number
    if (records.some((row) => !row[1])) {
      return res.status(400).json({
        message: "A complaint received number is missing",
      });
    }

    // Extract complaint numbers
    const complaintNumbers = records.map((row) => row[1]);

    // Check duplicate complaint numbers within Excel
    const uniqueNumbers = new Set();
    const duplicateNumbers = new Set();

    for (const number of complaintNumbers) {
      if (uniqueNumbers.has(number)) {
        duplicateNumbers.add(number);
      }

      uniqueNumbers.add(number);
    }

    if (duplicateNumbers.size > 0) {
      return res.status(400).json({
        message: `Duplicate complaint numbers in Excel: ${[
          ...duplicateNumbers,
        ].join(", ")}`,
      });
    }

    // Check complaint numbers already available in database
    const batchSize = 1000;

    for (let i = 0; i < complaintNumbers.length; i += batchSize) {
      const batch = complaintNumbers.slice(i, i + batchSize);

      const placeholders = batch.map(() => "?").join(",");

      const [existingNumbers] = await pool.execute(
        `SELECT DISTINCT mobile_number
         FROM tbl_ucc_number
         WHERE mobile_number IN (${placeholders})`,
        batch,
      );

      if (existingNumbers.length > 0) {
        return res.status(409).json({
          message: `Complaint numbers already exist: ${existingNumbers
            .map((row) => row.mobile_number)
            .join(", ")}`,
        });
      }
    }

    // Create uploads directory
    await fs.mkdir(uploadDirectory, {
      recursive: true,
    });

    // Generate short unique filename
    const storedName = `${randomBytes(6).toString("hex")}${ext}`;

    const filePath = path.join(uploadDirectory, storedName);

    const dbFilePath = `uploads/${storedName}`;

    // Save original Excel file
    const fileHandle = await fs.open(filePath, "wx");

    savedPath = filePath;

    try {
      await fileHandle.writeFile(req.file.buffer);
    } finally {
      await fileHandle.close();
    }

    // Start database transaction
    connection = await pool.getConnection();

    await connection.beginTransaction();

    // Save uploaded file details
    const [result] = await connection.execute(
      `INSERT INTO tbl_ucc_data
        (
          ucc_name,
          file_name,
          file_path,
          status,
          uploaded_count
        )
       VALUES (?, ?, ?, ?, ?)`,
      [
        uccName,
        req.file.originalname,
        dbFilePath,
        "processing",
        records.length,
      ],
    );

    const fileId = result.insertId;

    // Save complaint records
    for (const row of records) {
      await connection.execute(
        `INSERT INTO tbl_ucc_number
          (
            ucc_file_id,
            did_number,
            mobile_number,
            start_date,
            unique_ref_no,
            complaint_date,
            complaint_id,
            ucc_date,
            action_date,
            dnd_status,
            dnd_activation_time,
            voc
          )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [fileId, ...row],
      );
    }

    // Mark file as completed
    await connection.execute(
      `UPDATE tbl_ucc_data
       SET status = 'completed'
       WHERE id = ?`,
      [fileId],
    );

    await connection.commit();

    committed = true;

    return res.status(201).json({
      message: "UCC file uploaded successfully",
      file_id: fileId,
      uploaded_count: records.length,
    });
  } catch (error) {
    // Rollback database changes
    if (connection && !committed) {
      await connection.rollback().catch(console.error);
    }

    // Remove file if upload fails
    if (savedPath && !committed) {
      await fs.unlink(savedPath).catch(console.error);
    }

    // Handle duplicate database entries
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        message: "UCC name or complaint number already exists",
      });
    }

    console.error("UCC upload error:", error.message);

    return res.status(500).json({
      message: "UCC upload failed",
    });
  } finally {
    connection?.release();
  }
}

// 2. Get all uploaded files
async function getUccFiles(req, res) {
  try {
    const [rows] = await pool.execute(`
      SELECT
        id,
        ucc_name,
        file_name,
        file_path,
        uploaded_at,
        status,
        uploaded_count
      FROM tbl_ucc_data
      ORDER BY ucc_name DESC
    `);

    return res.json(rows);
  } catch (error) {
    console.error("File list error:", error.message);

    return res.status(500).json({
      message: "Unable to load files",
    });
  }
}

// 3. Download original Excel file
async function downloadUccFile(req, res) {
  try {
    const { id } = req.params;

    const [rows] = await pool.execute(
      `SELECT file_name, file_path
       FROM tbl_ucc_data
       WHERE id = ?`,
      [id],
    );

    if (!rows.length || !rows[0].file_path) {
      return res.status(404).json({
        message: "File not found",
      });
    }

    const filePath = path.join(
      uploadDirectory,
      path.basename(rows[0].file_path),
    );

    return res.download(filePath, path.basename(rows[0].file_name), (error) => {
      if (!error) return;

      console.error("Download error:", error.message);

      if (!res.headersSent) {
        return res.status(error.status === 404 ? 404 : 500).json({
          message: "Download failed",
        });
      }

      res.destroy(error);
    });
  } catch (error) {
    console.error("Download error:", error.message);

    return res.status(500).json({
      message: "Download failed",
    });
  }
}

// 4. Get uploaded complaint numbers
async function getUccNumbers(req, res) {
  try {
    const { id } = req.params;

    const [rows] = await pool.execute(
      `SELECT *
       FROM tbl_ucc_number
       WHERE ucc_file_id = ?
       ORDER BY id`,
      [id],
    );

    return res.json(rows);
  } catch (error) {
    console.error("Number list error:", error.message);

    return res.status(500).json({
      message: "Unable to load numbers",
    });
  }
}

// 5. Get resolved complaints
async function getResolvedUccNumbers(req, res) {
  try {
    const { id } = req.params;

    const [rows] = await pool.execute(
      `SELECT
          r.id,
          r.ucc_file_id,
          r.ucc_id,
          r.mobile_number,
          r.ucc_date,
          n.complaint_id,
          r.username,
          r.email_id,
          r.user_id,
          r.server_name,
          r.status
       FROM tbl_ucc_report r

       LEFT JOIN tbl_ucc_number n
         ON r.ucc_id = n.id
         AND r.ucc_file_id = n.ucc_file_id

       WHERE r.ucc_file_id = ?
         AND r.status = 'resolved'

       ORDER BY r.id DESC`,
      [id],
    );

    return res.json(rows);
  } catch (error) {
    console.error("Resolved complaints error:", error.message);

    return res.status(500).json({
      message: "Unable to load resolved complaints",
    });
  }
}

// 6. Get unresolved complaints
async function getUnresolvedUccNumbers(req, res) {
  try {
    const { id } = req.params;

    const [rows] = await pool.execute(
      `SELECT
          r.id,
          r.ucc_file_id,
          r.ucc_id,
          r.mobile_number,
          r.ucc_date,
          n.complaint_id,
          r.username,
          r.email_id,
          r.user_id,
          r.server_name,
          r.status
       FROM tbl_ucc_report r

       LEFT JOIN tbl_ucc_number n
         ON r.ucc_id = n.id
         AND r.ucc_file_id = n.ucc_file_id

       WHERE r.ucc_file_id = ?
         AND r.status = 'not_resolved'

       ORDER BY r.id DESC`,
      [id],
    );

    return res.json(rows);
  } catch (error) {
    console.error("Unresolved complaints error:", error.message);

    return res.status(500).json({
      message: "Unable to load unresolved complaints",
    });
  }
}

// Export controllers
module.exports = {
  uploadUccFile,
  getUccFiles,
  downloadUccFile,
  getUccNumbers,
  getResolvedUccNumbers,
  getUnresolvedUccNumbers,
};
