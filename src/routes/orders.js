import { Router } from "express";
import { col } from "../config/db.js";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import { ah, HttpError, isId, oid } from "../utils/helpers.js";
import { validateOrder } from "../utils/validate.js";

const router = Router();
router.use(verifyJWT);

router.post("/", requireRole("customer"), ah(async (req, res) => {
  if (!isId(req.body?.itemId)) throw new HttpError(400, "Invalid item ID.");
  const { errors, data } = validateOrder(req.body);
  if (Object.keys(errors).length) throw new HttpError(400, "Please fix the highlighted fields.", { errors });

  const items = await col("menuItems");
  const users = await col("user");
  const item = await items.findOne({ _id: oid(req.body.itemId) });
  if (!item) throw new HttpError(404, "Menu item not found.");
  if (String(item.vendorId) === String(req.user._id)) throw new HttpError(403, "You cannot order your own item.");
  let vendor = await users.findOne({ _id: item.vendorId });
  if (!vendor && isId(String(item.vendorId))) vendor = await users.findOne({ _id: oid(item.vendorId) });
  if (item.status !== "approved" || item.isAvailable === false || !vendor || vendor.isBlocked) throw new HttpError(400, "This item is not available to order.");
  const vendorId = vendor._id; 

  const orders = await col("orders");
  const dup = await orders.findOne({ customerId: req.user._id, itemId: item._id, deliveryDate: data.deliveryDate, status: { $in: ["pending", "accepted"] } });
  if (dup) throw new HttpError(409, "You already have an active order for this item on that delivery date.");

  const doc = { itemId: item._id, vendorId, customerId: req.user._id, ...data, status: "pending", createdAt: new Date() };
  const r = await orders.insertOne(doc);
  res.status(201).json({ message: "Order submitted. Waiting for the vendor to accept.", orderId: r.insertedId });
}));

router.get("/stats", requireRole("customer"), ah(async (req, res) => {
  const orders = await col("orders");
  const mine = await orders.find({ customerId: req.user._id }).project({ status: 1 }).toArray();
  const count = (s) => mine.filter((o) => o.status === s).length;
  res.json({
    stats: { total: mine.length, pending: count("pending"), accepted: count("accepted"), rejected: count("rejected"), cancelled: count("cancelled") },
    ordersByStatus: ["pending", "accepted", "rejected", "cancelled"].map((s) => ({ name: s[0].toUpperCase() + s.slice(1), value: count(s) })),
  });
}));

router.get("/", requireRole("customer"), ah(async (req, res) => {
  const orders = await col("orders");
  const data = await orders.aggregate([
    { $match: { customerId: req.user._id } },
    { $sort: { createdAt: -1 } },
    { $lookup: { from: "menuItems", localField: "itemId", foreignField: "_id", as: "item" } },
    { $lookup: { from: "user", localField: "vendorId", foreignField: "_id", as: "vendor" } },
    { $project: {
      id: { $toString: "$_id" },
      deliveryDate: 1, deliveryAddress: 1, message: 1, quantity: 1, status: 1, paid: 1, paidAt: 1, createdAt: 1, statusUpdatedAt: 1,
      item: { $let: { vars: { i: { $arrayElemAt: ["$item", 0] } }, in: { id: { $toString: "$$i._id" }, _id: "$$i._id", itemName: "$$i.itemName", price: "$$i.price", images: "$$i.images", category: "$$i.category" } } },
      vendor: { $let: { vars: { v: { $arrayElemAt: ["$vendor", 0] } }, in: { id: { $toString: "$$v._id" }, name: "$$v.name", businessName: { $ifNull: ["$$v.businessName", "$$v.name"] }, email: "$$v.email", image: "$$v.image" } } },
    } },
  ]).toArray();
  res.json({ orders: data });
}));

router.patch("/pay", requireRole("customer"), ah(async (req, res) => {
  const ids = Array.isArray(req.body?.orderIds) ? [...new Set(req.body.orderIds)] : [];
  if (!ids.length || ids.length > 20 || !ids.every(isId)) throw new HttpError(400, "Select between 1 and 20 valid orders to pay.");
  const orders = await col("orders");
  const filter = { _id: { $in: ids.map(oid) }, customerId: req.user._id, status: "accepted", paid: { $ne: true } };
  const eligible = await orders.aggregate([
    { $match: filter },
    { $lookup: { from: "menuItems", localField: "itemId", foreignField: "_id", as: "item" } },
    { $project: { quantity: 1, price: { $ifNull: [{ $arrayElemAt: ["$item.price", 0] }, 0] } } },
  ]).toArray();
  if (!eligible.length) throw new HttpError(409, "Only your accepted, unpaid orders can be paid.");
  const total = eligible.reduce((s, o) => s + o.price * (o.quantity || 1), 0);
  await orders.updateMany({ ...filter, _id: { $in: eligible.map((o) => o._id) } }, { $set: { paid: true, paidAt: new Date() } });
  res.json({ message: `Payment recorded for ${eligible.length} order(s).`, paidCount: eligible.length, total: Math.round(total * 100) / 100 });
}));

router.patch("/:id/cancel", requireRole("customer"), ah(async (req, res) => {
  if (!isId(req.params.id)) throw new HttpError(400, "Invalid order ID.");
  const orders = await col("orders");
  const r = await orders.updateOne({ _id: oid(req.params.id), customerId: req.user._id, status: "pending" }, { $set: { status: "cancelled", statusUpdatedAt: new Date() } });
  if (r.modifiedCount === 1) return res.json({ message: "Order cancelled." });
  const existing = await orders.findOne({ _id: oid(req.params.id) });
  if (!existing) throw new HttpError(404, "Order not found.");
  if (String(existing.customerId) !== String(req.user._id)) throw new HttpError(403, "You can only cancel your own orders.");
  throw new HttpError(409, `This order is already ${existing.status} and cannot be cancelled.`);
}));

export default router;
