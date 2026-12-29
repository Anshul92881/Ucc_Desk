const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const pool = require("../db");

const router = express.Router();

// Login API
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    // Check required fields
    if (
      typeof username !== "string" ||
      !username.trim() ||
      typeof password !== "string" ||
      !password
    ) {
      return res.status(400).json({
        message: "Username and password are required",
      });
    }

    // Find the user in the database
    const [users] = await pool.query(
      "select * from tbl_user where username = ?",
      [username.trim()],
    );

    // Check if the user exists
    if (users.length === 0) {
      return res.status(401).json({
        message: "Invalid username or password",
      });
    }

    const user = users[0];

    // Check user status
    if (user.status !== "active") {
      return res.status(403).json({
        message: "Account is inactive",
      });
    }

    // Verify the password
    const isMatch = await bcrypt.compare(password, user.login_password);

    if (!isMatch) {
      return res.status(401).json({
        message: "Invalid username or password",
      });
    }

    // Generate a login token
    const token = jwt.sign(
      {
        id: user.id,
        role: user.role,
      },
      process.env.JWT_SECRET,
      {
        expiresIn: "3h",
      },
    );

    return res.status(200).json({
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
      message: "Internal server error",
    });
  }
});

module.exports = router;
