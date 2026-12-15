from fastapi import APIRouter, Depends, HTTPException

from core.security import create_access_token, pwd_context
from core.permissions import get_role_config
from dependencies import get_db, get_current_user
from schemas.auth import LoginRequest

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


# Endpoint de Login
@router.post("/login")
async def login(login_data: LoginRequest, conn = Depends(get_db)):
    query = """
        SELECT u.password_hash, u.role, t.schema_name
        FROM public.users u
        JOIN public.tenants t ON u.tenant_id = t.id
        WHERE u.email = $1
    """
    user = await conn.fetchrow(query, login_data.email)

    if not user or not pwd_context.verify(login_data.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Credenciales inválidas")

    role_cfg = get_role_config(user["role"])

    token = create_access_token(
        {
            "email": login_data.email,
            "schema_name": user["schema_name"],
            "role": user["role"],
        }
    )

    return {
        "access_token": token,
        "user": {
            "email": login_data.email,
            "role": user["role"],
            "permissions": role_cfg["permissions"],
        },
    }

@router.get("/me")
async def get_me(user: dict = Depends(get_current_user)):
    role_cfg = get_role_config(user.get("role", ""))
    return {
        "email": user.get("email"),
        "role": user.get("role"),
        "permissions": role_cfg["permissions"],
    }