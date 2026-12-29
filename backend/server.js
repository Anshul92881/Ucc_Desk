require("dotenv").config();

const express = require("express");
const cors = require("cors");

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

// Start server
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
