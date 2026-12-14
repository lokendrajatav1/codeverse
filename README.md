# Product & Order Management REST API

A production-structured **Node.js, Express.js, MongoDB, and Mongoose** REST API for an online store, implementing JWT role-based authentication, product catalog management, atomic inventory reservation, order lifecycle rules, security middleware, and automated integration tests.

---

## Tech Stack & External Packages

- **Runtime & Framework:** Node.js, Express.js (`express@5`)
- **Database & ODM:** MongoDB, Mongoose (`mongoose@9`)
- **Authentication & Security:** `jsonwebtoken`, `bcryptjs` (pure-JS bcrypt hashing), `helmet`, `cors`, `express-rate-limit`
- **Validation:** `zod` (request `body`, `params`, and `query` schemas)
- **Configuration:** `dotenv`
- **Testing:** `jest`, `supertest`

---

## Project Structure

```text
src/
├── config/
│   ├── db.js                 # Mongoose connection, timeouts, lifecycle listeners
│   └── env.js                # Validated & frozen environment configuration
├── controllers/
│   ├── auth.controller.js
│   ├── order.controller.js
│   └── product.controller.js
├── middleware/
│   ├── auth.js               # JWT authentication, optionalAuth, requireRole
│   ├── errorHandler.js       # 404 & centralized error normalization
│   ├── rateLimiter.js        # Brute-force rate limiter on auth endpoints
│   ├── requestLogger.js      # HTTP method/status/duration logger
│   └── validate.js           # Zod schema validation middleware
├── models/
│   ├── Order.js              # Order schema + embedded item snapshots + indexes
│   ├── Product.js            # Product schema + unique SKU index + query indexes
│   └── User.js               # User schema + bcrypt pre-save hook + unique email index
├── routes/
│   ├── auth.routes.js
│   ├── health.routes.js
│   ├── order.routes.js
│   └── product.routes.js
├── services/
│   ├── auth.service.js
│   ├── order.service.js      # Atomic inventory reservation & idempotent cancellation
│   └── product.service.js
├── utils/
│   ├── apiResponse.js        # Consistent JSON success wrapper
│   ├── AppError.js           # Operational error class with HTTP status codes
│   ├── jwt.js
│   └── logger.js
├── validators/
│   ├── auth.validator.js
│   ├── common.js
│   ├── order.validator.js
│   └── product.validator.js
├── app.js                    # Express app with Helmet, CORS, routes & error handlers
└── server.js                 # HTTP server boot & graceful shutdown
scripts/
├── seed.js                   # Idempotent admin, customer, and sample products seeder
└── verify-setup.js           # Database and health-check smoke verification script
tests/
└── api.test.js               # Jest + Supertest integration suite
postman/
├── Codeverse_Local.postman_environment.json
└── Codeverse_Store_API.postman_collection.json
```

---

## Setup Instructions

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Create environment file:**
   Copy `.env.example` to `.env` and set your local values (never commit `.env` with real secrets):
   ```bash
   cp .env.example .env
   ```

   **Environment Variables:**
   | Variable | Description | Example |
   | --- | --- | --- |
   | `PORT` | HTTP server port | `5050` |
   | `NODE_ENV` | Runtime environment (`development`, `test`, `production`) | `development` |
   | `MONGO_URI` | **Required** MongoDB connection string | `mongodb://127.0.0.1:27017/codeverse_store` |
   | `JWT_SECRET` | **Required** secret key for signing JWTs (min 32 chars in production) | `replace_with_a_long_random_secret` |
   | `JWT_EXPIRES_IN` | JWT lifetime | `1d` |
   | `CORS_ORIGIN` | Allowed origin (`*` or comma-separated origins) | `*` |

3. **Ensure MongoDB is running** locally on `127.0.0.1:27017` (or set `MONGO_URI` to your MongoDB instance).

4. **Seed initial Admin, Customer, and sample Products (optional):**
   ```bash
   npm run seed
   ```
   Default seed accounts (overridable via `SEED_ADMIN_*` / `SEED_CUSTOMER_*` env vars):
   - Admin: `admin@store.local` / `Admin@1234`
   - Customer: `customer@store.local` / `Customer@1234`

5. **Run the server:**
   ```bash
   npm run dev     # Development with file watching
   npm start       # Production start
   ```

---

## Running Automated Tests

The test suite uses **Jest + Supertest** against a dedicated isolated test database (`codeverse_jest_test`) and cleans up automatically on completion:

```bash
npm test
```

> **Note:** `npm test` runs `jest --runInBand` for deterministic database isolation. [src/config/db.js](src/config/db.js) passes `runtimeAdapters: { os }` to Mongoose so `mongodb@7` connects cleanly inside Jest without extra Node flags.

**Covered Scenarios (`tests/api.test.js`):**
- Health endpoint, malformed JSON handling (`400`), and Helmet security headers (`x-powered-by` disabled, `x-content-type-options: nosniff`)
- Customer registration (bcrypt password hashing, duplicate email `409`, role escalation prevention `400`), login (`401` on invalid credentials, rate-limit headers), and `GET /api/auth/me`
- Role-based access control (`401` unauthenticated, `403` customer accessing admin routes & admin accessing customer order routes)
- Product validation (negative price/stock `400`, invalid types `400`, invalid ObjectId `400`, price-range validation `400`, unique SKU `409`), product update (`PATCH`), category filter, keyword search, price sorting, pagination, and soft deactivation hiding from public endpoints while remaining visible to admins
- Order placement with server-calculated `unitPrice`, `lineTotal`, and `grandTotal`, and rejection of inactive products (`400`)
- Customer order isolation (`GET /api/orders/my`) vs Admin all-orders filtering (`GET /api/orders`, including invalid date-range rejection `400`)
- Atomic inventory check preventing partial stock reduction on multi-item failure and preventing concurrent overselling when racing for the last item
- Order status transitions (`shipped` cannot be cancelled) and atomic idempotent cancellation (repeated or concurrent cancellations never restore stock more than once)

---

## Database Models, Indexes & Business Rules

### Models & Indexes
1. **User (`users`):** `name`, `email`, `password` (`select: false`, bcrypt hashed in pre-save hook), `role` (`customer | admin`).
   - Indexes: `{ email: 1 }` (`unique: true`), `{ role: 1 }`.
2. **Product (`products`):** `name`, `description`, `price` (`>= 0`), `stockQuantity` (integer `>= 0`), `sku` (uppercase), `category`, `isActive` (boolean).
   - Indexes: `{ sku: 1 }` (`unique: true`), `{ isActive: 1, category: 1, price: 1 }`, `{ createdAt: -1 }`, text index on `{ name, description, category }`.
3. **Order (`orders`):** `customer` (`ObjectId -> User`), `items` (authoritative product snapshot: `product`, `name`, `sku`, `unitPrice`, `quantity`, `lineTotal`), `grandTotal`, `status` (`pending | confirmed | shipped | cancelled`), `stockRestored` (boolean guard), `cancelledAt`.
   - Indexes: `{ customer: 1, createdAt: -1 }`, `{ status: 1, createdAt: -1 }`, `{ createdAt: -1 }`.

### Key Business Rules
- **Authoritative Pricing:** Clients submit only `{ productId, quantity }`. Unit prices, line totals, and `grandTotal` are always calculated on the server from MongoDB product records.
- **Preventing Overselling & Partial Reduction:**
  - `src/services/order.service.js` inspects the active MongoDB driver topology (`topology.description`) rather than silently guessing.
  - **On Replica Sets / Sharded Clusters:** Executes stock decrements and order creation inside a MongoDB multi-document transaction (`session.withTransaction`), sorting `items` deterministically by `productId` to avoid deadlocks.
  - **On Standalone MongoDB (atomic compensating strategy):** Performs an atomic conditional `Product.findOneAndUpdate({ _id, isActive: true, stockQuantity: { $gte: quantity } }, { $inc: { stockQuantity: -quantity } })` per item in deterministic `productId` order. Because single-document updates are atomic in MongoDB, concurrent requests for the last item cannot oversell (`$gte` matches at most once). If any subsequent item or order creation fails, a compensating `$inc` rollback restores all previously decremented items immediately.
- **Single Stock Restoration on Cancellation:**
  - Transitioning to `cancelled` is only allowed from `pending` or `confirmed`.
  - Uses an atomic conditional update `{ _id: orderId, status: { $in: ['pending', 'confirmed'] }, stockRestored: false }` -> `{ $set: { status: 'cancelled', stockRestored: true, cancelledAt } }`. Even concurrent or repeated cancellation calls can match `stockRestored: false` at most once; subsequent calls fail with `400` without touching inventory.
- **Soft Product Deactivation:** `DELETE /api/products/:id` sets `isActive: false` so historical orders keep valid product references while public catalog queries hide deactivated items.

---

## API Documentation

Base URL: `http://localhost:5050`  
Standard Success Format: `{ "success": true, "message": "...", "data": { ... }, "meta": { ... } }`  
Standard Error Format: `{ "success": false, "message": "...", "details": [...] }`

| Method | Endpoint | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Server & MongoDB health check |
| `POST` | `/api/auth/register` | Public | Register a new customer |
| `POST` | `/api/auth/login` | Public | Login & get JWT |
| `GET` | `/api/auth/me` | Logged in | Get current user profile |
| `POST` | `/api/products` | Admin | Create product |
| `GET` | `/api/products` | Public | List/search/filter/sort/paginate products (`search`, `category`, `minPrice`, `maxPrice`, `sort`, `page`, `limit`) |
| `GET` | `/api/products/:id` | Public | Get product details |
| `PATCH` | `/api/products/:id` | Admin | Update product fields |
| `DELETE` | `/api/products/:id` | Admin | Deactivate product (`isActive: false`) |
| `POST` | `/api/orders` | Customer | Place an order |
| `GET` | `/api/orders/my` | Customer | List logged-in customer's orders |
| `GET` | `/api/orders` | Admin | List all orders with filters |
| `PATCH` | `/api/orders/:id/status` | Admin | Update order status (`pending`, `confirmed`, `shipped`, `cancelled`) |

### Postman Collection & Sample `curl` Commands

Import [postman/Codeverse_Store_API.postman_collection.json](postman/Codeverse_Store_API.postman_collection.json) and [postman/Codeverse_Local.postman_environment.json](postman/Codeverse_Local.postman_environment.json) into Postman (or run via Postman CLI with `postman collection run postman/Codeverse_Store_API.postman_collection.json -e postman/Codeverse_Local.postman_environment.json` — the collection includes automated `pm.test` assertions and token/ID chaining scripts). Alternatively, run sample `curl` requests:

```bash
# 1. Register Customer
curl -X POST http://localhost:5050/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Lokendra","email":"lokendra@example.com","password":"Password@123"}'

# 2. Login (Admin or Customer)
curl -X POST http://localhost:5050/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@store.local","password":"Admin@1234"}'

# 3. Current Profile
curl http://localhost:5050/api/auth/me \
  -H "Authorization: Bearer <JWT_TOKEN>"

# 4. Create Product (Admin)
curl -X POST http://localhost:5050/api/products \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_JWT>" \
  -d '{"name":"Keyboard","description":"Mechanical","price":89.99,"stockQuantity":20,"sku":"KEY-001","category":"Electronics"}'

# 5. List / Search / Filter / Sort Products (Public)
curl "http://localhost:5050/api/products?page=1&limit=10&category=Electronics&search=key&sort=price_asc"

# 6. Place Order (Customer)
curl -X POST http://localhost:5050/api/orders \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <CUSTOMER_JWT>" \
  -d '{"items":[{"productId":"<PRODUCT_ID>","quantity":2}]}'

# 7. Cancel Order (Admin)
curl -X PATCH http://localhost:5050/api/orders/<ORDER_ID>/status \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ADMIN_JWT>" \
  -d '{"status":"cancelled"}'
```

---

## Assumptions, Known Limitations & AI Disclosure

- **Assumptions:**
  - Public `POST /api/auth/register` strictly registers `customer` accounts; `admin` accounts are provisioned via `npm run seed` (or database seeding) to prevent privilege escalation.
  - `DELETE /api/products/:id` performs soft-deactivation (`isActive: false`) rather than hard deletion to preserve order integrity.
  - Shipped orders cannot be cancelled (`pending` -> `confirmed | shipped | cancelled`, `confirmed` -> `shipped | cancelled`).
- **Known Limitations:**
  - Local development runs against standalone MongoDB, where multi-document ACID transactions are unsupported; the compensating rollback strategy handles failures safely in app code, though true crash-recovery mid-rollback in production requires a MongoDB replica set (automatically used by `order.service.js` when the driver topology supports transactions).
  - Rate limiting uses `express-rate-limit`'s default in-memory store (sufficient for single-instance deployment; clustered deployments should use a Redis store).
- **AI Tool Used:** Google Antigravity AI coding assistant was used for scaffolding, implementation review, and test generation.
