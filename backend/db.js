require("dotenv").config();

const mysql = require("mysql2/promise");

// Create MySQL connection pool
const pool = mysql.createPool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT) || 3306,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
  waitForConnections: true,
  connectionLimit: 10,
  // MySQL 8.4 uses caching_sha2_password; backend talks to MySQL only over
  // the private Docker network, so retrieving the RSA key is acceptable.
  allowPublicKeyRetrieval: true,
});

module.exports = pool;
