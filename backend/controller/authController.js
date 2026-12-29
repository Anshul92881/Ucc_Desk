const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const pool = require("../db");

// Login user
async function login(req, res) {
  try {
    const { username, password } = req.body || {};

    if (
      typeof username !== "string" ||
      typeof password !== "string" ||
      !username.trim() ||
      !password
    ) {
      return res.status(400).json({
        message: "Username and password are required",
      });
    }

    // Find user
    const [rows] = await pool.execute(
      `SELECT id, username, login_password, role, status
       FROM tbl_user
       WHERE username = ?`,
      [username.trim()],
    );

    if (!rows.length) {
      return res.status(401).json({
        message: "Invalid username or password",
      });
    }

    const user = rows[0];

    // Verify password
    const validPassword = await bcrypt.compare(password, user.login_password);

    if (!validPassword) {
      return res.status(401).json({
        message: "Invalid username or password",
      });
    }

    // Check account status
    if (user.status !== "active") {
      return res.status(403).json({
        message: "Your account is inactive",
      });
    }

    // Currently allow only Super Admin
    if (user.role !== "super_admin") {
      return res.status(403).json({
        message: "Access denied",
      });
    }

    // Generate JWT token
    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        role: user.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "8h",
      },
    );

    return res.json({
      message: "Login successful",
      token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
      },
    });
  } catch (error) {
    console.error("Login error:", error.message);

    return res.status(500).json({
      message: "Login failed",
    });
  }
}

// Get logged-in user profile
async function getProfile(req, res) {
  try {
    const [rows] = await pool.execute(
      `SELECT id, username, role, status
       FROM tbl_user
       WHERE id = ?
         AND status = 'active'
         AND role = 'super_admin'`,
      [req.user.id],
    );

    if (!rows.length) {
      return res.status(401).json({
        message: "User is not available",
      });
    }

    return res.json({
      message: "Profile fetched successfully",
      user: rows[0],
    });
  } catch (error) {
    console.error("Profile error:", error.message);

    return res.status(500).json({
      message: "Unable to load profile",
    });
  }
}

module.exports = {
  login,
  getProfile,
};
