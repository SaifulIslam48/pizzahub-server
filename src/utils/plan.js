import { col } from "../config/db.js";
import { FREE_ITEM_LIMIT } from "./constants.js";

export const isPremium = (u) =>
  u?.subscriptionPlan === "premium" && u?.subscriptionExpiresAt && new Date(u.subscriptionExpiresAt) > new Date();

export async function activeCount(vendorId) {
  const items = await col("menuItems");
  return items.countDocuments({ vendorId, status: { $in: ["pending", "approved"] }, isAvailable: { $ne: false } });
}

export async function downgradeVendor(vendorId) {
  const users = await col("user");
  const items = await col("menuItems");
  await users.updateOne({ _id: vendorId }, { $set: { subscriptionPlan: "free", subscriptionExpiresAt: null } });
  const extra = await items
    .find({ vendorId, status: { $in: ["pending", "approved"] }, isAvailable: { $ne: false } })
    .sort({ createdAt: -1 })
    .skip(FREE_ITEM_LIMIT)
    .project({ _id: 1 })
    .toArray();
  if (extra.length) await items.updateMany({ _id: { $in: extra.map((i) => i._id) } }, { $set: { isAvailable: false } });
}

export async function syncPlan(user) {
  if (user.role === "vendor" && user.subscriptionPlan === "premium") {
    const exp = user.subscriptionExpiresAt ? new Date(user.subscriptionExpiresAt) : null;
    if (!exp || exp < new Date()) {
      await downgradeVendor(user._id);
      user.subscriptionPlan = "free";
      user.subscriptionExpiresAt = null;
    }
  }
  return user;
}
