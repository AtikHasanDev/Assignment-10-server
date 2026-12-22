# KrishiHaat API

[Live site](https://krishihaat-atikhasan.vercel.app) · [API readiness](https://krishihaat-api-j0na.onrender.com/api/health/ready) · [Client](https://github.com/AtikHasanDev/Assignment-10) · [Server](https://github.com/AtikHasanDev/Assignment-10-server)

KrishiHaat lets buyers pre-order produce from verified farmer groups in Bangladesh. This API manages operator verification, crops, harvests, buyer orders, sandbox payment validation, Gemini assistance and role-specific analytics. The demo administrator is admin@krishihaat.example.com. The private submission includes passwords for all three roles.

## Architecture

Feature modules in src/modules separate routes, controllers and services. Five Mongoose models cover users, crops, batches, orders and payments. Better Auth uses the shared user record and manages its own authentication metadata. Analytics use MongoDB aggregation. Gemini requests do not require another collection.

The TypeScript service uses Express, cors, helmet, dotenv, Mongoose, better-auth, @better-auth/mongo-adapter, jose, Zod, multer and sharp. See [package.json](package.json) for versions and test tools.

## Production configuration

| Variable | Value |
| --- | --- |
| CLIENT_URL and BETTER_AUTH_URL | https://krishihaat-atikhasan.vercel.app |
| PAYMENT_SERVER_URL | https://krishihaat-api-j0na.onrender.com |

The Next.js client proxies /api/auth/* to Render for first-party cookies. Register https://krishihaat-atikhasan.vercel.app/api/auth/callback/google with Google. SSLCommerz posts directly to Render. Keep database and provider secrets in the host environment. Use Atlas or a replica set for transactions.

## Local development

1. Use Node.js 24 and run `npm ci`.
2. Copy `.env.example` to `.env`. Set `MONGODB_URI` to a running local MongoDB or Atlas instance. Include a database name such as `/krishihaat` before any query string. Keep credentials out of Git.
3. Set `CLIENT_URL` to the frontend origin and `PORT` to the API port if overriding the defaults.
4. Run `npm run dev`. The HTTP listener starts after Mongoose connects.

[Health](http://localhost:5000/api/health) reports HTTP availability.
[Readiness](http://localhost:5000/api/health/ready) returns 200 while MongoDB is connected and 503 while disconnected.

## Verification

- `npm test` runs configuration and HTTP tests without MongoDB.
- `npm run test:db` uses mongodb-memory-server-core to launch an isolated temporary database. The first run downloads a MongoDB binary (about 749 MB on Windows).
- `npm run build` compiles TypeScript. Use `npm start` to run the compiled API.

## Authentication

For local development set `BETTER_AUTH_URL` to the server origin. Generate distinct random values of at least 32 characters for `BETTER_AUTH_SECRET` and `JWT_SECRET`. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` from the Google web client. Register `http://localhost:5000/api/auth/callback/google` for local development and the corresponding HTTPS callback for production.

Use credentialed requests from `CLIENT_URL` so the browser retains the Better Auth session cookie.

- `GET /api/districts` lists valid district names.
- `POST /api/auth/sign-up/email` accepts name, email, password, phone, district and role. Operators must provide farmName and start unverified. Other roles register as buyers.
- `POST /api/auth/sign-in/email` uses email and password. For Google, use `POST /api/auth/sign-in/social` with provider `google` and the frontend callbackURL.
- `GET /api/auth/get-session` restores a browser session. `GET /api/auth/token` exchanges it for a 15-minute JWT. Keep the JWT in memory and request another with the session cookie after expiry.
- `GET /api/auth/me` requires an Authorization header with a Bearer JWT. Protected routes check the current session and user record. Missing or invalid credentials return 401. Insufficient permissions return 403.
- `POST /api/auth/sign-out` revokes the current session and associated JWT access.

Run `npm run test:auth` for isolated HTTP integration tests with the same temporary MongoDB runtime as `npm run test:db`. The Google test checks the redirect without contacting a real account.

## Crop management

Public reads return active crops sorted by name. Admin routes require a Bearer JWT and a current admin role.

| Method | Path | Access and behavior |
| --- | --- | --- |
| GET | /api/crops | Public list |
| GET | /api/crops/:id | Public active crop |
| GET | /api/admin/crops | Admin list including inactive crops |
| POST | /api/crops | Admin create, returns 201 |
| PATCH | /api/crops/:id | Admin edit or set isActive |
| DELETE | /api/crops/:id | Admin delete unused crop, returns 204 |

Creation requires name, category, image (HTTP or HTTPS URL), season and description. The optional isActive flag defaults to true. Categories are Fruit, Vegetable, Rice & Grain, Fish, Honey & Dairy and Spice.

Names ignore case and repeated spaces for uniqueness. Duplicate names and deletion of crops referenced by any batch return 409. Deactivate a referenced crop to remove it from public listings. Run `npm run test:crops` for isolated integration tests.

## Users and operator verification

All endpoints below require a Bearer JWT. Responses are private and use no-store caching.

| Method | Path | Access |
| --- | --- | --- |
| GET | /api/admin/users | Admin only. Optional role query accepts user, operator or admin. |
| PATCH | /api/admin/users/:id/verify | Admin only. Send `{"isVerified":true}` to verify or false to revoke. |
| GET | /api/profile | Current account, including phone and address |
| PATCH | /api/profile | Current account only |

The admin directory omits private phone and address fields. Verification only applies to operators and takes effect on the next protected request.

Send profile changes as JSON or multipart form data. Allowed fields are name, phone, district, address, image and (for operators) farmName. Email, role, account ID and verification flags cannot be edited. After saving, refetch the Better Auth session to refresh the displayed name and photo.

Use an HTTPS URL for image or attach one JPEG, PNG or WebP file under the image field. Files are limited to 5 MiB and 25 megapixels. The server removes metadata, resizes to fit 512 × 512 and uploads the JPEG to ImgBB with the server-only IMGBB_API_KEY. Uploaded photos are publicly accessible by URL. Failed uploads leave the saved profile unchanged.

Run `npm run test:users` for isolated permission, verification and upload tests. These tests simulate ImgBB and use a temporary MongoDB instance.

## Harvest batches

Use Atlas or a MongoDB replica set for batch writes. The API uses transactions to keep inventory edits, crop references and order transitions consistent.

| Method | Path | Access |
| --- | --- | --- |
| GET | /api/batches | Public, newest open batches including sold-out batches |
| GET | /api/batches/:id | Public details including current status |
| GET | /api/operator/batches | Operator's own batches across all statuses |
| GET | /api/admin/batches | Admin list with optional status query |
| POST | /api/batches | Verified operator |
| PATCH | /api/batches/:id | Verified owner, open batch only |
| DELETE | /api/batches/:id | Verified owner, no confirmed, dispatched or delivered orders |
| PATCH | /api/batches/:id/status | Verified owner, allowed transitions only |

Example creation payload

```json
{
  "cropId": "65d0123456789abcdef01234",
  "title": "Rajshahi Himsagar Mango",
  "description": "Hand-picked mangoes packed in ventilated crates.",
  "image": "https://example.com/mango.jpg",
  "district": "Rajshahi",
  "harvestDate": "2030-06-10",
  "totalKg": 2000,
  "minOrderKg": 5,
  "pricePerKg": 120,
  "deliveryCharge": 60
}
```

Use an active crop ID and a future YYYY-MM-DD date. Dates represent midnight in Asia/Dhaka and are returned as UTC timestamps. Quantities are positive whole kilograms. Prices and delivery charges are positive BDT amounts with up to two decimal places. The server sets the crop details, operator identity, open status and initial available quantity. Edits accept a subset of the example fields except cropId and preserve the amount sold.

Send a status field with dispatched or cancelled for an open batch, or delivered for a dispatched batch. Confirmed orders follow dispatch or cancellation. Cancelled confirmed orders become refund_pending. Delivery updates dispatched orders. Delivered and cancelled are final.

Run `npm run test:batches` to exercise these rules with a temporary replica set and simulated order records.

### Public batch search and pagination

`GET /api/batches?search=mango&category=Fruit&district=Rajshahi&sort=price-asc&page=1&limit=9`

The public list returns an object instead of a bare array. Use `batches` for the current page, `total` for the filtered count, `page` for the requested page and `totalPages` for navigation. Empty searches with no matches have zero pages. A page beyond the last returns an empty list and preserves the filtered count.

| Parameter | Behavior |
| --- | --- |
| search | Case-insensitive literal substring of the title or crop name, up to 160 characters |
| category | Exact crop category |
| district | Exact district from /api/districts |
| sort | newest (default), price-asc, price-desc or harvest-asc |
| page | Positive integer, defaults to 1 |
| limit | 1 through 9, defaults to 9 |

Omit unused filters. Unknown or repeated parameters and invalid values return HTTP 400. Open batches remain visible at zero stock. Ties use the batch ID for consistent ordering. The client should save the parameters in the URL and reset page to 1 whenever filters, search or sorting change. Operator and admin lists retain their existing array responses.

## Demo database

Run `npm run seed` from the server root with the database name set to `krishihaat` on Atlas or a local replica set. Use a demo database only. This command creates a working administrator and fictional operators and buyers. It inserts missing seed IDs in a transaction, preserves existing records and fails on conflicting unique names or emails. Reruns may recreate deleted seed records.

The initial dataset contains 12 crops, 24 batches, four verified operators, two pending operators, eight buyers and one admin. Of the 22 open batches, two are sold out. One additional batch is dispatched and one delivered.

| Demo role | Email |
| --- | --- |
| Admin | admin@krishihaat.example.com |
| Verified operator | operator@krishihaat.example.com |
| Pending operator | pending@krishihaat.example.com |
| Buyer | buyer@krishihaat.example.com |

The demo includes 36 synthetic paid orders with matching VALID payment records for eight buyers. They appear in dashboard totals and are identified by the method "Demo payment" and a DEMO- validation ID. No gateway request or transfer of money occurs. Four original zero-stock batches get historical orders without a second deduction. Four open batches get partial sales. Batch stock changes, orders and payments commit together. Reruns skip batches that already have orders or payments. The image migration also updates matching demo order snapshots.

The server and seed script preserve an existing full unique email index on the shared user collection, including email_1. On a fresh database they use Better Auth's user_email_uidx name.

Random passwords are generated on first use and kept in the Git-ignored `.env.seed.json` in the server root. Keep this file private and back it up securely. The script does not reset passwords. Run `npm run test:seed` for an isolated test of logins, image serving and reruns.

The generated WebP photographs are bundled in `public/harvest`. Include this folder when deploying the server. Image URLs use BETTER_AUTH_URL as the server origin. For the seed command only, override BETTER_AUTH_URL with the HTTPS Render API origin and run `npm run seed:images` once to replace the default localhost image URLs on seed records. This leaves custom photos unchanged.

## Sandbox checkout

Set SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWORD in the server environment only.
Set PAYMENT_SERVER_URL to the deployed public HTTPS API origin without a path.
Missing settings disable checkout with HTTP 503. No production gateway is used.

POST /api/orders accepts a buyer bearer token and JSON with batchId, quantityKg,
buyerPhone, deliveryDistrict, deliveryPostcode (four digits) and deliveryAddress. Redirect to the returned GatewayPageURL.
The API calculates BDT pricing from the stored batch and verifies settlement before
deducting stock. POST /api/payment/ipn and /api/payment/success validate with SSLCommerz.
The fail and cancel URLs include a per-order key. Redact query strings from access logs.
Both confirmed and refund-pending checkouts return to /payment/success. The client retrieves GET /api/orders/:tranId to distinguish a confirmed order from a cancelled order awaiting a refund.
Refunds require manual follow-up. Run npm run test:orders for isolated gateway simulations.

## Gemini batch descriptions

Set GEMINI_API_KEY in the server .env file and restart Express. GEMINI_MODEL optionally overrides the default gemini-3.5-flash-lite. Keep the key out of client builds and version control.

POST /api/ai/batch-description requires a verified operator session. Send cropId, district and optional notes (400 characters maximum). The server looks up an active crop and sends only its name, category, district and notes to Gemini. The response contains a description for review. No batch is written. Requests are limited to one per operator per 10 seconds per server process. Manual entry remains available when credentials are missing or quota is exhausted.

Run npm run test:batches for the isolated integration tests with simulated Gemini responses.

## Order and payment modules

The order module owns checkout, order queries and the Order model. The payment module owns sandbox communication, payment history, callbacks and the Payment model. Each module separates routes, controllers, validation and service logic. The five application collections are unchanged.

| GET path | Access | Compatible path used by the client |
| --- | --- | --- |
| /api/orders/my | Buyer, own orders | /api/orders |
| /api/payments/my | Buyer, own payments | /api/payments |
| /api/batches/:id/orders | Operator, owned batch only | /api/operator/orders?batchId=:id |

The batch-specific route returns 404 for missing or unowned batches. List requests derive identity from the verified session. Missing or invalid bearer tokens return 401 and incorrect roles return 403.

The gateway posts to /api/payment/:event. Success and IPN require a matching gateway validation ID. Failure and cancellation require the callback key. Order state, payment creation and conditional inventory updates share one MongoDB transaction.

## Gemini kitchen tips

Signed-in buyers can request storage suggestions and two recipes from Batch Details or My Orders. POST /api/ai/kitchen-tips accepts only batchId. The server sends the stored crop name and category to Gemini using the same server configuration as the operator writer. It validates storage tips and each recipe's name, ingredients and method before responding. Requests are limited to one per buyer every ten seconds per server process.
