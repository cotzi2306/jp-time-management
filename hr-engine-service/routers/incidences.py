from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from dependencies import get_current_user, get_db, get_schema, is_supervisor, require_permission
from schemas.incidences import IncidenceRequest
from services.attendance_service import recalculate_date_range, recalculate_day

router = APIRouter(prefix="/api/v1/incidences", tags=["incidences"])


# --- INCIDENCES ---
# ---- CONSULTA TIPOS DE INCIDENCIAS ---
@router.get("/types")
async def get_incidence_types(user: dict = Depends(require_permission("incidences:view")), conn = Depends(get_db)):
    schema_name = get_schema(user)
    
    query = f"""
        SELECT id, name, code, affects_attendance, paid, requires_authorization 
        FROM {schema_name}.incidence_types 
        WHERE active = TRUE 
        ORDER BY id ASC
    """
    records = await conn.fetch(query)
    return [dict(r) for r in records]

#CONSULTA LAS INCIDENCIAS EXISTENTES
@router.get("")
async def get_incidences(
    search: Optional[str] = Query(None),
    incidence_type_id: Optional[int] = Query(None),
    target_date: Optional[date] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    limit: int = Query(20, ge=1, le=200),
    user: dict = Depends(get_current_user),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    conditions = []
    params = []

    if is_supervisor(user):
        conditions.append("e.nss IS NOT NULL AND TRIM(e.nss) != ''")

    if search and search.strip():
        params.append(f"%{search.strip()}%")
        idx = len(params)
        conditions.append(
            f"((e.first_name || ' ' || e.last_name) ILIKE ${idx} OR e.zk_pin ILIKE ${idx})"
        )

    if incidence_type_id:
        params.append(incidence_type_id)
        conditions.append(f"ei.incidence_type_id = ${len(params)}")

    if start_date and end_date:
        params.append(start_date)
        idx_start = len(params)
        params.append(end_date)
        idx_end = len(params)
        conditions.append(f"ei.start_date <= ${idx_end} AND ei.end_date >= ${idx_start}")
    elif target_date:
        params.append(target_date)
        conditions.append(f"${len(params)} BETWEEN ei.start_date AND ei.end_date")

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    params.append(limit)

    query = f"""
        SELECT
            ei.id, ei.employee_pin, ei.incidence_type_id, ei.start_date, ei.end_date, ei.status, ei.notes,
            e.first_name, e.last_name, e.position,
            it.name AS type_name, it.code AS type_code, it.paid
        FROM {schema_name}.employee_incidences ei
        JOIN {schema_name}.employees e ON ei.employee_pin = e.zk_pin
        JOIN {schema_name}.incidence_types it ON ei.incidence_type_id = it.id
        {where_clause}
        ORDER BY ei.created_at DESC
        LIMIT ${len(params)}
    """
    records = await conn.fetch(query, *params)
    return [dict(r) for r in records]

#CREA UNA INCIDENCIA
#TODO: ACTUALIZAR DAILY ATTENDANCE SUMMARY AL APLICAR UNA INCIDENCIA
@router.post("")
async def create_incidence(
    req: IncidenceRequest,
    user: dict = Depends(require_permission("incidences:manage")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    supervisor = is_supervisor(user)

    if req.end_date < req.start_date:
        raise HTTPException(status_code=400, detail="La fecha de fin no puede ser menor a la de inicio")

    async with conn.transaction():
        incidence_id = await conn.fetchval(
            f"""
            INSERT INTO {schema_name}.employee_incidences
            (employee_pin, incidence_type_id, start_date, end_date, notes, status)
            VALUES ($1, $2, $3, $4, $5, $6)
            RETURNING id
            """,
            req.employee_pin, req.incidence_type_id,
            req.start_date, req.end_date, req.notes, req.status,
        )

        if req.status == "Aprobada":
            await recalculate_date_range(conn, schema_name, req.start_date, req.end_date, req.employee_pin, supervisor)

    return {"status": "success", "incidence_id": incidence_id}

@router.put("/{incidence_id}")
async def update_incidence(
    incidence_id: int,
    req: IncidenceRequest,
    user: dict = Depends(require_permission("incidences:manage")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    supervisor = is_supervisor(user)

    if req.end_date < req.start_date:
        raise HTTPException(status_code=400, detail="La fecha de fin no puede ser menor a la de inicio.")

    async with conn.transaction():
        old_inc = await conn.fetchrow(
            f"SELECT employee_pin, start_date, end_date FROM {schema_name}.employee_incidences WHERE id = $1",
            incidence_id,
        )
        if not old_inc:
            raise HTTPException(status_code=404, detail="Incidencia no encontrada.")

        await conn.execute(
            f"""
            UPDATE {schema_name}.employee_incidences
            SET employee_pin = $1, incidence_type_id = $2, start_date = $3,
                end_date = $4, notes = $5, status = $6
            WHERE id = $7
            """,
            req.employee_pin, req.incidence_type_id, req.start_date,
            req.end_date, req.notes, req.status, incidence_id,
        )

        affected_pairs = set()
        d = old_inc["start_date"]
        while d <= old_inc["end_date"]:
            affected_pairs.add((old_inc["employee_pin"], d))
            d += timedelta(days=1)

        d = req.start_date
        while d <= req.end_date:
            affected_pairs.add((req.employee_pin, d))
            d += timedelta(days=1)

        for pin_to_calc, day_to_calc in affected_pairs:
            await recalculate_day(conn, schema_name, day_to_calc, pin_to_calc, supervisor)

    return {"status": "success", "message": "Incidencia actualizada correctamente."}

# ---ELIMINA INCIDENCIAS ---
@router.delete("/{incidence_id}")
async def delete_incidence(
    incidence_id: int,
    user: dict = Depends(require_permission("incidences:manage")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    supervisor = is_supervisor(user)

    async with conn.transaction():
        old_inc = await conn.fetchrow(
            f"SELECT employee_pin, start_date, end_date FROM {schema_name}.employee_incidences WHERE id = $1",
            incidence_id,
        )
        if not old_inc:
            raise HTTPException(status_code=404, detail="Incidencia no encontrada.")

        await conn.execute(
            f"DELETE FROM {schema_name}.employee_incidences WHERE id = $1",
            incidence_id,
        )

        await recalculate_date_range(conn, schema_name, old_inc["start_date"], old_inc["end_date"], old_inc["employee_pin"], supervisor)

    return {"status": "success", "message": "Incidencia eliminada correctamente."}
