from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import get_settings
from app.routers import documents, food, health, notifications, reconciliation, reminders, resume

settings = get_settings()

@asynccontextmanager
async def lifespan(_app: FastAPI):
    print("backend is ready", flush=True)
    yield


app = FastAPI(
    title="Elivo API",
    version="1.0.0",
    description="Backend API for Elivo personal & family life management.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(food.router)
app.include_router(documents.router)
app.include_router(reconciliation.router)
app.include_router(reminders.router)
app.include_router(notifications.router)
app.include_router(resume.router)


@app.get("/health")
def liveness() -> dict[str, str]:
    return {"status": "ok"}
