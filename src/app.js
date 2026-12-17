import express from "express";
import cors from "cors";
import helmet from "helmet";
import menuRoutes from "./routes/menu.js";
import meRoutes from "./routes/me.js";
import uploadRoutes from "./routes/upload.js";
import vendorRoutes from "./routes/vendor.js";
import orderRoutes from "./routes/orders.js";
import adminRoutes from "./routes/admin.js";
import paymentRoutes from "./routes/payments.js";
import { stripeWebhook } from "./webhooks/stripe.js";
import { errorHandler, notFound } from "./middleware/error.js";
import { ah } from "./utils/helpers.js";

const app = express();
app.set("trust proxy", 1);
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));

const allowed = [(process.env.CLIENT_URL || "").replace(/\/$/, ""), ...(process.env.NODE_ENV !== "production" ? ["http://localhost:3000"] : [])].filter(Boolean);
app.use(cors({
  origin: (origin, cb) => (!origin || allowed.includes(origin) ? cb(null, true) : cb(new Error("Not allowed by CORS"))),
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  credentials: true,
}));

app.post("/api/webhooks/stripe", express.raw({ type: "application/json" }), ah(stripeWebhook));

app.use(express.json({ limit: "100kb" }));

app.get("/", (req, res) => res.json({ name: "PizzaHub API", status: "ok" }));
app.get("/api/health", (req, res) => res.json({
  status: "ok",
  time: new Date().toISOString(),
  config: {
    mongodb: Boolean(process.env.MONGODB_URI),
    clientUrl: process.env.CLIENT_URL || null,
    stripeKey: Boolean(process.env.STRIPE_SECRET_KEY),
    stripeWebhook: Boolean(process.env.STRIPE_WEBHOOK_SECRET),
    imgbbKey: Boolean(process.env.IMGBB_API_KEY),
  },
}));

app.use("/api/menu", menuRoutes);
app.use("/api/me", meRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/vendor", vendorRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/payments", paymentRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
