from datetime import date, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from dependencies import get_current_user, get_db, get_schema, get_tables, is_supervisor, nss_filter_sql, require_permission
from schemas.employees import CreateEmployeeRequest, UpdateEmployeeRequest
from schemas.shifts import CopyScheduleRequest, EmployeeWeeklyScheduleRequest
from utils.formatters import format_schedule

router = APIRouter(prefix="/api/v1/employees", tags=["employees"])


# --- EMPLOYEES & HORARIO SEMANAL ---
#-- AGREGAR EMPLEADO ---
@router.post("")
async def create_employee(
    req: CreateEmployeeRequest,
    user: dict = Depends(require_permission("employees:manage")),
    conn=Depends(get_db)
):
    schema_name = get_schema(user)

    query = f"""
        INSERT INTO {schema_name}.employees (
            zk_pin, first_name, last_name, curp, rfc, nss, address, phone, email,
            birth_date, nationality, hire_date, termination_date,
            salary, salary_period, working_hours, workday_type, position,
            employee_type, has_benefits, is_active
        )
        VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10, $11, $12, $13, $14,
            $15, $16, $17, $18, $19, $20, $21
        )
        RETURNING zk_pin
    """

    pin = await conn.fetchval(
        query,
        req.zk_pin.strip(),                              # $1
        req.first_name.strip(),                          # $2
        req.last_name.strip(),                           # $3
        req.curp or None,                                # $4
        req.rfc or None,                                 # $5
        req.nss or None,                                 # $6
        req.address or None,                             # $7
        req.phone or None,                               # $8
        req.email or None,                               # $9
        req.birth_date,                                  # $10
        req.nationality or "Mexicana",                    # $11
        req.hire_date or date.today(),                    # $12
        req.termination_date,                             # $13
        req.salary,                                       # $14
        req.salary_period or None,                        # $15
        req.working_hours,                                # $16
        req.workday_type or None,                         # $17
        req.position or "General",                        # $18
        req.employee_type or "Regular",                   # $19
        req.has_benefits if req.has_benefits is not None else False, # $20
        req.is_active if req.is_active is not None else True         # $21
    )
    return {
        "status": "success", "zk_pin": pin
    }


#CONSULTA LA LISTA DE EMPLEADOS Y SU PUESTO
@router.get("")
async def get_employees(
    search: Optional[str] = Query(None),
    include_inactive: bool = Query(False),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: dict = Depends(require_permission("employees:view")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    conditions = []
    params = []

    if not include_inactive:
        conditions.append("is_active = TRUE")

    if is_supervisor(user):
        conditions.append("nss IS NOT NULL AND TRIM(nss) != ''")

    if search and search.strip():
        params.append(f"%{search.strip()}%")
        idx = len(params)
        conditions.append(
            f"((first_name || ' ' || last_name) ILIKE ${idx} OR zk_pin ILIKE ${idx} OR COALESCE(position, '') ILIKE ${idx})"
        )

    where_clause = f"WHERE {' AND '.join(conditions)}" if conditions else ""
    params.extend([limit, offset])

    query = f"""
        SELECT zk_pin, first_name, last_name, position, is_active, termination_date
        FROM {schema_name}.employees
        {where_clause}
        ORDER BY NULLIF(regexp_replace(zk_pin, '\\D', '', 'g'), '')::int NULLS LAST, zk_pin ASC
        LIMIT ${len(params) - 1} OFFSET ${len(params)}
    """
    records = await conn.fetch(query, *params)
    return [dict(r) for r in records]

#CONSULTA TODA LA INFORMACIÓN DE UN EMPLEADO (PERFIL COMPLETO, RESUMEN DEL PERIODO, HORARIO, INCIDENCIAS Y ULTIMA ACTIVIDAD)
#TODO: SEPARAR  PERFIL Y RESUMEN DEL PERIODO EN DOS ENDPOINTS
@router.get("/{pin}")
async def get_employee_detail(
    pin: str,
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    user: dict = Depends(require_permission("employees:view")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)
    nss_sql = nss_filter_sql(user, "")

    has_custom_range = bool(start_date and end_date)
    range_end = end_date or date.today()
    range_start = start_date or (range_end - timedelta(days=6))

    emp = await conn.fetchrow(
        f"SELECT * FROM {schema_name}.employees WHERE zk_pin = $1 {nss_sql}",
        pin,
    )
    if not emp:
        raise HTTPException(status_code=404, detail="Empleado no encontrado")

    emp_dict = dict(emp)

    q_sched = f"""
        SELECT es.day_of_week, es.is_day_off, es.shift_id,
            sh.name AS shift_name, sh.shift1_start, sh.shift1_end, sh.shift2_start, sh.shift2_end
        FROM {schema_name}.employee_schedules es
        LEFT JOIN {schema_name}.shifts sh ON sh.id = es.shift_id
        WHERE es.employee_pin = $1
        ORDER BY es.day_of_week ASC
    """
    sched_days = [dict(s) for s in await conn.fetch(q_sched, pin)]

    q_summary = f"""
        SELECT
            COALESCE(SUM(CASE WHEN status IN ('Asistencia', 'Retardo', 'Jornada completa', 'Asistencia en Descanso') THEN 1 ELSE 0 END), 0) AS asistencias,
            COALESCE(SUM(CASE WHEN status IN ('Falta', 'Falta injustificada') THEN 1 ELSE 0 END), 0) AS faltas,
            COALESCE(SUM(CASE WHEN status = 'Retardo' THEN 1 ELSE 0 END), 0) AS retardos,
            COALESCE(SUM(regular_hours), 0)::float AS horas_trabajadas,
            COALESCE(SUM(overtime_hours), 0)::float AS horas_extra
        FROM {schema_name}.{tables['summary']}
        WHERE employee_pin = $1 AND date BETWEEN $2 AND $3
    """
    summary_row = dict(await conn.fetchrow(q_summary, pin, range_start, range_end))
    if tables["is_intern"]:
        summary_row["horas_extra"] = 0.0

    q_history = f"""
        SELECT
            d.date, d.in_time, d.out_time,
            COALESCE(d.break_minutes, 0) AS break_minutes,
            COALESCE(d.regular_hours, 0)::float AS regular_hours,
            d.status, es.is_day_off, sh.name AS shift_name,
            sh.shift1_start, sh.shift1_end, sh.shift2_start, sh.shift2_end
        FROM {schema_name}.{tables['summary']} d
        LEFT JOIN {schema_name}.employee_schedules es
            ON es.employee_pin = d.employee_pin
            AND es.day_of_week = EXTRACT(ISODOW FROM d.date)::smallint
        LEFT JOIN {schema_name}.shifts sh ON sh.id = es.shift_id
        WHERE d.employee_pin = $1 AND d.date BETWEEN $2 AND $3
        ORDER BY d.date DESC
    """
    history_rows = await conn.fetch(q_history, pin, range_start, range_end)

    history = []
    for h in history_rows:
        sched_str = format_schedule(h)

        history.append({
            "date": h["date"].isoformat(),
            "schedule": sched_str,
            "in_time": h["in_time"].strftime("%H:%M") if h["in_time"] else None,
            "out_time": h["out_time"].strftime("%H:%M") if h["out_time"] else None,
            "break_minutes": h["break_minutes"],
            "regular_hours": h["regular_hours"],
            "status": h["status"],
        })

    if has_custom_range:
        q_inc = f"""
            SELECT ei.id, it.name AS type_name, ei.start_date, ei.end_date,
                ((ei.end_date - ei.start_date) + 1) AS duration_days, ei.status, ei.notes
            FROM {schema_name}.employee_incidences ei
            JOIN {schema_name}.incidence_types it ON ei.incidence_type_id = it.id
            WHERE ei.employee_pin = $1 AND ei.start_date <= $3 AND ei.end_date >= $2
            ORDER BY ei.start_date DESC
        """
        incidences = [dict(i) for i in await conn.fetch(q_inc, pin, range_start, range_end)]
        q_logs = f"""
            SELECT id, check_time, status, verify_method
            FROM {schema_name}.{tables['logs']}
            WHERE employee_pin = $1 AND check_time::date BETWEEN $2 AND $3
            ORDER BY check_time DESC
        """
        logs = [dict(l) for l in await conn.fetch(q_logs, pin, range_start, range_end)]
    else:
        q_inc = f"""
            SELECT ei.id, it.name AS type_name, ei.start_date, ei.end_date,
                ((ei.end_date - ei.start_date) + 1) AS duration_days, ei.status, ei.notes
            FROM {schema_name}.employee_incidences ei
            JOIN {schema_name}.incidence_types it ON ei.incidence_type_id = it.id
            WHERE ei.employee_pin = $1
            ORDER BY ei.start_date DESC
            LIMIT 15
        """
        incidences = [dict(i) for i in await conn.fetch(q_inc, pin)]
        q_logs = f"""
            SELECT id, check_time, status, verify_method
            FROM {schema_name}.{tables['logs']}
            WHERE employee_pin = $1
            ORDER BY check_time DESC
            LIMIT 15
        """
        logs = [dict(l) for l in await conn.fetch(q_logs, pin)]

    return {
        "profile": emp_dict,
        "schedule": sched_days,
        "summary": summary_row,
        "attendance_history": history,
        "incidences": incidences,
        "activity": logs,
    }

#ACTUALIZA LOS DATOS DEL EMPLEADO
@router.put("/{pin}")
async def update_employee(
    pin: str,
    req: UpdateEmployeeRequest,
    user: dict = Depends(require_permission("employees:manage")),
    conn = Depends(get_db)
):
    schema_name = get_schema(user)

    # Extrae únicamente los campos enviados en el body del request
    updates = req.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No se enviaron campos para actualizar.")

    set_clauses = []
    values = []
    for idx, (field, value) in enumerate(updates.items(), start=1):
        set_clauses.append(f"{field} = ${idx}")
        values.append(value)

    values.append(pin)
    pin_placeholder = f"${len(values)}"

    query = f"""
        UPDATE {schema_name}.employees
        SET {', '.join(set_clauses)}
        WHERE zk_pin = {pin_placeholder}
        RETURNING zk_pin
    """

    updated = await conn.fetchval(query, *values)
    if not updated:
        raise HTTPException(status_code=404, detail="Empleado no encontrado.")

    return {"status": "success", "message": "Datos actualizados correctamente"}

# HORARIO SEMANAL POR EMPLEADO ---
@router.put("/{pin}/schedule")
async def update_employee_schedule(
    pin: str,
    req: EmployeeWeeklyScheduleRequest,
    user: dict = Depends(require_permission("employees:manage")),
    conn = Depends(get_db)
):
    schema_name = get_schema(user)
    query = f"""
        INSERT INTO {schema_name}.employee_schedules (employee_pin, day_of_week, is_day_off, shift_id)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (employee_pin, day_of_week) DO UPDATE SET
            is_day_off = EXCLUDED.is_day_off,
            shift_id = EXCLUDED.shift_id
    """
    
    async with conn.transaction():
        for d in req.days:
            shift_val = None if d.is_day_off else d.shift_id
            await conn.execute(query, pin, d.day_of_week, d.is_day_off, shift_val)

    return {"status": "success", "message": "Horario semanal guardado correctamente"}

#COPIAR HORARIO DE OTRO EMPLEADO
@router.post("/{pin}/schedule/copy")
async def copy_employee_schedule(
    pin: str,
    req: CopyScheduleRequest,
    user: dict = Depends(require_permission("employees:manage")),
    conn = Depends(get_db)
):
    schema_name = get_schema(user)
    if pin == req.source_employee_pin:
        raise HTTPException(status_code=400, detail="No puedes copiar el horario del mismo empleado.")

    query = f"""
        INSERT INTO {schema_name}.employee_schedules (employee_pin, day_of_week, is_day_off, shift_id)
        SELECT $1, day_of_week, is_day_off, shift_id
        FROM {schema_name}.employee_schedules
        WHERE employee_pin = $2
        ON CONFLICT (employee_pin, day_of_week) DO UPDATE SET
            is_day_off = EXCLUDED.is_day_off,
            shift_id = EXCLUDED.shift_id
    """
    await conn.execute(query, pin, req.source_employee_pin)

    return {"status": "success", "message": "Horario copiado correctamente"}

# --- DAR DE BAJA A UN EMPLEADO ---
@router.delete("/{pin}")
async def deactivate_employee(
    pin: str,
    user: dict = Depends(require_permission("employees:manage")),
    termination_date: Optional[date] = Query(None),
    conn = Depends(get_db),
):
    schema_name = get_schema(user) 
    term_date = termination_date or date.today()
    updated = await conn.fetchval(
        f"""
        UPDATE {schema_name}.employees
        SET is_active = FALSE, termination_date = $1
        WHERE zk_pin = $2
        RETURNING zk_pin
        """,
        term_date,
        pin,
    )
    if not updated:
        raise HTTPException(status_code=404, detail="Empleado no encontrado.")
    return {"status": "success", "message": "Empleado dado de baja correctamente."}
