from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from core.exceptions import register_exception_handlers
from core.security import refresh_access_token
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

# Sliding expiration: cada petición con token válido devuelve un token renovado
# (el contador de 30 min de inactividad se reinicia con cada actividad).
@app.middleware("http")
async def refresh_token_middleware(request: Request, call_next):
    response = await call_next(request)
    auth_header = request.headers.get("authorization", "")
    is_background = request.headers.get("x-background-request") == "true"
    if auth_header.startswith("Bearer ") and not is_background and response.status_code != 401:
        new_token = refresh_access_token(auth_header.split(" ")[1])
        if new_token:
            response.headers["X-New-Token"] = new_token
    return response


# CORS: Permite peticiones desde el frontend en desarrollo
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # En producción estricta, cámbialo por tu dominio
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-New-Token"],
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
