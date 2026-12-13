# E-Commerce Platform

A full-stack MERN e-commerce platform with Stripe payment integration, an admin dashboard, a searchable product catalog, a shopping cart, order tracking, and JWT authentication with customer and admin roles.

## Tech stack

- **Client:** React (Vite)
- **Server:** Node.js, Express
- **Database:** MongoDB (Mongoose)
- **Payments:** Stripe Checkout
- **Auth:** JWT with bcrypt password hashing

## Features

- Register and login with customer/admin role guards
- Storefront with featured picks, category browsing, and product pages
- Product catalog with search, category and price filters, sorting, and pagination
- Cart with quantities, checked against live stock and prices on the server
- Checkout through Stripe, with orders confirmed by a signed webhook
- Order history and status tracking for customers
- Admin dashboard with store stats, order management, and product management

## Running locally

Server:

```bash
cd server
npm install
cp .env.example .env   # fill in your own values
npm run dev
```

Client:

```bash
cd client
npm install
npm run dev
```

The client runs on http://localhost:5173 and talks to the API on http://localhost:5000. Without a `MONGODB_URI` the server keeps data in memory (with the starter catalog loaded), which resets on restart — handy for a quick look, not for real use.

With MongoDB connected, seed the demo accounts and starter catalog once:

```bash
cd server
npm run seed
```

The seed is safe to re-run: existing accounts and products are left untouched, except that products without a photo get the starter photo filled in.

## Environment variables

Server (`server/.env`): `PORT`, `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and the `DEMO_*` variables used by the seed script. `CLIENT_URL` can hold a comma-separated list of storefront origins. When the server runs behind a host proxy (Render, Railway), set `TRUST_PROXY=1` so the auth and checkout rate limits count each visitor's real IP instead of the shared proxy IP; leave it unset for direct deployments.

Client (`client/.env`): `VITE_API_URL`.

## Payments

Checkout saves the order first, then sends the customer to Stripe's
hosted payment page. The order is marked paid only when Stripe calls
`POST /api/payments/webhook` with a valid signature and the paid
amount matches the saved total, never from the browser redirect
alone. Subscribe the webhook endpoint to
`checkout.session.completed` and `checkout.session.expired` (an
expired unpaid session cancels the order and returns its stock).

Without `STRIPE_SECRET_KEY` the store still runs and orders can be
saved, but starting payment answers that card payment is not set up
yet and nothing is charged. Use Stripe test keys while developing;
for local webhook testing, forward events to
`http://localhost:5000/api/payments/webhook` and put the signing
secret it prints in `STRIPE_WEBHOOK_SECRET`.

## Orders and admin

Customers see their orders under **My orders**, with a tracking
timeline (placed, payment confirmed, shipped, delivered) showing the
date each step happened. The admin dashboard at `#/admin` shows store
stats and every order, with search and status filters.

The dashboard's **Products** tab manages the catalog: add and edit
products (prices are typed in dollars and stored in exact cents), hide a
product from the store and bring it back later, or delete it for good.
Hidden products stay in the admin list but disappear from the storefront.
Renaming a product keeps its existing slug, so shared product links keep
working unless the slug is edited on purpose.

Order status only moves forward: awaiting payment → confirmed (by the
payment webhook) → shipped → delivered. An unpaid order cannot be
shipped, and delivered or cancelled orders cannot change. Cancelling
before shipment returns the reserved stock, exactly once. Dashboard
revenue counts paid orders only, and a cancelled order never counts
toward it; cancelling a paid order still needs its refund handled in
Stripe.

## Tests

```bash
cd server
npm test
```
