import { Router } from "express";
import { col } from "../config/db.js";
import { verifyJWT } from "../middleware/auth.js";
import { ah } from "../utils/helpers.js";
import { isIbbUrl } from "../utils/validate.js";

const router = Router();
router.use(verifyJWT);

const publicUser = (u) => ({
  id: String(u._id), name: u.name, email: u.email, image: u.image || null, role: u.role,
  businessName: u.businessName || null, subscriptionPlan: u.subscriptionPlan || "free",
  subscriptionExpiresAt: u.subscriptionExpiresAt || null,
});

router.get("/", (req, res) => res.json({ user: publicUser(req.user) }));

router.patch("/", ah(async (req, res) => {
  const set = {};
  const { name, image, businessName } = req.body || {};
  const errors = {};
  if (name !== undefined) {
    const n = String(name).trim();
    if (n.length < 2 || n.length > 60) errors.name = "Name must be 2-60 characters.";
    else set.name = n;
  }
  if (image !== undefined && image !== req.user.image) {
    if (image === null || image === "") set.image = null;
    else if (typeof image === "string" && isIbbUrl(image)) set.image = image;
    else errors.image = "Profile image must be uploaded through ImgBB.";
  }
  if (businessName !== undefined) {
    if (req.user.role !== "vendor") errors.businessName = "Only vendors have a business name.";
    else {
      const b = String(businessName).trim();
      if (b.length < 2 || b.length > 80) errors.businessName = "Business name must be 2-80 characters.";
      else set.businessName = b;
    }
  }
  if (Object.keys(errors).length) return res.status(400).json({ message: Object.values(errors)[0], errors });
  if (!Object.keys(set).length) return res.status(400).json({ message: "Nothing to update." });
  set.updatedAt = new Date();
  const users = await col("user");
  await users.updateOne({ _id: req.user._id }, { $set: set });
  const fresh = await users.findOne({ _id: req.user._id });
  res.json({ message: "Profile updated.", user: publicUser(fresh) });
}));

export default router;
