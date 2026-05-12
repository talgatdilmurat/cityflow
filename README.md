# CityFlow — Municipal Asset Management System

A full-stack demo application for managing city infrastructure assets, work orders, and citizen service requests. Built with React, Node.js/Express, PostgreSQL, and the Anthropic API for AI-powered triage and reporting.

---

## Features

- **Interactive Map** — Leaflet map of London, ON with color-coded asset pins by type and status
- **Work Orders** — Full CRUD with status history log and transition validation
- **Service Requests** — AI triage using Claude to categorize, prioritize, and recommend action
- **Asset Registry** — Searchable table with slide-out detail panel and inline editing
- **Dashboard** — KPI cards, Recharts charts, and AI-generated executive summary

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18 (Vite) + Tailwind CSS v3 |
| Map | Leaflet.js via react-leaflet |
| Charts | Recharts |
| Backend | Node.js + Express |
| Database | PostgreSQL via pg |
| AI | Anthropic API (@anthropic-ai/sdk) |

---

## Setup

### Prerequisites
- Node.js 18+
- PostgreSQL 14+
- An Anthropic API key (get one at console.anthropic.com)

### 1. Create the database

```bash
createdb cityflow
psql -d cityflow -f backend/schema.sql
```

### 2. Configure environment

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env`:
```
DATABASE_URL=postgresql://localhost:5432/cityflow
ANTHROPIC_API_KEY=sk-ant-...your key here...
PORT=3001
```

### 3. Install dependencies

```bash
# Root (concurrently)
npm install

# Backend
cd backend && npm install && cd ..

# Frontend
cd frontend && npm install && cd ..
```

### 4. Seed the database

```bash
node backend/seed.js
```

This populates 6 staff, 30 assets, 20 work orders, and 15 service requests with realistic London, ON data.

### 5. Start the app

```bash
npm run dev
```

This runs both the backend (port 3001) and frontend (port 5173) concurrently.

Open **http://localhost:5173**

---

## Project Structure

```
cityflow/
├── backend/
│   ├── index.js          # Express server
│   ├── db.js             # PostgreSQL pool
│   ├── schema.sql        # Database schema
│   ├── seed.js           # Realistic seed data
│   └── routes/
│       ├── assets.js
│       ├── workorders.js
│       ├── servicerequests.js
│       ├── dashboard.js
│       └── staff.js
├── frontend/
│   └── src/
│       ├── App.jsx
│       ├── api/client.js
│       ├── components/
│       │   ├── Sidebar.jsx
│       │   ├── StatusBadge.jsx
│       │   ├── PriorityBadge.jsx
│       │   ├── LoadingSpinner.jsx
│       │   └── Toast.jsx
│       └── pages/
│           ├── MapView.jsx
│           ├── WorkOrders.jsx
│           ├── WorkOrderDetail.jsx
│           ├── ServiceRequests.jsx
│           ├── Assets.jsx
│           └── Dashboard.jsx
└── package.json
```

---

## AI Features

**Service Request Triage** — Click "Triage with AI" on any pending service request. Claude analyzes the description and returns:
- Category (pothole, broken_light, vandalism, flooding, etc.)
- Priority (low / medium / high / critical)
- 2-sentence plain-English summary
- Recommended staff action

**Executive Dashboard Report** — Click "Generate AI Report" on the Dashboard. Claude produces a 3-paragraph city manager briefing covering system health, urgent items, and recommendations.
