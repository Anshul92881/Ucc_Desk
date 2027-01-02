const express = require("express");
const multer = require("multer");

const authenticateToken = require("../middleware/authMiddleware");

const {
  uploadUccFile,
  getUccFiles,
  downloadUccFile,
  getUccNumbers,
  getResolvedUccNumbers,
  getUnresolvedUccNumbers,
} = require("../controller/uccUploadController");

const router = express.Router();

// Excel upload configuration
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 10 * 1024 * 1024,
    files: 1,
  },
});

// Upload Excel file
router.post("/upload", authenticateToken, upload.single("file"), uploadUccFile);

// Get uploaded files
router.get("/files", authenticateToken, getUccFiles);

// Download original Excel file
router.get("/files/:id/download", authenticateToken, downloadUccFile);

// Get uploaded complaint numbers
router.get("/files/:id/numbers", authenticateToken, getUccNumbers);

// Get resolved complaints
router.get("/files/:id/resolved", authenticateToken, getResolvedUccNumbers);

// Get unresolved complaints
router.get("/files/:id/unresolved", authenticateToken, getUnresolvedUccNumbers);

// Handle Multer errors
router.use((error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    return res.status(400).json({
      message:
        error.code === "LIMIT_FILE_SIZE"
          ? "File size must be 10 MB or less"
          : "Invalid file upload",
    });
  }

  next(error);
});

module.exports = router;
