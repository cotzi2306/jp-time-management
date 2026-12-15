from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from core.exceptions import register_exception_handlers
from database import get_db_pool
from routers import (
    attendance,
    auth,
    dashboard,
    devices,
    employees,
    incidences,
    reports,
    settings,
    shifts,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup: inicializar el pool de conexiones
    app.state.pool = await get_db_pool()
    yield
    # Shutdown: cerrar el pool de conexiones
    await app.state.pool.close()


app = FastAPI(title="HR Rules Engine SaaS", version="1.0", lifespan=lifespan)

# CORS: Permite peticiones desde el frontend en desarrollo
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # En producción estricta, cámbialo por tu dominio
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

register_exception_handlers(app)

app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(employees.router)
app.include_router(shifts.router)
app.include_router(attendance.router)
app.include_router(attendance.internal_router)
app.include_router(incidences.router)
app.include_router(reports.router)
app.include_router(devices.router)
app.include_router(settings.router)
