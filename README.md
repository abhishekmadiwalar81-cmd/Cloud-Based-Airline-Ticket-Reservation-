# Meridian Air — Airline Ticket Reservation Platform

Full-stack airline ticket reservation application built with **React 19, Vite, TypeScript, Tailwind CSS v4, Express, PostgreSQL (Drizzle ORM), and Firebase Authentication**, with Swagger/OpenAPI documentation, expiring seat holds, idempotent sandbox checkout, role-based staff/admin consoles, and Docker local setup.

## Stack Decisions

This project preserves the container's native **React + Vite + Express + TypeScript** architecture instead of replacing it with Next.js + NestJS, keeping build, preview, and Cloud Run deployment reliable while organizing backend routes, domain logic, adapters, and Drizzle schemas cleanly under `src/server/` and `src/db/`.

- **Database:** Managed PostgreSQL via Cloud SQL using **Drizzle ORM** (`src/db/schema.ts`).
- **Authentication:** Firebase Authentication (Google Sign-In popup + cryptographic ID token verification via `firebase-admin`) paired with optional `scrypt`-hashed email/password auth and HMAC Bearer sessions kept strictly in JS memory.
- **Seat Holds:** Authoritative PostgreSQL expiring holds (`seat_holds` table with unique `(flight_id, seat_id)` constraint) using configurable `SEAT_HOLD_MINUTES` (default `10`). A `REDIS_URL` variable is included for multi-instance Redis coordination in Docker/AWS deployments.

## Local Development

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Start local PostgreSQL & Redis (optional if using Cloud SQL):
   ```bash
   docker compose up -d postgres redis
   ```
3. Install dependencies, push schema, and seed development data:
   ```bash
   npm install
   npm run db:push
   npm run db:seed
   ```
4. Run the automated test suite:
   ```bash
   npm test
   ```
5. Start the server on `http://localhost:3000`:
   ```bash
   npm run dev
   ```
6. Open interactive **Swagger UI** at `http://localhost:3000/api/docs` (raw OpenAPI JSON at `/api/openapi.json`).

## Sandbox / Mock Integrations & Live Credentials Needed

| Capability | Current Mode | Required Environment Variables for Live Provider |
| :--- | :--- | :--- |
| **Payments** | Sandbox Mock (`mock` adapter — simulates approve/decline, never stores raw PAN/CVV) | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` |
| **Email** | Sandbox Logger (logs confirmation/reset notices, exposes reset token in non-production) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `EMAIL_FROM` |
| **Object Storage (E-Tickets)** | Local downloadable `.txt` stream & print stylesheet | `AWS_S3_BUCKET`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` |
| **Seat Hold Cache** | PostgreSQL expiring holds (authoritative) | `REDIS_URL`, `SEAT_HOLD_MINUTES` |

> Live Stripe payments, SMTP delivery, and AWS S3 storage are **not** active in this environment; they run through explicitly labeled sandbox adapters until real credentials and provider SDK wiring are configured.

## Cloud Deployment Guidance (AWS)

1. Build container image using the included `Dockerfile` and push to **Amazon ECR**.
2. Provision **Amazon RDS for PostgreSQL** (Multi-AZ for production) and **Amazon ElastiCache for Redis** (for distributed seat-hold caching and rate-limiting).
3. Create an **Amazon S3** bucket (private, SSE-S3 encrypted) for archived e-ticket PDFs and invoices.
4. Deploy the container to **AWS ECS Fargate** or **AWS App Runner**, injecting `SQL_*`, `SESSION_SECRET`, `REDIS_URL`, and live adapter credentials from **AWS Secrets Manager**.
5. Run `npm run db:push` and `npm run db:seed` once as a deployment task before routing ALB traffic.
