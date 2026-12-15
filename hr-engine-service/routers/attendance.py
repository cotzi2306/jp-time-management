from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Header, Query

from core.config import INTERNAL_API_SECRET, SCHEMA_PATTERN
from dependencies import get_current_user, get_db, get_schema, get_tables, require_permission
from engine import process_attendance
from schemas.attendance import AttendanceLogCreate, AttendanceLogUpdate, CalculateSummaryRequest, InternalRecalculateRequest
from services.attendance_service import recalculate_daily_summary, recalculate_daily_summary_intern

router = APIRouter(prefix="/api/v1/attendance", tags=["attendance"])
internal_router = APIRouter(prefix="/api/v1/internal", tags=["internal"])


# 6. Endpoint de Asistencias (Protegido con JWT)
# SOLO CONSULTA ID EMPLEADO, HORA Y STATUS DE ATTENDANCE LOGS EN CIERTO PERIODO 
@router.get("/summary")
async def get_attendance_summary(
    start_date: date = Query(..., description="YYYY-MM-DD"),
    end_date: date = Query(..., description="YYYY-MM-DD"),
    user: dict = Depends(get_current_user),
    conn = Depends(get_db),
):
    # El token ya fue validado por get_current_user; extraemos a qué cliente pertenece
    schema_name = user["schema_name"]

    # Consulta dinámica usando el esquema extraído de forma segura del JWT
    query = f"""
        SELECT employee_pin, check_time, status 
        FROM {schema_name}.attendance_logs
        WHERE check_time >= $1::timestamp 
          AND check_time < ($2::timestamp + interval '1 day')
    """
    
    try:
        records = await conn.fetch(query, start_date, end_date)
        
        if not records:
            return []
            
        # Transformar registros a diccionarios estándar para Pandas
        dict_records = [dict(record) for record in records]
        
        # Ejecutar el motor de negocio
        summary = process_attendance(dict_records)
        return summary

    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error procesando datos: {str(e)}")

#CREA EL RESUMEN DIARIO
@router.post("/calculate")
async def calculate_daily_summary(
    req: CalculateSummaryRequest,
    user: dict = Depends(get_current_user),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)

    if tables["is_intern"]:
        await recalculate_daily_summary_intern(conn, schema_name, req.target_date, req.employee_pin, sync_logs=True)
    else:
        await recalculate_daily_summary(conn, schema_name, req.target_date, req.employee_pin)
        await recalculate_daily_summary_intern(conn, schema_name, req.target_date, req.employee_pin, sync_logs=True)

    return {"status": "success", "message": f"Resumen de {req.target_date} calculado."}

# --- CREAR LOG MANUAL
@router.post("/logs")
async def create_attendance_log(
    req: AttendanceLogCreate,
    user: dict = Depends(require_permission("attendance:manage")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)
    actor = user.get("email") or user.get("sub") or "Admin"
    clean_dt = req.check_time.replace(tzinfo=None)

    async with conn.transaction():
        log_id = await conn.fetchval(
            f"""
            INSERT INTO {schema_name}.{tables['logs']} (employee_pin, check_time, status, verify_method)
            VALUES ($1, $2, $3, 'Manual')
            RETURNING id
            """,
            req.employee_pin, clean_dt, req.status,
        )
        
        #Agregar audit logs intern
        if not tables["is_intern"]:
            await conn.execute(
                f"""
                INSERT INTO {schema_name}.attendance_audit_logs
                (log_id, employee_pin, action, new_check_time, new_status, reason, performed_by)
                VALUES ($1, $2, 'CREATE', $3, $4, $5, $6)
                """,
                log_id, req.employee_pin, clean_dt, req.status, req.reason, actor,
            )

        if tables["is_intern"]:
            await recalculate_daily_summary_intern(conn, schema_name, clean_dt.date(), req.employee_pin, sync_logs=False)
        else:
            await recalculate_daily_summary(conn, schema_name, clean_dt.date(), req.employee_pin)
            await recalculate_daily_summary_intern(conn, schema_name, clean_dt.date(), req.employee_pin, sync_logs=True)

    return {"status": "success", "id": log_id}

#---- ACTUALIZA LOGS  ----
#TODO: CREATED AT ESTÁ EN ZONA HORARIA INCORRECTA
@router.put("/logs/{log_id}")
async def update_attendance_log(
    log_id: int,
    req: AttendanceLogUpdate,
    user: dict = Depends(require_permission("attendance:manage")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)
    actor = user.get("email") or user.get("sub") or "Admin"
    clean_dt = req.check_time.replace(tzinfo=None)

    async with conn.transaction():
        old = await conn.fetchrow(
            f"SELECT employee_pin, check_time, status FROM {schema_name}.{tables['logs']} WHERE id = $1",
            log_id,
        )
        if not old:
            raise HTTPException(status_code=404, detail="Registro de asistencia no encontrado.")

        await conn.execute(
            f"""
            UPDATE {schema_name}.{tables['logs']}
            SET check_time = $1, status = $2, verify_method = 'Manual'
            WHERE id = $3
            """,
            clean_dt, req.status, log_id,
        )

        if not tables["is_intern"]:
            await conn.execute(
                f"""
                INSERT INTO {schema_name}.attendance_audit_logs
                (log_id, employee_pin, action, old_check_time, new_check_time, old_status, new_status, reason, performed_by)
                VALUES ($1, $2, 'UPDATE', $3, $4, $5, $6, $7, $8)
                """,
                log_id, old["employee_pin"], old["check_time"], clean_dt,
                old["status"], req.status, req.reason, actor,
            )

        dates_to_recalc = {old["check_time"].date(), clean_dt.date()}
        
        for d in dates_to_recalc:
            if tables["is_intern"]:
                await recalculate_daily_summary_intern(conn, schema_name, d, old["employee_pin"], sync_logs=False)
            else:
                await recalculate_daily_summary(conn, schema_name, d, old["employee_pin"])
                await recalculate_daily_summary_intern(conn, schema_name, d, old["employee_pin"], sync_logs=True)

    return {"status": "success", "message": "Registro actualizado y resumen recalculado."}

# ---- ELIMINA LOGS -----
@router.delete("/logs/{log_id}")
async def delete_attendance_log(
    log_id: int,
    reason: Optional[str] = Query("Eliminación manual"),
    user: dict = Depends(require_permission("attendance:manage")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)
    actor = user.get("email") or user.get("sub") or "Admin"

    async with conn.transaction():
        old = await conn.fetchrow(
            f"SELECT employee_pin, check_time, status FROM {schema_name}.{tables['logs']} WHERE id = $1",
            log_id,
        )
        if not old:
            raise HTTPException(status_code=404, detail="Registro de asistencia no encontrado.")

        await conn.execute(f"DELETE FROM {schema_name}.{tables['logs']} WHERE id = $1", log_id)

        if not tables["is_intern"]:
            await conn.execute(
                f"""
                INSERT INTO {schema_name}.attendance_audit_logs
                (log_id, employee_pin, action, old_check_time, old_status, reason, performed_by)
                VALUES ($1, $2, 'DELETE', $3, $4, $5, $6)
                """,
                log_id, old["employee_pin"], old["check_time"], old["status"], reason, actor,
            )

        if tables["is_intern"]:
            await recalculate_daily_summary_intern(conn, schema_name, old["check_time"].date(), old["employee_pin"], sync_logs=False)
        else:
            await recalculate_daily_summary(conn, schema_name, old["check_time"].date(), old["employee_pin"])
            await recalculate_daily_summary_intern(conn, schema_name, old["check_time"].date(), old["employee_pin"], sync_logs=True)

    return {"status": "success", "message": "Registro eliminado y resumen recalculado."}

@internal_router.post("/recalculate")
async def internal_recalculate_summary(
    req: InternalRecalculateRequest,
    x_internal_secret: str = Header(None),
    conn = Depends(get_db),
):
    if x_internal_secret != INTERNAL_API_SECRET:
        raise HTTPException(status_code=403, detail="Acceso interno no autorizado.")
    if not SCHEMA_PATTERN.match(req.schema_name):
        raise HTTPException(status_code=400, detail="Esquema inválido.")

    await recalculate_daily_summary(conn, req.schema_name, req.target_date, req.employee_pin)
    await recalculate_daily_summary_intern(conn, req.schema_name, req.target_date, req.employee_pin, sync_logs=True)
    return {"status": "success"}
