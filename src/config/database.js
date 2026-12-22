import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

// Postgres in the ERP database (AWS RDS), schema `website`.
// Connects as the limited `website_app` login, which can only INSERT
// into website.contact_messages (see db/setup.sql).

const required = ["DB_HOST", "DB_USER", "DB_PASSWORD", "DB_NAME"];

// TLS to RDS, verified against the AWS RDS CA bundle shipped in this folder.
const caPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "rds-global-bundle.pem");

export const pool = new pg.Pool({
  host: process.env.DB_HOST?.trim(),
  port: Number(process.env.DB_PORT || 5432),
  user: process.env.DB_USER?.trim(),
  password: process.env.DB_PASSWORD?.trim(),
  database: process.env.DB_NAME?.trim(),
  ssl: process.env.NODE_ENV === "test" ? false : { rejectUnauthorized: true, ca: fs.readFileSync(caPath, "utf8") },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

// An idle client losing its connection (RDS restart/failover) must not crash the process.
pool.on("error", (err) => console.error("PostgreSQL idle client error:", err.message));

export const isDbUp = async () => {
  try {
    await pool.query("SELECT 1");
    return true;
  } catch {
    return false;
  }
};

const connectDB = async () => {
  const missing = required.filter((k) => !process.env[k]?.trim());
  if (missing.length) {
    console.error(`Missing database settings: ${missing.join(", ")} (see .env.example).`);
    process.exit(1);
  }
  try {
    await pool.query("SELECT 1");
    console.log("PostgreSQL connected");
  } catch (err) {
    console.error("PostgreSQL connection error:", err.message);
    process.exit(1);
  }
};

export default connectDB;
