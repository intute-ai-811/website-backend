import express from "express";
import rateLimit from "express-rate-limit";
import { pool } from "../config/database.js";
import { mailer, buildEnquiryEmail } from "../config/mailer.js";

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LIMITS = { name: 200, email: 254, message: 5000 };

// At most 5 messages per IP every 15 minutes (spam protection).
const contactLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many messages. Please try again later." },
});

const str = (v) => (typeof v === "string" ? v.trim() : "");

// @route POST /api/contact
router.post("/", contactLimiter, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};

  // Honeypot: real users never see the hidden "hp_field"; bots usually fill it.
  // Password managers can fill it too, so a filled honeypot only flags the
  // message as suspected spam: it is still saved (is_spam = true) and logged.
  const isSpam = Boolean(str(body.hp_field));

  const name = str(body.name);
  const email = str(body.email);
  const message = str(body.message);

  if (!name || !email || !message) {
    return res.status(400).json({ error: "All fields are required." });
  }
  if (!EMAIL_REGEX.test(email)) {
    return res.status(400).json({ error: "Please provide a valid email address." });
  }
  if (name.length > LIMITS.name || email.length > LIMITS.email || message.length > LIMITS.message) {
    return res.status(400).json({ error: "One of the fields is too long." });
  }

  let id;
  try {
    const result = await pool.query(
      "INSERT INTO website.contact_messages (name, email, message, is_spam) VALUES ($1, $2, $3, $4) RETURNING id",
      [name, email.toLowerCase(), message, isSpam],
    );
    id = result.rows?.[0]?.id;
    if (isSpam) console.warn(`Contact message #${id} flagged as suspected spam (honeypot filled)`);
    res.status(201).json({ message: "Message sent successfully!" });
  } catch (error) {
    console.error("Contact insert error:", error.message);
    return res.status(500).json({ error: "Server error" });
  }

  // The enquiry is already saved; the alert email is best-effort and never
  // affects the response.
  try {
    await mailer.send(buildEnquiryEmail({ id, name, email: email.toLowerCase(), message, isSpam }));
  } catch (error) {
    console.error(`Enquiry #${id} saved, but the alert email failed:`, error.message);
  }
});

export default router;
