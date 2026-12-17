import { Router } from "express";
import { col } from "../config/db.js";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import { FREE_ITEM_LIMIT } from "../utils/constants.js";
import { ah, HttpError, isId, oid } from "../utils/helpers.js";
import { activeCount, isPremium } from "../utils/plan.js";
import { validateItem } from "../utils/validate.js";
import { getStripe } from "../utils/stripe.js";

const router = Router();
router.use(verifyJWT, requireRole("vendor"));

const limitError = () =>
  new HttpError(403, `Free plan allows a maximum of ${FREE_ITEM_LIMIT} active menu items. Upgrade to Premium to add more.`, { code: "PLAN_LIMIT" });

async function ownItem(req) {
  if (!isId(req.params.id)) throw new HttpError(400, "Invalid item ID.");
  const items = await col("menuItems");
  const item = await items.findOne({ _id: oid(req.params.id) });
  if (!item) throw new HttpError(404, "Menu item not found.");
  if (String(item.vendorId) !== String(req.user._id)) throw new HttpError(403, "You can only manage your own menu items.");
  return item;
}

router.get("/stats", ah(async (req, res) => {
  const items = await col("menuItems");
  const orders = await col("orders");
  const vendorId = req.user._id;
  const [totalItems, activeItems, pendingItems, myOrders] = await Promise.all([
    items.countDocuments({ vendorId }),
    items.countDocuments({ vendorId, status: "approved", isAvailable: { $ne: false } }),
    items.countDocuments({ vendorId, status: "pending" }),
    orders.find({ vendorId }).project({ status: 1, createdAt: 1 }).toArray(),
  ]);
  const count = (s) => myOrders.filter((o) => o.status === s).length;
  const days = [...Array(7)].map((_, i) => {
    const d = new Date(Date.now() - (6 - i) * 86400000);
    return { key: d.toISOString().slice(0, 10), day: d.toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" }), orders: 0 };
  });
  myOrders.forEach((o) => { const d = days.find((x) => x.key === new Date(o.createdAt).toISOString().slice(0, 10)); if (d) d.orders++; });
  res.json({
    stats: { totalItems, activeItems, pendingItems, pendingOrders: count("pending"), acceptedOrders: count("accepted"), plan: req.user.subscriptionPlan, expiresAt: req.user.subscriptionExpiresAt || null, activeCount: await activeCount(vendorId), itemLimit: isPremium(req.user) ? null : FREE_ITEM_LIMIT },
    ordersByStatus: ["pending", "accepted", "rejected", "cancelled"].map((s) => ({ name: s[0].toUpperCase() + s.slice(1), value: count(s) })),
    last7Days: days.map(({ day, orders }) => ({ day, orders })),
  });
}));

router.get("/items", ah(async (req, res) => {
  const items = await col("menuItems");
  const docs = await items.find({ vendorId: req.user._id }).sort({ createdAt: -1 }).toArray();
  res.json({ items: docs.map((d) => ({ ...d, id: String(d._id) })) });
}));

router.get("/items/:id", ah(async (req, res) => { const item = await ownItem(req); res.json({ item: { ...item, id: String(item._id) } }); }));

router.post("/items", ah(async (req, res) => {
  const { errors, data } = validateItem(req.body);
  if (Object.keys(errors).length) throw new HttpError(400, "Please fix the highlighted fields.", { errors });
  if (!isPremium(req.user) && (await activeCount(req.user._id)) >= FREE_ITEM_LIMIT) throw limitError();
  const items = await col("menuItems");
  const doc = { vendorId: req.user._id, ...data, status: "pending", isAvailable: true, createdAt: new Date(), updatedAt: new Date() };
  const r = await items.insertOne(doc);
  res.status(201).json({ message: "Item submitted. It stays Pending until an admin approves it.", item: { ...doc, _id: r.insertedId, id: String(r.insertedId) } });
}));

router.put("/items/:id", ah(async (req, res) => {
  const item = await ownItem(req);
  const { errors, data } = validateItem(req.body);
  if (Object.keys(errors).length) throw new HttpError(400, "Please fix the highlighted fields.", { errors });
  const wasCounted = ["pending", "approved"].includes(item.status) && item.isAvailable;
  if (!wasCounted && item.isAvailable && !isPremium(req.user) && (await activeCount(req.user._id)) >= FREE_ITEM_LIMIT) throw limitError();
  const items = await col("menuItems");
  await items.updateOne({ _id: item._id }, { $set: { ...data, status: "pending", updatedAt: new Date() } });
  res.json({ message: "Item updated and sent for admin review." });
}));

router.patch("/items/:id/availability", ah(async (req, res) => {
  const item = await ownItem(req);
  const isAvailable = req.body?.isAvailable;
  if (typeof isAvailable !== "boolean") throw new HttpError(400, "isAvailable must be true or false.");
  if (isAvailable && !item.isAvailable && ["pending", "approved"].includes(item.status) && !isPremium(req.user) && (await activeCount(req.user._id)) >= FREE_ITEM_LIMIT) throw limitError();
  const items = await col("menuItems");
  await items.updateOne({ _id: item._id }, { $set: { isAvailable, updatedAt: new Date() } });
  res.json({ message: isAvailable ? "Item is now active." : "Item set to inactive." });
}));

router.delete("/items/:id", ah(async (req, res) => {
  const item = await ownItem(req);
  const items = await col("menuItems");
  await items.deleteOne({ _id: item._id });
  res.json({ message: "Item deleted." });
}));

router.get("/orders", ah(async (req, res) => {
  const orders = await col("orders");
  const data = await orders.aggregate([
    { $match: { vendorId: req.user._id } },
    { $sort: { createdAt: -1 } },
    { $lookup: { from: "user", localField: "customerId", foreignField: "_id", as: "customer" } },
    { $lookup: { from: "menuItems", localField: "itemId", foreignField: "_id", as: "item" } },
    { $project: {
      id: { $toString: "$_id" },
      deliveryDate: 1, deliveryAddress: 1, message: 1, quantity: 1, status: 1, paid: 1, createdAt: 1,
      customer: { $let: { vars: { c: { $arrayElemAt: ["$customer", 0] } }, in: { id: { $toString: "$$c._id" }, name: "$$c.name", email: "$$c.email" } } },
      item: { $let: { vars: { i: { $arrayElemAt: ["$item", 0] } }, in: { id: { $toString: "$$i._id" }, itemName: "$$i.itemName", price: "$$i.price", images: "$$i.images", category: "$$i.category" } } },
    } },
  ]).toArray();
  res.json({ orders: data });
}));

router.patch("/orders/:id", ah(async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(400, "Invalid order ID.");
  const status = req.body?.status;
  if (!["accepted", "rejected"].includes(status)) throw new HttpError(400, "Status must be accepted or rejected.");
  const orders = await col("orders");
  const r = await orders.updateOne({ _id: oid(req.params.id), vendorId: req.user._id, status: "pending" }, { $set: { status, statusUpdatedAt: new Date() } });
  if (r.modifiedCount === 1) return res.json({ message: `Order ${status}.` });
  const existing = await orders.findOne({ _id: oid(req.params.id) });
  if (!existing) throw new HttpError(404, "Order not found.");
  if (String(existing.vendorId) !== String(req.user._id)) throw new HttpError(403, "This order belongs to another vendor.");
  throw new HttpError(409, "Only pending orders can be accepted or rejected, and only once.");
}));

router.get("/subscription", ah(async (req, res) => {
  const tx = await col("transactions");
  const transactions = await tx.find({ vendorId: req.user._id }).sort({ createdAt: -1 }).limit(10).toArray();
  let cancelAtPeriodEnd = false;
  const sub = transactions.find((t) => t.stripeSubscriptionId && t.status === "paid");
  if (isPremium(req.user) && sub) {
    try { cancelAtPeriodEnd = !!(await getStripe().subscriptions.retrieve(sub.stripeSubscriptionId)).cancel_at_period_end; } catch { /* ignore */ }
  }
  res.json({
    plan: req.user.subscriptionPlan, expiresAt: req.user.subscriptionExpiresAt || null,
    activeLimit: isPremium(req.user) ? null : FREE_ITEM_LIMIT, activeCount: await activeCount(req.user._id),
    cancelAtPeriodEnd, transactions,
  });
}));

export default router;
