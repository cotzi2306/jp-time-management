from datetime import date, datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, Query

from dependencies import get_current_user, get_db, get_schema, get_tables, nss_filter_sql, require_permission
from services.settings_service import get_tenant_settings
from utils.formatters import format_schedule

router = APIRouter(prefix="/api/v1/dashboard", tags=["dashboard"])


# --- DASHBOARD ---
#CONSULTA LOS DATOS QUE APARECEN EN LAS TARJETAS SUPERIORES DE INICIO
#EMPLEADOS ESPERADOS HOY, ASISTENCIAS, RETARDOS, FALTAS
@router.get("/metrics")
async def get_dashboard_metrics(user: dict = Depends(require_permission("dashboard:view")), conn = Depends(get_db)):
    schema_name = get_schema(user)
    tables = get_tables(user)
    nss_sql = nss_filter_sql(user, "e")

    settings = await get_tenant_settings(conn, schema_name)
    late_tol = str(settings["late_tolerance_minutes"])
    today_str = date.today()

    q_emp_today = f"""
        SELECT COUNT(DISTINCT e.zk_pin) AS empleados_esperados
        FROM {schema_name}.employees e
        INNER JOIN {schema_name}.employee_schedules es ON e.zk_pin = es.employee_pin
        INNER JOIN {schema_name}.shifts sh ON es.shift_id = sh.id
        WHERE es.day_of_week = EXTRACT(ISODOW FROM CURRENT_DATE)::smallint
          AND e.is_active = TRUE
          AND es.is_day_off = FALSE
          AND sh.active = TRUE
          AND (sh.shift1_start IS NOT NULL OR sh.shift2_start IS NOT NULL)
          {nss_sql};
    """

    q_ast = f"""
        SELECT COUNT(DISTINCT al.employee_pin) AS asistencias
        FROM {schema_name}.{tables['logs']} al
        INNER JOIN {schema_name}.employees e ON e.zk_pin = al.employee_pin
        WHERE al.check_time >= $1::date
          AND al.check_time < ($1::date + INTERVAL '1 day')
          AND al.status = 'Entrada'
          AND e.is_active = TRUE
          {nss_sql};
    """

    q_late = f"""
        WITH first_entries AS (
            SELECT al.employee_pin, MIN(al.check_time) AS first_in
            FROM {schema_name}.{tables['logs']} al
            INNER JOIN {schema_name}.employees e ON e.zk_pin = al.employee_pin
            WHERE al.check_time::date = CURRENT_DATE
              AND al.status = 'Entrada'
              AND e.is_active = TRUE
              {nss_sql}
            GROUP BY al.employee_pin
        )
        SELECT COUNT(fe.employee_pin) AS tarde
        FROM first_entries fe
        INNER JOIN {schema_name}.employee_schedules es
            ON es.employee_pin = fe.employee_pin
            AND es.day_of_week = EXTRACT(ISODOW FROM fe.first_in)::smallint
        INNER JOIN {schema_name}.shifts sh ON sh.id = es.shift_id
        WHERE es.is_day_off = FALSE
          AND fe.first_in::time > (sh.shift1_start + INTERVAL '{late_tol} minutes');
    """

    total_emp_today = await conn.fetchval(q_emp_today)
    asistencias = await conn.fetchval(q_ast, today_str)
    retardos = await conn.fetchval(q_late)
    ausentes = total_emp_today - asistencias

    return {
        "total_employees_today": total_emp_today,
        "attendances_today": asistencias,
        "late_arrivals": retardos,
        "absent": max(0, ausentes),
    }

#ENDPOINT PARA LA TABLA "ASISTENCIAS DEL DÍA"
#consulta zk_pin, nombre completo, puesto, horario del día, hora de entrada, hora de salida, minutos de descanso, status
@router.get("/daily-attendance")
async def get_daily_attendance(
    target_date: Optional[date] = Query(None),
    user: dict = Depends(require_permission("dashboard:view")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)
    nss_sql = nss_filter_sql(user, "e")

    query_date = target_date or date.today()
    day_of_week = query_date.isoweekday()
    now = datetime.now()

    query = f"""
        SELECT
            e.zk_pin, e.first_name, e.last_name, e.position,
            es.is_day_off, sh.shift1_start, sh.shift1_end, sh.shift2_start, sh.shift2_end,
            das.status AS summary_status, das.in_time, das.out_time, das.incidence_id,
            COALESCE(das.break_minutes, 0) AS break_minutes,
            COALESCE(das.regular_hours, 0)::float AS regular_hours,
            COALESCE(das.overtime_hours, 0)::float AS overtime_hours,
            last_ev.status AS last_event
        FROM {schema_name}.employees e
        LEFT JOIN {schema_name}.employee_schedules es
            ON e.zk_pin = es.employee_pin AND es.day_of_week = $2
        LEFT JOIN {schema_name}.shifts sh ON es.shift_id = sh.id
        LEFT JOIN {schema_name}.{tables['summary']} das
            ON e.zk_pin = das.employee_pin AND das.date = $1
        LEFT JOIN LATERAL (
            SELECT al.status
            FROM {schema_name}.{tables['logs']} al
            WHERE al.employee_pin = e.zk_pin AND al.check_time::date = $1
            ORDER BY al.check_time DESC
            LIMIT 1
        ) last_ev ON TRUE
        WHERE e.is_active = TRUE {nss_sql}
        AND (e.termination_date IS NULL OR e.termination_date >= $1)
        ORDER BY e.first_name ASC
    """
    rows = await conn.fetch(query, query_date, day_of_week)

    result = []
    for r in rows:
        schedule_str = format_schedule(r)

        overtime_val = 0.0 if tables["is_intern"] else r["overtime_hours"]

        # Calcular hora fin esperada del turno (soporta turnos nocturnos)
        sched_end_dt = None
        if r["shift1_start"] and r["shift1_end"]:
            end_time_sched = r["shift2_end"] or r["shift1_end"]
            sched_end_dt = datetime.combine(query_date, end_time_sched)
            if end_time_sched <= r["shift1_start"]:
                sched_end_dt += timedelta(days=1)

        # --- ESTADOS EXCLUSIVOS DEL DASHBOARD ---
        if r["incidence_id"] is not None or r["summary_status"] == "Día festivo":
            status = r["summary_status"]

        elif r["is_day_off"] and not r["in_time"] and not r["out_time"]:
            status = "Descanso"

        elif r["out_time"]:
            observations = []

            if r["in_time"] is None:
                observations.append("sin entrada")

            if sched_end_dt and r["shift1_start"]:
                sched_start_dt = datetime.combine(query_date, r["shift1_start"])
                out_dt = datetime.combine(query_date, r["out_time"])
                if r["out_time"] < r["shift1_start"] and sched_end_dt.date() > query_date:
                    out_dt += timedelta(days=1)

                in_dt = datetime.combine(query_date, r["in_time"]) if r["in_time"] else None

                # 1. Detectar si trabajó en un horario distinto al asignado
                is_different_schedule = False
                if in_dt:
                    is_different_schedule = (
                        in_dt >= sched_end_dt
                        or out_dt <= sched_start_dt
                        or abs((in_dt - sched_start_dt).total_seconds()) > 3600
                    )
                    if is_different_schedule:
                        observations.append("horario distinto")

                # 2. Detectar salida anticipada (solo si no fue horario distinto)
                if not is_different_schedule and out_dt < sched_end_dt:
                    observations.append("salida anticipada")

            # 3. Detectar horas extra
            if overtime_val > 0:
                observations.append("horas extra")

            if observations:
                status = f"Jornada terminada ({', '.join(observations)})"
            else:
                status = "Jornada terminada"

        elif r["in_time"]:
            if r["last_event"] == "Inicio Descanso":
                status = "En break"
            else:
                status = "Presente"

        else:
            # No tiene Entrada ni Salida
            day_ended = (query_date < date.today()) or (sched_end_dt is not None and now > sched_end_dt)
            status = "Falta injustificada" if day_ended else "Ausente"

        result.append({
            "zk_pin": r["zk_pin"],
            "full_name": f"{r['first_name']} {r['last_name']}",
            "position": r["position"] or "General",
            "schedule": schedule_str,
            "in_time": r["in_time"].strftime("%H:%M") if r["in_time"] else None,
            "out_time": r["out_time"].strftime("%H:%M") if r["out_time"] else None,
            "break_minutes": r["break_minutes"],
            "regular_hours": r["regular_hours"],
            "overtime_hours": overtime_val,
            "status": status,
        })

    return result

#ENDPOINT PARA CONSULTAR LOS REGISTROS DE UN EMPLEADO UN DÍA EN ESPECÍFICO
@router.get("/daily-attendance/{pin}/timeline")
async def get_employee_day_timeline(
    pin: str,
    target_date: Optional[date] = Query(None),
    user: dict = Depends(require_permission("dashboard:view")),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)
    nss_sql = nss_filter_sql(user, "e")
    query_date = target_date or date.today()

    query = f"""
        SELECT al.id, al.check_time, al.status, al.verify_method
        FROM {schema_name}.{tables['logs']} al
        JOIN {schema_name}.employees e ON e.zk_pin = al.employee_pin
        WHERE al.employee_pin = $1 AND al.check_time::date = $2 {nss_sql}
        ORDER BY al.check_time ASC
    """
    logs = await conn.fetch(query, pin, query_date)

    return [
        {
            "id": l["id"],
            "time": l["check_time"].strftime("%H:%M:%S"),
            "status": l["status"],
            "verify_method": l["verify_method"],
        }
        for l in logs
    ]

#CONSULTA LOS ULTIMOS 10 LOGS PARA EL DASHBOARD
@router.get("/recent")
async def get_recent_logs(user: dict = Depends(require_permission("dashboard:view")), conn = Depends(get_db)):
    schema_name = get_schema(user)
    tables = get_tables(user)
    nss_sql = nss_filter_sql(user, "e")

    query = f"""
        SELECT
            e.first_name, e.last_name, e.position,
            a.employee_pin, a.check_time, a.status, a.verify_method
        FROM {schema_name}.{tables['logs']} a
        JOIN {schema_name}.employees e ON a.employee_pin = e.zk_pin
        WHERE e.is_active = TRUE {nss_sql}
        ORDER BY a.check_time DESC
        LIMIT 10
    """
    records = await conn.fetch(query)
    return [dict(r) for r in records]
