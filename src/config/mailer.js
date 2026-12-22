import nodemailer from "nodemailer";

// New-enquiry alerts by email (AWS SES over SMTP). Configured from backend.env:
// SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM, and optionally MAIL_TO.
// If SMTP isn't configured, alerts are skipped; the enquiry is still saved.
const env = (k) => (process.env[k] || "").trim();

let transport = null;
const getTransport = () => {
  if (transport) return transport;
  if (!env("SMTP_HOST") || !env("SMTP_USER") || !env("SMTP_PASS") || !env("MAIL_FROM")) return null;
  const port = Number(env("SMTP_PORT")) || 587;
  transport = nodemailer.createTransport({
    host: env("SMTP_HOST"),
    port,
    secure: port === 465, // 587 upgrades with STARTTLS
    requireTLS: port !== 465,
    auth: { user: env("SMTP_USER"), pass: env("SMTP_PASS") },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  return transport;
};

const oneLine = (s) => String(s).replace(/[\r\n]+/g, " ").slice(0, 120);

export const mailer = {
  // Replaced in tests.
  async send(mail) {
    const t = getTransport();
    if (!t) return false;
    await t.sendMail(mail);
    return true;
  },
};

export function buildEnquiryEmail({ id, name, email, message, isSpam }) {
  return {
    from: env("MAIL_FROM"),
    to: env("MAIL_TO") || "info@intute.in",
    replyTo: { name: oneLine(name), address: email },
    subject: `${isSpam ? "[Suspected spam] " : ""}Website enquiry from ${oneLine(name)}`,
    text: [
      isSpam ? "Flagged as suspected spam (the hidden anti-bot field was filled). Please check it is not a real customer.\n" : "",
      `Name: ${name}`,
      `Email: ${email}`,
      `Enquiry #${id}`,
      "",
      message,
      "",
      "Reply to this email to answer the customer directly.",
    ].join("\n"),
  };
}
