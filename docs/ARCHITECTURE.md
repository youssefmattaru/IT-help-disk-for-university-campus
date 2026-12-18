# Campus IT Helpdesk ServiceHub — Architecture & Technical Report

## 1. Executive summary
Campus IT Helpdesk ServiceHub is a browser-based support portal for a university.
Students submit IT incidents and service requests, view their request history and
communicate with support staff. IT agents and administrators can triage requests,
change priority/status and monitor aggregate workload.

The application is split into three independently deployable containers:
1. **Frontend** — static HTML, CSS and JavaScript (jQuery for AJAX and DOM updates),
   served by Nginx.
2. **Backend** — Node.js with Express, implementing a JSON REST API, authentication,
   authorization and business rules.
3. **Database** — PostgreSQL, storing accounts, categories, tickets and comments.

Docker Compose builds the custom frontend/backend images, starts PostgreSQL, wires
services onto a private bridge network, checks service health and persists database
files in a named volume.

## 2. Requirements and scope

### Functional requirements
- A student can register and sign in.
- An authenticated user can view ticket categories.
- A student can create a ticket with subject, description, category, priority and location.
- A student can list and inspect their own tickets and add comments.
- An agent can list assigned/unassigned tickets and update ticket status/priority.
- An administrator can view all tickets and dashboard totals.
- Role-based access distinguishes `student`, `agent` and `admin`.

### Non-functional requirements
- Containerized repeatable deployment.
- Persistent database storage across container restarts.
- Separation of presentation, application logic and data storage.
- JSON API with consistent HTTP status codes.
- Basic security controls: password hashing, signed JWTs, role checks, Helmet headers,
  rate limiting and database parameterized queries.
- Health checks and restart policies.

### Out of scope for this starter release
Attachments, email/SMS notifications, SSO, password reset, MFA, SLA automation,
audit/event history, advanced reporting and production-grade user administration.

## 3. System context and architecture

```text
                   Student / IT Agent / Administrator
                                  |
                           Browser (HTTP)
                                  |
                      Host port 8080 (configurable)
                                  |
                +----------------------------------+
                | FRONTEND CONTAINER                |
                | Nginx + HTML / CSS / jQuery JS   |
                | - Serves index.html and assets   |
                | - Proxies /api/*                 |
                +----------------+-----------------+
                                 | Docker network
                                 |
                +----------------v-----------------+
                | BACKEND CONTAINER                 |
                | Node.js + Express REST API       |
                | - Authentication / JWT           |
                | - Role-based authorization       |
                | - Ticket business logic          |
                | - Input checks / rate limits     |
                +----------------+-----------------+
                                 | SQL over private network
                                 |
                +----------------v-----------------+
                | DATABASE CONTAINER                |
                | PostgreSQL 16                     |
                | - users                           |
                | - categories                      |
                | - tickets                         |
                | - ticket_comments                 |
                +----------------------------------+
                                 |
                       Named volume: postgres_data
```

### Request flow
1. The browser downloads the static site from Nginx.
2. Browser JavaScript sends same-origin requests to `/api/...`.
3. Nginx reverse-proxies these requests to `backend:3000` using Docker DNS.
4. Express validates the request, verifies JWT and role permissions as required.
5. The backend queries PostgreSQL over the internal Compose network.
6. PostgreSQL returns rows; Express serializes JSON; Nginx forwards it to the browser.
7. The browser renders the result.

The browser never connects directly to PostgreSQL. The database port is not published
on the host in the default Compose file.

## 4. Container and deployment design

| Service | Image/build | Internal port | Host exposure | Responsibility |
|---|---|---:|---|---|
| frontend | `./frontend` Dockerfile, Nginx Alpine | 80 | 8080 by default | Static UI and API reverse proxy |
| backend | `./backend` Dockerfile, Node 22 Alpine | 3000 | None | REST API and business logic |
| database | `postgres:16-alpine` | 5432 | None | Persistent relational storage |

`depends_on` with health conditions prevents the backend from starting before PostgreSQL
is healthy and prevents the frontend from starting before the API is healthy.
Health checks do not replace application-level retry/recovery in a larger production
deployment. The backend starts only after the database health condition is met.

The `postgres_data` named volume stores PostgreSQL's data directory. `docker compose
down` preserves it; `docker compose down -v` deletes it.

## 5. Backend design

### Technology
- Node.js 22 runtime
- Express 4 HTTP routing
- `pg` PostgreSQL connection pool
- `bcryptjs` password hashing
- `jsonwebtoken` JWT creation and verification
- `helmet` security-related HTTP headers
- `cors` origin policy
- `express-rate-limit` request throttling

### Logical modules
- `server.js`: routes, validation, database access, error handling and server startup.
- `db.js`: PostgreSQL connection pool.
- `auth.js`: JWT signing, authentication middleware and role middleware.

### Authentication and authorization
Registration always assigns the `student` role; a caller cannot self-select admin/agent.
The initial admin is created at backend startup if the configured admin email does not
already exist. Passwords are hashed with bcrypt cost factor 12. Login returns a signed
JWT. Protected requests send the token as a Bearer credential. The API uses JWT role
claims for access control and checks ticket ownership before student reads/comments.

Staff account provisioning is intentionally an administrative operation. The README
shows a local SQL promotion example; a real deployment should replace this with an
audited admin workflow or institutional identity provider.

### Error handling and input safety
Parameterized SQL queries protect values from SQL injection. Route handlers check
required strings, length limits and enum values. A central error handler maps common
foreign-key failures to `400` and hides unexpected server details behind `500`.
Rate limits are applied more tightly to authentication endpoints.

## 6. Frontend design
The frontend is deliberately framework-free:
- `index.html` defines semantic page structure and forms.
- `styles.css` defines layout, responsive behavior, colors and reusable components.
- `app.js` manages authentication state, API requests, ticket lists, ticket details,
  comments, modal dialogs and role-aware dashboard display.
- jQuery handles event binding, AJAX requests and targeted DOM updates.
- Nginx serves static files and forwards `/api/` to the backend service.

The token is stored in `localStorage` for this academic/demo implementation. This is
convenient but increases exposure if a cross-site scripting flaw is introduced. A
production version should evaluate secure HttpOnly cookies, CSRF protections, CSP,
and stronger frontend dependency controls. User-generated text is escaped before
insertion into HTML.

## 7. Database design

### Entity relationship overview
```text
USERS 1 -------- * TICKETS * -------- 0..1 CATEGORIES
  |                  |
  |                  +---- requester_id -> USERS.id
  |                  +---- assignee_id  -> USERS.id (nullable)
  |
  +---- 1 -------- * TICKET_COMMENTS * -------- 1 TICKETS
                    author_id                  ticket_id
```

### Tables

**users**
- `id`: primary key.
- `full_name`, `email`: user identity; email is unique.
- `password_hash`: bcrypt password hash, never plaintext.
- `role`: `student`, `agent` or `admin`.
- `created_at`: creation timestamp.

**categories**
- `id`: primary key.
- `name`: unique category label.
- `description`: short explanation.

**tickets**
- `id`: primary key; `ticket_number`: human-readable unique identifier.
- `requester_id`: required FK to users.
- `assignee_id`: optional FK to users.
- `category_id`: optional FK to categories.
- `subject`, `description`, `priority`, `status`, `location`.
- `created_at`, `updated_at`: timestamps.

**ticket_comments**
- `id`: primary key.
- `ticket_id`: FK to tickets with cascade delete.
- `author_id`: FK to users.
- `body`, `created_at`.

Indexes support requester, assignee, status and recent-update queries.

## 8. API design
The API follows resource-oriented REST conventions and JSON payloads. Authentication
routes are under `/auth`; tickets under `/tickets`; categories under `/categories`;
dashboard metrics under `/dashboard`. Full endpoint documentation, payload examples,
permissions and cURL commands are in `API.md`.

## 9. Configuration and environment
Configuration is externalized in `.env` and passed to containers by Compose:
- `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`
- `JWT_SECRET`, `JWT_EXPIRES_IN`
- `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`
- `FRONTEND_PORT`, `CORS_ORIGIN`

`.env.example` contains demonstration values only. Generate unique secrets for every
environment and keep `.env` out of source control. The frontend uses a relative `/api`
base path so the browser does not need to know the backend container hostname.

## 10. Build, run and operational procedures
1. Copy `.env.example` to `.env`.
2. Replace database password, JWT secret and initial admin password.
3. Run `docker compose up --build -d`.
4. Visit `http://localhost:8080`.
5. Inspect `docker compose ps` and `docker compose logs -f backend`.
6. Stop with `docker compose down`; retain data in the named volume.
7. Back up with `docker compose exec -T database pg_dump -U servicehub servicehub > servicehub-backup.sql`
   (adjust username/database if customized).

Restore example for a fresh database:
`cat servicehub-backup.sql | docker compose exec -T database psql -U servicehub -d servicehub`.
On Windows PowerShell, use `Get-Content` carefully or redirect the file with `cmd /c`.

## 11. Security review and production recommendations
Implemented baseline controls:
- bcrypt password hashing.
- JWT-protected API routes.
- Role-based access and ticket ownership checks.
- SQL parameter binding.
- Helmet response headers and rate limiting.
- No published database port by default.
- Configurable CORS origin.
- Non-root Node process in backend container.

Important remaining work:
- Enforce HTTPS and use managed secrets.
- Add email verification, password reset, MFA and token revocation.
- Add schema validation and stricter validation for numeric IDs and foreign keys.
- Add audit trail for staff actions and role changes.
- Add pagination and query limits.
- Add tests, CI pipeline, vulnerability scanning and dependency pinning.
- Add automated encrypted backups and a tested recovery procedure.
- Add CSP and review third-party CDN policy; optionally self-host jQuery.
- Add accessibility testing, privacy/retention policy and university SSO.
- Add operational metrics, centralized logs, alerts and documented incident response.

## 12. Testing and acceptance checklist
- [ ] `docker compose config` succeeds.
- [ ] All three services become healthy/running.
- [ ] Frontend loads at configured host port.
- [ ] Student registration and login work.
- [ ] Student creates a ticket and sees it in their list.
- [ ] Student opens ticket and posts a comment.
- [ ] Student cannot access another student's ticket by changing the ID.
- [ ] Admin signs in using configured credentials.
- [ ] Admin dashboard metrics load.
- [ ] Agent/admin can change ticket status and priority.
- [ ] Database records remain after `docker compose down` and `up -d`.
- [ ] `docker compose down -v` is understood to delete persistent data.

## 13. Conclusion
The project demonstrates a clear three-tier architecture with container isolation,
a reverse-proxied static web frontend, a Node.js REST API and a persistent relational
database. Docker Compose provides a quick repeatable local build and deployment path.
The code and API are suitable as an academic project baseline; the production
recommendations identify the additional controls required before handling real
university accounts and sensitive support data.
