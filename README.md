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

Server (`server/.env`): `PORT`, `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and the `DEMO_*` variables used by the seed script.

Client (`client/.env`): `VITE_API_URL`.

## Tests

```bash
cd server
npm test
```
