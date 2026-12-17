import { CATEGORIES } from "./constants.js";

const isIbbUrl = (u) => {
  try {
    const x = new URL(u);
    return x.protocol === "https:" && (x.hostname === "ibb.co" || x.hostname.endsWith(".ibb.co"));
  } catch {
    return false;
  }
};
export { isIbbUrl };

export function validateItem(b = {}) {
  const errors = {};
  const itemName = String(b.itemName ?? "").trim();
  const description = String(b.description ?? "").trim();
  const location = String(b.location ?? "").trim();
  const category = String(b.category ?? "");
  const price = Number(b.price);
  const images = Array.isArray(b.images) ? b.images.filter((x) => typeof x === "string") : [];

  if (itemName.length < 2 || itemName.length > 80) errors.itemName = "Item name must be 2-80 characters.";
  if (!CATEGORIES.includes(category)) errors.category = "Choose a valid category.";
  if (description.length < 10 || description.length > 1000) errors.description = "Description must be 10-1000 characters.";
  if (!Number.isFinite(price) || price <= 0 || price > 10000) errors.price = "Enter a price greater than 0.";
  if (location.length < 2 || location.length > 80) errors.location = "Location must be 2-80 characters.";
  if (images.length < 1 || images.length > 4) errors.images = "Upload 1 to 4 images.";
  else if (!images.every(isIbbUrl)) errors.images = "Images must be uploaded through ImgBB.";

  return { errors, data: { itemName, category, description, price: Math.round(price * 100) / 100, location, images } };
}

export function validateOrder(b = {}) {
  const errors = {};
  const deliveryDate = String(b.deliveryDate ?? "");
  const deliveryAddress = String(b.deliveryAddress ?? "").trim();
  const message = String(b.message ?? "").trim();
  const quantity = b.quantity === undefined ? 1 : Number(b.quantity);

  const valid = /^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) && !Number.isNaN(Date.parse(deliveryDate));
  if (!valid) errors.deliveryDate = "Choose a valid delivery date.";
  else {

    const floor = new Date(Date.now() - 24 * 3600 * 1000).toISOString().slice(0, 10);
    if (deliveryDate < floor) errors.deliveryDate = "Delivery date cannot be in the past.";
  }
  if (deliveryAddress.length < 5 || deliveryAddress.length > 200) errors.deliveryAddress = "Enter a delivery address (5-200 characters).";
  if (message.length > 500) errors.message = "Message must be 500 characters or fewer.";
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) errors.quantity = "Quantity must be between 1 and 20.";

  return { errors, data: { deliveryDate, deliveryAddress, message, quantity } };
}
