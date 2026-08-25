import express from "express";
import Contact from "../models/contact.js";

const router = express.Router();

// @route POST /api/contact
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.post("/", async (req, res) => {
  try {
    const name = (req.body.name || "").trim();
    const email = (req.body.email || "").trim();
    const message = (req.body.message || "").trim();

    if (!name || !email || !message) {
      return res.status(400).json({ error: "All fields are required." });
    }

    if (!EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: "Please provide a valid email address." });
    }

    const newContact = new Contact({
        name,
        email,
        message
      });
      await newContact.save();
    res.status(201).json({ message: "Message sent successfully!" });
  } catch (error) {
    console.error("MongoDB Insert Error:", error);
    res.status(500).json({ error: "Server error" });
  }
});

export default router;
