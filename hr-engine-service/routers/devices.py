from fastapi import APIRouter, Depends

from dependencies import get_current_user, get_db, get_schema

router = APIRouter(prefix="/api/v1/devices", tags=["devices"])


# --- DEVICES ---
@router.get("/status")
async def get_device_status(user: dict = Depends(get_current_user),conn = Depends(get_db)):
    schema_name = get_schema(user)

    query = """
        SELECT
            d.name,
            d.serial_number,
            d.last_seen_at,
            (d.last_seen_at IS NOT NULL AND d.last_seen_at >= NOW() - INTERVAL '2 minutes') AS is_online
        FROM public.devices d
        JOIN public.tenants t ON d.tenant_id = t.id
        WHERE t.schema_name = $1
        ORDER BY d.last_seen_at DESC NULLS LAST
        LIMIT 1
    """
    device = await conn.fetchrow(query, schema_name)

    if not device:
        return {
            "name": "Sin dispositivo",
            "is_online": False,
            "last_seen_at": None
        }

    return dict(device)
