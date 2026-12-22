// Run with: npm test   (no database needed: pool.query is mocked)
process.env.NODE_ENV = "test";

import { test, before, after, mock } from "node:test";
import assert from "node:assert/strict";

const { default: app } = await import("../app.js");
const { pool } = await import("../src/config/database.js");
const { mailer } = await import("../src/config/mailer.js");

let server;
let base;
const saved = [];
const mails = [];
let failMail = false;

before(async () => {
  mock.method(pool, "query", async (sql, params = []) => {
    if (/^SELECT 1/.test(sql)) throw new Error("no db in tests");
    const [name, email, message, isSpam] = params;
    saved.push({ name, email, message, isSpam });
    return { rowCount: 1, rows: [{ id: String(saved.length) }] };
  });
  mock.method(mailer, "send", async (mail) => {
    if (failMail) throw new Error("SMTP down");
    mails.push(mail);
    return true;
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

test("alert email goes to info@intute.in with Reply-To the customer", async () => {
  const res = await post({ name: "Ravi\r\nBcc: x@evil.io", email: "Ravi@Example.com", message: "Need a demo" });
  assert.equal(res.status, 201);
  await new Promise((r) => setTimeout(r, 20));
  const mail = mails.at(-1);
  assert.equal(mail.to, "info@intute.in");
  assert.equal(mail.replyTo.address, "ravi@example.com");
  assert.ok(!/[\r\n]/.test(mail.subject), "no line breaks in subject");
  assert.ok(mail.subject.startsWith("Website enquiry from"));
  assert.match(mail.text, /Need a demo/);
});

test("suspected spam alert is marked in the subject", async () => {
  await post({ name: "Bot", email: "bot@spam.io", message: "buy", hp_field: "x" });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(mails.at(-1).subject.startsWith("[Suspected spam]"));
});

test("email failure: message still saved and user still gets 201", async () => {
  failMail = true;
  const before = saved.length;
  const res = await post({ name: "Meera", email: "meera@example.com", message: "Hello" });
  failMail = false;
  assert.equal(res.status, 201);
  assert.equal(saved.length, before + 1);
});
