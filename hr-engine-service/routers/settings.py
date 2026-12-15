from fastapi import APIRouter, Depends, HTTPException

from dependencies import get_current_user, get_db, get_schema, require_permission
from schemas.settings import TenantSettingsUpdate
from services.settings_service import get_tenant_settings

router = APIRouter(prefix="/api/v1/settings", tags=["settings"])


@router.get("")
async def read_settings(schema_name: str = Depends(get_schema), conn = Depends(get_db)):
    return await get_tenant_settings(conn, schema_name)

@router.put("")
async def update_settings(
    req: TenantSettingsUpdate,
    user: dict = Depends(require_permission("settings:manage")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    if user.get("role") != "tenant_admin":
        raise HTTPException(status_code=403, detail="Solo administradores pueden cambiar la configuración.")

    await conn.execute(
        f"""
        INSERT INTO {schema_name}.tenant_settings
        (id, late_tolerance_minutes, overtime_threshold_hours, paid_incidence_hours, deduct_break_minutes, max_break_minutes, updated_at)
        VALUES (1, $1, $2, $3, $4, $5, NOW())
        ON CONFLICT (id) DO UPDATE SET
            late_tolerance_minutes = EXCLUDED.late_tolerance_minutes,
            overtime_threshold_hours = EXCLUDED.overtime_threshold_hours,
            paid_incidence_hours = EXCLUDED.paid_incidence_hours,
            deduct_break_minutes = EXCLUDED.deduct_break_minutes,
            max_break_minutes = EXCLUDED.max_break_minutes,
            updated_at = NOW()
        """,
        req.late_tolerance_minutes, req.overtime_threshold_hours,
        req.paid_incidence_hours, req.deduct_break_minutes, req.max_break_minutes,
    )
    return {"status": "success", "message": "Configuración actualizada."}
