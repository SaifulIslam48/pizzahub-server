import { Router } from "express";
import { col } from "../config/db.js";
import { CATEGORIES } from "../utils/constants.js";
import { ah, escapeRegex, isId, oid, paging, str } from "../utils/helpers.js";

const router = Router();

const premiumExpr = () => ({
  $and: [{ $eq: ["$vendor.subscriptionPlan", "premium"] }, { $gt: ["$vendor.subscriptionExpiresAt", new Date()] }],
});

const shape = () => ({
  $project: {
    id: { $toString: "$_id" },
    itemName: 1, category: 1, description: 1, price: 1, location: 1, images: 1, status: 1, createdAt: 1,
    vendor: {
      _id: "$vendor._id",
      id: { $toString: "$vendor._id" },
      businessName: { $ifNull: ["$vendor.businessName", "$vendor.name"] },
      image: "$vendor.image",
      isPremium: premiumExpr(),
    },
  },
});

function publicStages({ category, location, search, id, minPrice, maxPrice }) {
  const match = { status: "approved", isAvailable: { $ne: false } };
  if (id) match._id = oid(id);
  if (category) match.category = category;
  if (location) match.location = location;
  if (minPrice !== undefined || maxPrice !== undefined) {
    match.price = {};
    if (minPrice !== undefined) match.price.$gte = minPrice;
    if (maxPrice !== undefined) match.price.$lte = maxPrice;
  }
  const stages = [
    { $match: match },

    { $lookup: {
        from: "user",
        let: { vid: "$vendorId" },
        pipeline: [
          { $match: { $expr: { $eq: [{ $toString: "$_id" }, { $convert: { input: "$$vid", to: "string", onError: "", onNull: "" } }] } } },
          { $project: { _id: 1, name: 1, businessName: 1, image: 1, isBlocked: 1, subscriptionPlan: 1, subscriptionExpiresAt: 1 } },
        ],
        as: "vendor",
    } },
    { $unwind: "$vendor" },
    { $match: { "vendor.isBlocked": { $ne: true } } },
  ];
  if (search) {
    const rx = new RegExp(escapeRegex(search), "i");
    stages.push({ $match: { $or: [{ itemName: rx }, { description: rx }, { category: rx }, { location: rx }, { "vendor.businessName": rx }] } });
  }
  return stages;
}

router.get("/", ah(async (req, res) => {
  const search = str(req.query.search).slice(0, 80);
  const category = str(req.query.category);
  const location = str(req.query.location);
  const { page, limit, skip } = paging(req.query, 9, 24);
  const sorts = { price_asc: { price: 1, _id: 1 }, asc: { price: 1, _id: 1 }, price_desc: { price: -1, _id: 1 }, desc: { price: -1, _id: 1 }, newest: { createdAt: -1, _id: 1 } };
  const sort = sorts[str(req.query.sort)] || sorts.newest;
  const num = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : undefined; };
  const minPrice = num(req.query.minPrice);
  const maxPrice = num(req.query.maxPrice);

  const items = await col("menuItems");
  const [out] = await items.aggregate([
    ...publicStages({ category, location, search, minPrice, maxPrice }),
    { $sort: sort },
    { $facet: { data: [{ $skip: skip }, { $limit: limit }, shape()], total: [{ $count: "n" }] } },
  ]).toArray();
  const total = out.total[0]?.n || 0;
  res.json({ items: out.data, total, page, pages: Math.max(1, Math.ceil(total / limit)) });
}));

router.get("/featured", ah(async (req, res) => {
  const items = await col("menuItems");
  const data = await items.aggregate([
    ...publicStages({}),
    { $addFields: { _prem: { $cond: [premiumExpr(), 1, 0] } } },
    { $sort: { _prem: -1, createdAt: -1 } },
    { $limit: 6 },
    shape(),
  ]).toArray();
  res.json({ items: data });
}));

router.get("/meta", ah(async (req, res) => {
  const items = await col("menuItems");
  const locations = (await items.distinct("location", { status: "approved", isAvailable: { $ne: false } })).sort();
  res.json({ locations, categories: CATEGORIES });
}));

router.get("/:id", ah(async (req, res) => {
  if (!isId(req.params.id)) return res.status(400).json({ message: "Invalid item ID." });
  const items = await col("menuItems");
  const [item] = await items.aggregate([...publicStages({ id: req.params.id }), shape()]).toArray();
  if (!item) return res.status(404).json({ message: "This item was not found or is no longer available." });
  res.json({ item });
}));

export default router;
