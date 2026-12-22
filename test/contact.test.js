// Run with: npm test   (no database needed: pool.query is mocked)
process.env.NODE_ENV = "test";

import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";

const { default: app } = await import("../app.js");
const { pool } = await import("../src/config/database.js");

let server;
let base;
const saved = [];

before(async () => {
  mock.method(pool, "query", async (sql, params = []) => {
    if (/^SELECT 1/.test(sql)) throw new Error("no db in tests");
    const [name, email, message, isSpam] = params;
    saved.push({ name, email, message, isSpam });
    return { rowCount: 1 };
  });
  server = app.listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

// Each call uses its own fake client IP so the rate limiter doesn't interfere.
let ip = 1;
const post = (body, { raw, headers = {} } = {}) =>
  fetch(`${base}/api/contact`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": `10.0.0.${ip++}`, ...headers },
    body: raw ?? JSON.stringify(body),
  });

test("valid message is saved trimmed", async () => {
  const res = await post({ name: "  Asha ", email: "asha@example.com ", message: " Hello " });
  assert.equal(res.status, 201);
  assert.deepEqual(saved.at(-1), { name: "Asha", email: "asha@example.com", message: "Hello", isSpam: false });
});

test("missing fields -> 400", async () => {
  const res = await post({ name: "A", email: "", message: "x" });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, "All fields are required.");
});

test("non-string fields -> 400, not 500", async () => {
  const res = await post({ name: 123, email: ["a@b.co"], message: { x: 1 } });
  assert.equal(res.status, 400);
});

test("invalid email -> 400", async () => {
  const res = await post({ name: "A", email: "not-an-email", message: "x" });
  assert.equal(res.status, 400);
});

test("over-long field -> 400", async () => {
  const res = await post({ name: "A", email: "a@b.co", message: "x".repeat(5001) });
  assert.equal(res.status, 400);
});

test("malformed JSON -> 400 JSON error", async () => {
  const res = await post(null, { raw: "{bad json" });
  assert.equal(res.status, 400);
  assert.equal((await res.json()).error, "Invalid JSON body.");
});

test("honeypot filled -> saved and flagged as suspected spam", async () => {
  const res = await post({ name: "Bot", email: "bot@spam.io", message: "buy", hp_field: "http://spam" });
  assert.equal(res.status, 201);
  assert.deepEqual(saved.at(-1), { name: "Bot", email: "bot@spam.io", message: "buy", isSpam: true });
});

test("disallowed origin -> no CORS header, no 500", async () => {
  const res = await post({}, { headers: { Origin: "https://evil.example" } });
  assert.equal(res.status, 400);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
});

test("allowed origin gets CORS header", async () => {
  const res = await post({}, { headers: { Origin: "https://www.intute.in" } });
  assert.equal(res.headers.get("access-control-allow-origin"), "https://www.intute.in");
});

test("rate limit: 6th message from same IP in 15 min -> 429", async () => {
  const headers = { "X-Forwarded-For": "10.9.9.9" };
  const body = { name: "A", email: "a@b.co", message: "hi" };
  for (let i = 0; i < 5; i++) {
    assert.equal((await post(body, { headers })).status, 201);
  }
  const res = await post(body, { headers });
  assert.equal(res.status, 429);
});

test("unknown route -> JSON 404", async () => {
  const res = await fetch(`${base}/api/nope`);
  assert.equal(res.status, 404);
  assert.equal((await res.json()).error, "Not found");
});

test("health reports db state", async () => {
  const res = await fetch(`${base}/api/health`);
  assert.equal(res.status, 503); // no DB connected in tests
});
