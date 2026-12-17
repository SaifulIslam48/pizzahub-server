import { MongoClient } from "mongodb";

let client;
let dbPromise;

async function connect() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
  client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || "pizzahub");
  // helpful indexes (safe to run repeatedly)
  await Promise.allSettled([
    db.collection("menuItems").createIndex({ status: 1, isAvailable: 1, createdAt: -1 }),
    db.collection("menuItems").createIndex({ vendorId: 1 }),
    db.collection("orders").createIndex({ customerId: 1, itemId: 1, deliveryDate: 1 }),
    db.collection("orders").createIndex({ vendorId: 1, createdAt: -1 }),
    db.collection("transactions").createIndex({ stripeSessionId: 1 }, { unique: true, sparse: true }),
  ]);
  return db;
}

export function getDb() {
  if (!dbPromise) dbPromise = connect().catch((e) => { dbPromise = null; throw e; });
  return dbPromise;
}
export async function col(name) {
  return (await getDb()).collection(name);
}
