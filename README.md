# Khuraak AI — Pakistani Meal Nutrition & Planning Agent

Built for **DevFest Pakistan 2026 Buildathon (Agents of Change)**.

## Stack
- **Frontend:** React (Vite + TypeScript + Tailwind CSS)
- **Backend:** Python FastAPI + `google-genai` (Gemini 2.5 Flash)
- **Database & Storage:** Supabase (Postgres + `meal-images` Storage bucket)
- **Deployment:** Google Cloud Run (backend) + Firebase Hosting / Vercel (frontend)

## Setup

### 1. Supabase
1. Create a Supabase project.
2. Open the **SQL Editor** and run `supabase/schema.sql`.

### 2. Backend (`backend/`)
```bash
cd backend
cp .env.example .env
# Fill GEMINI_API_KEY, SUPABASE_URL, SUPABASE_KEY in .env
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 3. Frontend (`frontend/`)
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

### 4. Quick Demo
Click **Load Demo Week** in the top-right header to seed 7 days of realistic Pakistani meals into Supabase, then explore:
- **7-Day Heatmap & Fix Day:** Click any low/red cell to ask the agent for local fixes, or click **Fix My Remaining Macros**.
- **Log Meal (Photo / Voice):** Upload a photo, type Roman Urdu, or record an Urdu voice note, then answer the Oil & Portion Clarifier chips and adjust portion sliders.
- **Weekly Planner:** Generate a 7-day *Ghar Ka Khana* plan with leftover batching, 1-click **Smart Swap**, and a categorized **PKR Grocery List**.
