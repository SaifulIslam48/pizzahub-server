# PizzaHub — Server (Express + MongoDB)

REST API for the PizzaHub pizza ordering & delivery platform.

- **Live site:** https://pizzahub-client-hazel.vercel.app
- **Client repository:** https://github.com/SaifulIslam48/pizzahub-client
- **Server repository:** https://github.com/SaifulIslam48/pizzahub-server
- **Server (live API):** https://pizzahub-new-server.onrender.com

## Important features
- JWT verification middleware (`verifyJWT`) + role middleware (`requireRole`): **401** for missing/invalid/expired tokens, **403** for wrong role or blocked user
- Role and blocked status are always read from MongoDB, never from the token or the request body
- Ownership checks before every update/delete; server-side validation on all inputs
- Collections: `menuItems`, `orders`, `transactions` (+ Better Auth's `user`, `session`, `account`, `verification`, `jwks` — note: the user collection is singular `user`)
- Free plan limit (3 active items); Premium is activated **only** by a signature-verified Stripe webhook
- Duplicate active order prevention, strict order state rules, read-only transactions for admins
- Image upload proxy to ImgBB (the key never reaches the browser)

## Tech stack (npm packages)
`express`, `cors`, `helmet`, `dotenv`, `mongodb`, `jose`, `stripe`, `multer`

## Installation & run locally
```bash
git clone <server-repo> && cd pizzahub-server
npm install
cp .env.example .env        # fill in values
npm run dev                 # http://localhost:5000  (health: /api/health)
```
Admin account (needs the client running, because Better Auth lives in the client app):
```bash
npm run seed:admin          # uses ADMIN_EMAIL / ADMIN_PASSWORD from .env
npm run seed:demo           # optional demo vendors + approved menu items
```
Stripe webhook locally:
```bash
stripe listen --forward-to localhost:5000/api/webhooks/stripe   # put the printed whsec_... in STRIPE_WEBHOOK_SECRET
```

## Environment variables
| Name | Purpose |
|---|---|
| `PORT`, `NODE_ENV` | server port / environment |
| `MONGODB_URI`, `MONGODB_DB` | MongoDB credentials (same DB as the client) |
| `CLIENT_URL` | URL of the Next.js client (CORS origin, JWT issuer/audience, JWKS host). No trailing slash. Must equal `BETTER_AUTH_URL` in the client |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe |
| `IMGBB_API_KEY` | ImgBB |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | only for `npm run seed:admin` |

## API overview
| Access | Method & path | Purpose |
|---|---|---|
| Public | `GET /api/menu` | search / filter / sort / paginate approved + active items |
| Public | `GET /api/menu/featured`, `/api/menu/meta`, `/api/menu/:id` | featured (Premium first), filter options, item details |
| Any user | `GET/PATCH /api/me` | profile (only name, image, businessName are editable) |
| Any user | `POST /api/upload` | image → ImgBB |
| Customer | `POST /api/orders` | place order (own-item, duplicate, availability checks) |
| Customer | `GET /api/orders`, `/api/orders/stats` | my orders / overview |
| Customer | `PATCH /api/orders/:id/cancel` | cancel while pending |
| Customer | `PATCH /api/orders/pay` | "Pay" for accepted orders (recorded on the server, no Stripe, per assignment) |
| Vendor | `GET /api/vendor/stats` | overview + chart data |
| Vendor | `GET/POST /api/vendor/items`, `GET/PUT/DELETE /api/vendor/items/:id`, `PATCH .../availability` | menu items CRUD |
| Vendor | `GET /api/vendor/orders`, `PATCH /api/vendor/orders/:id` | accept / reject pending orders |
| Vendor | `GET /api/vendor/subscription` | plan, usage, payment history |
| Vendor | `POST /api/payments/checkout`, `GET /api/payments/status`, `POST /api/payments/cancel` | Stripe Checkout, polling, cancel at period end |
| Stripe | `POST /api/webhooks/stripe` | verified webhook (raw body) |
| Admin | `GET /api/admin/stats` | overview |
| Admin | `GET /api/admin/users`, `GET /api/admin/users/:id`, `PATCH .../block` | manage users (block / unblock) |
| Admin | `GET /api/admin/items`, `PATCH .../status`, `DELETE .../:id` | approve / reject / deactivate / delete items |
| Admin | `GET /api/admin/transactions` | read-only |

## Challenge implementation notes
**1. Advanced search & sorting** — `GET /api/menu?search=&category=&location=&sort=price_asc|price_desc|newest&page=&limit=`.
One aggregation: match approved + available → `$lookup` vendor (hide blocked vendors) → regex search (escaped) over name, description, category, location, restaurant name → `$sort` by price (or newest) → `$facet` for page data + total.

**2. JWT / token verification** — middleware flow of `verifyJWT`:
1. read `Authorization: Bearer <token>` (missing → 401)
2. `jose.jwtVerify` against the client's JWKS (`CLIENT_URL/api/auth/jwks`), checking signature, issuer, audience and expiry (invalid/expired → 401, with code `TOKEN_INVALID` / `TOKEN_EXPIRED`)
3. load the user from MongoDB by `sub`; blocked user → 403 (`BLOCKED`)
4. lazily downgrade expired Premium vendors
5. `requireRole(...)` → 403 if the role does not match

**3. Overall appearance** — handled in the client repo.

## Stripe notes
- Checkout Session is created on the server; the vendor id comes from the verified token, so nobody can create a session for another vendor.
- Webhook events handled: `checkout.session.completed` (activate Premium + save transaction), `invoice.paid` (renewals), `customer.subscription.updated` / `deleted` (cancel / expire → Free), `checkout.session.expired` (mark failed).
- Test card: `4242 4242 4242 4242`, any future date, any CVC.

## Deploy (Vercel)
Import the repo, add all env variables, deploy (`vercel.json` is included). Then add `https://YOUR-SERVER.vercel.app/api/webhooks/stripe` in the Stripe dashboard.

## Removing demo data
`npm run remove:demo` deletes the demo vendors created by `seed:demo` (emails ending with `@pizzahub-demo.com`) together with their items, orders and transactions. Real accounts are never touched.