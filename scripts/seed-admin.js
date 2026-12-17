import "dotenv/config";
import { MongoClient } from "mongodb";

const { CLIENT_URL, MONGODB_URI, MONGODB_DB = "pizzahub", ADMIN_NAME = "Site Admin", ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (!CLIENT_URL || !MONGODB_URI || !ADMIN_EMAIL || !ADMIN_PASSWORD) {
  console.error("Set CLIENT_URL, MONGODB_URI, ADMIN_EMAIL and ADMIN_PASSWORD in .env first.");
  process.exit(1);
}
const base = CLIENT_URL.replace(/\/$/, "");

const res = await fetch(`${base}/api/auth/sign-up/email`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: base },
  body: JSON.stringify({ name: ADMIN_NAME, email: ADMIN_EMAIL, password: ADMIN_PASSWORD, role: "customer" }),
});
if (res.ok) console.log("Account created through Better Auth.");
else console.log(`Sign-up returned ${res.status} (account may already exist) - continuing.`);

const client = new MongoClient(MONGODB_URI);
await client.connect();
const r = await client.db(MONGODB_DB).collection("user").updateOne(
  { email: ADMIN_EMAIL.toLowerCase() },
  { $set: { role: "admin", isBlocked: false, emailVerified: true } }
);
await client.close();
if (!r.matchedCount) { console.error("User not found. Is the client running and CLIENT_URL correct?"); process.exit(1); }
console.log(`Done. ${ADMIN_EMAIL} is now an admin.`);
