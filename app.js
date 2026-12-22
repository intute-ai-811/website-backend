// Must be first: database.js reads DB_* settings when it is imported.
import "dotenv/config";
import express from "express";
import cors from "cors";
import connectDB, { isDbUp } from "./src/config/database.js";
import contactRoutes from "./src/routes/contactRoutes.js";

const app = express();

// Behind the VPS nginx reverse proxy: trust its X-Forwarded-For so rate
// limiting sees the real client IP instead of the proxy's.
app.set("trust proxy", 1);
app.disable("x-powered-by");

app.use(express.json({ limit: "20kb" }));

const allowedOrigins = [
  "http://localhost:5173",
  "http://localhost:4173",
  "https://intute.in",
  "https://www.intute.in",
];

app.use(
  cors({
    // Unknown origins get no CORS headers (browser blocks them) instead of a 500.
    origin: (origin, callback) => callback(null, !origin || allowedOrigins.includes(origin)),
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
  }),
);

app.get("/api/health", async (req, res) => {
  const dbUp = await isDbUp();
  res.status(dbUp ? 200 : 503).json({ status: dbUp ? "ok" : "db_unavailable" });
});

app.use("/api/contact", contactRoutes);

// JSON 404 for anything else
app.use((req, res) => {
  res.status(404).json({ error: "Not found" });
});

// JSON errors (malformed JSON, oversized body, unexpected failures)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Invalid JSON body." });
  }
  if (err.type === "entity.too.large") {
    return res.status(413).json({ error: "Request body too large." });
  }
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Server error" });
});

const PORT = process.env.PORT || 3000;

const start = async () => {
  await connectDB();
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on port ${PORT}`);
  });
};

if (process.env.NODE_ENV !== "test") {
  start();
}

export default app;
