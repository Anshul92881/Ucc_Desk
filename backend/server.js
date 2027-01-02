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
const uccProcessingRoutes = require("./routes/uccProcessingRoute");

// Import middleware
const authenticateToken = require("./middleware/authMiddleware");

// Import controller
const { getProfile } = require("./controller/authController");

// Import services
const { migrateSchema } = require("./services/schemaMigration");
const { createWebhookJobRunner } = require("./services/uccWebhookJobRunner");
const { loadWebhookSchedulerConfig } = require("./config/webhookProcessing");
const {
  startWebhookScheduler,
} = require("./services/uccWebhookScheduler");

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

// UCC webhook processing manual trigger
app.use("/api/ucc/processing", uccProcessingRoutes);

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

const PORT = process.env.PORT || 5000;
let server = null;
let schedulerTask = null;
let webhookRunner = null;
let shuttingDown = false;

async function start() {
  const schedulerConfig = loadWebhookSchedulerConfig();

  console.log("[ucc-webhook] starting schema migration");
  try {
    await migrateSchema(pool);
  } catch (error) {
    console.error(
      "[ucc-webhook] schema migration failed; scheduler will not start:",
      error.message,
    );
    throw error;
  }
  console.log("[ucc-webhook] schema migration completed");

  try {
    webhookRunner = createWebhookJobRunner({ pool });
    app.locals.webhookRunner = webhookRunner;
    console.log("[ucc-webhook] job runner initialized");

    schedulerTask = startWebhookScheduler({
      runner: webhookRunner,
      config: schedulerConfig,
    });
    console.log("[ucc-webhook] scheduler initialization completed");
  } catch (error) {
    console.error(
      "[ucc-webhook] scheduler initialization failed; server will not start:",
      error.message,
    );
    throw error;
  }

  server = app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;

  console.log(`Received ${signal}. Shutting down gracefully...`);

  if (schedulerTask) {
    try {
      const stopResult = schedulerTask.stop();
      if (stopResult && typeof stopResult.catch === "function") {
        stopResult.catch(() => {});
      }
    } catch (error) {
      console.error("Scheduler stop error:", error.message);
    }
  }

  const jobDone = webhookRunner ? webhookRunner.abort() : Promise.resolve();
  const forceTimer = setTimeout(() => {
    console.error("Forced exit after graceful shutdown timeout");
    process.exit(1);
  }, 10000);

  if (!server) {
    clearTimeout(forceTimer);
    process.exit(0);
    return;
  }

  server.close(async (error) => {
    try {
      await Promise.race([
        jobDone,
        new Promise((resolve) => setTimeout(resolve, 8000)),
      ]);
    } catch {
      // Ignore job abort errors during shutdown.
    }

    clearTimeout(forceTimer);

    if (error) {
      console.error(error);
    }

    process.exit(error ? 1 : 0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

start().catch((error) => {
  console.error("Failed to start server:", error.message);
  process.exit(1);
});
