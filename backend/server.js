require("dotenv").config();

const express = require("express");
const cors = require("cors");
const pool = require("./db");

// Import routes
const authRoutes = require("./routes/authRoute");
const uccDashboardRoutes = require("./routes/uccDashboardRoute");
const uccUploadRoutes = require("./routes/uccUploadRoute");
const uccReportRoutes = require("./routes/uccReportRoute");
const uccWebhookRoutes = require("./routes/uccWebhookRoute");

// Import middleware
const authenticateToken = require("./middleware/authMiddleware");

// Import controller
const { getProfile } = require("./controller/authController");

const app = express();

app.use(cors());
app.use(express.json());

// Health check
app.get("/api", (req, res) => {
  return res.json({
    message: "UCC Desk API is running",
  });
});

// Authentication routes
app.use("/api/auth", authRoutes);

// Profile API
app.get("/api/profile", authenticateToken, getProfile);

// Dashboard routes
app.use("/api/ucc/dashboard", uccDashboardRoutes);

// UCC Upload routes
app.use("/api/ucc", uccUploadRoutes);

// UCC Report routes
app.use("/api/ucc/report", uccReportRoutes);

// Webhook routes
app.use("/api/ucc/webhooks", uccWebhookRoutes);

// Health check: verifies API and database connectivity
app.get("/api/health", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    return res.json({ status: "ok", database: "connected" });
  } catch (error) {
    return res.status(503).json({
      status: "error",
      database: "disconnected",
      message: error.message,
    });
  }
});

// Start server
const PORT = process.env.PORT || 5000;
const server = app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

function shutdown(signal) {
  console.log(`Received ${signal}. Shutting down gracefully...`);
  server.close((error) => {
    if (error) {
      console.error(error);
    }
    process.exit(error ? 1 : 0);
  });
  // Force exit if connections do not close in time
  setTimeout(() => {
    console.error("Forced exit after graceful shutdown timeout");
    process.exit(1);
  }, 10000);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
