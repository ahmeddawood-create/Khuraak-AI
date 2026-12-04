# Khuraak AI — Pakistani Meal Nutrition & Planning Agent

Built for **DevFest Pakistan 2026 Buildathon (Agents of Change)**.

Khuraak AI is a multimodal Pakistani nutrition diary, deficiency radar, and *Ghar Ka Khana* weekly meal planner powered by Gemini and Supabase.

## Key Features

- **7-Day Heatmap & Deficiency Radar (`NutrientDashboard`):** Visualizes daily calories, macros (protein, carbs, fat), and key Desi micronutrients (fiber, iron, calcium, vitamin D) against your targets in PKT (UTC+5). Click any low/red cell to ask the Gap Analyst agent for local fixes, or use **Fix My Remaining Macros** with 1-click **Log This Fix** execution.
- **Multimodal Meal Logger (`MealLogger`):** Upload a meal photo, type in Roman Urdu or English, or record an Urdu voice note. Review AI-detected items with Oil & Portion Clarifier chips (both positive and negative calorie/macro deltas) and inline portion sliders before saving.
- **Weekly Meal Log (`WeeklyMealLog`):** View your 7-day meal history grouped by day (PKT) with itemized macro/nutrient breakdowns and meal deletion.
- **Weekly Planner (`WeeklyPlanner`):** Generate a 7-day *Ghar Ka Khana* plan tailored to your PKR budget, cooking days per week, and detected 7-day nutrient gaps, complete with leftover batching, budget self-verification, 1-click **Smart Swap** (syncing the grocery list), and a persistent categorized **PKR Grocery List**.
- **Goals & Taste Memory (`ProfileSettings`):** Customize daily calorie, macro, and micronutrient targets along with long-term dietary constraints (e.g. `No beef`, `Home-cooked preferred`) that inform meal analysis and planning.
- **1-Click Demo & Offline Sync:** Click **Try Demo Account** on the login screen (or **Load Demo Week** in the header) to explore 7 days of realistic Pakistani meals. Offline meal logs, edits, and deletions queue locally and sync automatically to Supabase when reconnected.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 6, Tailwind CSS v4, Lucide Icons
- **Backend:** Python 3.13, FastAPI, Pydantic, `google-genai` (`gemini-3.5-flash-lite` by default)
- **Database & Storage:** Supabase (Postgres + `meal-images` public Storage bucket)
- **Containerization / Deployment:** Dockerfiles for Google Cloud Run (`backend/Dockerfile`, `frontend/Dockerfile`) + Firebase Hosting / Vercel

## Project Structure

```text
├── backend/
│   ├── app/
│   │   ├── agents/        # Gemini agents (meal_analyzer, gap_analyst, meal_planner)
│   │   ├── routers/       # FastAPI routers (meals, analytics, planner, profile, demo)
│   │   ├── config.py      # Environment settings
│   │   ├── db.py          # Supabase client
│   │   ├── main.py        # FastAPI app & /health endpoint
│   │   └── schemas.py     # Pydantic request/response models
│   ├── tests/
│   │   └── test_smoke.py  # Pytest smoke & unit tests
│   ├── Dockerfile
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── components/    # NutrientDashboard, WeeklyMealLog, MealLogger, WeeklyPlanner, ProfileSettings
│   │   ├── lib/           # API client & TypeScript types
│   │   └── App.tsx
│   ├── Dockerfile
│   └── package.json
└── supabase/
    └── schema.sql         # Postgres tables & meal-images storage bucket
```

## Setup

### 1. Supabase

1. Create a Supabase project.
2. Open the **SQL Editor** and run [`supabase/schema.sql`](supabase/schema.sql) to create the tables (`profiles`, `meals`, `meal_items`, `weekly_plans`, `planned_meals`) and the `meal-images` storage bucket.

### 2. Backend (`backend/`)

```bash
cd backend
cp .env.example .env
# Fill GEMINI_API_KEY, SUPABASE_URL, SUPABASE_KEY in .env
python -m venv .venv
# Windows:
.venv\Scripts\activate
# macOS/Linux:
# source .venv/bin/activate
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000
```

Environment variables (`backend/.env`):

| Variable | Description | Default / Example |
| --- | --- | --- |
| `GEMINI_API_KEY` | Google Gemini API key | Required |
| `GEMINI_MODEL` | Gemini model ID | `gemini-3.5-flash-lite` |
| `SUPABASE_URL` | Supabase project URL | Required |
| `SUPABASE_KEY` | Supabase service role or anon key | Required |
| `FRONTEND_ORIGINS` | Comma-separated CORS origins | `http://localhost:5173,http://127.0.0.1:5173` |
| `DEMO_USER_ID` | Default demo profile UUID | `00000000-0000-0000-0000-000000000001` |

### 3. Frontend (`frontend/`)

```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

Environment variables (`frontend/.env`):

| Variable | Description | Default |
| --- | --- | --- |
| `VITE_API_BASE_URL` | Backend API base URL | `http://localhost:8000` |
| `VITE_DEMO_USER_ID` | Demo user UUID | `00000000-0000-0000-0000-000000000001` |

## API Overview

- `GET /health` — Health check & active Gemini model
- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/demo`, `POST /api/auth/refresh`, `GET /api/auth/me` — Supabase auth & 1-click demo session
- `POST /api/demo/seed` — Seed 7 days of demo Pakistani meals
- `POST /api/meals/analyze`, `POST /api/meals/upload-image`, `POST /api/meals/commit`, `GET /api/meals/recent`, `GET /api/meals/week`, `DELETE /api/meals/{meal_id}`
- `GET /api/analytics/heatmap`, `POST /api/analytics/fix-day`, `POST /api/analytics/explain-gap`
- `GET /api/planner/latest`, `POST /api/planner/generate`, `POST /api/planner/swap`, `PATCH /api/planner/{plan_id}/grocery`
- `GET /api/profile`, `PUT /api/profile`

## Testing & Build

Run backend smoke tests:

```bash
cd backend
pytest
```

Build the frontend for production:

```bash
cd frontend
npm run build
```

Both `backend/Dockerfile` and `frontend/Dockerfile` expose port `8080` for containerized deployment (e.g. Google Cloud Run).
