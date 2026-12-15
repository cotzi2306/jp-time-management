import jwt
from fastapi import Depends, Header, HTTPException, Request

from core.permissions import get_role_config
from core.config import SCHEMA_PATTERN
from core.security import decode_access_token


def get_current_user(authorization: str = Header(None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Token de autenticación faltante o inválido.")

    token = authorization.split(" ")[1]
    try:
        return decode_access_token(token)
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Tu sesión ha expirado. Inicia sesión nuevamente.")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Token inválido.")


async def get_db(request: Request):
    async with request.app.state.pool.acquire() as conn:
        yield conn


def get_schema(user: dict = Depends(get_current_user)) -> str:
    schema_name = user.get("schema_name", "")
    if not SCHEMA_PATTERN.match(schema_name):
        raise HTTPException(status_code=400, detail="Esquema de tenant inválido.")
    return schema_name


def is_supervisor(user: dict) -> bool:
    return user.get("role") in ("tenant_manager", "supervisor")


def get_tables(user: dict) -> dict:
    cfg = get_role_config(user.get("role", ""))
    if cfg["use_intern_tables"]:
        return {"logs": "attendance_logs_intern", "summary": "daily_attendance_summary_intern", "is_intern": True}
    return {"logs": "attendance_logs", "summary": "daily_attendance_summary", "is_intern": False}

def nss_filter_sql(user: dict, alias: str = "e") -> str:
    cfg = get_role_config(user.get("role", ""))
    if cfg["require_nss_filter"]:
        prefix = f"{alias}." if alias else ""
        return f"AND {prefix}nss IS NOT NULL AND TRIM({prefix}nss) != ''"
    return ""

def require_permission(permission: str):
    def checker(user: dict = Depends(get_current_user)):
        perms = get_role_config(user.get("role", ""))["permissions"]
        if permission not in perms:
            raise HTTPException(status_code=403, detail="No tienes permisos para esta acción.")
        return user
    return checker
