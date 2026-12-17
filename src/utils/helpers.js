import { ObjectId } from "mongodb";

export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
export const oid = (v) => new ObjectId(String(v));
export const isId = (v) => typeof v === "string" && /^[a-f0-9]{24}$/i.test(v);
export const str = (v) => (typeof v === "string" ? v.trim() : "");
export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const paging = (q, def = 10, max = 50) => {
  const page = Math.max(1, parseInt(q.page) || 1);
  const limit = Math.min(max, Math.max(1, parseInt(q.limit) || def));
  return { page, limit, skip: (page - 1) * limit };
};
export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}
