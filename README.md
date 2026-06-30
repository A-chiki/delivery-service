# Delivery Service

Delivery agent panel for the QuickBowl food delivery platform — registration & verification, going online, order assignment, accept, pickup verification, delivery confirmation, earnings, ratings, and analytics.

Built standalone to match the conventions of the main [quickbowl](https://github.com/ram-begin/quickbowl) repo, so it can be dropped in as a 6th service with minimal changes.

## Stack

Node.js, Express, PostgreSQL, Kafka (`kafkajs`), JWT auth (shared secret with `user-service`).

## Local setup

```bash
npm install
cp .env.example .env   # fill in real values
npm run dev
```

Needs a running Postgres and Kafka broker — either point `.env` at existing ones from the main repo's `docker-compose.yml`, or run minimal local instances:

```bash
docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=changeme postgres:15
```

For Kafka, either run the `zookeeper`+`kafka` services from the main repo's compose file, or skip it — the service boots fine without Kafka and just logs a warning (same non-fatal pattern as `payment-service` and `order-service`).

The database schema (3 tables: `delivery_agents`, `deliveries`, `agent_ratings`) is created automatically on first boot — no manual migration step.

## Frontend

A self-contained rider panel lives in `frontend/` and is served directly by this service — no build step, no separate app, same pattern as `user-service` and `restaurant-service` in the main repo.

- `landing.html` — sign in
- `dashboard.html` — going online, available orders, accept, pickup verification (OTP), delivery confirmation (OTP)
- `earnings.html` — earnings breakdown, rating submission, platform analytics

Visit `http://localhost:8005/` once the server is running (it redirects to `landing.html`).

**Important:** `POST /api/delivery/dev-login` exists only so this frontend is clickable standalone, before this service is merged into QuickBowl. It mints a JWT directly using this service's own `JWT_SECRET`, bypassing `user-service` entirely. It auto-disables when `NODE_ENV=production`. **Remove this route once `user-service` issues real `delivery_agent` tokens** — it should never coexist with a real login flow.

## API surface

All routes are mounted under `/api/delivery` and expect a `Bearer` JWT issued by `user-service` (`Authorization: Bearer <token>`).

| Feature | Method & Path | Notes |
|---|---|---|
| Registration & Verification | `POST /register` | Submits agent details; starts `is_verified = false` |
| | `GET /me` | Agent's own profile |
| | `PATCH /:id/verify` | Flips `is_verified` — **should be admin-only once an admin role exists** |
| Going Online | `PATCH /status` | `{ isOnline: true/false }` — requires `is_verified` |
| | `PATCH /location` | `{ lat, lng }` — also pushes a live position event if the agent is on an active delivery |
| Order Assignment | `GET /orders/available` | Pending deliveries ranked by distance from the agent |
| | `GET /active` | The agent's current in-progress delivery, if any — used by the dashboard on page load |
| Rider Accepts Order | `POST /:id/accept` | Assigns the agent, generates pickup OTP, marks agent busy |
| Pickup Verification | `POST /:id/verify-pickup` | `{ otp }` — must match what was generated on accept |
| Delivery Confirmation | `POST /:id/confirm-delivery` | `{ otp, tip }` — frees up the agent, increments delivery count |
| Earnings | `GET /earnings?period=day\|week\|month` | Defaults to `week` |
| Rating System | `POST /:id/rate` | `{ rating: 1-5, comment }` — any authenticated user, not agent-only |
| Analytics | `GET /analytics?from=&to=` | Platform-wide totals — **should be admin-only once an admin role exists** |

## Event flow

**Consumes** (from `order-service`):
- `order.placed` → auto-creates a `PENDING_ASSIGNMENT` delivery row, computing distance + base pay + surge bonus

**Publishes**:
- `delivery.assigned`, `delivery.picked_up`, `delivery.completed`, `delivery.location.updated`

`notification-service` doesn't currently consume any of these — see "What the merging engineer needs to do" below.

## Known simplifications (by design, not oversights)

- **Order matching is pull-based, not push-based.** Agents call `GET /orders/available` and claim what they want, rather than being auto-assigned the single nearest order with a 30-second accept window. This was a deliberate first-pass choice — auto-push can be layered on top later without changing the data model.
- **Surge bonus is 40% of restaurant-service's existing surge premium**, not an independently computed rider-surge system. Keeps this service from duplicating Restaurant Service's weather/peak-hour/festival logic.
- **No real document verification** — `license_doc_url`/`id_doc_url` are just stored URLs; `PATCH /:id/verify` is a manual flip with no admin-role gate yet, since the main repo has no admin role concept to hook into today.
- **OTPs are 4-digit numeric strings, not hashed.** Fine for a learning project; if this goes anywhere near production, hash them like passwords or give them a short expiry window.

## What the merging engineer needs to do

1. Add this service to the main repo's `docker-compose.yml` (port `8005`, same env-var pattern as the other services — see `.env.example` here for the exact list).
2. Add a route in `api-gateway/src/routes/index.js` proxying `/api/delivery` → `http://delivery-service:8005`, with its own circuit breaker entry (copy the existing pattern for any other service).
3. **`user-service` needs to actually issue `role: "delivery_agent"`** on registration/login for riders — right now it only knows `customer` and `restaurant_owner`. This is the one change outside this repo that's load-bearing; without it, `requireDeliveryAgent` will reject every rider.
4. `order-service` needs to publish `order.placed` with `restaurantId`, `deliveryLat`, and `deliveryLng` fields — confirm the existing producer payload includes these, and double-check field names match exactly what `src/kafka/consumer.js` here expects.
5. Optionally, extend `notification-service`'s consumer to also subscribe to `delivery.assigned` / `delivery.completed` so customers get a "your rider is on the way" notification — same template-lookup pattern it already uses for order/payment events, but **double-check the type-string casing matches exactly between producer and consumer**.
6. Add a Postgres database for this service (`deliverydb`) alongside the existing `userdb`/`orderdb`/`paymentdb` containers.
7. **Delete `POST /api/delivery/dev-login`** (in both the controller and routes file) once riders can sign in through `user-service` for real, and update `frontend/landing.html` to redirect to `user-service`'s login page instead.

## Tests

```bash
npm test
```

Currently covers `payCalculator.js` (the one pure-logic module with no DB/Kafka dependency). Controller/route-level tests with a real or mocked Postgres are a good next addition before merge.
