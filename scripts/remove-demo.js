import "dotenv/config";
import { MongoClient } from "mongodb";

const { MONGODB_URI, MONGODB_DB = "pizzahub" } = process.env;
if (!MONGODB_URI) { console.error("Set MONGODB_URI in .env first."); process.exit(1); }

const client = new MongoClient(MONGODB_URI);
await client.connect();
const db = client.db(MONGODB_DB);
const demo = await db.collection("user").find({ email: /@pizzahub-demo\.com$/i }).project({ _id: 1 }).toArray();
const ids = demo.map((u) => u._id);
const both = [...ids, ...ids.map(String)];

if (!ids.length) { console.log("No demo data found. Nothing to remove."); }
else {
  const r = {};
  r.items = (await db.collection("menuItems").deleteMany({ vendorId: { $in: both } })).deletedCount;
  r.orders = (await db.collection("orders").deleteMany({ $or: [{ vendorId: { $in: both } }, { customerId: { $in: both } }] })).deletedCount;
  r.transactions = (await db.collection("transactions").deleteMany({ vendorId: { $in: both } })).deletedCount;
  r.sessions = (await db.collection("session").deleteMany({ userId: { $in: both } })).deletedCount;
  r.accounts = (await db.collection("account").deleteMany({ userId: { $in: both } })).deletedCount;
  r.users = (await db.collection("user").deleteMany({ _id: { $in: ids } })).deletedCount;
  console.log("Demo data removed:", r);
}
await client.close();
