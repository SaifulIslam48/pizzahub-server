import "dotenv/config";
import app from "./src/app.js";

const PORT = process.env.PORT || 5000;
if (!process.env.VERCEL) {
  app.listen(PORT, () => console.log(`PizzaHub API running on http://localhost:${PORT}`));
}
export default app;
