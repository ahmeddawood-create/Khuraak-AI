from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from app.config import get_settings
from app.routers import analytics, auth, demo, meals, planner, profile

settings = get_settings()

app = FastAPI(
    title="Khuraak AI — Pakistani Meal & Nutrition Agent API",
    version="0.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(meals.router)
app.include_router(analytics.router)
app.include_router(planner.router)
app.include_router(demo.router)
app.include_router(profile.router)


@app.get("/health")
def health():
    return {"status": "ok", "model": settings.gemini_model}


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"detail": str(exc) or "Internal server error"},
    )
