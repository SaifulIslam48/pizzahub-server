import { createRemoteJWKSet, jwtVerify } from "jose";
import { ObjectId } from "mongodb";
import { col } from "../config/db.js";
import { syncPlan } from "../utils/plan.js";
import { ah } from "../utils/helpers.js";

const clientUrl = () => (process.env.CLIENT_URL || "").replace(/\/$/, "");
let JWKS;
const jwks = () => (JWKS ??= createRemoteJWKSet(new URL(`${clientUrl()}/api/auth/jwks`)));

export const verifyJWT = ah(async function verifyJWT(req, res, next) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return res.status(401).json({ message: "Authentication required." });
  let payload;
  try {
    ({ payload } = await jwtVerify(header.slice(7), jwks(), { issuer: clientUrl(), audience: clientUrl() }));
  } catch (err) {
    const expired = err?.code === "ERR_JWT_EXPIRED";
    return res.status(401).json({ message: expired ? "Token expired. Please sign in again." : "Invalid token.", code: expired ? "TOKEN_EXPIRED" : "TOKEN_INVALID" });
  }
  if (!payload.sub || !ObjectId.isValid(payload.sub)) return res.status(401).json({ message: "Invalid token." });

  const users = await col("user");
  let user = await users.findOne({ _id: new ObjectId(payload.sub) });
  if (!user) return res.status(401).json({ message: "Account not found." });
  if (user.isBlocked) return res.status(403).json({ message: "Your account is blocked. Contact support.", code: "BLOCKED" });
  user = await syncPlan(user);
  req.user = user;
  next();
});

export const requireRole = (...roles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: "Authentication required." });
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ message: `This action is only available to: ${roles.join(", ")}.`, code: "FORBIDDEN_ROLE" });
  }
  next();
};
