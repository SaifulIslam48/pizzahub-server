import { Router } from "express";
import { col } from "../config/db.js";
import { verifyJWT, requireRole } from "../middleware/auth.js";
import { PREMIUM_PRICE_USD } from "../utils/constants.js";
import { ah, HttpError } from "../utils/helpers.js";
import { isPremium } from "../utils/plan.js";
import { getStripe } from "../utils/stripe.js";

const router = Router();
router.use(verifyJWT, requireRole("vendor"));

router.post("/checkout", ah(async (req, res) => {
  if (isPremium(req.user)) throw new HttpError(400, "You are already on the Premium plan.");
  const client = (process.env.CLIENT_URL || "").replace(/\/$/, "");
  const vendorId = String(req.user._id);
  const session = await getStripe().checkout.sessions.create({
    mode: "subscription",
    customer_email: req.user.email,
    client_reference_id: vendorId,
    line_items: [{
      quantity: 1,
      price_data: { currency: "usd", unit_amount: PREMIUM_PRICE_USD * 100, recurring: { interval: "month" },
        product_data: { name: "PizzaHub Premium", description: "Unlimited active menu items, Premium badge and featured placement." } },
    }],
    metadata: { vendorId },
    subscription_data: { metadata: { vendorId } },
    success_url: `${client}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${client}/payment/cancel`,
  });
  const tx = await col("transactions");
  await tx.insertOne({
    vendorId: req.user._id, plan: "premium", amount: PREMIUM_PRICE_USD, currency: "usd",
    stripeSessionId: session.id, stripeSubscriptionId: null, status: "pending", createdAt: new Date(),
  });
  res.json({ url: session.url });
}));

router.get("/status", ah(async (req, res) => {
  const sessionId = typeof req.query.session_id === "string" ? req.query.session_id : "";
  const tx = await col("transactions");
  const t = await tx.findOne({ stripeSessionId: sessionId, vendorId: req.user._id });
  if (!t) throw new HttpError(404, "Transaction not found.");
  res.json({ status: t.status, plan: req.user.subscriptionPlan, amount: t.amount, premiumActive: isPremium(req.user) });
}));

router.post("/cancel", ah(async (req, res) => {
  if (!isPremium(req.user)) throw new HttpError(400, "You do not have an active Premium subscription.");
  const tx = await col("transactions");
  const last = await tx.findOne({ vendorId: req.user._id, status: "paid", stripeSubscriptionId: { $ne: null } }, { sort: { createdAt: -1 } });
  if (!last) throw new HttpError(404, "No subscription found.");
  await getStripe().subscriptions.update(last.stripeSubscriptionId, { cancel_at_period_end: true });
  res.json({ message: "Subscription will be cancelled at the end of the current billing period." });
}));

export default router;
