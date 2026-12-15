from fastapi import APIRouter, Depends

from dependencies import get_current_user, get_db, get_schema, require_permission
from schemas.shifts import ShiftRequest, BulkScheduleUpdateRequest

router = APIRouter(prefix="/api/v1/shifts", tags=["shifts"])


# --- CATÁLOGO DE TURNOS DIARIOS (SHIFTS) ---
@router.get("")
async def get_shifts(user: dict = Depends(require_permission("shifts:view")), conn = Depends(get_db)):
    schema_name = get_schema(user)
    query = f"""
        SELECT id, name, shift1_start, shift1_end, shift2_start, shift2_end
        FROM {schema_name}.shifts
        WHERE active = TRUE
        ORDER BY id ASC
    """
    rows = await conn.fetch(query)
    return [dict(r) for r in rows]

# ---- AGREGAR UN TURNO ----
@router.post("")
async def create_shift(req: ShiftRequest, user: dict = Depends(require_permission("shifts:manage")), conn = Depends(get_db)):
    schema_name = get_schema(user)
    query = f"""
        INSERT INTO {schema_name}.shifts (name, shift1_start, shift1_end, shift2_start, shift2_end)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id
    """
    
    shift_id = await conn.fetchval(
        query, req.name, req.shift1_start, req.shift1_end, req.shift2_start, req.shift2_end
    )
    return {"status": "success", "id": shift_id}

#---- ACTUALIZAR TURNO ----
@router.put("/{shift_id}")
async def update_shift(shift_id: int, req: ShiftRequest, user: dict = Depends(require_permission("shifts:manage")), conn = Depends(get_db)):
    schema_name = get_schema(user)
    query = f"""
        UPDATE {schema_name}.shifts
        SET name = $1, shift1_start = $2, shift1_end = $3, shift2_start = $4, shift2_end = $5
        WHERE id = $6
    """
    
    await conn.execute(
        query, req.name, req.shift1_start, req.shift1_end, req.shift2_start, req.shift2_end, shift_id
    )
    return {"status": "success", "message": "Turno actualizado correctamente"}

# --- ELIMINAR TURNO ---
@router.delete("/{shift_id}")
async def delete_shift(shift_id: int, user: dict = Depends(require_permission("shifts:manage")), conn = Depends(get_db)):
    schema_name = get_schema(user)
    query = f"UPDATE {schema_name}.shifts SET active = FALSE WHERE id = $1"
    await conn.execute(query, shift_id)
    return {"status": "success", "message": "Turno eliminado"}

@router.get("/schedules")
async def get_all_employee_schedules(
    schema_name: str = Depends(get_schema),
    conn = Depends(get_db),
):
    query = f"""
        SELECT
            e.zk_pin,
            e.first_name,
            e.last_name,
            COALESCE(e.position, 'General') AS position,
            es.day_of_week,
            es.is_day_off,
            es.shift_id
        FROM {schema_name}.employees e
        LEFT JOIN {schema_name}.employee_schedules es
            ON e.zk_pin = es.employee_pin
        WHERE e.is_active = TRUE
        ORDER BY
            NULLIF(regexp_replace(e.zk_pin, '\\D', '', 'g'), '')::int NULLS LAST,
            e.zk_pin ASC,
            es.day_of_week ASC
    """
    rows = await conn.fetch(query)

    employees_map = {}
    for r in rows:
        pin = r["zk_pin"]
        if pin not in employees_map:
            employees_map[pin] = {
                "zk_pin": pin,
                "full_name": f"{r['first_name']} {r['last_name']}",
                "position": r["position"],
                "days": {
                    str(d): {"is_day_off": False, "shift_id": None}
                    for d in range(1, 8)
                },
            }
        if r["day_of_week"] is not None:
            employees_map[pin]["days"][str(r["day_of_week"])] = {
                "is_day_off": bool(r["is_day_off"]),
                "shift_id": r["shift_id"],
            }

    return list(employees_map.values())


@router.put("/schedules/bulk")
async def bulk_update_employee_schedules(
    req: BulkScheduleUpdateRequest,
    schema_name: str = Depends(get_schema),
    conn = Depends(get_db),
):
    if not req.updates:
        return {"status": "success", "updated_count": 0}

    query = f"""
        INSERT INTO {schema_name}.employee_schedules (employee_pin, day_of_week, is_day_off, shift_id)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (employee_pin, day_of_week) DO UPDATE SET
            is_day_off = EXCLUDED.is_day_off,
            shift_id = EXCLUDED.shift_id
    """
    records = [
        (
            item.employee_pin,
            item.day_of_week,
            item.is_day_off,
            None if item.is_day_off else item.shift_id,
        )
        for item in req.updates
    ]

    async with conn.transaction():
        await conn.executemany(query, records)

    return {"status": "success", "updated_count": len(records)}