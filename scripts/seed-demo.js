import "dotenv/config";
import { MongoClient } from "mongodb";

const { CLIENT_URL, MONGODB_URI, MONGODB_DB = "pizzahub" } = process.env;
if (!CLIENT_URL || !MONGODB_URI) { console.error("Set CLIENT_URL and MONGODB_URI in .env first."); process.exit(1); }
const base = CLIENT_URL.replace(/\/$/, "");
const U = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=900&q=85`;
const PASSWORD = "Vendor1234";

const VENDORS = [
  { key: "roma", name: "Roma Owner", email: "roma@pizzahub-demo.com", businessName: "Roma Pizza House", premium: true },
  { key: "napoli", name: "Napoli Owner", email: "napoli@pizzahub-demo.com", businessName: "Napoli Corner", premium: false },
  { key: "green", name: "Green Owner", email: "green@pizzahub-demo.com", businessName: "Green Oven", premium: true },
  { key: "sunset", name: "Sunset Owner", email: "sunset@pizzahub-demo.com", businessName: "Sunset Eatery", premium: false },
];
const G = "Dhaka - Gulshan", D = "Dhaka - Dhanmondi", C = "Chattogram - GEC";
const ITEMS = [
  ["roma", "Pepperoni Supreme", "Meat Lovers", 12.5, G, "Double pepperoni, mozzarella and house tomato sauce on a crisp base.", ["1628840042765-356cda07504e", "1534308983496-4fabb1a015ee", "1593560708920-61dd98c46a4e"]],
  ["napoli", "Margherita Classic", "Classic Pizzas", 9, D, "Fresh tomato, buffalo mozzarella, basil and olive oil.", ["1574071318508-1cdbab80d002", "1604068549290-dea0e4a305ca", "1595854341625-f33ee10dbf94"]],
  ["green", "Veggie Garden", "Vegetarian Pizzas", 10.25, C, "Bell peppers, olives, mushrooms, sweet corn and fresh herbs.", ["1571407970349-bc81e7e96d47", "1511689660979-10d2b1aada49", "1565299624946-b28f40a0ae38"]],
  ["napoli", "Truffle Mushroom", "Specialty / Gourmet Pizzas", 14, G, "Wild mushrooms, truffle cream, mozzarella and rocket leaves.", ["1513104890138-7c749659a591", "1574071318508-1cdbab80d002", "1565299624946-b28f40a0ae38"]],
  ["roma", "Garlic Cheese Bread", "Sides & Appetizers", 4.5, D, "Toasted bread with garlic butter and melted cheese.", ["1573140401552-3fab0b24306f", "1619535860434-ba1d8fa12536", "1509440159596-0249088772ff"]],
  ["sunset", "Mango Lassi", "Beverages & Desserts", 3, C, "Chilled yoghurt drink blended with ripe mango.", ["1546173159-315724a31696", "1553530666-ba11a7da3888", "1623065422902-30a2d299bbe4"]],
  ["green", "BBQ Chicken Feast", "Meat Lovers", 13.75, G, "Smoky BBQ chicken, red onion, mozzarella and coriander.", ["1565299624946-b28f40a0ae38", "1513104890138-7c749659a591", "1628840042765-356cda07504e"]],
  ["sunset", "Four Cheese Melt", "Classic Pizzas", 11, D, "Mozzarella, cheddar, parmesan and gorgonzola on a creamy base.", ["1548369937-47519962c11a", "1574071318508-1cdbab80d002", "1595854341625-f33ee10dbf94"]],
];

for (const v of VENDORS) {
  const r = await fetch(`${base}/api/auth/sign-up/email`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: base },
    body: JSON.stringify({ name: v.name, email: v.email, password: PASSWORD, role: "vendor", businessName: v.businessName }),
  });
  console.log(`${v.email}: sign-up ${r.status}`);
}

const client = new MongoClient(MONGODB_URI);
await client.connect();
const db = client.db(MONGODB_DB);
const users = db.collection("user"), items = db.collection("menuItems");
const ids = {};
for (const v of VENDORS) {
  const set = { role: "vendor", businessName: v.businessName, isBlocked: false };
  if (v.premium) { set.subscriptionPlan = "premium"; set.subscriptionExpiresAt = new Date(Date.now() + 365 * 86400000); }
  await users.updateOne({ email: v.email }, { $set: set });
  ids[v.key] = (await users.findOne({ email: v.email }))?._id;
}
let added = 0;
for (const [k, itemName, category, price, location, description, photos] of ITEMS) {
  if (!ids[k]) continue;
  const exists = await items.findOne({ vendorId: ids[k], itemName });
  if (exists) continue;
  await items.insertOne({ vendorId: ids[k], itemName, category, price, location, description, images: photos.map(U), status: "approved", isAvailable: true, createdAt: new Date(), updatedAt: new Date() });
  added++;
}
await client.close();
console.log(`Done. ${added} demo items added. Demo vendor password: ${PASSWORD}`);
