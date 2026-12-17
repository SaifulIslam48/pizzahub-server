import { Router } from "express";
import { col } from "../config/db.js";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import { CATEGORIES, ITEM_STATUSES } from "../utils/constants.js";
import { ah, escapeRegex, HttpError, isId, oid, paging, str } from "../utils/helpers.js";

const router = Router();
router.use(verifyJWT, requireRole("admin"));

const userFields = { name: 1, email: 1, image: 1, role: 1, isBlocked: 1, businessName: 1, subscriptionPlan: 1, subscriptionExpiresAt: 1, createdAt: 1 };

router.get("/stats", ah(async (req, res) => {
  const users = await col("user"), items = await col("menuItems"), tx = await col("transactions");
  const [totalUsers, vendors, customers, totalItems, pendingItems, totalTransactions, itemsByStatus, revenue] = await Promise.all([
    users.countDocuments(), users.countDocuments({ role: "vendor" }), users.countDocuments({ role: "customer" }),
    items.countDocuments(), items.countDocuments({ status: "pending" }), tx.countDocuments(),
    items.aggregate([{ $group: { _id: "$status", value: { $sum: 1 } } }]).toArray(),
    tx.aggregate([{ $match: { status: "paid" } }, { $group: { _id: null, total: { $sum: "$amount" } } }]).toArray(),
  ]);
  res.json({
    stats: { totalUsers, vendors, customers, totalItems, pendingItems, totalTransactions, revenue: revenue[0]?.total || 0 },
    itemsByStatus: ITEM_STATUSES.map((s) => ({ name: s[0].toUpperCase() + s.slice(1), value: itemsByStatus.find((x) => x._id === s)?.value || 0 })),
    usersByRole: [{ name: "Vendors", value: vendors }, { name: "Customers", value: customers }, { name: "Admins", value: Math.max(0, totalUsers - vendors - customers) }],
  });
}));

router.get("/users", ah(async (req, res) => {
  const search = str(req.query.search).slice(0, 60), role = str(req.query.role);
  const { page, limit, skip } = paging(req.query, 15, 100);
  const filter = {};
  if (["vendor", "customer", "admin"].includes(role)) filter.role = role;
  if (search) { const rx = new RegExp(escapeRegex(search), "i"); filter.$or = [{ name: rx }, { email: rx }]; }
  const users = await col("user");
  const [data, total] = await Promise.all([
    users.find(filter, { projection: userFields }).sort({ createdAt: -1 }).skip(skip).limit(limit).toArray(),
    users.countDocuments(filter),
  ]);
  res.json({ users: data.map((u) => ({ ...u, id: String(u._id) })), total, page, pages: Math.max(1, Math.ceil(total / limit)) });
}));

router.get("/users/:id", ah(async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(400, "Invalid user ID.");
  const users = await col("user"), items = await col("menuItems"), orders = await col("orders");
  const user = await users.findOne({ _id: oid(req.params.id) }, { projection: userFields });
  if (!user) throw new HttpError(404, "User not found.");
  const [menuItems, vendorOrders, customerOrders] = await Promise.all([
    items.countDocuments({ vendorId: user._id }), orders.countDocuments({ vendorId: user._id }), orders.countDocuments({ customerId: user._id }),
  ]);
  res.json({ user, counts: { menuItems, vendorOrders, customerOrders } });
}));

router.patch("/users/:id/block", ah(async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(400, "Invalid user ID.");
  if (typeof req.body?.isBlocked !== "boolean") throw new HttpError(400, "isBlocked must be true or false.");
  const users = await col("user");
  const target = await users.findOne({ _id: oid(req.params.id) });
  if (!target) throw new HttpError(404, "User not found.");
  if (target.role === "admin" || String(target._id) === String(req.user._id)) throw new HttpError(403, "Admin accounts cannot be blocked.");
  await users.updateOne({ _id: target._id }, { $set: { isBlocked: req.body.isBlocked } });
  if (req.body.isBlocked) {
    // kill existing Better Auth sessions (userId may be stored as string or ObjectId)
    const sessions = await col("session");
    await sessions.deleteMany({ userId: { $in: [String(target._id), target._id] } });
  }
  res.json({ message: req.body.isBlocked ? "User blocked." : "User unblocked." });
}));

router.get("/items", ah(async (req, res) => {
  const search = str(req.query.search).slice(0, 60), status = str(req.query.status), category = str(req.query.category);
  const { page, limit, skip } = paging(req.query, 15, 100);
  const match = {};
  if (ITEM_STATUSES.includes(status)) match.status = status;
  if (CATEGORIES.includes(category)) match.category = category;
  if (search) match.itemName = new RegExp(escapeRegex(search), "i");
  const items = await col("menuItems");
  const [out] = await items.aggregate([
    { $match: match }, { $sort: { createdAt: -1 } },
    { $lookup: { from: "user", localField: "vendorId", foreignField: "_id", as: "vendor" } },
    { $facet: {
      data: [{ $skip: skip }, { $limit: limit }, { $project: {
        id: { $toString: "$_id" },
        itemName: 1, category: 1, price: 1, location: 1, images: 1, description: 1, status: 1, isAvailable: 1, createdAt: 1,
        vendor: { $let: { vars: { v: { $arrayElemAt: ["$vendor", 0] } }, in: { id: { $toString: "$$v._id" }, businessName: { $ifNull: ["$$v.businessName", "$$v.name"] }, name: "$$v.name", email: "$$v.email" } } },
      } }],
      total: [{ $count: "n" }],
    } },
  ]).toArray();
  const total = out.total[0]?.n || 0;
  res.json({ items: out.data, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
}));

router.patch("/items/:id/status", ah(async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(400, "Invalid item ID.");
  const status = req.body?.status;
  if (!ITEM_STATUSES.includes(status)) throw new HttpError(400, "Invalid status.");
  const items = await col("menuItems");
  const r = await items.updateOne({ _id: oid(req.params.id) }, { $set: { status, updatedAt: new Date() } });
  if (!r.matchedCount) throw new HttpError(404, "Menu item not found.");
  res.json({ message: `Item marked ${status}.` });
}));

router.delete("/items/:id", ah(async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(400, "Invalid item ID.");
  const items = await col("menuItems");
  const r = await items.deleteOne({ _id: oid(req.params.id) });
  if (!r.deletedCount) throw new HttpError(404, "Menu item not found.");
  res.json({ message: "Item deleted." });
}));

router.get("/transactions", ah(async (req, res) => {
  const tx = await col("transactions");
  const data = await tx.aggregate([
    { $sort: { createdAt: -1 } }, { $limit: 200 },
    { $lookup: { from: "user", localField: "vendorId", foreignField: "_id", as: "vendor" } },
    { $project: {
      id: { $toString: "$_id" },
      plan: 1, amount: 1, currency: 1, status: 1, createdAt: 1, stripeSessionId: 1,
      vendor: { $let: { vars: { v: { $arrayElemAt: ["$vendor", 0] } }, in: { id: { $toString: "$$v._id" }, businessName: { $ifNull: ["$$v.businessName", "$$v.name"] }, name: "$$v.name", email: "$$v.email" } } },
    } },
  ]).toArray();
  res.json({ transactions: data });
}));

export default router;
