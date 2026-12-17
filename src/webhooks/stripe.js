import { col } from "../config/db.js";
import { downgradeVendor } from "../utils/plan.js";
import { getStripe } from "../utils/stripe.js";
import { isId, oid } from "../utils/helpers.js";

const periodEnd = (sub) => {
  const ts = sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end;
  return new Date((ts || Math.floor(Date.now() / 1000) + 30 * 86400) * 1000);
};
const subIdOfInvoice = (inv) => inv.subscription ?? inv.parent?.subscription_details?.subscription ?? null;

async function activate({ vendorId, sessionId, subscriptionId, amount, currency }) {
  const stripe = getStripe();
  const users = await col("user"), tx = await col("transactions");
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  await users.updateOne({ _id: oid(vendorId) }, { $set: { subscriptionPlan: "premium", subscriptionExpiresAt: periodEnd(sub) } });
  await (await tx()).updateOne(
    { stripeSessionId: sessionId },
    { $set: { status: "paid", stripeSubscriptionId: subscriptionId, amount, currency, paidAt: new Date() },
      $setOnInsert: { vendorId: oid(vendorId), plan: "premium", createdAt: new Date() } },
    { upsert: true }
  );
}

export async function stripeWebhook(req, res) {
  let event;
  try {
    event = getStripe().webhooks.constructEvent(req.body, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET);
  } catch {
    return res.status(400).json({ message: "Webhook signature verification failed." });
  }
  const stripe = getStripe();
  const tx = async () => (await col("transactions"));
  const obj = event.data.object;

  switch (event.type) {
    case "checkout.session.completed": {
      if (obj.mode !== "subscription" || !["paid", "no_payment_required"].includes(obj.payment_status)) break;
      const vendorId = obj.metadata?.vendorId;
      if (!isId(vendorId) || !obj.subscription) break;
      await activate({ vendorId, sessionId: obj.id, subscriptionId: obj.subscription, amount: (obj.amount_total || 0) / 100, currency: obj.currency });
      break;
    }
    case "invoice.paid": {
      if (obj.billing_reason !== "subscription_cycle") break;
      const subId = subIdOfInvoice(obj);
      if (!subId) break;
      const sub = await stripe.subscriptions.retrieve(subId);
      const vendorId = sub.metadata?.vendorId;
      if (!isId(vendorId)) break;
      const users = await col("user");
      await users.updateOne({ _id: oid(vendorId) }, { $set: { subscriptionPlan: "premium", subscriptionExpiresAt: periodEnd(sub) } });
      await (await tx()).updateOne({ stripeSessionId: `invoice_${obj.id}` },
        { $setOnInsert: { vendorId: oid(vendorId), plan: "premium", amount: (obj.amount_paid || 0) / 100, currency: obj.currency, stripeSubscriptionId: subId, status: "paid", createdAt: new Date() } },
        { upsert: true });
      break;
    }
    case "customer.subscription.updated": {
      const vendorId = obj.metadata?.vendorId;
      if (!isId(vendorId)) break;
      if (["canceled", "unpaid", "incomplete_expired"].includes(obj.status)) await downgradeVendor(oid(vendorId));
      else if (["active", "trialing"].includes(obj.status)) {
        const users = await col("user");
        await users.updateOne({ _id: oid(vendorId) }, { $set: { subscriptionExpiresAt: periodEnd(obj) } });
      }
      break;
    }
    case "customer.subscription.deleted": {
      const vendorId = obj.metadata?.vendorId;
      if (isId(vendorId)) await downgradeVendor(oid(vendorId));
      break;
    }
    case "checkout.session.expired":
      await (await tx()).updateOne({ stripeSessionId: obj.id, status: "pending" }, { $set: { status: "failed" } });
      break;
    default:
      break;
  }
  res.json({ received: true });
}
