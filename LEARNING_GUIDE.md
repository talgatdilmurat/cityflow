# CityFlow — Learning Guide

> A comprehensive technical document about the CityFlow codebase, written to help me deeply understand and defend this project in a Business Systems Analyst interview. Read in order; cross-references throughout.

---

## 1. Executive Overview

CityFlow is a working full-stack municipal asset management system. It tracks the things a city owns and maintains (assets), the work that needs to happen against them (work orders), and what citizens are calling in about (service requests). It runs in a browser, talks to an API, persists to PostgreSQL, and uses Anthropic's Claude as an advisory layer for two specific tasks: classifying incoming citizen complaints, and writing a morning-briefing summary for a supervisor.

The architecture is the classic three-tier shape:

- **Tier 1 — Browser**: a React 18 single-page app. Renders maps, forms, tables, dashboards. Has no business logic of its own; it sends requests and renders responses.
- **Tier 2 — API**: a Node.js + Express server. Validates input, runs SQL, talks to the Anthropic API when needed, and returns JSON. This is where the business rules live.
- **Tier 3 — Database**: a PostgreSQL instance. Five tables with foreign keys between them, CHECK constraints on the categorical columns, audit timestamps on every row, and one trigger function that keeps `updated_at` honest.

The AI is a fourth box, drawn off to the side: the API talks to Anthropic only on two endpoints, and the result is always written *into* the same Postgres tables. The system can run with no Anthropic key — both AI endpoints fall back to deterministic mocks — which means the dependency on the LLM is real but isolated.

### The narrative spine: one service request, end to end

The story that explains the whole system is the lifecycle of a single service request:

1. **Intake.** A citizen submits a description of a problem ("large pothole on Dundas St E"). In this build, intake is a `POST /api/servicerequests` JSON call — the real-world equivalent is a 311 phone call, a city website form, or a mobile app. The request lands in the `service_requests` table with `status = 'pending'` and no AI metadata yet.

2. **Triage.** An operator opens the Service Requests page in the browser, sees the pending request in the left panel, reads the description, and clicks "Triage with AI." The frontend fires `POST /api/servicerequests/:id/triage`. The Express handler reads the request out of Postgres, calls Claude Haiku with a strict JSON-shaped prompt, parses the response into a `{category, priority, summary, recommended_action}` object, and writes those four fields back to the same row while flipping `status` to `'triaged'`. The operator sees the AI's classification, summary, and recommendation appear in the right panel.

3. **Human review.** The operator reads what the AI produced. The AI never closes the request on its own — the operator has to decide whether to act on it. The AI is advisory, not authoritative.

4. **Linking to work.** If the operator agrees that the request warrants action, they click "Link to Work Order." A modal opens with two tabs: link to an existing open work order, or create a new one. They pick one, hit Confirm. The frontend fires `POST /api/servicerequests/:id/link`. The Express handler runs a transaction (`BEGIN`): if a new work order is requested, it inserts into `work_orders` and writes a "Created from service request" entry into `work_order_history`. Then it updates the service request: sets `linked_work_order_id` to the work order's id and flips `status` to `'linked'`. Commits. The transaction guarantees that either both the WO insert AND the SR update happen, or neither does — there's no partial state.

5. **Work execution.** The work order now appears on the Work Orders page and on the detail page when an operator clicks it. A supervisor assigns it to a field tech (Priya, Derek, or Aisha in the seed data). The status transitions: `open → assigned → in_progress → resolved → closed`. Every transition is validated against an explicit state machine (the `VALID_TRANSITIONS` table in `backend/routes/workorders.js`), every transition writes a row to `work_order_history` with old status, new status, who made the change, and a note. When status hits `resolved`, `resolved_at` is set to `NOW()`.

6. **Resolution.** The work order is closed. The original service request stays in the database, linked to its work order, with all its AI metadata intact. The history table preserves the entire audit trail.

That's the loop. Everything in this codebase exists to support some step of that loop.

### Scope honesty

CityFlow is a **learning build**. It exists so I (Talgat) can understand from the inside how platforms like Cityworks operate — what data they hold, how a request becomes work, how the audit trail is maintained, what the operator-side UI needs to do. It is not a Cityworks replacement and was never designed to be. The Decision Log (Section 9) and Known Limitations (Section 10) name exactly what is simplified and what a real production deployment would have to add.

The version of this question that matters most: *what does this build teach me about the work a BSA does on a municipal asset platform?* Answer in three parts. (1) Schema design under domain constraints — every column in `work_orders` exists because some municipal workflow needs it. (2) State-machine validation — operators can't move a work order from `closed` back to `in_progress` because the system enforces that the lifecycle has shape. (3) Audit and traceability — every status change writes a history row because municipal operations need to be defensible after the fact.

The rest of this document is the depth behind that one-paragraph claim.

---

## 2. Tech Stack

Each technology, one tight paragraph: what it is, why it's here, what specific job it does in this project.

### React 18
React is the library that renders the entire frontend. It's used in this project because it's the most common choice for building interactive single-page apps and the most likely to be familiar to a municipal IT shop. React's job here is specifically to map a JavaScript object (the current state) to the DOM (what the user sees) and re-render only the parts that change when state updates. Every page in `frontend/src/pages/` is a React function component. State lives in `useState` hooks; side effects (loading data from the API) live in `useEffect` hooks. The project uses no Redux, no Zustand, no MobX — state is local to each page, which is the right choice at this scope.

### Vite
Vite is the development server and bundler. In dev, it serves the source files on `localhost:5173` and hot-reloads when files change. In production, `vite build` produces a `dist/` folder of static HTML/JS/CSS that any web server (in our case Render's Static Site) can serve. Vite is preferred over the older Create React App because it's faster to start, faster to reload, and uses native ES modules in dev. The plugin we use is `@vitejs/plugin-react-swc` — SWC (a Rust-based compiler) compiles JSX faster than Babel. The `vite.config.js` is minimal: just the React plugin and a dev-server port of 5173.

### React Router (v6)
React Router is the client-side routing library. The browser URL changes (`/map`, `/workorders/42`) without a full page reload, and React Router maps each URL to a component. The setup in `frontend/src/App.jsx` defines six routes plus a default redirect from `/` to `/map`. The `<Layout>` component wraps each route to provide the persistent sidebar and top bar. `useParams()` extracts `:id` from the URL, and `useSearchParams()` reads `?asset_id=42` query strings (used on the Work Orders page to filter by asset when clicked from the Map view).

### Tailwind CSS (v3)
Tailwind is a utility-first CSS framework. Instead of writing `.btn { padding: 0.5rem 1rem; background: blue; }`, you write `<button className="px-4 py-2 bg-blue-600">`. The classes are composed in the markup. This is used in CityFlow because it keeps all styling decisions inline with the component code — no separate stylesheet to maintain. The `tailwind.config.js` is minimal — just the content path glob — and the default theme is used as-is. PostCSS processes the Tailwind directives at build time and produces a single CSS file.

### Leaflet + react-leaflet
Leaflet is a JavaScript map library. It renders an interactive slippy map (pan, zoom, click markers) using free tiles from OpenStreetMap. `react-leaflet` is the React wrapper that exposes `<MapContainer>`, `<TileLayer>`, `<CircleMarker>`, and `<Popup>` as React components. CityFlow uses Leaflet over Mapbox or Google Maps for one specific reason: no API key required, no usage limits, no vendor relationship. The map is a primary surface of the app (it's the landing page) and a vendor lock-in here would be inappropriate for a municipal context. The Leaflet CSS is loaded from the CDN in `frontend/index.html` via a `<link>` with subresource integrity.

### Recharts
Recharts is the charting library used on the Dashboard. It wraps D3.js under the hood and exposes declarative React components (`<PieChart>`, `<BarChart>`, `<LineChart>`). On the Dashboard, four charts are rendered: a donut of work orders by status, a bar of work orders by priority, a horizontal bar of assets by type, and a line chart of resolutions in the last 30 days. Recharts handles the math and SVG; the components in `frontend/src/pages/Dashboard.jsx` just pass it data.

### axios
axios is the HTTP client used by the frontend to talk to the API. `frontend/src/api/client.js` creates an axios instance with `baseURL` (env-driven via `import.meta.env.VITE_API_URL` for production, falling back to `http://localhost:3001/api` for dev), a 30-second timeout (because AI endpoints are slow), and a global response interceptor that logs API errors. Every page imports this `client` and calls `client.get('/assets')`, `client.post('/workorders', body)`, etc.

### lucide-react
A React icon library. Used throughout the UI for nav icons (Map, ClipboardList, MessageSquare, BarChart2 in the sidebar), action icons (Plus, Search, Filter), and status indicators (AlertTriangle, CheckCircle, Sparkles for AI). Chosen because it's tree-shakeable (only imported icons end up in the bundle) and stylistically consistent.

### Node.js
Node is the runtime that executes the backend JavaScript. The version targeted is Node 20. Node uses a single-threaded event loop with non-blocking I/O — this matters because the backend's job is mostly waiting on the database and the Anthropic API, both of which are I/O-bound. Node handles concurrency well in this kind of workload.

### Express (v4)
Express is the web framework on top of Node. It provides routing (`app.use('/api/assets', assetsRouter)`), middleware (CORS, JSON body parser, request logger, error handler), and the request/response abstraction. The choice is for ubiquity — Express is the most common Node web framework and the most likely to be picked up by a municipal IT shop. The structure in `backend/index.js` is conventional: middleware first, routes mounted, 404 handler, error handler.

### pg (node-postgres)
`pg` is the PostgreSQL driver for Node. `backend/db.js` creates a `Pool` — a managed connection pool — that all route handlers share. Connection pooling matters at scale because creating a new DB connection per request is expensive; the pool keeps a small number of connections alive and reuses them. `pg` also provides parameterized queries (`SELECT * FROM assets WHERE id = $1`), which is how the entire codebase protects against SQL injection. There are no string-concatenated queries anywhere in this project.

### @anthropic-ai/sdk
The official Anthropic SDK. Used in two route files: `backend/routes/servicerequests.js` (for triage) and `backend/routes/dashboard.js` (for the executive report). The SDK exposes `anthropic.messages.create({...})` which takes a model name, max_tokens, and a messages array, and returns a response. The triage endpoint uses `claude-haiku-4-5-20251001`; the dashboard report uses `claude-sonnet-4-6`.

### cors
A small Express middleware that adds the right CORS headers to responses so the browser allows cross-origin requests. In dev, the frontend is on `localhost:5173` and the backend is on `localhost:3001` — that's cross-origin. In production, the frontend is on a Render Static Site URL and the backend is on a Render Web Service URL — also cross-origin. The config reads the allowed origin list from `CORS_ORIGIN` (comma-separated), splits and trims, and passes it to `cors({origin: [...]})`.

### dotenv
Loads environment variables from a `.env` file into `process.env`. Used in `backend/index.js` and `backend/db.js` (via `require('dotenv').config()`). In production, the env vars come from Render directly (the `.env` file isn't deployed); `dotenv` is a dev-only convenience.

### PostgreSQL
The database. Used because it's the canonical free open-source relational database, it supports the constraints (CHECK, FOREIGN KEY) and triggers that municipal data needs, it has rich data types (DECIMAL for lat/lng precision, TIMESTAMP, TEXT), and it's the most boring/safe choice for this kind of workload. The schema (5 tables) is small enough to fit in your head.

### Render
The hosting provider. Three services in one platform: a Static Site (frontend), a Web Service (backend), and a managed PostgreSQL database. Chosen because the free tier is reasonable, it auto-deploys from GitHub, and it handles SSL termination automatically. The Web Service runs `npm install` then `npm start` on push.

### Development tools
- **concurrently**: in the root `package.json`, the `dev` script runs both backend and frontend in parallel with prefixed colored logs.
- **@vitejs/plugin-react-swc**: per the Vite paragraph above.

---

## 3. Architecture

### The three tiers

The browser tier is the thing the user touches. It's a React app served as static files. Its job is to render the current state of the database (as seen by the user) and to send HTTP requests when the user wants to change something. It has no direct access to the database or the Anthropic API — those are behind the API tier.

The API tier (a Node.js process running Express) is the only tier that can see both the database and the outside world. Its job is to translate HTTP requests into safe database operations. It owns the business logic: it knows that work orders can't jump from `closed` to `in_progress` directly, that creating a work order from a service request must be transactional, that the triage AI's response needs to be a particular shape before it can be persisted. Every constraint, every state machine, every authorization check (if there were any) lives here.

The database tier (PostgreSQL) is the source of truth. Every claim the system makes about an asset, a work order, a service request, or who did what when has to be backed up by a row in a Postgres table. The schema is intentionally simple: one table per primitive, foreign keys for relationships, audit columns on every row. Constraints in the schema (CHECK constraints, NOT NULLs, FK referential integrity) are the last line of defense — even if the API layer had a bug, the database would refuse to accept impossible data.

The Anthropic API is technically a fourth box, but it's drawn off to the side of the diagram and only the API tier ever talks to it. The browser never knows about Anthropic directly. The database never knows about Anthropic directly. The API tier calls Anthropic, parses the response, and writes the parsed result into the database — so to everything downstream, an AI suggestion is just another column on the row.

### Communication: the boundaries

**Browser ↔ API**: HTTPS in production, HTTP in dev. JSON request bodies, JSON response bodies. Standard REST conventions: GET for reads, POST for creates, PUT for updates, DELETE for deletes (not used in this project — soft-delete via status change is the pattern). Errors come back with a standard envelope: `{ error: "message" }` and an appropriate HTTP status code (400 for bad request, 404 for not found, 500 for server error). The frontend's axios interceptor catches errors and logs them; pages use `try/catch` to show user-friendly toasts.

**API ↔ Database**: parameterized SQL over a pooled connection. Every query in the codebase uses `pool.query('SELECT ... WHERE x = $1', [val])` syntax — never string concatenation. For multi-statement work that needs to be atomic, the route handler calls `pool.connect()` to grab a dedicated client, runs `BEGIN`, runs the statements, and runs `COMMIT` (or `ROLLBACK` on error). The connection is released back to the pool in a `finally` block. This pattern shows up in three places: creating a work order (insert + history write), updating a work order's status (validate + update + history write), and linking a service request to a work order (maybe-insert WO + maybe-insert history + update SR).

**API ↔ Anthropic**: HTTPS to `api.anthropic.com`. The SDK abstracts this. The request includes the model name, max_tokens, and the prompt as a `messages` array. The response is text, which the API tier then has to parse. For triage, the prompt explicitly asks for JSON and the parser falls back to a regex extract if the model adds prose around the JSON. For the dashboard report, the prompt asks for a 3-paragraph summary and the prose is rendered to the UI directly.

### End to end: triaging one service request

To make the architecture concrete, here's the exact code path when an operator clicks "Triage with AI" on a pending service request.

**Step 1: User clicks the button.** In `frontend/src/pages/ServiceRequests.jsx`, the button's `onClick` calls `handleTriage(selected.id)`. That function calls `client.post('/servicerequests/${id}/triage')` and updates local state with the response.

**Step 2: axios sends the HTTP request.** The base URL is `import.meta.env.VITE_API_URL` (set at build time on Render to the backend's URL) or `http://localhost:3001/api` for dev. So the actual request is `POST https://cityflow-api.onrender.com/api/servicerequests/7/triage` (for service request id 7).

**Step 3: CORS check.** The browser checks that the response includes an `Access-Control-Allow-Origin` header matching the request's origin. The Express `cors` middleware adds that header based on the `CORS_ORIGIN` env var.

**Step 4: Express routing.** `backend/index.js` line `app.use('/api/servicerequests', serviceRequestsRouter)` directs the request to `backend/routes/servicerequests.js`. The route handler at `router.post('/:id/triage', ...)` matches.

**Step 5: Database read.** The handler runs `SELECT * FROM service_requests WHERE id = $1` with `[id]`. The pg pool dispatches to a connection, runs the query, returns the row.

**Step 6: Anthropic call (or mock).** If `process.env.ANTHROPIC_API_KEY` is set, the handler calls `anthropic.messages.create({ model: 'claude-haiku-4-5-20251001', max_tokens: 512, messages: [{ role: 'user', content: prompt }] })`. The prompt embeds the service request's title and description and instructs the model to return only a JSON object with four fields. If the key is not set, the handler runs `mockTriage(title, description)` instead — a deterministic keyword-based classifier that produces output of the same shape.

**Step 7: Parse.** The handler runs `JSON.parse(raw)` on the model's text response. If that throws (e.g., the model wrapped the JSON in markdown code fences), the handler runs a regex `/\{[\s\S]*\}/` to extract the first JSON object and parses that. If neither works, the route returns a 500.

**Step 8: Database write.** The handler runs `UPDATE service_requests SET ai_category = $1, ai_priority = $2, ai_summary = $3, ai_recommended_action = $4, status = 'triaged' WHERE id = $5 RETURNING *` with the four parsed fields plus the id. The `updated_at` trigger fires automatically because the schema has `CREATE TRIGGER update_service_requests_updated_at BEFORE UPDATE ON service_requests`.

**Step 9: HTTP response.** The updated row is sent back as JSON. Status 200. axios resolves the promise.

**Step 10: React state update.** `setSelected(res.data)` replaces the selected request in component state. `setRequests(prev => prev.map(r => r.id === id ? res.data : r))` updates the request in the list too. React's reconciler diffs the virtual DOM and updates only the right panel — the StatusBadge flips from "pending" to "triaged", the AI category chip appears, the summary and recommendation panels render.

**Step 11: Toast.** `toast('AI triage complete')` shows a brief success notification in the bottom-right corner. After 4 seconds it disappears (setTimeout in `Toast.jsx`).

That's the full loop. Three network hops (browser → API → DB, plus API → Anthropic), two database operations (read + write), one external API call, and an end-to-end latency dominated almost entirely by the Anthropic call (~2-5 seconds) since the database queries take milliseconds.

### Why the AI is a side-branch

Conceptually, the diagram has a server box with three components: the API, the database, and the Anthropic API. The arrows go: browser → API → DB (the main path). API → Anthropic → API is a separate, parallel path that only exists for triage and the dashboard report. This matters because:

- **The AI is dispensable.** Both AI endpoints have mock fallbacks. The system functions fully without an API key — triage still classifies, the dashboard still summarizes, just deterministically instead of with a model.
- **The AI is auditable.** AI suggestions are written into the database. Anyone querying the DB can see exactly what category the AI assigned and what action it recommended for any service request. The AI isn't a hidden black box at runtime; it's a column.
- **The AI is replaceable.** Because the call site is one function in one route file (and structurally identical in both AI endpoints), swapping Anthropic for a self-hosted Llama or Mistral model means changing two lines of code, not rearchitecting.

### Async patterns

The backend uses async/await throughout. Every route handler is `async`, every database call is `await`ed. There are three notable async patterns:

1. **Promise.all for parallel queries**: The dashboard stats endpoint runs 11 queries in parallel via `Promise.all([...])`. The total latency is the slowest of the 11, not the sum. Without this, the dashboard would take ~10x as long to load.

2. **Connection acquisition for transactions**: When a transaction is needed, the handler calls `await pool.connect()` to grab a dedicated client, runs `BEGIN`, runs the statements, and runs `COMMIT`. The connection is released in `finally`. This is the standard `pg` pattern for transactions because you can't run a transaction across multiple pool checkouts.

3. **Error handling with rollback**: Every transactional handler wraps the body in `try/catch/finally`. The `catch` runs `await client.query('ROLLBACK')` then logs and returns 500. The `finally` always runs `client.release()` to return the connection to the pool, even if there was an error.

---

## 4. Data Layer

### Schema overview

The schema lives in `backend/schema.sql` and defines five tables, two triggers, and one function. The tables are:

- `staff` — the city employees who do the work
- `assets` — the physical infrastructure the city maintains
- `work_orders` — the planned and reactive work against those assets
- `service_requests` — what citizens are calling in about
- `work_order_history` — the audit log for status transitions

All five tables have `id SERIAL PRIMARY KEY` (auto-incrementing integer) and at least one `created_at TIMESTAMP DEFAULT NOW()` column. Three of them also have `updated_at TIMESTAMP DEFAULT NOW()` and one of those (`work_orders`) additionally has `resolved_at TIMESTAMP`.

### Textual ERD

```
staff (id)
  ↑
  ├── work_orders.assigned_to        (FK, ON DELETE SET NULL)
  └── work_order_history.changed_by  (FK, ON DELETE SET NULL)

assets (id)
  ↑
  └── work_orders.asset_id           (FK, ON DELETE SET NULL)

work_orders (id)
  ↑
  ├── work_order_history.work_order_id     (FK, ON DELETE CASCADE)
  └── service_requests.linked_work_order_id (FK, ON DELETE SET NULL)
```

Reading the relationships in words: a work order is optionally about an asset and is optionally assigned to a staff member. A history row is required to belong to a work order, and is optionally written by a staff member. A service request is optionally linked to a work order.

The "optionally" pattern is meaningful: every FK except `work_order_history.work_order_id` is nullable. That's deliberate. A work order doesn't have to be tied to a registered asset (some work is general, like "graffiti removal at Victoria Park"). A work order doesn't have to be assigned at creation time (`'open'` status means unassigned). A service request might be rejected without ever being linked. The schema accommodates the actual messiness of municipal operations.

### Table: `staff`

The people who do the work. Six rows in the seed data: one admin (Maria), two supervisors (James, Tom), three field techs (Priya, Derek, Aisha).

| Column | Type | Purpose |
|---|---|---|
| id | SERIAL PK | Auto-incrementing identifier |
| name | VARCHAR(100) NOT NULL | Display name (e.g., "Priya Nair") |
| role | VARCHAR(50) NOT NULL CHECK (role IN ('admin', 'supervisor', 'field_tech')) | What kind of city employee — gates what they can do (in a real system) |
| email | VARCHAR(150) UNIQUE NOT NULL | Identifier for login / notifications. UNIQUE prevents duplicate accounts. |
| created_at | TIMESTAMP DEFAULT NOW() | When the staff record was added |

The `role` CHECK constraint is the system's way of saying "the only valid roles are these three." Insert with `role = 'mayor'` and Postgres rejects it. This matters because in a real Cityworks-style system, role would gate every action (a field tech can't reassign a work order; only a supervisor can). In CityFlow today the API doesn't enforce role-based authorization (there's no auth at all), but the schema is shaped for it.

### Table: `assets`

The physical infrastructure the city maintains. 30 rows in the seed data, distributed across six types and four status values.

| Column | Type | Purpose |
|---|---|---|
| id | SERIAL PK | Auto-incrementing identifier |
| name | VARCHAR(150) NOT NULL | Display name (e.g., "FH-001 Oxford & Richmond") — convention is type-prefix + sequence + landmark |
| type | VARCHAR(50) NOT NULL CHECK (type IN ('fire_hydrant', 'streetlight', 'bench', 'road_sign', 'storm_drain', 'traffic_signal')) | Asset class. Drives map color-coding and dashboard aggregation. |
| status | VARCHAR(50) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'needs_inspection', 'under_repair', 'decommissioned')) | Current operational state. Drives map opacity, dashboard "needs attention" count, filtering. |
| lat | DECIMAL(10, 8) NOT NULL | Latitude. DECIMAL not FLOAT for exact precision — coordinate rounding errors can move a hydrant across a property line. |
| lng | DECIMAL(11, 8) NOT NULL | Longitude. The (11, 8) allows -180 to 180 with 8 decimal places. |
| address | VARCHAR(200) | Street address. Optional because not every asset has a meaningful address (a bench in the middle of a park). |
| ward | VARCHAR(50) | London ward designation (e.g., "Ward 13"). Used for filtering. |
| installed_date | DATE | When the asset was put into service. Used for age-based maintenance scheduling in a real system. |
| last_inspected | DATE | Last inspection date. Drives "needs inspection" surfacing. |
| notes | TEXT | Free-form maintenance notes. |
| created_at | TIMESTAMP DEFAULT NOW() | When the asset was added to the registry. Distinct from `installed_date` — an asset can be added retroactively. |

The type CHECK is the catalog of asset classes this system understands. Adding a seventh type ("park_fountain") would require an `ALTER TABLE ... DROP CONSTRAINT ... ADD CONSTRAINT ...` migration. That's a real downside vs an enum, but adding values to PostgreSQL enums is also a migration. CHECK on VARCHAR is the simplest pattern when you don't need enum-specific behavior elsewhere.

The status CHECK allows four values that correspond to a rough lifecycle: `active` is healthy, `needs_inspection` is "this should be checked soon," `under_repair` is "someone is working on it," `decommissioned` is "we don't use this any more, kept for historical reference." Decommissioned assets stay in the table — they're not deleted — because work order history needs to reference them.

### Table: `work_orders`

The unit of work. The biggest table by column count because work orders carry the most operational state.

| Column | Type | Purpose |
|---|---|---|
| id | SERIAL PK | Auto-incrementing identifier |
| asset_id | INTEGER REFERENCES assets(id) ON DELETE SET NULL | Optional FK to the asset this work is about |
| title | VARCHAR(200) NOT NULL | Short summary (shows in list views) |
| description | TEXT | Long-form description |
| type | VARCHAR(50) NOT NULL CHECK (type IN ('maintenance', 'repair', 'inspection', 'emergency', 'replacement')) | Category of work — drives priority defaults and reporting |
| priority | VARCHAR(20) NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'critical')) | Urgency. Drives sorting, alerting, dashboard surfacing. |
| status | VARCHAR(30) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'assigned', 'in_progress', 'on_hold', 'resolved', 'closed')) | Current lifecycle position. Validated via the state machine in routes. |
| assigned_to | INTEGER REFERENCES staff(id) ON DELETE SET NULL | Optional FK to who's responsible |
| estimated_hours | DECIMAL(5,2) | Planned time |
| actual_hours | DECIMAL(5,2) | Recorded time |
| resolution_notes | TEXT | What was done. Set when status → resolved. |
| created_at | TIMESTAMP DEFAULT NOW() | When created |
| updated_at | TIMESTAMP DEFAULT NOW() | Last modification. Maintained by the trigger function. |
| resolved_at | TIMESTAMP | When status flipped to 'resolved'. NULL until then. Set explicitly by the route, not by the trigger. |

Six statuses, more than the service_requests lifecycle. The reason is operational granularity. `open` means "exists, not yet assigned." `assigned` means "someone is responsible but hasn't started." `in_progress` means "active work happening now." `on_hold` means "blocked by something (waiting on parts, weather, dependency)." `resolved` means "work is done, awaiting verification." `closed` means "verified and archived." A supervisor needs to distinguish these — `open` vs `assigned` tells you whether the dispatching gap is the problem, `in_progress` vs `on_hold` tells you whether the crew is moving.

`ON DELETE SET NULL` on `asset_id` and `assigned_to` means: if an asset or staff member is deleted (which shouldn't happen in practice but could in a data correction), the work order stays but the FK becomes NULL. The work order's history is preserved. This is the right call because deleting a work order to clean up a deleted asset would erase audit trail.

### Table: `service_requests`

Citizen-submitted intake. 15 rows in the seed data.

| Column | Type | Purpose |
|---|---|---|
| id | SERIAL PK | Auto-incrementing identifier |
| title | VARCHAR(200) NOT NULL | Short citizen-supplied title |
| description | TEXT NOT NULL | Full citizen description |
| submitter_name | VARCHAR(100) | Optional — citizens can submit anonymously |
| submitter_email | VARCHAR(150) | Optional contact for status follow-up |
| lat | DECIMAL(10, 8) | Optional location |
| lng | DECIMAL(11, 8) | Optional location |
| address | VARCHAR(200) | Optional location text |
| status | VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'triaged', 'linked', 'resolved', 'rejected')) | Lifecycle. Simpler than work order lifecycle. |
| ai_category | VARCHAR(50) | AI-assigned category. NULL until triaged. |
| ai_priority | VARCHAR(20) | AI-assigned priority. NULL until triaged. |
| ai_summary | TEXT | AI plain-English summary. NULL until triaged. |
| ai_recommended_action | TEXT | AI suggested next step. NULL until triaged. |
| linked_work_order_id | INTEGER REFERENCES work_orders(id) ON DELETE SET NULL | Optional FK to the WO this SR became |
| created_at | TIMESTAMP DEFAULT NOW() | When submitted |
| updated_at | TIMESTAMP DEFAULT NOW() | Last modification. Trigger-maintained. |

The five-status lifecycle:
- `pending` — just received, no triage yet
- `triaged` — AI has classified it, an operator has yet to act
- `linked` — connected to a work order (this is the "human acted on it" signal)
- `resolved` — the linked work order is complete (CityFlow doesn't auto-propagate this — it's a manual update; in a real system you'd want a trigger)
- `rejected` — an operator declined to act (e.g., duplicate, out of scope, not a real issue)

The four `ai_*` columns are deliberately structured to mirror the AI's output shape exactly. This is what makes the AI "auditable": months later, someone querying the database can see exactly what the AI said for any service request.

### Table: `work_order_history`

The audit log. Every status transition on a work order writes a row here.

| Column | Type | Purpose |
|---|---|---|
| id | SERIAL PK | Auto-incrementing identifier |
| work_order_id | INTEGER REFERENCES work_orders(id) ON DELETE CASCADE | Which WO this is about |
| old_status | VARCHAR(30) | The status before the change. NULL for creation events. |
| new_status | VARCHAR(30) | The status after the change. |
| changed_by | INTEGER REFERENCES staff(id) ON DELETE SET NULL | Who made the change. NULL if system. |
| notes | TEXT | Free-form note about the change. |
| changed_at | TIMESTAMP DEFAULT NOW() | When it happened. |

`ON DELETE CASCADE` on `work_order_id` is the only cascade in the schema. The reasoning: if a work order is deleted, its history rows are orphaned and meaningless. But in practice, work orders should not be deleted — they should be archived (status → 'closed'). The CASCADE is a defensive measure for the data-corruption case.

The history table is append-only by convention. There's no API endpoint that updates or deletes history rows. The pattern is: status changes → insert into history. Read history → query by `work_order_id` ORDER BY `changed_at`.

### The `updated_at` trigger

```sql
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ language 'plpgsql';

CREATE TRIGGER update_work_orders_updated_at
  BEFORE UPDATE ON work_orders
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();

CREATE TRIGGER update_service_requests_updated_at
  BEFORE UPDATE ON service_requests
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
```

This is a PL/pgSQL function that runs before any UPDATE on `work_orders` or `service_requests`. It sets the `updated_at` column to the current time on the row being updated, then returns the modified row (which Postgres uses as the actual UPDATE target).

The function is dollar-quoted (`$$ ... $$`) because PL/pgSQL function bodies contain semicolons, and dollar-quoting tells the parser "treat everything between these markers as a single string." If the schema file is loaded by a naive runner that splits on semicolons, the function will be shredded mid-body. (This caused real grief during deployment — see Section 8.)

The trigger fires `BEFORE UPDATE` and `FOR EACH ROW`. There's no trigger for INSERT because `created_at` defaults to `NOW()` at insert time. There's no trigger on `assets` or `staff` because those tables don't have an `updated_at` column — assets are mutable but the system doesn't track when each change happened; staff are essentially immutable.

The `resolved_at` column on `work_orders` is *not* maintained by a trigger. It's set explicitly by the `PUT /api/workorders/:id/status` route handler when the new_status is `'resolved'`. This is because the trigger only knows about UPDATE timing, not about *which* transition is happening; deciding "set resolved_at because we just resolved" is application logic.

### Audit columns pattern

Every table has at least `created_at`. The mutable ones (`work_orders`, `service_requests`) also have `updated_at`. `work_orders` additionally has `resolved_at`. This three-timestamp pattern (`created_at`, `updated_at`, "phase-completed at") is canonical for any audit-bearing system.

What this pattern doesn't give you, and what a real audit system would: field-level diffs. CityFlow knows when a work order was last modified, but not which field changed or what the old value was. The history table fills this gap *for status changes only* — you can see every status transition. But if a supervisor changes the priority from `medium` to `high`, that change leaves no trail. A production audit system would either log every field change to a generic `audit_log` table or use Postgres logical replication / change-data-capture to record every diff.

### Municipal mapping

Each entity maps to a real-world thing a Cityworks operator would recognize:

| CityFlow | Cityworks equivalent | Real-world thing |
|---|---|---|
| `assets` row | An asset record | A specific hydrant, streetlight, bench, etc. with a real GPS location and an asset tag |
| `work_orders` row | A work order | The dispatched task — paper or electronic ticket — that a crew member receives |
| `service_requests` row | A service request / 311 ticket | The thing a citizen called in about |
| `work_order_history` row | An audit log entry / status change record | The supervisor-visible record of who moved a job along and why |
| `staff` row | A user / employee | A field tech, supervisor, or admin in the system |

The biggest simplification: Cityworks has *vastly* more attributes per asset (manufacturer, model, install crew, warranty info, GIS coordinates as polygons not points, custom attribute schemas per asset class). CityFlow has 11 columns per asset. The shape is right; the depth is not.

---

## 5. API Layer

### Routing structure in `index.js`

`backend/index.js` is the entrypoint. The structure is:

1. Load env vars (`dotenv`)
2. Import dependencies (`express`, `cors`)
3. Import five route files
4. Create the app and read PORT
5. Apply middleware: CORS, JSON body parser, request logger
6. Mount the five routers at `/api/{name}`
7. Define 404 handler
8. Define 500 error handler
9. `app.listen(PORT, ...)`

The middleware chain executes in order on every request:

1. **CORS middleware** (`cors({ origin: allowedOrigins })`) — adds `Access-Control-Allow-Origin` to the response. The allowed origins are read from `CORS_ORIGIN` env var, split on `,`, trimmed. This middleware also handles OPTIONS preflight requests automatically.
2. **JSON body parser** (`express.json()`) — parses request bodies with `Content-Type: application/json` and attaches the parsed object to `req.body`. Default size limit is 100kb.
3. **Request logger** — a tiny custom middleware that logs every request when the response finishes: `[GET] /api/assets → 200 (15ms)`. Useful for debugging in dev and Render's log stream in prod.

After middleware, the routers handle their paths. After the routers, the 404 handler catches any unmatched route. After the 404, the error handler catches any thrown error and returns 500 with `{ error: 'Internal server error', message: err.message }`.

### Route file: `assets.js`

Three endpoints. Pure CRUD shape.

**`GET /api/assets`** — list with optional filters (`type`, `status`, `ward`).

```sql
SELECT * FROM assets
WHERE [type = $1] [AND status = $2] [AND ward = $3]
ORDER BY created_at DESC
```

The handler builds the WHERE clause dynamically based on which query params are present. Each param gets pushed onto a `params` array and the condition uses `$1`, `$2`, etc. positional placeholders. No string interpolation. If no filters are present, no WHERE clause.

The dynamic-WHERE pattern is one of the few places where you have to be careful — building the SQL string from `${params.length}` substitutions is fine because the indexes are integers the code generates, but it would be a mistake to interpolate any user input into the SQL itself. The pattern as written is safe.

**`GET /api/assets/:id`** — detail with last 5 work orders.

```sql
SELECT * FROM assets WHERE id = $1;
SELECT wo.*, s.name AS assigned_to_name
FROM work_orders wo
LEFT JOIN staff s ON wo.assigned_to = s.id
WHERE wo.asset_id = $1
ORDER BY wo.created_at DESC
LIMIT 5;
```

Two queries, joined in JavaScript (`{ ...asset.rows[0], recent_work_orders: workOrders.rows }`). Could be one query with `json_agg`, but the two-query version is more readable.

The LEFT JOIN is important: an unassigned work order has `assigned_to = NULL`, and an INNER JOIN would silently filter those out. LEFT JOIN keeps them and returns `assigned_to_name = NULL`.

**`PUT /api/assets/:id`** — update status, notes, last_inspected.

```sql
UPDATE assets
SET status = COALESCE($1, status),
    notes = COALESCE($2, notes),
    last_inspected = COALESCE($3, last_inspected)
WHERE id = $4
RETURNING *;
```

The COALESCE pattern is how the API supports partial updates. The frontend can send `{ notes: "new note" }` without including the other fields, and `COALESCE(NULL, status)` returns `status` (the current value). Only fields explicitly sent in the body get changed.

`RETURNING *` is a Postgres-specific feature that returns the updated row in the same query. Saves a round-trip vs running a SELECT after.

### Route file: `workorders.js`

The most complex route file. Five endpoints, two of them transactional, one with state-machine validation.

**`GET /api/workorders`** — list with three-way JOIN.

```sql
SELECT wo.*,
       a.name AS asset_name, a.type AS asset_type, a.address AS asset_address,
       s.name AS assigned_to_name
FROM work_orders wo
LEFT JOIN assets a ON wo.asset_id = a.id
LEFT JOIN staff s ON wo.assigned_to = s.id
[WHERE ...]
ORDER BY wo.created_at DESC
```

Same dynamic-WHERE pattern as assets. The three-way JOIN denormalizes asset name and assignee name onto the work order — the frontend doesn't have to make a separate request to get these. Trades some query cost for fewer round-trips, which is the right call at this scale.

**`POST /api/workorders`** — transactional create.

```sql
BEGIN;
INSERT INTO work_orders (asset_id, title, description, type, priority, assigned_to, estimated_hours, status)
VALUES ($1..$7, 'open') RETURNING *;
INSERT INTO work_order_history (work_order_id, old_status, new_status, notes)
VALUES ($1, NULL, 'open', 'Work order created');
COMMIT;
```

The transaction guarantees that the work order and its creation history row are written atomically. If the second INSERT fails (which shouldn't happen given the schema, but defensively), the first is rolled back. The history table is supposed to be a complete record — a work order without a creation history row would be a partial-state bug.

**`GET /api/workorders/:id`** — full detail with history.

```sql
SELECT wo.*, a.name AS asset_name, a.type AS asset_type, ...
FROM work_orders wo
LEFT JOIN assets a ON wo.asset_id = a.id
LEFT JOIN staff s ON wo.assigned_to = s.id
WHERE wo.id = $1;

SELECT woh.*, s.name AS changed_by_name
FROM work_order_history woh
LEFT JOIN staff s ON woh.changed_by = s.id
WHERE woh.work_order_id = $1
ORDER BY woh.changed_at ASC;
```

Two queries, joined in JavaScript. The history is ordered ascending so the timeline reads top-to-bottom chronologically.

**`PUT /api/workorders/:id/status`** — state-machine transition.

This is the most operationally important endpoint in the system. Plain English:

1. Begin transaction.
2. SELECT the current status from work_orders.
3. If not found: rollback, return 404.
4. Look up valid transitions for the current status in the `VALID_TRANSITIONS` table:

```js
const VALID_TRANSITIONS = {
  open:        ['assigned', 'in_progress', 'on_hold', 'closed'],
  assigned:    ['in_progress', 'on_hold', 'open', 'closed'],
  in_progress: ['on_hold', 'resolved', 'closed'],
  on_hold:     ['in_progress', 'assigned', 'open', 'closed'],
  resolved:    ['closed', 'open'],
  closed:      ['open'],
};
```

5. If the requested new status is not in the allowed list: rollback, return 400 with the error message AND the list of allowed transitions (so the UI can show what's valid).
6. UPDATE work_orders SET status = new_status. If new_status is 'resolved', also set resolved_at = NOW().
7. INSERT into work_order_history with old_status, new_status, changed_by, notes.
8. Commit. Return updated work order.

Why this state machine matters: in a real Cityworks-style system, the audit trail and the lifecycle are load-bearing for everything downstream. A supervisor can't move a job from `closed` back to `assigned` because that breaks reporting (you'd double-count resolved work). A field tech can't jump from `open` straight to `closed` because that bypasses the verification step. The transition table encodes the business rules of the lifecycle.

The transition table allows some "reopen" patterns: `closed → open` (something was wrong, reopen it), `resolved → open` (verification failed, reopen). These are legitimate operational paths.

**`PUT /api/workorders/:id`** — general update with COALESCE.

```sql
UPDATE work_orders
SET title = COALESCE($1, title),
    description = COALESCE($2, description),
    priority = COALESCE($3, priority),
    assigned_to = COALESCE($4, assigned_to),
    estimated_hours = COALESCE($5, estimated_hours),
    actual_hours = COALESCE($6, actual_hours),
    resolution_notes = COALESCE($7, resolution_notes)
WHERE id = $8
RETURNING *;
```

Same COALESCE pattern as assets. Status is *not* updatable through this endpoint — status changes must go through `/status` to enforce the state machine and write history.

### Route file: `servicerequests.js`

Four endpoints. One AI call. One transactional.

**`GET /api/servicerequests`** — list with optional status filter.

```sql
SELECT * FROM service_requests
[WHERE status = $1]
ORDER BY created_at DESC
```

**`POST /api/servicerequests`** — create.

```sql
INSERT INTO service_requests (title, description, submitter_name, submitter_email, lat, lng, address)
VALUES ($1..$7) RETURNING *
```

No transaction needed — single statement, default `status = 'pending'`.

**`POST /api/servicerequests/:id/triage`** — AI triage. Detailed in Section 6.

**`POST /api/servicerequests/:id/link`** — transactional link to work order.

This endpoint accepts one of two body shapes:
- `{ work_order_id: 42 }` — link to an existing WO
- `{ new_work_order: { asset_id, title, description, type, priority, ... } }` — create a new WO and link to it

The handler runs:

```sql
BEGIN;
-- If new_work_order:
  INSERT INTO work_orders (...) VALUES (...) RETURNING id;
  INSERT INTO work_order_history (work_order_id, old_status, new_status, notes)
  VALUES ($1, NULL, 'open', 'Created from service request');
-- Then always:
UPDATE service_requests SET linked_work_order_id = $1, status = 'linked' WHERE id = $2 RETURNING *;
COMMIT;
```

The transaction is necessary because of the "create new WO" path: if the SR update failed after the WO insert, you'd have an orphaned WO. The transaction ensures atomicity.

This endpoint is the human-review handoff. The AI suggests a category and priority; the human decides whether to convert that into actual work (and what specifically). The link endpoint is where that decision is committed.

### Route file: `dashboard.js`

Two endpoints. Both rely on a shared helper, `getDashboardStats`, that runs 11 queries in parallel.

**`GET /api/dashboard`** — full stats.

The helper builds a single object with three top-level keys (plus `recent_work_orders`):
- `workorders`: total, by_status, by_priority, by_type, avg_resolution_hours, resolved_last_30_days
- `assets`: total, by_status, by_type, needing_attention
- `service_requests`: total, pending, triaged
- `recent_work_orders`: last 5 WOs with asset name joined

The 11 queries (run in `Promise.all`):

```sql
SELECT COUNT(*) FROM work_orders;
SELECT status, COUNT(*) FROM work_orders GROUP BY status;
SELECT priority, COUNT(*) FROM work_orders GROUP BY priority;
SELECT type, COUNT(*) FROM work_orders GROUP BY type;
SELECT AVG(actual_hours) FROM work_orders WHERE actual_hours IS NOT NULL;
SELECT COUNT(*) FROM work_orders WHERE status = 'resolved' AND resolved_at >= NOW() - INTERVAL '30 days';
SELECT COUNT(*) FROM assets;
SELECT status, COUNT(*) FROM assets GROUP BY status;
SELECT type, COUNT(*) FROM assets GROUP BY type;
SELECT COUNT(*) FILTER (WHERE status = 'pending') AS pending,
       COUNT(*) FILTER (WHERE status = 'triaged') AS triaged,
       COUNT(*) AS total
FROM service_requests;
SELECT wo.id, wo.title, wo.status, wo.priority, wo.created_at, a.name AS asset_name
FROM work_orders wo LEFT JOIN assets a ON wo.asset_id = a.id
ORDER BY wo.created_at DESC LIMIT 5;
```

All 11 run via `Promise.all` so the total latency is the slowest single query, not the sum. With 20 work orders and 30 assets, every query is sub-millisecond. At scale (millions of rows), the GROUP BYs would benefit from indexes on (status), (priority), (type), and a materialized view of the dashboard payload refreshed periodically.

The `COUNT(*) FILTER (WHERE ...)` syntax is a SQL standard feature that gets multiple conditional counts in a single pass over the table. It's more efficient than three separate COUNT queries.

The `INTERVAL '30 days'` is Postgres native interval arithmetic. `NOW() - INTERVAL '30 days'` is a timestamp 30 days ago. Reliable, timezone-correct.

**`POST /api/dashboard/ai-report`** — AI executive summary. Detailed in Section 6.

### Route file: `staff.js`

One endpoint. Used purely as a dropdown source for assignment.

```sql
SELECT id, name, role, email FROM staff ORDER BY name
```

That's it. The frontend uses this on the Work Orders modal, the WorkOrderDetail edit pane, and the MapView "Create Work Order" modal — anywhere a staff member needs to be picked.

### Cross-cutting patterns

**Parameterized queries.** Every query uses `$1`, `$2`, etc. positional placeholders. The values are passed in a separate array. `pg` handles escaping. There is zero risk of SQL injection in this codebase because there is no string concatenation of user input into SQL anywhere.

**Transaction discipline.** Anywhere two statements need to succeed together, they're wrapped in BEGIN/COMMIT with a finally-release:

```js
const client = await pool.connect();
try {
  await client.query('BEGIN');
  // ... statements ...
  await client.query('COMMIT');
  res.json(result);
} catch (err) {
  await client.query('ROLLBACK');
  res.status(500).json({ error: err.message });
} finally {
  client.release();
}
```

This appears in exactly three places: `POST /api/workorders`, `PUT /api/workorders/:id/status`, `POST /api/servicerequests/:id/link`.

**Audit log writes.** Every status transition (and the creation event) writes a row to `work_order_history`. The pattern is consistent: `(work_order_id, old_status, new_status, changed_by, notes)`. For creation, `old_status` is NULL.

**Error envelope.** Every error response is `{ error: "human readable message" }` with an appropriate HTTP status code. Sometimes additional fields are added — the state-machine 400 response includes `allowed_transitions: [...]` so the UI can show what's valid.

**Logging.** Every route handler logs to console on success (via the middleware request logger) and on error (via `console.error('[routename] METHOD path', err.message)`). On Render this goes to the service log stream.

### What's NOT here

The patterns CityFlow does NOT use that a production system would:

- **Authentication/authorization middleware.** No JWT verification, no role-based access checks. Every endpoint is open.
- **Rate limiting.** No `express-rate-limit` or equivalent. A misbehaving client could hammer `/triage` and burn through the Anthropic API budget.
- **Input validation library.** No Zod, Joi, or express-validator. The CHECK constraints in the schema catch some classes of bad data; type checking is implicit.
- **Centralized error classes.** No custom Error subclasses (NotFoundError, ValidationError, etc.). Every endpoint hand-codes its status codes.
- **OpenAPI / Swagger.** No machine-readable schema. The API is documented only via this guide.

Adding these would be the first wave of work for a production deployment. None of them are conceptual gaps — they're scope choices.

---

## 6. AI Integration

### The two AI endpoints

CityFlow uses Claude in exactly two places:

1. **`POST /api/servicerequests/:id/triage`** — categorize and prioritize a citizen complaint. Returns a JSON object with `{category, priority, summary, recommended_action}`. Uses `claude-haiku-4-5-20251001`.
2. **`POST /api/dashboard/ai-report`** — generate a 3-paragraph executive summary of system state for a supervisor. Returns prose. Uses `claude-sonnet-4-6`.

Both endpoints have mock fallbacks that activate when `ANTHROPIC_API_KEY` is not set in the environment. The mocks produce output of the same shape as the AI, using real data (the seed data, in the case of the dashboard mock; keyword-based classification in the case of the triage mock). This is the load-bearing design choice: **the system runs without an API key.** A hiring panel without an Anthropic account can still click every button and see the entire app function.

### Triage in detail

The triage endpoint is in `backend/routes/servicerequests.js`. The handler:

```js
router.post('/:id/triage', async (req, res) => {
  // 1. Fetch the service request
  const sr = await pool.query('SELECT * FROM service_requests WHERE id = $1', [id]);
  if (!sr.rows.length) return res.status(404).json({ error: 'Service request not found' });

  const { title, description } = sr.rows[0];
  let aiResult;

  // 2. Decide: AI or mock
  if (!process.env.ANTHROPIC_API_KEY) {
    aiResult = mockTriage(title, description);
  } else {
    // 3. Call Claude Haiku
    const message = await anthropic.messages.create({
      model: 'claude-haiku-4-5-20251001',
      max_tokens: 512,
      messages: [{ role: 'user', content: PROMPT }],
    });

    // 4. Parse the response
    const raw = message.content[0].text.trim();
    try {
      aiResult = JSON.parse(raw);
    } catch {
      const match = raw.match(/\{[\s\S]*\}/);
      if (!match) throw new Error('AI returned non-JSON response');
      aiResult = JSON.parse(match[0]);
    }
  }

  // 5. Persist
  await pool.query(
    `UPDATE service_requests
     SET ai_category = $1, ai_priority = $2, ai_summary = $3, ai_recommended_action = $4, status = 'triaged'
     WHERE id = $5 RETURNING *`,
    [aiResult.category, aiResult.priority, aiResult.summary, aiResult.recommended_action, id]
  );

  res.json(result.rows[0]);
});
```

### Prompt design for triage

The prompt is structured to maximize JSON compliance:

```
You are a municipal operations triage system. A citizen has submitted a service request.
Analyze it and respond ONLY with a valid JSON object, no other text, no markdown.

Service Request Title: {title}
Service Request Description: {description}

Respond with exactly this JSON structure:
{
  "category": "one of: pothole, broken_light, vandalism, flooding, fallen_tree, illegal_dumping, graffiti, noise, other",
  "priority": "one of: low, medium, high, critical",
  "summary": "2 sentence plain English summary of the issue and its impact",
  "recommended_action": "1 sentence describing what city staff should do"
}
```

Three things to notice:

1. **Role context.** The first line gives the model a role ("municipal operations triage system"). This is a real prompting technique — naming the role improves the relevance of the output for domain-specific tasks.
2. **Output format gate.** "respond ONLY with a valid JSON object, no other text, no markdown" tells the model not to wrap the response in ```` ```json ... ``` ```` fences or add preamble. Haiku is reliable at this; Sonnet is even more reliable.
3. **Closed value sets.** The category and priority fields enumerate the valid values inside the prompt. The model can technically still return invented categories — the values aren't enforced at the schema level (the columns are VARCHAR, not CHECK constrained on these). This is a known gap.

### JSON parsing with regex fallback

The parser tries `JSON.parse(raw)` first. If that throws, it runs a regex `/\{[\s\S]*\}/` to extract the first `{...}` block from the response — this catches the case where the model adds prose before or after the JSON despite being told not to. `[\s\S]*` matches any character including newlines (in JavaScript regex, `.` doesn't match newlines by default).

If even the regex finds nothing, the route throws `'AI returned non-JSON response'` and the error handler returns 500.

### Why Haiku for triage

Triage has a fixed output shape: four fields, all closed-vocabulary or short text. There's no nuance, no judgment call, no need for long-form reasoning. It's the platonic ideal of what Haiku is built for: high-volume, low-latency classification.

The cost difference matters. Sonnet's pricing is roughly 12x Haiku's per token. If the City of London received 1000 service requests per day and each got triaged by AI, Sonnet would cost ~$50-100/month while Haiku would cost ~$5-10/month. For a fixed-shape classification task, paying Sonnet rates is wasteful.

Latency also matters. Haiku is faster end-to-end — typical 1-2 second response vs Sonnet's 3-5 seconds. For an operator clicking "Triage" and waiting for the result, that's a meaningful UX difference.

The decision to switch from Sonnet to Haiku was one of the deployment-prep edits made the night of going live — exactly because the cost protection mattered if testers hammered the live endpoint.

### The mock triage path

When the API key is absent, the handler calls `mockTriage(title, description)`:

```js
function mockTriage(title, description) {
  const text = (title + ' ' + description).toLowerCase();
  const category =
    text.includes('pothole') || text.includes('road') ? 'pothole' :
    text.includes('light') || text.includes('lamp') ? 'broken_light' :
    text.includes('graffiti') || text.includes('vandal') ? 'vandalism' :
    text.includes('flood') || text.includes('water') ? 'flooding' :
    text.includes('tree') || text.includes('branch') ? 'fallen_tree' :
    text.includes('dump') || text.includes('garbage') ? 'illegal_dumping' :
    text.includes('noise') || text.includes('loud') ? 'noise' : 'other';

  const priority =
    text.includes('emergency') || text.includes('danger') ? 'high' :
    text.includes('week') || text.includes('month') ? 'low' : 'medium';

  return {
    category, priority,
    summary: `A ${category.replace('_', ' ')} issue has been reported by a resident...`,
    recommended_action: `Dispatch the appropriate city crew to inspect and address...`,
  };
}
```

Keyword matching. Crude but readable, and it produces output of exactly the right shape so the UI works identically whether AI is active or not. The mock is intentionally simple — it's not pretending to be the AI; it's a placeholder so the demo functions.

### Dashboard executive summary in detail

The dashboard report endpoint is in `backend/routes/dashboard.js`. The handler:

```js
router.post('/ai-report', async (req, res) => {
  const stats = await getDashboardStats();  // The same 11-query payload
  let report;

  if (!process.env.ANTHROPIC_API_KEY) {
    // Mock report using real stats
    report = `The CityFlow system is currently managing ${stats.workorders.total} work orders...`;
  } else {
    const message = await anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      messages: [{ role: 'user', content: PROMPT }],
    });
    report = message.content[0].text;
  }

  res.json({ report, generated_at: new Date().toISOString() });
});
```

### Prompt design for the dashboard report

```
You are a municipal operations analyst. Based on the following system statistics,
write a 3-paragraph executive summary suitable for a city manager's morning briefing.
Be direct and professional. Highlight what needs immediate attention.

Stats: {JSON.stringify(stats, null, 2)}

Paragraph 1: Overall system health and key numbers.
Paragraph 2: Urgent items that need attention today.
Paragraph 3: One or two operational recommendations.
```

Differences from the triage prompt:

1. **Audience-specific framing.** "Suitable for a city manager's morning briefing" gives the model a writing register — concise, professional, action-oriented.
2. **Structural directive.** Three paragraphs with assigned content. The model is told what each paragraph should cover.
3. **No output format gate.** This is prose, not JSON. The whole response is `message.content[0].text`.
4. **Higher max_tokens.** 1024 vs 512, because prose runs longer than four short fields.

### Why Sonnet for the dashboard report

Three paragraphs of nuanced executive prose is exactly where Sonnet's quality advantage over Haiku is meaningful. Haiku can write prose, but Sonnet writes *better* prose — better word choice, more natural cadence, smarter prioritization of what to highlight. For a city-manager briefing that someone might actually read aloud or include in a meeting, the writing quality matters.

The cost is amortized differently. The dashboard report endpoint isn't called per service request — it's called when a supervisor clicks "Generate AI Report" on the dashboard. That's maybe a few times per day per city. The total spend on Sonnet for this endpoint is small.

### The mock dashboard report

When the key is absent, the handler builds the report from real stats using template strings. It's the same shape (three paragraphs) and uses the actual current numbers — so a user reading the mock report gets accurate information about the system state, just without AI-quality writing.

The mock report uses pluralization helpers (the `s` conditional) so it doesn't say "1 work orders." Small detail; matters for credibility.

### Human-in-the-loop

The most important architectural principle in CityFlow's AI design: **the AI never closes the loop.**

The triage endpoint writes the AI's classification to the database, but it doesn't dispatch a crew, file a complaint, or take any action that affects the real world. The work-order-creation step requires a human to click "Link to Work Order" and either pick an existing WO or fill out the new-WO form. The human can override the AI's suggested category, choose a different priority, link to an unrelated WO, or reject the request entirely.

The dashboard report is even further removed from action — it's a written briefing, advisory only.

This pattern matters for two reasons. First, it's how you ship AI features responsibly in any high-stakes domain. The AI is a recommendation engine; humans are the deciders. Second, in a municipal context with FIPPA (Freedom of Information and Protection of Privacy Act) implications, having a human in the loop for every AI-influenced decision is a legal and policy requirement, not just an engineering best practice.

What CityFlow doesn't yet have, and a production deployment would need:

- A dedicated review queue for AI-flagged-as-critical items so they don't get lost in the general pending pool.
- A field-by-field "override" UI where an operator can change the AI's category or priority and have that change logged with attribution.
- A policy for what to do when the AI returns nonsense — currently it just returns 500 and the operator retries.
- An audit log of AI calls themselves (prompt, model, response, latency, cost) for compliance review. This isn't in the schema today.

### FIPPA and data residency

Service request descriptions contain citizen-submitted text that may include personally identifiable information (PII): names, addresses, license plates, phone numbers, descriptions of disputes with neighbours. Under FIPPA (Ontario's freedom-of-information law), this data is subject to specific handling requirements.

Sending citizen complaint text to the Anthropic API means that text leaves Canadian infrastructure and is processed on Anthropic's servers (US-based). This is legal for non-PII data, but for any citizen data, a real production deployment would need:

- A self-hosted LLM (Llama, Mistral, or a fine-tuned smaller model) running on infrastructure controlled by the City.
- Documented data processing agreements if any external service is used.
- A PII detection / redaction pass before any text is sent to a model.

CityFlow doesn't implement any of this today because it's a learning build. The architecture is shaped for it — the AI call is one function in one route file, and swapping `anthropic.messages.create({...})` for a `fetch('http://internal-llm-service/...')` call against an internal endpoint is a small change. But the work of standing up that internal service is significant.

The architecture page (`cityflow.html` on talgat.ca) explicitly flags this: "the AI triage layer is the part I've kept flagged as experimental — anything closer to a real public-sector deployment would need a self-hosted model and a proper human-review path."

---

## 7. Frontend

### Entry: `main.jsx`

The React app starts at `frontend/src/main.jsx`. It:

1. Imports React and ReactDOM.
2. Imports `App` (the routing shell).
3. Imports `ToastProvider` (a context provider).
4. Imports `./index.css` (which loads Tailwind's directives + any custom CSS).
5. Calls `ReactDOM.createRoot(document.getElementById('root')).render(...)`.

The render tree:

```jsx
<React.StrictMode>
  <ToastProvider>
    <App />
  </ToastProvider>
</React.StrictMode>
```

`<React.StrictMode>` is a development-only wrapper that double-invokes effects and renders to catch impure-render bugs. It does nothing in production builds. `<ToastProvider>` makes the toast system available to every component via the `useToast()` hook.

### Routing: `App.jsx`

```jsx
<BrowserRouter>
  <Routes>
    <Route path="/" element={<Navigate to="/map" replace />} />
    <Route path="/map" element={<Layout title="Map View"><MapView /></Layout>} />
    <Route path="/workorders" element={<Layout title="Work Orders"><WorkOrders /></Layout>} />
    <Route path="/workorders/:id" element={<Layout title="Work Order Detail"><WorkOrderDetail /></Layout>} />
    <Route path="/servicerequests" element={<Layout title="Service Requests"><ServiceRequests /></Layout>} />
    <Route path="/assets" element={<Layout title="Asset Registry"><Assets /></Layout>} />
    <Route path="/dashboard" element={<Layout title="Dashboard"><Dashboard /></Layout>} />
  </Routes>
</BrowserRouter>
```

Six routes plus a default redirect. The root `/` redirects to `/map` because the map is the most expressive landing surface — a hiring manager opening the app immediately sees what the system contains.

The `<Layout>` component wraps each page with:
- A persistent left sidebar (the `<Sidebar />` component)
- A top bar with the current page title

This is the "app shell" pattern. The sidebar doesn't unmount when you navigate between pages because it lives outside `<Routes>`. React Router updates the page content underneath, the sidebar stays put. The visual effect is instant page changes.

### `Sidebar.jsx`

The persistent left nav. Hardcoded list of five destinations: Map View, Work Orders, Service Requests, Assets, Dashboard. Each rendered as a `<NavLink>` from React Router — NavLink applies an `isActive` class to the current route, which lets the styling highlight the active page.

The bottom of the sidebar shows a fake "logged-in user" — "Talgat Dilmurat / Admin" with a circular avatar. This is hardcoded; there's no auth in the system. The UI is shaped for auth (it has the slot for a user identity) but the system below doesn't enforce anything.

### Page: `MapView.jsx`

The map landing page. Uses Leaflet via react-leaflet.

**State:**
- `assets` — full list of assets from the API
- `serviceRequests` — pending service requests with coordinates
- `staff` — for the "Create Work Order" modal dropdown
- `loading` / `error` — request state
- `modalAsset` — currently selected asset for the "Create WO" modal
- `showFilters` — filter panel visibility
- `typeFilter` / `statusFilter` — Sets of currently-included types and statuses

**On mount:** loads assets, pending service requests, and staff in parallel via `Promise.all`. If any fails, sets a generic error message.

**Map rendering:**
- `<MapContainer center={[43.0, -81.25]} zoom={13}>` — centered on London, Ontario, zoom level 13 (city-block scale).
- `<TileLayer>` — OpenStreetMap tiles.
- For each visible asset (passing the type and status filters), render a `<CircleMarker>` with:
  - `center={[asset.lat, asset.lng]}` (parsed to float from the DECIMAL string Postgres returns)
  - `pathOptions` with `color` and `fillColor` from `TYPE_COLORS[asset.type]` and `fillOpacity` from `STATUS_OPACITY[asset.status]`
- Each marker has a `<Popup>` with the asset name, type, status badge, address, ward, last-inspected date, and two buttons: "View Work Orders" (navigates to `/workorders?asset_id=N`) and "Create Work Order" (opens the modal).
- For each pending service request with coordinates, render a purple `<CircleMarker>` with a popup showing the title, description excerpt, status badge, and a "View & Triage with AI →" button.

**Color encoding:**

```js
const TYPE_COLORS = {
  fire_hydrant:   '#ef4444',  // red
  streetlight:    '#eab308',  // yellow
  bench:          '#22c55e',  // green
  road_sign:      '#3b82f6',  // blue
  storm_drain:    '#6b7280',  // grey
  traffic_signal: '#f97316',  // orange
};

const STATUS_OPACITY = {
  active:           1.0,
  needs_inspection: 0.7,
  under_repair:     0.5,
  decommissioned:   0.3,
};
```

Type drives hue, status drives opacity. A fully-opaque red dot is a healthy fire hydrant; a faded grey dot is a decommissioned storm drain. The encoding is information-dense without being legend-heavy.

**Modal: `CreateWorkOrderModal`** — appears when the user clicks "Create Work Order" on an asset popup. A form with title, type, priority, description, assigned_to (dropdown of staff), and estimated_hours. POSTs to `/api/workorders` with `asset_id` pre-set. On success, fires a toast and closes.

### Page: `WorkOrders.jsx`

The work orders list page.

**State:** list, loading/error, modal visibility, filter object (status, priority, type, search, asset_id).

**Filtering:** four query params (`status`, `priority`, `type`, `asset_id`) are sent server-side; `search` is filtered client-side over the response. The `asset_id` filter is set from a URL search param so the map's "View Work Orders" deep-link works.

**Rendering:** a table with id, title, asset name, type, priority badge, status badge, assigned-to, created-date, and a "View" link to the detail page.

**New work order modal:** opens via the "+ New Work Order" button. Loads assets and staff lists on mount for its dropdowns. POSTs to `/api/workorders` on submit; triggers a reload via the `onCreated` callback.

### Page: `WorkOrderDetail.jsx`

The single-work-order page. Two-column layout: main content on the left, controls on the right.

**Main column:**
- Title and description (editable in edit mode).
- Asset card (if linked to an asset).
- Status history timeline (rendered by `HistoryTimeline`).
- Resolution notes (visible when resolved/closed, or in edit mode).

**Controls column:**
- Status control: big status badge, dropdown to select new status, notes field, "Update Status" button.
- Details panel: priority, type, assigned-to, estimated/actual hours.
- Timestamps: created, updated, resolved.
- Edit button (toggles edit mode).

**Status update logic:** calls `PUT /api/workorders/:id/status` with `{new_status, notes, changed_by: 1}`. The hardcoded `changed_by: 1` is Maria Santos (admin) from the seed — this is the auth placeholder. In a real system, `changed_by` would come from the authenticated user's session.

If the API returns a state-machine error (`Cannot transition from 'closed' to 'in_progress'`), the toast shows the error message.

**Edit mode:** toggles the fields between display and input/textarea/select. Save calls `PUT /api/workorders/:id` with the form values.

**History timeline:** the `HistoryTimeline` component renders each history row as a node on a vertical timeline. Each node shows old_status → new_status badges, the note, who changed it, and when. The most recent entry has a filled blue dot; older entries are unfilled.

### Page: `ServiceRequests.jsx`

The most complex page. Two-pane layout: list on the left, detail on the right.

**Left pane:** a status filter at the top, a scrollable list of service request cards below. Each card shows title, submitter, address, status badge, AI priority badge (if triaged), and date.

**Right pane:** detail of the selected request. Shows description, submitter info, location, received timestamp.

**AI section:**
- If `status === 'pending'`: shows a "Triage with AI" button with a Sparkles icon. Clicking it calls `POST /api/servicerequests/:id/triage` and updates the local state with the response. During the call, a spinner with "AI is analyzing this request..." replaces the button.
- If `ai_summary` exists: shows the `AiResultPanel` with the category chip, priority badge, summary text, and recommended action card.

**Link section:**
- If status is `pending` or `triaged`: shows a "Link to Work Order" button.
- Clicking it opens `LinkWorkOrderModal`.
- If `linked_work_order_id` is set: shows a green "Linked to Work Order #N" banner.

**`LinkWorkOrderModal`:** a two-tab interface. "Link Existing" shows a search box and a scrollable list of open/assigned work orders, each a radio-button selectable card. "Create New" shows a form for a new WO (title, type, priority, description). On Confirm, sends either `{ work_order_id }` or `{ new_work_order }` to `POST /api/servicerequests/:id/link`. The backend handles both cases transactionally.

### Page: `Assets.jsx`

The asset registry. Table + slide-out detail panel.

**Table:** id, name, type, status badge, ward, address, last-inspected, chevron. Filterable by search (name/address), type, status, ward. Click a row to open the slide-out panel.

**Slide-out panel (right):**
- Edit toggle in the header (becomes a checkmark in edit mode for save).
- Asset details: type, status (editable), ward, address, installed date, last_inspected (editable), notes (editable).
- Recent work orders (last 5, fetched as part of the asset detail endpoint).

In view mode, the fields render as static text + badges. In edit mode, they become inputs/selects. Save calls `PUT /api/assets/:id`. The detail panel reloads on save.

### Page: `Dashboard.jsx`

The metrics page.

**Row 1: four KPI cards.**
- Open Work Orders (open + assigned + in_progress count)
- Critical Priority count
- Assets Needing Attention (needs_inspection + under_repair)
- Pending Service Requests

Each card has a colored accent (blue, red, orange, purple) corresponding to its semantic urgency.

**Row 2: two Recharts charts.**
- Donut chart: work orders by status (with custom STATUS_COLORS palette)
- Bar chart: work orders by priority (color-coded by priority)

**Row 3: two more charts.**
- Horizontal bar: assets by type
- Line chart: resolutions over the last 30 days (NOTE: this is currently using simulated daily data — `Math.random()` — rather than a real day-by-day query. A real version would need a SQL query grouped by date.)

**Row 4: AI executive summary.**
- "Generate AI Report" button.
- On click, calls `POST /api/dashboard/ai-report`. Shows a spinner.
- On response, renders the prose in a styled card with paragraph breaks and a generation timestamp.

**Row 5: recent work orders table.** Last 5 WOs, columns: id, title, asset, status, priority, created date.

### Reusable components

**`StatusBadge`** — a colored pill rendering a status string with appropriate background/border/text colors per state. Handles both work order statuses (open, assigned, in_progress, on_hold, resolved, closed) and service request statuses (pending, triaged, linked, rejected). Two sizes: sm (default) and lg.

**`PriorityBadge`** — a colored pill for priority levels (low, medium, high, critical). Critical has an additional `badge-critical` class (referenced in CSS) which provides a pulse animation.

**`LoadingSpinner`** — an animated SVG spinner with an optional label. Three sizes.

**`Toast`** — provides `<ToastProvider>` (the context wrapper) and `useToast()` (the hook). Pages call `toast('Work order created')` or `toast('Failed', 'error')`. Toasts auto-dismiss after 4 seconds and can be manually closed.

### State management approach

CityFlow uses pure React state primitives — `useState`, `useEffect`, `useContext` — and no external library. Each page owns its data and reloads from the API when filters change or after mutations. This is the right choice at this scope because:

1. The data model is small enough that the cost of re-fetching after mutations is negligible.
2. There's no cross-page state to share (each page has its own concerns).
3. Adding Redux or Zustand would be over-engineering for a 6-page app.

The Toast system is the only piece of cross-component state, and it's implemented with a Context Provider — the React-native way.

**Trade-off:** because there's no shared cache, switching between Work Orders and Work Order Detail re-fetches data each time. With React Query or SWR, the list would be cached and switching would be instant. For a 20-row list it doesn't matter; at scale it would.

### axios client

`frontend/src/api/client.js` is a thin wrapper:

```js
const client = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3001/api',
  headers: { 'Content-Type': 'application/json' },
  timeout: 30000,
});

client.interceptors.response.use(
  (response) => response,
  (error) => {
    const msg = error.response?.data?.error || error.message;
    console.error(`[API Error] ${error.config?.method?.toUpperCase()} ${error.config?.url} → ${msg}`);
    return Promise.reject(error);
  }
);
```

Three things to notice:

1. **`baseURL` is env-driven.** `import.meta.env.VITE_API_URL` is replaced at build time by Vite with the value of the `VITE_API_URL` environment variable (or undefined if not set). The fallback `'http://localhost:3001/api'` covers local dev.
2. **30s timeout.** Standard axios default is no timeout, which means a hung request hangs forever. 30 seconds is long enough for slow Anthropic calls and short enough that a truly broken request fails clearly.
3. **Global error logger.** Every API error gets logged with method, URL, and message. The page-level `try/catch` still handles user-facing error display; this is for debugging.

### What's NOT in the frontend

- **No client-side validation library.** Forms rely on browser-native `required` and the server's error responses.
- **No internationalization (i18n).** All strings are hardcoded English.
- **No accessibility audit.** ARIA labels are present on SVG icons but no comprehensive accessibility pass has been done.
- **No animations beyond Tailwind's defaults and the spinner.** The map and tables are static.
- **No tests.** No Jest, no React Testing Library, no Cypress.

---

## 8. Deployment

### The three Render services

CityFlow is deployed across three managed services on Render:

1. **cityflow-db** — a managed PostgreSQL instance. Render handles backups, point-in-time recovery, and SSL termination. The Basic-256mb tier is sufficient for the seed data plus interview-volume use.
2. **cityflow-api** — a Node.js Web Service. Root directory `backend/`. Build command `npm install`. Start command `npm start` (which runs `node index.js`). Auto-deploys on push to `main`.
3. **cityflow-frontend** (deferred to a follow-up deployment) — a Static Site. Build command `npm run build`. Publish directory `dist/`. The current live URL `https://cityflow-oopa.onrender.com` points at the backend API.

### The six deploy-prep edits

Before going live, six edits were necessary to take the codebase from "runs only on localhost" to "runs on Render without breaking local dev." Each edit preserved a localhost fallback so the dev experience was unchanged.

**Edit 1: `backend/index.js` — env-driven CORS.**

Before:
```js
app.use(cors({ origin: 'http://localhost:5173' }));
```

After:
```js
const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim());
app.use(cors({ origin: allowedOrigins }));
```

**Why:** the deployed frontend has a different origin than the deployed backend. The browser's same-origin policy will block API calls unless the response includes an `Access-Control-Allow-Origin` header matching the frontend's origin. We read the list from `CORS_ORIGIN` (comma-separated, trimmed) so we can specify multiple origins if needed (production frontend + staging, for example). The fallback to localhost:5173 keeps local dev working.

**Edit 2: `frontend/src/api/client.js` — env-driven API base URL.**

Before:
```js
baseURL: 'http://localhost:3001/api',
```

After:
```js
baseURL: import.meta.env.VITE_API_URL || 'http://localhost:3001/api',
```

**Why:** the deployed frontend can't reach `localhost:3001` — that's the visitor's own laptop, which doesn't have the backend running. Vite exposes env vars prefixed with `VITE_` to the client bundle at build time. Setting `VITE_API_URL=https://cityflow-api.onrender.com/api` in the Static Site's build environment means the deployed bundle has the right URL baked in.

This is one of the trickier parts of full-stack deployment: env vars on the backend are *runtime* (Node reads them when it starts), but env vars on the Vite-built frontend are *build-time* (they're substituted into the JS bundle when `vite build` runs). Changing `VITE_API_URL` requires a rebuild, not just a restart.

**Edit 3: `backend/db.js` — conditional SSL.**

Before:
```js
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});
```

After:
```js
const connectionString = process.env.DATABASE_URL;
const isLocal = !connectionString || /localhost|127\.0\.0\.1/.test(connectionString);
const pool = new Pool({
  connectionString,
  ssl: isLocal ? false : { rejectUnauthorized: false },
});
```

**Why:** Render's managed Postgres requires SSL connections. node-postgres needs `ssl: { rejectUnauthorized: false }` to accept Render's certificate chain without verifying it against a Canadian CA bundle. (You could verify it properly with `ssl: { ca: fs.readFileSync('render-ca.pem') }` but Render's auto-rotation makes this brittle.) Local Postgres doesn't speak SSL by default, and trying to force it would error. So we detect a localhost connection string with a regex and disable SSL only in that case.

The regex is conservative — `localhost` or `127.0.0.1` — and would not catch `db.local` or other custom hostnames. That's deliberate: if you're connecting to anything other than the default localhost, assume it's a hosted DB and use SSL.

**Edit 4: `backend/routes/servicerequests.js` — Haiku for triage.**

Before:
```js
model: 'claude-sonnet-4-6',
```

After:
```js
model: 'claude-haiku-4-5-20251001',
```

**Why:** triage is a fixed-shape JSON classification task — exactly what Haiku is built for, and roughly 12x cheaper than Sonnet per token. Switching protects the API budget if the live endpoint gets hit hard during interview review. The dashboard executive-summary endpoint stayed on Sonnet because that genuinely benefits from prose quality.

**Edit 5: `backend/package.json` — `start` script.**

Before: no `scripts` block in `backend/package.json`.

After:
```json
"scripts": {
  "start": "node index.js"
}
```

**Why:** Render's default Web Service start command is `npm start`. Without a `start` script in `package.json`, npm errors out with "missing script: start." The fix is to add the script. (Alternatively, Render allows custom start commands like `node index.js` directly, but having the script in `package.json` is more portable — it survives if the service is recreated or moved.)

**Edit 6: `backend/index.js` — port-agnostic startup log.**

Before:
```js
console.log(`[SERVER] CityFlow API running on http://localhost:${PORT}`);
```

After:
```js
console.log(`[SERVER] CityFlow API running on port ${PORT}`);
```

**Why:** cosmetic but credibility-improving. On Render, `localhost:10000` in a log is misleading — the service is actually serving at `https://cityflow-api.onrender.com`. The old line is honest in dev (you're talking to localhost) but lies in prod. The new line is correct everywhere.

### Environment variables on each service

**cityflow-api (backend):**
- `DATABASE_URL` — the *Internal* database URL from Render's cityflow-db page. Internal because the backend service is on Render's private network and can reach the DB without going over the public internet.
- `ANTHROPIC_API_KEY` — the Anthropic API key. Used by both AI endpoints.
- `CORS_ORIGIN` — comma-separated list of allowed frontend origins. Set to the frontend's URL when it's deployed; placeholder otherwise.
- `PORT` — set automatically by Render (typically 10000). The code reads `process.env.PORT || 3001`.

**cityflow-frontend (static site, when deployed):**
- `VITE_API_URL` — the backend's `/api` URL, e.g. `https://cityflow-api.onrender.com/api`. Build-time only.

**cityflow-db:**
- Managed by Render. The Internal and External URLs are auto-generated.

### Internal vs External database URLs

Render gives you two connection strings for a managed Postgres database:

- **Internal URL** — accessible only from other Render services on the same project. Doesn't go over the public internet. Lower latency, no SSL renegotiation. Use for the backend.
- **External URL** — accessible from anywhere with the credentials. Goes over the public internet. Higher latency, requires SSL. Use for one-off operations from your laptop (running migrations, loading the schema, seeding).

We used the External URL once — to load `schema.sql` and run `seed.js` from the developer machine after the DB was provisioned. After that, only the backend uses the Internal URL.

### Build vs runtime

This distinction is the most common source of deployment confusion:

- **Backend env vars (Node):** runtime. Set on the Web Service. Read via `process.env.X`. Changes take effect on restart.
- **Frontend env vars (Vite):** build time. Set on the Static Site's build environment. Substituted into the JS bundle when `vite build` runs. Changes require a rebuild.

`VITE_API_URL` is build-time, so if the backend URL changes (e.g. you move to a custom domain), you must rebuild the frontend. The backend's env vars are runtime; changing `CORS_ORIGIN` just needs a restart.

### Schema loading lesson

The `schema.sql` file contains a PL/pgSQL function whose body has internal semicolons. A naive schema loader that splits the file on `;` would shred the function. The fix: read the entire file as a single string and pass it to `pool.query(fullText)`. node-postgres executes multi-statement strings in simple-query mode, which handles dollar-quoted function bodies correctly.

This came up live during deployment. The takeaway: schema-loading utilities that pre-process the SQL are convenient but brittle for anything beyond pure DDL. When in doubt, send the whole file as one query.

### Auto-deploy flow

On every push to `main` of the cityflow GitHub repo:

1. Render detects the push.
2. Render's Web Service clones the repo at the new commit.
3. Render runs `npm install` in the `backend/` directory.
4. Render runs `npm start` to start the service.
5. Once the service responds to its health check (or just starts listening), Render swaps it in as the live instance.

This took about 90 seconds end-to-end during testing.

---

## 9. Decision Log

Every non-obvious engineering choice, what was chosen, what was rejected, and why.

### React + Express + Postgres

**Chosen.** React on the frontend, Express on the backend, PostgreSQL as the database.

**Rejected:** SvelteKit + Postgres (faster runtime, smaller bundle, but smaller talent pool). Next.js with API routes (couples frontend and backend deploy lifecycle; harder to reason about). Django + Postgres (Python — fine technology but breaks the JavaScript-everywhere consistency). MongoDB instead of Postgres (lacks the relational constraints and ACID guarantees the workflow needs).

**Why this stack:** a municipal IT shop can hire people who know React and Node. Postgres is the most boring/safe database choice. Every part of the stack is widely documented, widely deployed, and unlikely to be deprecated. The point of the stack choice isn't to optimize for a benchmark — it's to demonstrate working software that a municipal IT shop could actually pick up.

### Leaflet over Mapbox

**Chosen.** Leaflet + OpenStreetMap tiles.

**Rejected:** Mapbox (free tier exists but commercial product, requires API key, vendor lock-in). Google Maps (requires a billing account and API key for non-trivial usage). MapLibre (similar to Leaflet, smaller ecosystem).

**Why:** the map is a primary surface of the app and a vendor-relationship dependency at this layer would be inappropriate for a municipal demonstration. Leaflet has no API key, no usage limit, no commercial gate. OpenStreetMap tiles are free for non-profit use (and "non-profit" includes a portfolio demo).

**Trade-off:** Leaflet's tile rendering is less polished than Mapbox's vector tiles. For a city operations map, that's fine.

### AI as side-branch, not in main data path

**Chosen.** The Anthropic API is called from two specific endpoints (`/triage`, `/ai-report`). Both have mock fallbacks. The system functions fully without an API key.

**Rejected:** AI in the main path (e.g., auto-routing every work order through an LLM that decides the priority). AI as the primary intake mechanism (e.g., LLM-parsed citizen voicemail).

**Why:** AI in 2026 is non-deterministic, expensive at scale, and subject to data residency concerns. Putting it on the main path means every operation is gated by an external API's uptime, latency, and policy. As a side-branch with mock fallback, AI is a feature, not a dependency.

This is also the right pattern for a real municipal deployment — operations teams need to know what happens if the AI goes down or returns nonsense. With AI as advisory, the answer is "you get the deterministic baseline." With AI on the main path, the answer is "the system stops working."

### No auth in v1 (but scaffolded for it)

**Chosen.** No login, no session, no JWT. The sidebar shows a fake "Admin" user. Status changes hardcode `changed_by: 1` (Maria Santos).

**Rejected:** rolling auth from scratch (high effort, easy to get wrong). Adding an OAuth library (worthwhile, but the rest of the system needed to be real first).

**Why:** auth before the rest of the system is real felt like the wrong order. The system is shaped for auth — every action that affects state has a `changed_by` slot, the staff table exists, role values are CHECK-constrained. The skeleton is in place. The right time to add auth is when the rest of the surface is solid enough that the auth integration becomes the most valuable next thing to build.

### CHECK constraints over enum types

**Chosen.** Columns like `assets.type`, `work_orders.status`, `service_requests.status` are VARCHAR with CHECK constraints listing valid values.

**Rejected:** Postgres ENUM types (e.g., `CREATE TYPE asset_type AS ENUM (...)`).

**Why:** ENUMs in Postgres are oddly inflexible to modify. Adding a value requires `ALTER TYPE ... ADD VALUE`, which can't be done inside a transaction in some Postgres versions. Removing or reordering values is impractical. CHECK constraints on VARCHAR are slightly more verbose to write but easier to evolve.

**Trade-off:** ENUMs have a small storage and index advantage. At CityFlow's scale, irrelevant.

### Inline audit columns over a separate audit_log table

**Chosen.** `created_at` / `updated_at` on every mutable table, plus `resolved_at` on work orders, plus `work_order_history` for status changes.

**Rejected:** a generic `audit_log` table that captures every field change across every table (the enterprise pattern).

**Why:** at this scale, inline timestamps are sufficient for the operational questions ("when was this last touched?"). The dedicated `work_order_history` table handles the status-change-traceability question, which is the most important audit need for a work-order system.

**Trade-off:** there's no record of who changed `priority` from `medium` to `high`. For a production system, that's a gap; for a learning build, it's an acceptable scope cut.

### Hardcoded admin user (changed_by: 1) for the demo

**Chosen.** The frontend hardcodes `changed_by: 1` when calling the status-update endpoint, corresponding to Maria Santos (id 1 in the seed data).

**Rejected:** sending no user (would lose attribution entirely). Mocking a session and reading user from there (over-engineering at this scope).

**Why:** the demo needed to show that status changes are attributed to a user, but auth wasn't in scope. Hardcoding the admin id was the minimum thing that demonstrates the pattern. Easy to remove when auth is added.

### Haiku for triage, Sonnet for executive report

**Chosen.** Two different Anthropic models for the two AI endpoints.

**Rejected:** using Sonnet for both (consistent but expensive). Using Haiku for both (cheap but lower writing quality for the executive report).

**Why:** triage is fixed-shape JSON classification — exactly Haiku's strength. The executive report is multi-paragraph prose for a city manager — Sonnet's prose quality is meaningfully better here. The 12x cost difference matters at volume. The decision reflects what the work actually needs.

### useSearchParams for asset deep-links

**Chosen.** The Work Orders page reads `?asset_id=N` from the URL via `useSearchParams()` and filters server-side.

**Rejected:** path parameter (`/workorders/asset/:id`). Local state without URL persistence.

**Why:** the filter survives a refresh, can be bookmarked, and can be linked to. The URL is the source of truth for filter state — same pattern as Google Maps, Linear, GitHub.

### Two-panel layout for ServiceRequests

**Chosen.** Left panel: request list. Right panel: detail of selected request.

**Rejected:** a list-only page with a separate detail page (more clicks). A modal for detail (loses scrolling context).

**Why:** service request triage is a quick-iteration task — operator scans the list, clicks one, triages, picks the next. A separate-page detail would add navigation overhead. The two-panel layout supports the rhythm of the work.

### State machine table for work order transitions

**Chosen.** A const `VALID_TRANSITIONS` object in the route file that explicitly lists which statuses can flow into which.

**Rejected:** "anything to anything" (free-form, the UI prevents bad transitions). Database-level CHECK constraint (would require modeling the transition graph in SQL).

**Why:** the transitions encode real business rules. A supervisor shouldn't be able to move a job from `closed` to `in_progress` — that breaks reporting and creates audit confusion. The state machine in code is the simplest place to encode these rules; it's also the easiest to read and modify.

The error response includes the list of allowed transitions, so the UI can guide the user:

```js
res.status(400).json({
  error: `Cannot transition from '${old_status}' to '${new_status}'`,
  allowed_transitions: allowed,
});
```

### Resolved_at as explicit field, not trigger

**Chosen.** `resolved_at` is set explicitly by the status-update handler when the new status is 'resolved'.

**Rejected:** a trigger that watches for status changes to 'resolved'.

**Why:** the trigger would need to know about the previous and new status, and PL/pgSQL access to that is doable but ugly. The handler already knows both. Code there is simpler.

### Frontend state as `useState`, not Redux/Zustand

**Chosen.** Each page owns its data. Refetches after mutations.

**Rejected:** Redux (too much ceremony for the data model size). Zustand (less ceremony but still adds a dependency). React Query / SWR (would help with caching, didn't make the cut).

**Why:** the data model is small enough that the over-engineering cost would exceed the benefit. At ~6 pages, each owning ~50-200 lines of state logic, useState is sufficient. If the app grew to 30 pages with shared state, Redux or Zustand would become worthwhile.

### Single CSS file via Tailwind

**Chosen.** Tailwind utility classes in JSX. No component-scoped CSS, no CSS-in-JS.

**Rejected:** styled-components (good library, adds runtime overhead). CSS Modules (good but more ceremony).

**Why:** Tailwind is the path of least resistance for fast iteration. Every styling decision lives in the markup, next to the structure. The component file is self-documenting visually.

**Trade-off:** the JSX is verbose. Tailwind classes get long. The alternative (CSS-in-JS or styled-components) trades runtime cost for source readability.

---

## 10. Known Limitations & Simplifications

Honest about what CityFlow is NOT. The goal: be able to walk into an interview, get asked "what's wrong with this?", and answer specifically and confidently. The answer to most of these is "I know, here's what production would need."

### Auth and authorization

**Current state:** no login. The sidebar shows a hardcoded "Admin" user. The work order status-update endpoint hardcodes `changed_by: 1`. There is no role-based access control even though the `staff.role` column exists.

**Production would need:**
- OAuth or SAML integration (most municipal systems use SSO against Active Directory or Azure AD).
- A session table or JWT for authenticated requests.
- Middleware that reads the user from the request and enforces role-based authorization on every mutating endpoint.
- A `user_id` field on every audit log entry, populated from the session.

**Why it's not here:** auth is a meaningful build of its own (a week minimum to do right). Adding it before the rest of the system was real felt like the wrong order. The system is shaped for auth — the `staff` table, the `role` CHECK constraint, the `changed_by` columns — so adding auth means filling in the slot, not reshaping the system.

### AI triage in production

**Current state:** every triage call hits Anthropic's API. Citizen text leaves Canadian infrastructure. The AI's classification is written to the database with no human verification step in between.

**Production would need:**
- A self-hosted LLM (Llama, Mistral, or a fine-tuned smaller model on internal infrastructure) for FIPPA and data residency compliance.
- A PII detection / redaction pass before any text leaves the database. Submitter name, email, license plates, etc. should not be sent to a model.
- A dedicated "AI review queue" UI where every AI suggestion is presented to a human reviewer before being acted on, with the ability to override category, priority, or reject the suggestion entirely. The override should be logged with attribution.
- An audit log of every AI call: prompt, model, response, latency, cost. Required for FIPPA review of automated decisions.
- A circuit breaker that disables AI calls if Anthropic returns errors above a threshold rate.
- Rate limiting on the triage endpoint to prevent budget overruns from a misbehaving client.

**Why it's not here:** the focus was on getting the AI integration to work end-to-end. Productionizing it is a separate body of work.

### Audit log granularity

**Current state:** `work_order_history` captures every status change. `updated_at` captures when a row was last modified. But there's no record of *which field changed* or *what the old value was* for non-status changes.

If a supervisor changes a work order's priority from medium to critical, there's no audit trail of who did that or when. The `updated_at` advances but provides no detail.

**Production would need:**
- A generic `audit_log` table with `table_name`, `row_id`, `field_name`, `old_value`, `new_value`, `changed_by`, `changed_at`.
- A pre-update trigger on every audited table that diffs the new row against the old and writes audit rows for each changed field.
- Or, alternatively, use Postgres logical replication / change-data-capture (Debezium) to stream every row change to a separate audit system (Kafka → S3, etc.).

**Why it's not here:** the most operationally critical audit need (status transitions) is covered by `work_order_history`. Field-level audit is the next layer; not in scope for the learning build.

### Scale assumptions

**Current state:** every query is unindexed except for the implicit primary key indexes. Every dashboard load runs 11 fresh aggregation queries. No materialized views, no caching, no Redis. Aggregations happen in memory in the Node process.

This works fine at 20 work orders and 30 assets. At 200,000 work orders across 10 years of city operations, it would not.

**Production would need:**
- Indexes on every column that's filtered or grouped: `work_orders(status, priority, type, asset_id, assigned_to, resolved_at)`, `assets(type, status, ward)`, `service_requests(status, ai_category)`.
- Materialized views for the dashboard aggregates, refreshed every 1-5 minutes via a `pg_cron` job or external scheduler.
- Redis (or similar) for caching the dashboard payload, with cache invalidation on relevant mutations.
- Pagination on the list endpoints — currently every list returns all rows.
- Server-side rendering or a search index (e.g., PostgreSQL full-text or Elasticsearch) for free-text search.
- Connection pool sizing tuned to expected concurrent users; possibly PgBouncer in front of Postgres.

**Why it's not here:** premature optimization. The bottleneck at this scale is the Anthropic API call (2-5 seconds), not the database queries (sub-millisecond).

### Citizen intake

**Current state:** there's no citizen-facing intake UI. Service requests are created via direct API POST. The seed data simulates what the intake would look like.

**Production would need:**
- A citizen-facing form on the city's main website (or a mobile app, or integration with 311).
- Address autocomplete tied to the city's GIS layer.
- Optional photo upload.
- A submission confirmation email or SMS with a tracking number.
- A status check page where the citizen can see the status of their request without logging in.
- CAPTCHA or other abuse prevention.
- Integration with 311 (Ontario's standard non-emergency civic line) so phone-submitted requests land in the same system.

**Why it's not here:** the operator-side surface is where the most municipal-systems-thinking lives. Citizen intake is a separate UX surface with its own concerns; it's the obvious next thing to add but not the first thing to build.

### Multi-tenancy

**Current state:** single database, single set of tables, no tenant isolation. The system implicitly assumes "one city."

**Production at scale would need:**
- Either schema-per-tenant or a `tenant_id` column on every table with row-level security policies.
- Tenant-scoped authentication.
- Tenant configuration: which asset types, which priorities, which workflows.

**Why it's not here:** scoping the system to "London, ON" was a deliberate constraint. Multi-tenancy is what you build when you want to sell to multiple cities; that's not the goal.

### Real-time updates

**Current state:** the dashboard is a snapshot at page-load time. If a new service request comes in while a supervisor is looking at the dashboard, they won't see it until they refresh. If a field tech updates a work order's status, the supervisor's open dashboard won't know.

**Production would need:**
- WebSocket connections from each open dashboard back to the server.
- A pub/sub mechanism (Postgres LISTEN/NOTIFY, or Redis pub/sub) that pushes updates to subscribed clients.
- Optimistic UI updates with conflict resolution if two clients edit the same record.

**Why it's not here:** real-time is a substantial architectural addition. For a learning build, polling on refresh is acceptable; for a control room running this 24/7, it isn't.

### Mobile and field experience

**Current state:** the UI is responsive-ish but designed for desktop. There is no mobile-specific interface, no PWA install, no offline support.

**Field techs work from trucks.** They need to update work order status from the field, with intermittent connectivity. The current UI doesn't support that.

**Production would need:**
- A separate mobile UI (or a thoroughly responsive design pass) optimized for one-handed use, large tap targets, and limited screen real estate.
- Offline support with a service worker — queue mutations when offline, sync when reconnected.
- Photo capture for resolution evidence.
- GPS auto-fill for the field tech's current location.

**Why it's not here:** scope. The supervisor/coordinator experience is the most visible municipal surface; the field tech experience is the next adjacent body of work.

### GIS depth

**Current state:** assets have a single lat/lng point. The map is a flat layer over OpenStreetMap tiles. No spatial queries, no ward boundaries, no zoning overlays.

**Cityworks at the enterprise scale uses ESRI's ArcGIS for the spatial layer.** Polygons for parks, ward boundaries, water service areas. Spatial queries for "all assets within a 100-meter radius of this incident."

**Production would need:**
- PostGIS extension on Postgres to support spatial data types and spatial indexes.
- A `geom` column on assets (and ward boundaries) using `GEOMETRY(POINT, 4326)` or similar.
- Shapefile or GeoJSON import for ward boundaries and other reference layers.
- Frontend layers on Leaflet showing those boundaries.
- Spatial queries for finding nearby assets, assets within polygons, etc.

**Why it's not here:** PostGIS adds a meaningful learning curve and the demo case (30 assets in London, ON) doesn't need spatial queries. Adding PostGIS is the obvious GIS-depth follow-up.

### Notifications

**Current state:** Toast notifications appear in the bottom-right when an action completes. No email, no SMS, no in-app notification queue.

**Production would need:**
- Email notifications to staff when a work order is assigned to them.
- SMS for high-priority alerts.
- An in-app notification queue per user.
- Citizen-facing status emails when a service request is triaged, linked, or resolved.

**Why it's not here:** notifications cross out of the system into email/SMS infrastructure (SendGrid, Twilio). That integration is out of scope for the learning build.

### Resilience and observability

**Current state:** errors are logged to console and propagated as 500 responses. No structured logging, no metrics, no alerting, no traces.

**Production would need:**
- Structured logging (pino or Winston) writing JSON to a log aggregator (Datadog, Splunk, or self-hosted Loki).
- Application metrics (request rate, error rate, latency percentiles) exported to Prometheus or equivalent.
- Distributed tracing for correlating frontend, backend, and Anthropic calls.
- Health-check endpoint (`/health`) for Render's auto-recovery.
- Circuit breakers around Anthropic calls.
- Retry logic with backoff for transient failures.

**Why it's not here:** observability is its own discipline. Adding it without a clear "what do you alert on" definition would be observability theater.

### Testing

**Current state:** no automated test suite. No Jest tests for the backend, no React Testing Library tests for the frontend, no Cypress E2E tests.

**Production would need:**
- Unit tests for the route handlers (mocking the DB pool).
- Integration tests that spin up a real Postgres (testcontainers or similar) and verify end-to-end flows.
- Component tests for the React components.
- E2E tests that drive the full app through a browser.
- A CI pipeline that runs all tests on every PR.

**Why it's not here:** the build prioritized end-to-end shape and breadth over depth of any one layer. Tests would be the obvious next investment if the project continues.

### Summary

CityFlow is a *learning build*. It demonstrates: schema design, transaction discipline, state-machine validation, AI integration with mock fallback, audit trails, three-tier architecture, full-stack deployment. It explicitly doesn't demonstrate: auth, audit at field-grain, scale, real-time, mobile, deep GIS, notifications, observability, or testing.

That gap is the honest answer to "what would it take to go to production?" — a meaningful amount of additional work, well-scoped and well-understood.

---

## 11. Interview Question Bank

30 questions across three levels — non-technical hiring manager, technical peer, deep technical — with strong model answers grounded in how the code actually works.

### Level A — Non-technical hiring manager (10 questions)

#### Q1: "Can you walk me through what CityFlow is?"

CityFlow is a working web application I built to understand how municipal asset management platforms like Cityworks operate from the inside. It tracks the assets a city owns and maintains — fire hydrants, streetlights, road signs, storm drains, traffic signals, benches — and the work orders against those assets, plus the service requests that come in from citizens. Three tiers: a browser app where the operator interacts, an API that runs the business logic, and a PostgreSQL database that holds the truth. It's deployed live at cityflow-oopa.onrender.com.

The reason I built it was to develop an intuition for what a Cityworks-style system actually does. Reading documentation is one thing; building a small one end-to-end forces you to confront the real shape of the problem.

#### Q2: "What does this teach you that's relevant to a Business Systems Analyst role?"

Three things specifically. First, schema design under domain constraints — every column in my work_orders table exists because some municipal workflow needs it. Understanding what data a system needs is a BSA's day-one job. Second, state-machine validation — operators can't move a work order from closed back to in_progress because the system enforces that the lifecycle has shape. Knowing what state transitions are legal and which aren't is a BSA conversation with stakeholders. Third, audit and traceability — every status change writes a history row. Municipal operations need to be defensible after the fact; a BSA who has built a system with audit knows what audit is actually for.

#### Q3: "How does AI fit into this?"

It's a side feature, not the core. Two endpoints use Claude — one to suggest a category and priority for an incoming service request, and one to write a morning briefing for a supervisor. The classification AI is advisory; a human operator decides whether to act on it. The briefing AI is just professional writing. Both have non-AI fallbacks so the system works without an API key. That mirrors how I'd want to introduce AI into a municipal system — advisory, auditable, with the human in control.

#### Q4: "How is this different from Cityworks?"

Vastly different in scale and feature breadth. Cityworks has thousands of attributes per asset class, deep ArcGIS integration, multi-tenant support for hundreds of municipalities, mature reporting, mobile field apps, integrations with finance systems and 311 platforms. CityFlow is 30 assets, 5 tables, no real auth, no field mobile app, no GIS depth beyond a Leaflet map.

The point isn't to replace Cityworks. The point is that by building a small system with the same shape, I now understand what Cityworks is doing at every layer — and that understanding makes me more effective at the BSA conversation. When a supervisor says "I need a report of all work orders without an assigned tech older than 7 days," I know what's behind that query because I've written queries like it.

#### Q5: "How long did this take to build?"

The core build was about a week of evenings. The deployment, polish, and the architecture writeup added another couple of days. Most of the time wasn't writing code — it was thinking about what each table should contain, what statuses make sense, what the lifecycle looks like, how to keep the AI from being load-bearing.

#### Q6: "Why municipal? Why not a different domain?"

Two reasons. First, I'm specifically interested in the City of London BSA posting — building something in the exact domain gives me concrete vocabulary for the interview conversation. Second, municipal asset management is unusually clean as a software domain — the entities are physical, the lifecycles are well-understood, the audit needs are visible. It's a domain where every design decision has a real-world counterpart.

#### Q7: "What if a citizen submits a request and the AI says it's critical?"

The AI sets the priority field to 'critical' and writes its summary and recommendation into the database. But nothing automated happens next. An operator on the Service Requests page sees the request flagged critical, reads the AI's reasoning, and decides whether to act. They can override the priority, link to an existing work order, create a new one, or reject the request entirely. The AI's job is to draw attention; the human's job is to decide. That separation is deliberate.

#### Q8: "What happens if Anthropic goes down?"

The triage and dashboard report endpoints both have deterministic fallbacks that activate when the API key is missing or the call fails. Triage falls back to keyword matching — crude but functional. The dashboard report falls back to a template that uses the actual current stats. So the system keeps working, just without AI-quality output. That fallback also means the demo works without any Anthropic account at all — a hiring panel can run the entire app keyless.

#### Q9: "If you were going to deploy this to the City of London, what would you change first?"

Three things, in order. First, authentication — SSO against the city's Azure AD, role-based access control on every mutating endpoint. Second, the AI — swap Anthropic for a self-hosted Llama or Mistral model for FIPPA compliance, add a per-suggestion human review queue. Third, the audit trail — field-level diff logging on every change, not just status transitions. After that, ArcGIS integration for the GIS layer, mobile field-tech UI, notification system. Each is well-scoped; none is a redesign.

#### Q10: "Why should we hire you for this BSA role?"

Two answers, depending on what's most useful to know. The portfolio answer: I built a working municipal asset management system from scratch — schema, API, frontend, deployment, AI integration. I understand the shape of these systems from the inside, not from documentation. The disposition answer: I take the time to understand the domain before I propose changes. CityFlow exists because I wanted to know what a Cityworks-style system actually does before I sat in meetings about administering one. That instinct — build a small thing to understand the real thing — is how I approach BSA work.

### Level B — Technical peer (10 questions)

#### Q11: "Walk me through the three-tier architecture."

Browser tier is a React 18 single-page app served as static files. It renders the current state of the database (as seen by the operator) and sends HTTP requests when the operator wants to mutate. It has no business logic; all decisions about validity, transitions, and authorization happen on the next tier.

API tier is a Node.js + Express server. It owns the business logic — the state machine for work order transitions, the parameterized SQL queries, the call to Anthropic for AI features, the transaction discipline. It's the only thing that can see both the database and the outside world. Every request gets routed to a handler, which validates, runs SQL, possibly calls Anthropic, and returns JSON.

Database tier is PostgreSQL. Five tables with foreign keys, CHECK constraints on categorical columns, audit timestamps everywhere, and one trigger function that keeps updated_at honest. The schema is the last line of defense — even if the API had bugs, the database would refuse to accept impossible data.

The AI is a fourth box, drawn off to the side. The API tier talks to Anthropic on two endpoints. The result of each AI call is written into the database, so to everything downstream, the AI's output is just more columns on the row.

#### Q12: "How does state flow in the frontend?"

Pure React. Each page is a function component. Local state lives in `useState` hooks. Side effects — like fetching data from the API — live in `useEffect` hooks, typically with dependency arrays that trigger refetches when filters change. The Toast system uses React Context to make `toast('message')` available everywhere.

There's no Redux, no Zustand, no React Query. The choice is intentional: the data model is small enough that the over-engineering cost would exceed the benefit. Each page reloads from the API after mutations rather than caching client-side. At ~6 pages and small data volumes, that's the right trade. If the app grew to 30 pages with shared state, I'd add React Query for caching and probably Zustand for cross-page state.

#### Q13: "How does the triage endpoint work end-to-end?"

User clicks "Triage with AI" on a pending service request. The frontend fires `POST /api/servicerequests/:id/triage`. The Express handler fetches the request row from Postgres, then branches: if `ANTHROPIC_API_KEY` is set, it calls Claude Haiku with a prompt that embeds the title and description and asks for a JSON object with category, priority, summary, and recommended_action. If not set, it falls back to a deterministic keyword-based mock that returns the same shape.

The handler parses the response — `JSON.parse` first, regex fallback for the case where the model adds prose. Then it runs an UPDATE on `service_requests` writing the four AI fields and setting status to 'triaged'. The updated row gets returned to the client. React's reconciler updates the right panel — the status badge flips, the AI category chip appears, the summary and recommendation panels render.

The whole loop is dominated by the Anthropic call (~2 seconds for Haiku). Database queries are sub-millisecond.

#### Q14: "Why two different Claude models?"

Triage and the executive report are different tasks. Triage is fixed-shape JSON classification — four fields, all closed-vocabulary or short text. That's exactly what Haiku is built for: fast, cheap, structured output. The executive report is multi-paragraph prose for a city manager — Sonnet's writing quality is meaningfully better here, more natural cadence, smarter prioritization.

Cost matters too. Sonnet is roughly 12x Haiku per token. For a high-volume endpoint like triage, using Sonnet would be wasteful. For the dashboard report, which fires a few times per day, the Sonnet cost is negligible. Matching the model to the work is the right discipline.

#### Q15: "How do you prevent SQL injection?"

Every query in the codebase uses parameterized placeholders — `$1`, `$2`, etc. — with the actual values passed as a separate array to `pool.query`. The pg driver handles escaping. There is no string concatenation of user input into SQL anywhere in the codebase.

The dynamic WHERE clause pattern — like building `WHERE status = $1 AND priority = $2` based on which filters are present — is safe because the only interpolation into the SQL string is the placeholder number (`$${params.length}`), which is an integer the code generates, not user input.

If I were adding a free-text search field, I'd use parameterized `ILIKE` with placeholder values, or PostgreSQL full-text search with `tsvector` columns — never raw string concatenation.

#### Q16: "Walk me through how a work order status transition is validated."

The PUT /api/workorders/:id/status endpoint accepts a new_status, notes, and changed_by in the request body. The handler:

1. Begins a transaction.
2. SELECTs the current status.
3. Looks up valid transitions in a const VALID_TRANSITIONS object that maps each status to an array of allowed next statuses. For example, `'open' → ['assigned', 'in_progress', 'on_hold', 'closed']`. So you can't jump from open straight to resolved.
4. If the requested transition isn't in the allowed list, rollback and return 400 with the error message AND the list of allowed transitions.
5. UPDATE work_orders SET status = new_status. If new_status is 'resolved', also set resolved_at = NOW().
6. INSERT into work_order_history with old_status, new_status, changed_by, notes.
7. Commit. Return the updated row.

The state machine encodes real business rules. A supervisor shouldn't be able to move a job from `closed` to `in_progress` — that breaks reporting and creates audit confusion. The transitions include some "reopen" paths (closed → open, resolved → open) because those are legitimate.

#### Q17: "Why use transactions on the link endpoint?"

The link endpoint either creates a new work order and links to it, or links to an existing one. If it's creating a new WO, it has to: INSERT into work_orders; INSERT into work_order_history; UPDATE service_requests setting linked_work_order_id and status.

If any of those fail mid-flow, you'd have inconsistent state — a new WO with no creation history, or a WO without the SR pointing at it. The transaction guarantees all three succeed together or none of them do. The pattern is `BEGIN`, run the statements, `COMMIT` on success, `ROLLBACK` on error, and always release the connection in a finally block.

#### Q18: "How does the dashboard load data efficiently?"

The dashboard endpoint runs 11 aggregation queries in parallel via `Promise.all`. Total dashboard latency is the slowest single query, not the sum. With the seed data, every query is sub-millisecond, so the dashboard loads almost instantaneously. At production scale with millions of rows, I'd add indexes on the GROUP BY columns and probably materialize the dashboard payload via a `pg_cron` job refreshed every few minutes.

The 11 queries cover: total work orders, by_status, by_priority, by_type breakdowns, average resolution hours, count resolved in last 30 days, total assets, asset by_status and by_type, service request counts with FILTER clauses for pending and triaged in a single pass, and the 5 most recent work orders joined to their asset name.

#### Q19: "How do you handle environment differences between local dev and production?"

Six edits made the codebase environment-aware while keeping local dev working unchanged. CORS reads `CORS_ORIGIN` env var with localhost fallback. The frontend reads `VITE_API_URL` at build time with localhost fallback. The db.js detects localhost in the connection string with a regex and disables SSL only in that case — otherwise enables SSL with `rejectUnauthorized: false` for Render's certificate chain. The backend got a `start` script in `package.json` for Render's `npm start` default. The triage model switched from Sonnet to Haiku for cost control on the live endpoint. The startup log dropped the "localhost" hardcode for honesty.

The principle behind all six: every change had a localhost-preserving fallback. None broke the dev experience.

#### Q20: "How would you add authentication?"

First decision: SSO or custom login? In a municipal context, SSO against Azure AD or the city's identity provider is the right answer — citizens won't have logins, but staff already do, and adding a separate password is friction.

I'd add an Express middleware that validates the JWT from the session cookie or Authorization header, attaches `req.user` to the request, and reads the user's role from the staff table. Every mutating endpoint gets wrapped with a role check — `requireRole('supervisor')` style. The frontend gets a `useUser()` hook that returns the current user and an axios interceptor that handles 401s by redirecting to login.

The schema is already shaped for this — the `staff.role` column with its CHECK constraint, the `changed_by` columns on history tables. The integration point is the middleware and the per-endpoint role checks.

### Level C — Deep technical (10 questions)

#### Q21: "Tell me about your updated_at trigger."

It's a PL/pgSQL function that sets `NEW.updated_at = NOW()` before every UPDATE on `work_orders` and `service_requests`. Dollar-quoted because the function body contains semicolons and Postgres needs to know where the function ends — dollar-quoting tells the parser "treat everything between $$ markers as a single string."

Three things matter about this trigger. First, it's BEFORE UPDATE, so the timestamp is set before the write — atomic with the update itself. Second, it's FOR EACH ROW, so a multi-row UPDATE gets a fresh timestamp on every row. Third, it returns NEW — the modified row that Postgres then uses as the UPDATE target.

There's no trigger for INSERT because `created_at` defaults to `NOW()` at insert time. The `resolved_at` column is set explicitly by the API handler when the new_status is 'resolved' — that's application logic, not data-layer concern.

The reason the trigger matters in this deployment: when I was loading the schema against Render's managed Postgres, the naive approach of splitting the schema file on semicolons would have shredded this function in the middle of its body. The fix was to send the entire schema as a single string to `pool.query` — node-postgres handles multi-statement strings correctly without trying to be clever about parsing them.

#### Q22: "Why CHECK constraints over Postgres ENUM types?"

Three reasons. First, evolution. ENUMs in Postgres can't be modified easily — adding a value requires `ALTER TYPE ADD VALUE`, which has restrictions about being inside transactions in older versions; removing or reordering values is impractical. CHECK on a VARCHAR is plain ALTER TABLE.

Second, portability. CHECK constraints are SQL standard; ENUMs are Postgres-specific. If we ever needed to switch to another database (unlikely but possible), CHECK survives.

Third, simplicity. ENUMs introduce a separate type object that has to exist before the table can be created. CHECK is inline with the column definition.

The trade-off is a small storage and index advantage for ENUM — a 4-byte integer vs a variable-length VARCHAR. At CityFlow's scale, irrelevant. At billion-row scale, it could matter.

#### Q23: "Walk me through the COALESCE pattern for partial updates."

The PUT endpoint for assets accepts a body that may or may not include each field. The query is:

```sql
UPDATE assets
SET status = COALESCE($1, status),
    notes = COALESCE($2, notes),
    last_inspected = COALESCE($3, last_inspected)
WHERE id = $4
RETURNING *;
```

If the body sends `{ notes: 'new note' }`, the handler passes `null` for status and last_inspected. COALESCE returns the first non-null argument, so `COALESCE(null, status)` is `status` — the current value. Only the fields explicitly sent get changed.

The pattern's main limitation: you can't set a field to NULL with it. If the API wants to allow "clear the notes field," it has to use a sentinel value or a separate endpoint. CityFlow doesn't currently need this, but it's a known limitation of the COALESCE pattern.

The alternative is to build the UPDATE dynamically — only include columns that were sent — which works but is more error-prone and harder to read.

#### Q24: "What does the dashboard endpoint's 'FILTER (WHERE ...)' clause do?"

It's a SQL standard feature that lets you get multiple conditional counts in a single pass over the table:

```sql
SELECT COUNT(*) FILTER (WHERE status = 'pending') AS pending,
       COUNT(*) FILTER (WHERE status = 'triaged') AS triaged,
       COUNT(*) AS total
FROM service_requests
```

Three counts, one table scan. Without FILTER, you'd need three separate queries or a GROUP BY with post-processing. With FILTER, it's a single efficient query.

The dashboard helper uses this for service_requests because we want exactly two specific statuses called out, plus the total. For work_orders, where we want every status counted, GROUP BY is more idiomatic — there's no fixed list of statuses we care about specifically.

#### Q25: "What are the FIPPA implications of sending citizen text to Anthropic?"

FIPPA — Ontario's Freedom of Information and Protection of Privacy Act — governs how public bodies handle personal information. Service request descriptions contain citizen-submitted text that may include names, addresses, license plates, phone numbers, descriptions of disputes — all PII.

Sending that text to Anthropic's API means it leaves Canadian infrastructure and is processed on US-based servers. Even with Anthropic's privacy commitments, this is a data residency concern that a real municipal deployment would need to address.

Three mitigations a production system would need. First, a self-hosted LLM — Llama, Mistral, or a fine-tuned smaller model running on infrastructure controlled by the city. Second, a PII detection and redaction pass before any text leaves the database — strip names, emails, phone numbers, license plates. Third, a documented data processing agreement and a FIPPA-compliant audit trail of every AI call: prompt sent, model used, response received, who triggered it.

CityFlow today doesn't implement any of this because it's a learning build. But the architecture is shaped for it — the AI call is one function in one route file. Swapping anthropic.messages.create for an internal endpoint is a small change.

#### Q26: "What would change at production scale — say 10 years of data, 200K work orders?"

Five categories of change.

Indexes. Right now there's no index outside the implicit PK indexes. At scale, every column we filter or aggregate on needs one: work_orders(status, priority, type, asset_id, assigned_to, resolved_at), assets(type, status, ward), service_requests(status, ai_category). The dashboard's GROUP BYs would be unusable without these.

Pagination. Every list endpoint currently returns all matching rows. At scale, that's catastrophic — 200K work orders in a single JSON response would blow up the browser. List endpoints would need offset/limit or cursor pagination.

Caching the dashboard. The 11-query dashboard helper is fine at 20 rows. At 200K, the aggregations would take seconds. The fix: a materialized view refreshed every 1-5 minutes by pg_cron, with the read endpoint hitting the materialized view instead of the live tables.

Audit table for non-status field changes. The work_order_history table is great for status transitions, but a production-scale system needs to log every field change. A generic audit_log table with table_name, row_id, field_name, old_value, new_value, changed_by would solve this. A pre-update trigger on each audited table diffs the row and writes audit entries.

Connection pool tuning and PgBouncer. The default pg pool size is 10 connections. At production scale with many concurrent users, that's the bottleneck. PgBouncer in front of Postgres for transaction-level pooling, larger backend pool size, monitoring of pool wait times.

#### Q27: "What would PostGIS add?"

PostGIS is a PostgreSQL extension that adds spatial data types and spatial indexes. For a municipal asset system, three concrete capabilities.

First, polygons not points. Ward boundaries, park boundaries, watershed areas, zoning regions — all of these are polygons. Storing them in a PostGIS GEOMETRY column makes them queryable.

Second, spatial queries. "Find all assets within 100 meters of this incident location." "Find all storm drains within Ward 6." "Find the closest hydrant to this fire." These queries become single SQL statements with PostGIS operators like ST_DWithin, ST_Contains, ST_Distance.

Third, spatial indexes. PostgreSQL's GiST index supports spatial operators. Without it, spatial queries scan every row; with it, they're fast.

For CityFlow specifically, adding PostGIS would mean: a `geom` column on assets storing a POINT, possibly a `ward_geom` column on a new wards table storing POLYGONs, GiST indexes on those columns, and frontend changes to render polygons on the Leaflet map. The Cityworks integration story would also lean heavily on PostGIS — ArcGIS export/import is straightforward with the right tooling.

#### Q28: "Walk me through a hypothetical worst-case bug — the work order status update sends the wrong changed_by id."

Right now it would silently corrupt the audit trail. The status_update endpoint accepts changed_by in the body and writes it directly to work_order_history without validation. If the frontend sent changed_by: 99 and there's no staff with id 99, the FK constraint would catch it — the INSERT into work_order_history would fail with a foreign key violation. The transaction would rollback. The status update would be undone. The endpoint would return 500.

So the worst case is actually "endpoint fails clean." The work order doesn't transition, the history doesn't get written, the user sees an error. Recoverable.

The harder failure mode: the frontend sends changed_by: 1 (Maria) when actually a different user is logged in. Right now the frontend hardcodes 1, so this can't happen. With real auth, this would be impossible if the backend reads changed_by from the session token instead of the request body. That's the right fix — never trust client-supplied user identity for audit fields. The body should contain `notes` and `new_status`; `changed_by` should come from the session.

#### Q29: "How would you add a service-request rejection workflow with a reason code?"

Three changes. First, schema: add a `rejection_reason` TEXT column and a `rejected_by` INTEGER REFERENCES staff(id) column to `service_requests`. Optionally add a `rejection_reasons` lookup table with structured codes (duplicate, out_of_scope, invalid_location, etc.).

Second, API: add a new endpoint `POST /api/servicerequests/:id/reject` that accepts `{ reason_code, notes }`, runs an UPDATE setting status to 'rejected', rejection_reason to the notes, rejected_by to the authenticated user. Either inside a transaction (if there's audit-log writing too) or as a single statement.

Third, frontend: on the ServiceRequests detail panel, add a "Reject" button alongside "Link to Work Order." Open a small modal asking for a reason from a dropdown of reason codes plus optional free-text notes. On confirm, call the new endpoint.

For BSA-flavored answer: the conversation with the supervisor here is "what are the legitimate reasons to reject?" Building the dropdown makes the supervisor commit to a closed list of reasons, which makes downstream reporting possible. That's the BSA win — a small UI choice that materially improves the analytics surface.

#### Q30: "If a hiring manager asked 'is this production ready?', what would you say?"

"No, and that's the honest answer." I built this as a learning exercise to understand the shape of municipal asset systems, not to deploy it. Specifically, it's missing five categories of production work: authentication and role-based authorization, audit trail at field granularity, scale-readiness (indexes, pagination, caching), GIS integration with ArcGIS, and observability for operations. Each of those is well-scoped — I can explain what's needed and why — but none of them is in scope for this build.

What I would claim about it: the architecture is right. Three-tier with the AI as a side-branch is correct. The schema is the right shape — assets, work orders, service requests, staff, with audit log on the most important entity. The state machine enforcement is real. The transaction discipline is real. The COALESCE-based partial-update pattern is real. The Anthropic integration with mock fallback is the right pattern for adding AI to a regulated domain.

So: not production-ready, but built with production patterns. The work to go to production is well-defined and doable, not a redesign.

---

## 12. Glossary

Every technical term and acronym used in this guide, defined plainly.

**API (Application Programming Interface)** — The contract between the frontend and backend. In CityFlow, a set of HTTP endpoints under `/api/*` that the React app calls to read and write data.

**ArcGIS** — Esri's geographic information system. The de facto standard for enterprise GIS, including most municipal deployments. Cityworks integrates tightly with ArcGIS.

**Async/await** — JavaScript syntax for working with promises. `await` pauses execution until a promise resolves, without blocking the thread.

**axios** — A JavaScript HTTP client library. Wraps the browser's fetch API with a more ergonomic interface and adds features like request/response interceptors.

**BEGIN / COMMIT / ROLLBACK** — SQL keywords that delimit a transaction. Statements between BEGIN and COMMIT either all succeed (COMMIT) or all are undone (ROLLBACK).

**CDN (Content Delivery Network)** — A geographically distributed network of servers that caches and serves static content. Render uses Cloudflare as its CDN.

**CHECK constraint** — A SQL constraint that requires every row to satisfy a boolean expression. Used in CityFlow to restrict column values to a closed set (e.g., status IN ('open', 'assigned', ...)).

**Cityworks** — Trimble's municipal asset management platform. The system CityFlow is shaped to demonstrate understanding of.

**COALESCE** — A SQL function that returns the first non-null argument. Used in CityFlow's UPDATE statements to support partial updates without writing dynamic SQL.

**CORS (Cross-Origin Resource Sharing)** — A browser security mechanism that gates which origins can call which APIs. The backend's CORS middleware adds the response headers that tell the browser the frontend is allowed.

**CRUD (Create, Read, Update, Delete)** — The four basic database operations. Most REST APIs are structured around these.

**Cursor pagination** — A scalable pagination scheme where each page request includes a reference to the last item of the previous page rather than an offset. Stable under concurrent writes.

**ENUM** — In SQL, a type that allows only a fixed set of string values. PostgreSQL ENUMs are harder to modify than CHECK constraints; CityFlow uses CHECK instead.

**ERD (Entity-Relationship Diagram)** — A visual representation of a database schema showing entities (tables) and the relationships (foreign keys) between them.

**Express** — A Node.js web framework. The backend's API is built on Express.

**FIPPA (Freedom of Information and Protection of Privacy Act)** — Ontario's law governing how public bodies handle personal information. Relevant to any system that processes citizen data.

**Foreign Key (FK)** — A column in one table that references the primary key of another table. Enforces referential integrity — you can't link to a non-existent row.

**GiST (Generalized Search Tree)** — A PostgreSQL index type that supports spatial operators (used with PostGIS).

**HTTP / HTTPS** — Hypertext Transfer Protocol (Secure). The protocol used by browsers to talk to web servers. HTTPS is HTTP over SSL/TLS.

**Hook (React)** — A function that lets you use state and other React features from function components. `useState`, `useEffect`, `useContext`, `useParams`, `useSearchParams` are all hooks.

**JOIN** — A SQL operation that combines rows from two or more tables based on a related column. INNER JOIN returns only matching rows; LEFT JOIN returns all rows from the left table plus matching rows from the right (with NULLs for non-matches).

**JSON (JavaScript Object Notation)** — A text format for representing structured data. CityFlow's API uses JSON for request and response bodies.

**JWT (JSON Web Token)** — A signed token used for authentication. The server issues a JWT on login; the client sends it with every request to prove identity. Not used in CityFlow currently.

**Leaflet** — A JavaScript map library. Renders interactive slippy maps using tile layers (CityFlow uses OpenStreetMap tiles).

**LLM (Large Language Model)** — A type of AI model trained on text data. Claude is an LLM.

**Materialized view** — A precomputed SQL query result stored as if it were a table, refreshed on a schedule. Used at scale to avoid recomputing expensive aggregations on every request.

**Middleware** — In Express, a function that runs on every request before the route handler. Used for cross-cutting concerns like CORS, request logging, JSON parsing.

**Node.js** — A JavaScript runtime for the server (as opposed to the browser). The backend runs on Node.

**OAuth** — An authentication protocol that delegates login to a third party. Often used for SSO.

**OMTC (Ontario Ministry of Transportation Compliance)** — Standards for road infrastructure, e.g., sign reflectivity standards referenced in the seed data.

**OpenStreetMap (OSM)** — A free, open, crowdsourced map of the world. CityFlow uses OSM tiles via Leaflet.

**ORM (Object-Relational Mapper)** — A library that maps database rows to programming-language objects. CityFlow does NOT use an ORM; it uses raw parameterized SQL via the `pg` driver.

**Parameterized query** — A SQL query where values are passed separately from the query text, preventing SQL injection. Every query in CityFlow is parameterized.

**pg / node-postgres** — The PostgreSQL driver for Node.js. Provides the `Pool` class for connection pooling and parameterized query support.

**PgBouncer** — A connection pooler for PostgreSQL. Sits between the application and the database to share a small number of database connections across many application connections.

**PII (Personally Identifiable Information)** — Data that can identify an individual person. Names, addresses, phone numbers, email addresses. FIPPA-sensitive.

**PL/pgSQL** — PostgreSQL's procedural language for writing functions and triggers. The `update_updated_at_column` function is written in PL/pgSQL.

**Pool (connection pool)** — A managed set of database connections shared by request handlers. Reduces the cost of repeatedly opening and closing connections.

**PostGIS** — A PostgreSQL extension that adds spatial data types and spatial query operators. Not currently used in CityFlow.

**PostgreSQL (Postgres)** — A relational database. CityFlow's data layer.

**Primary key (PK)** — The column (or combination of columns) that uniquely identifies each row in a table. In CityFlow, every table's PK is an auto-incrementing `id`.

**Promise** — A JavaScript object representing an eventual value. The `Promise.all([...])` pattern in the dashboard helper runs multiple promises in parallel.

**PWA (Progressive Web App)** — A web app that can be installed on a device and works offline. Not used in CityFlow.

**React** — A JavaScript library for building user interfaces. CityFlow's frontend is React.

**React Router** — A routing library for React. Maps URLs to components.

**Recharts** — A React charting library. Used on CityFlow's dashboard.

**Redis** — An in-memory data store. Often used for caching, session storage, or pub/sub. Not used in CityFlow.

**Render** — A cloud hosting platform. Hosts CityFlow's backend, database, and (eventually) frontend.

**REST (Representational State Transfer)** — An architectural style for APIs that uses standard HTTP verbs (GET, POST, PUT, DELETE) on resource URLs. CityFlow's API is RESTful.

**SAML** — An XML-based authentication protocol commonly used for enterprise SSO.

**Schema** — The structure of a database: the tables, columns, types, constraints, indexes. CityFlow's schema lives in `backend/schema.sql`.

**SDK (Software Development Kit)** — A library that wraps an external service's API. `@anthropic-ai/sdk` wraps Anthropic's HTTP API.

**SQL (Structured Query Language)** — The language used to query and manipulate relational databases.

**SQL Injection** — A security vulnerability where user input is interpreted as SQL code. Prevented by using parameterized queries. CityFlow is not vulnerable.

**SSL / TLS (Secure Sockets Layer / Transport Layer Security)** — Encryption protocols that secure network connections. HTTPS uses TLS. Render's managed Postgres requires SSL.

**SSO (Single Sign-On)** — An authentication scheme where one login grants access to multiple systems. A real municipal CityFlow would use SSO against the city's identity provider.

**Stateless** — A server that doesn't store per-client information between requests. CityFlow's backend is stateless — every request carries everything needed to be processed.

**Tailwind CSS** — A utility-first CSS framework. CityFlow's frontend uses Tailwind.

**Transaction** — A unit of database work that either fully completes or has no effect (atomicity). Bracketed by BEGIN and COMMIT/ROLLBACK.

**Trigger** — A database function that runs automatically in response to certain events (INSERT, UPDATE, DELETE). CityFlow has a trigger on UPDATE that maintains the `updated_at` column.

**Vite** — A frontend build tool. Provides the dev server and the production bundler for CityFlow's frontend.

**Web Service** — Render's term for a long-running HTTP server. CityFlow's backend is a Web Service.

**WebSocket** — A protocol for full-duplex communication between browser and server over a single connection. Used for real-time updates. Not implemented in CityFlow today.

**Work Order** — In municipal operations, the unit of dispatched work. A work order has a title, description, assignee, status, and lifecycle.

---

*End of guide.*
