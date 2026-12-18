import { Router } from "express";
import multer from "multer";
import { verifyJWT } from "../middleware/auth.js";
import { ah, HttpError } from "../utils/helpers.js";

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 4 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (/^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype) ? cb(null, true) : cb(new HttpError(400, "Only PNG, JPG, WEBP or GIF images are allowed."))),
});

router.post("/", verifyJWT, upload.single("image"), ah(async (req, res) => {
  if (!req.file) throw new HttpError(400, "No image file received.");
  if (!process.env.IMGBB_API_KEY) throw new HttpError(500, "Image upload is not configured: IMGBB_API_KEY is missing on the server.");

  let data;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const fd = new FormData();
      fd.append("image", req.file.buffer.toString("base64"));
      const r = await fetch(`https://api.imgbb.com/1/upload?key=${process.env.IMGBB_API_KEY}`, { method: "POST", body: fd });
      data = await r.json().catch(() => null);
      if (r.ok && data?.success) break;
      const maintenance = [100, 111].includes(data?.error?.code) || /maintenance/i.test(String(data?.error?.message || ""));
      if (attempt === 3) throw new HttpError(maintenance ? 503 : 502, maintenance ? "ImgBB is temporarily down for maintenance. Please wait a few minutes and try again." : "Image upload failed. Please try again.");
    } catch (e) {
      if (e instanceof HttpError) throw e;
      if (attempt === 3) throw new HttpError(502, "Could not reach ImgBB. Please try again.");
    }
    await new Promise((r) => setTimeout(r, attempt * 3000));
  }
  res.status(201).json({ url: data.data.display_url || data.data.url });
}));

export default router;
