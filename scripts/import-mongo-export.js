// One-time import of the old MongoDB "contacts" collection into Postgres.
//
// 1. Export from Atlas (Atlas UI → Collections → contacts → Export, JSON), or:
//      mongoexport --uri "<MONGO_URI>" --collection contacts --jsonArray --out contacts.json
// 2. Run as the ERP admin login (website_app can't read the table, which the
//    duplicate check needs), e.g.:
//      DB_USER=ERPadmin DB_PASSWORD=... node scripts/import-mongo-export.js contacts.json
//
// Safe to re-run: rows that already exist (same email, message and time) are skipped.
import "dotenv/config";
import fs from "node:fs";
import { pool } from "../src/config/database.js";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node scripts/import-mongo-export.js <contacts.json>");
  process.exit(1);
}

const raw = fs.readFileSync(file, "utf8").trim();
// Accept both a JSON array (--jsonArray) and one JSON document per line.
const docs = raw.startsWith("[") ? JSON.parse(raw) : raw.split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));

// Extended JSON: {"$date": "..."} or {"$date": {"$numberLong": "..."}}; fall back to the ObjectId's timestamp.
const toDate = (d) => {
  const v = d.createdAt?.$date ?? d.createdAt;
  if (v) return new Date(v.$numberLong ? Number(v.$numberLong) : v);
  const id = d._id?.$oid ?? d._id;
  return typeof id === "string" && id.length === 24 ? new Date(parseInt(id.slice(0, 8), 16) * 1000) : new Date();
};

let inserted = 0;
let skipped = 0;
for (const d of docs) {
  const name = String(d.name ?? "").trim().slice(0, 200);
  const email = String(d.email ?? "").trim().toLowerCase().slice(0, 254);
  const message = String(d.message ?? "").trim().slice(0, 5000);
  if (!name || !email || !message) {
    skipped++;
    continue;
  }
  const { rowCount } = await pool.query(
    `INSERT INTO website.contact_messages (name, email, message, created_at)
     SELECT $1::varchar, $2::varchar, $3::varchar, $4::timestamptz
     WHERE NOT EXISTS (
       SELECT 1 FROM website.contact_messages WHERE email = $2::varchar AND message = $3::varchar AND created_at = $4::timestamptz
     )`,
    [name, email, message, toDate(d)],
  );
  if (rowCount) inserted++;
  else skipped++;
}

console.log(`Read ${docs.length}, inserted ${inserted}, skipped ${skipped}.`);
await pool.end();
