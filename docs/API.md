# ServiceHub REST API Reference

Base path: `/api`. JSON request and response bodies. The frontend uses the same-origin
relative path and Nginx forwards requests to the Node.js API.

## Authentication

Protected endpoints require:

```http
Authorization: Bearer <JWT>
Content-Type: application/json
```

Tokens are issued by login/registration and expire according to `JWT_EXPIRES_IN`
(default `8h`). Store tokens carefully. This demo stores the token in browser
`localStorage`; a production design should consider secure, HttpOnly, SameSite cookies
and CSRF controls, plus refresh/revocation strategy.

### `POST /auth/register`
Create a student account. Public registration cannot choose a privileged role.

Request:
```json
{
  "fullName": "Sam Student",
  "email": "sam@university.edu",
  "password": "at-least-10-characters"
}
```
Success `201`:
```json
{
  "user": {"id": 12, "full_name": "Sam Student", "email": "sam@university.edu", "role": "student"},
  "token": "<JWT>"
}
```
Errors: `400` invalid fields/password; `409` email already registered.

### `POST /auth/login`
Request: `{"email":"sam@university.edu","password":"..."}`

Success `200`: `{"user":{"id":12,"full_name":"Sam Student","email":"sam@university.edu","role":"student"},"token":"<JWT>"}`

Errors: `400` missing fields; `401` invalid credentials.

### `GET /auth/me`
Authenticated. Returns the current user's public profile:
`{"user":{"id":12,"full_name":"Sam Student","email":"sam@university.edu","role":"student","created_at":"..."}}`.

## Reference data

### `GET /categories`
Authenticated. Returns `{"categories":[{"id":1,"name":"Hardware","description":"..."}]}`.

### `GET /users/agents`
Agent/admin only. Returns `{"agents":[{"id":3,"full_name":"IT Agent","email":"agent@university.edu"}]}`.
The current UI does not expose assignment selection, but the endpoint is available to staff.

## Tickets

### `POST /tickets`
Authenticated. Creates a ticket for the current user.

Request:
```json
{
  "subject": "Projector does not turn on",
  "description": "The projector in Building B room 204 has no power light.",
  "categoryId": 5,
  "priority": "high",
  "location": "Building B, Room 204"
}
```
`categoryId` and `location` are optional. Priority: `low`, `medium`, `high`, `urgent`.
Success `201`: `{"ticket":{...database ticket fields...}}`.
Errors: `400` invalid/missing subject or description, invalid priority, or invalid category FK.

### `GET /tickets`
Authenticated. Lists up to 200 most recently updated tickets.
Optional query parameters: `status` and `search`.
- Student: only tickets they requested.
- Agent: tickets assigned to them or unassigned tickets.
- Admin: all tickets.

Example: `GET /tickets?status=open&search=wifi`.
Returns `{"tickets":[...]}`. Each row includes ticket number, subject, priority,
status, timestamps, requester name, assignee name and category.

### `GET /tickets/:id`
Authenticated. Returns `{"ticket":{...},"comments":[...]}`.
Students may only read their own tickets. Agents/admins may read any ticket.
`404` if not found; `403` if a student attempts to read another user's ticket.

### `PATCH /tickets/:id`
Agent/admin only. Supported fields:
```json
{"status":"in_progress","priority":"high","assigneeId":7,"categoryId":2}
```
Status values: `open`, `in_progress`, `waiting`, `resolved`, `closed`.
Priority values: `low`, `medium`, `high`, `urgent`.
Only supplied fields are changed. Empty `assigneeId`/`categoryId` clears that reference.
Success: `{"ticket":{...}}`. Errors: `400` invalid/no fields; `404` missing ticket.

### `POST /tickets/:id/comments`
Authenticated. Request: `{"body":"I can meet the technician after 2 PM."}`.
Success `201`: `{"comment":{"id":21,"body":"...","created_at":"..."}}`.
Students may comment only on their own tickets. Agents/admins may comment on any
existing ticket. Comment max length: 5,000 characters.

## Dashboard

### `GET /dashboard`
Agent/admin only. Returns counts:
```json
{"metrics":{"total":42,"open":8,"in_progress":12,"waiting":3,"resolved":19,"urgent":2}}
```
`urgent` counts urgent tickets not in resolved/closed state.

## Common status codes
| Code | Meaning |
|---|---|
| 200 | Successful read/update |
| 201 | Resource created |
| 400 | Invalid input / invalid reference |
| 401 | Missing, invalid or expired authentication |
| 403 | Authenticated but not authorized |
| 404 | Resource or route not found |
| 409 | Duplicate account email |
| 429 | Rate limit exceeded |
| 500 | Unexpected server error |

## cURL examples

```bash
# Register a student
curl -X POST http://localhost:8080/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"fullName":"Sam Student","email":"sam@university.edu","password":"at-least-10-characters"}'

# Login and copy token from response
curl -X POST http://localhost:8080/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"sam@university.edu","password":"at-least-10-characters"}'

# Create a ticket (replace TOKEN)
curl -X POST http://localhost:8080/api/tickets \
  -H "Authorization: Bearer TOKEN" -H "Content-Type: application/json" \
  -d '{"subject":"Wi-Fi unavailable","description":"Cannot connect in library.","priority":"medium"}'

# List tickets
curl http://localhost:8080/api/tickets -H "Authorization: Bearer TOKEN"
```

## Notes / known limitations
- No attachment upload, email notifications, password reset, SLA automation or audit log yet.
- Public registration creates students only. Staff roles must be provisioned by an administrator.
- Pagination is capped at 200 results in this starter implementation.
- The API validates key fields in route handlers; add a schema validation library and
  more comprehensive validation before production.
