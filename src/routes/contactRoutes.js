import express from "express";
import rateLimit from "express-rate-limit";
import { pool } from "../config/database.js";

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

  // Honeypot: real users never see or fill the "hp_field" field; bots usually do.
  // Pretend success so bots don't retry, but store nothing.
  if (str(body.hp_field)) {
    return res.status(201).json({ message: "Message sent successfully!" });
  }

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

  try {
    await pool.query(
      "INSERT INTO website.contact_messages (name, email, message) VALUES ($1, $2, $3)",
      [name, email.toLowerCase(), message],
    );
    res.status(201).json({ message: "Message sent successfully!" });
  } catch (error) {
    console.error("Contact insert error:", error.message);
    res.status(500).json({ error: "Server error" });
  }
});

export default router;
