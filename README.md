
# Campus IT Helpdesk ServiceHub

A three-container helpdesk application: static HTML/CSS/JavaScript frontend, Node.js/Express REST API, and PostgreSQL database. Docker Compose builds and runs the stack.

## Features
- Student self-registration and sign-in
- Role-aware access (`student`, `agent`, `admin`)
- Create and track IT support tickets
- Ticket categories, priorities, location, status and assignment fields
- Ticket comments / conversation thread
- Agent/admin dashboard metrics and ticket status/priority updates
- PostgreSQL persistent storage and health checks
- Nginx serves the frontend and reverse-proxies `/api` to the backend

## Quick start

Requirements: Docker Desktop (Windows/macOS) or Docker Engine + Compose plugin (Linux).

```bash
# 1. Extract this project and open a terminal in its root folder
cp .env.example .env
# Windows PowerShell alternative:
# Copy-Item .env.example .env

# 2. Edit .env: set unique POSTGRES_PASSWORD, JWT_SECRET (32+ random chars),
#    and ADMIN_PASSWORD. Do not commit .env.

# 3. Build and start all three containers
docker compose up --build -d

# 4. Check services
docker compose ps
docker compose logs -f backend
```

Open **http://localhost:8080** (or the `FRONTEND_PORT` you configured).

Initial admin credentials are set by `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env`.
The backend creates this account on first successful startup. Change the password
and keep credentials private. The sample defaults are for local demonstration only.

Stop without deleting database data:
```bash
docker compose down
```

Stop and permanently remove the database volume:
```bash
docker compose down -v
```
The second command deletes all stored users, tickets and comments.

## Creating agent accounts
Public registration intentionally creates student accounts only. An administrator
must promote a trusted account to `agent` using a controlled database operation.
For example, after creating the account through the UI:

```bash
docker compose exec database psql -U servicehub -d servicehub \
  -c "UPDATE users SET role='agent' WHERE email='it.agent@campus.local';"
```

Use your configured database user and database name if changed. Never expose the
database port publicly. For production, build a protected admin user-management
screen or provision staff through an audited identity-management workflow.

## Project structure

```text
campus-it-servicehub/
├── docker-compose.yml
├── .env.example
├── database/
│   └── init.sql
├── backend/
│   ├── Dockerfile
│   ├── package.json
│   └── src/
│       ├── auth.js
│       ├── db.js
│       └── server.js
├── frontend/
│   ├── Dockerfile
│   ├── nginx.conf
│   └── public/
│       ├── index.html
│       ├── styles.css
│       └── app.js
└── docs/
    ├── API.md
    └── ARCHITECTURE.md
```

## Useful commands

```bash
docker compose ps
docker compose logs -f frontend
docker compose logs -f backend
docker compose logs -f database
docker compose restart backend
docker compose build --no-cache
docker compose down
```

## Configuration
See `.env.example`. Compose passes configuration to the backend and database.
The database is intentionally not published to the host; only the frontend port is
published. Nginx and the API communicate on the private Compose network.

## API documentation
See [docs/API.md](docs/API.md) for routes, request/response examples, authorization
rules and error behavior. The API base URL from the browser is `/api`.

## Architecture report
See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and the accompanying PDF report.

<img width="1359" height="617" alt="WhatsApp Image 2026-12-18 at 21 18 58" src="https://github.com/user-attachments/assets/b6d5ae07-4d68-468b-91a0-d6a78e5b707d" />
<img width="1359" height="622" alt="Screenshot 2026-12-18 202600" src="https://github.com/user-attachments/assets/5135e16a-3e11-469c-8c7e-0b02bed41526" />
<img width="1364" height="634" alt="Screenshot 2026-12-18 202400" src="https://github.com/user-attachments/assets/47348d56-1b41-4558-b7d1-afe0264b5b97" />
<img width="1359" height="622" alt="WhatsApp Image 2026-12-18 at 21 15 03" src="https://github.com/user-attachments/assets/ca8a8fc3-9e90-427e-acaf-fd9e42cba5c9" />
<img width="1335" height="618" alt="Screenshot 2026-12-18 202036" src="https://github.com/user-attachments/assets/43a71906-89ad-423c-9392-10a6fb54490f" />

## Important production hardening
This is a functional academic/demo foundation, not a fully audited production service.
Before deployment on a real campus:
- Replace every sample secret and password; use a secret manager.
- Add HTTPS/TLS at a reverse proxy or load balancer.
- Add password reset, email verification, MFA and session/token revocation.
- Add audited admin user management and safe staff provisioning.
- Add request validation library, structured logging, monitoring and backups.
- Add file-upload malware scanning if attachments are introduced.
- Review privacy, retention, accessibility and university identity requirements.
- Add automated unit/integration tests and dependency/security scanning.
- Consider pagination, SLA rules, notifications and audit history at scale.
