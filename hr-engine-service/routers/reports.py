from datetime import date, datetime

from fastapi import APIRouter, Depends, HTTPException, Query

from dependencies import get_current_user, get_db, get_schema, get_tables, nss_filter_sql
from services.attendance_service import ensure_summary_for_range
from services.settings_service import get_tenant_settings
from utils.formatters import DAY_NAMES_ES, format_schedule

router = APIRouter(prefix="/api/v1/reports", tags=["reports"])


#CONSULTA PARA MOSTRAR LA TABLS DE REPORTES Empleado --> NSS Asistencias Faltas	Retardos Vacaciones/Permisos Hrs Regulares	Hrs Extra
#TODO: ACTUALIZAR LA LISTA DE DATOS A MOSTRAR
@router.get("/attendance")
async def get_attendance_report(
    start_date: date = Query(...),
    end_date: date = Query(...),
    exclude_no_nss: bool = Query(False),
    user: dict = Depends(get_current_user),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)
    is_admin = not tables["is_intern"]

    settings = await get_tenant_settings(conn, schema_name)
    await ensure_summary_for_range(conn, schema_name, start_date, end_date, is_intern=tables["is_intern"])

    nss_rfc_select = "e.nss, e.rfc"
    nss_filter = "AND e.nss IS NOT NULL AND TRIM(e.nss) != ''" if (exclude_no_nss or tables["is_intern"]) else ""

    query = f"""
        WITH weekly_ot AS (
            SELECT
                d.employee_pin,
                DATE_TRUNC('week', d.date) AS week_start,
                COALESCE(SUM(d.overtime_hours), 0) AS week_ot
            FROM {schema_name}.{tables['summary']} d
            JOIN {schema_name}.employees e ON e.zk_pin = d.employee_pin
            WHERE d.date BETWEEN $1 AND $2
              AND (e.termination_date IS NULL OR d.date <= e.termination_date)
            GROUP BY d.employee_pin, DATE_TRUNC('week', d.date)
        ),
        ot_split AS (
            SELECT
                employee_pin,
                ROUND(COALESCE(SUM(LEAST(week_ot, 9.0)), 0), 2)::float AS horas_extra_dobles,
                ROUND(COALESCE(SUM(GREATEST(week_ot - 9.0, 0.0)), 0), 2)::float AS horas_extra_triples
            FROM weekly_ot
            GROUP BY employee_pin
        ),
        inc_breakdown AS (
            SELECT
                sub.employee_pin,
                SUM(sub.cnt)::int AS incidencias_total,
                COALESCE(SUM(sub.cnt) FILTER (WHERE it.name ILIKE '%incapacidad%' OR it.code ILIKE 'INC%'), 0)::int AS inc_cnt,
                COALESCE(SUM(sub.cnt) FILTER (WHERE it.name ILIKE '%permiso%' OR it.code ILIKE 'PER%'), 0)::int AS perm_cnt,
                COALESCE(SUM(sub.cnt) FILTER (WHERE it.name ILIKE '%vacacion%' OR it.code ILIKE 'VAC%'), 0)::int AS vac_cnt
            FROM (
                SELECT d.employee_pin, d.incidence_id, COUNT(*) AS cnt
                FROM {schema_name}.{tables['summary']} d
                JOIN {schema_name}.employees e ON e.zk_pin = d.employee_pin
                WHERE d.date BETWEEN $1 AND $2
                  AND d.incidence_id IS NOT NULL
                  AND (e.termination_date IS NULL OR d.date <= e.termination_date)
                GROUP BY d.employee_pin, d.incidence_id
            ) sub
            JOIN {schema_name}.employee_incidences ei ON ei.id = sub.incidence_id
            JOIN {schema_name}.incidence_types it ON it.id = ei.incidence_type_id
            GROUP BY sub.employee_pin
        )
        SELECT
            e.zk_pin, e.first_name, e.last_name,
            COALESCE(e.position, 'General') AS position,
            {nss_rfc_select},
            COALESCE(SUM(CASE WHEN d.status IN ('Asistencia', 'Retardo', 'Asistencia en Descanso', 'Festivo Laborado') THEN 1 ELSE 0 END), 0)::int AS dias_trabajados,
            COALESCE(SUM(CASE WHEN d.status IN ('Falta', 'Falta injustificada') THEN 1 ELSE 0 END), 0)::int AS faltas_injustificadas,
            COALESCE(ib.incidencias_total, 0) AS incidencias_total,
            CASE
                WHEN COALESCE(ib.inc_cnt, 0) + COALESCE(ib.perm_cnt, 0) + COALESCE(ib.vac_cnt, 0) > 0
                THEN COALESCE(ib.inc_cnt, 0) || '/' || COALESCE(ib.perm_cnt, 0) || '/' || COALESCE(ib.vac_cnt, 0)
                ELSE '-'
            END AS inc_perm_vac,
            COALESCE(SUM(CASE WHEN d.status = 'Retardo' THEN 1 ELSE 0 END), 0)::int AS retardos_conteo,
            COALESCE(SUM(d.late_minutes), 0)::int AS retardos_minutos,
            ROUND(COALESCE(SUM(d.regular_hours), 0), 2)::float AS horas_ordinarias,
            COALESCE(ot.horas_extra_dobles, 0)::float AS horas_extra_dobles,
            COALESCE(ot.horas_extra_triples, 0)::float AS horas_extra_triples,
            COALESCE(SUM(CASE WHEN EXTRACT(ISODOW FROM d.date) = 7 AND d.in_time IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS domingos_laborados,
            COALESCE(SUM(CASE WHEN d.status IN ('Asistencia en Descanso', 'Festivo Laborado') THEN 1 ELSE 0 END), 0)::int AS festivos_descansos_laborados
        FROM {schema_name}.employees e
        LEFT JOIN {schema_name}.{tables['summary']} d
            ON e.zk_pin = d.employee_pin
            AND d.date BETWEEN $1 AND $2
            AND (e.termination_date IS NULL OR d.date <= e.termination_date)
        LEFT JOIN ot_split ot ON ot.employee_pin = e.zk_pin
        LEFT JOIN inc_breakdown ib ON ib.employee_pin = e.zk_pin
        WHERE (e.is_active = TRUE OR e.termination_date >= $1)
          AND (e.termination_date IS NULL OR e.termination_date >= $1)
          {nss_filter}
        GROUP BY
            e.zk_pin, e.first_name, e.last_name, e.position, e.nss, e.rfc,
            ot.horas_extra_dobles, ot.horas_extra_triples,
            ib.incidencias_total, ib.inc_cnt, ib.perm_cnt, ib.vac_cnt
        ORDER BY e.first_name ASC
    """
    records = await conn.fetch(query, start_date, end_date)
    rows = [dict(r) for r in records]

    if not is_admin:
        for r in rows:
            r["horas_extra_dobles"] = 0.0
            r["horas_extra_triples"] = 0.0

    return {
        "meta": {
            "company_legal_name": settings.get("company_legal_name", ""),
            "company_rfc": settings.get("company_rfc", ""),
            "imss_employer_reg": settings.get("imss_employer_reg", ""),
            "branch_name": settings.get("branch_name", ""),
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        },
        "rows": rows,
    }

@router.get("/employee/{pin}")
async def get_employee_payroll_report(
    pin: str,
    start_date: date = Query(...),
    end_date: date = Query(...),
    user: dict = Depends(get_current_user),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)
    is_admin = not tables["is_intern"]
    nss_sql = nss_filter_sql(user, "")

    # 1. Traer al empleado primero incluyendo termination_date
    emp = await conn.fetchrow(
        f"""
        SELECT zk_pin, first_name, last_name, position, rfc, nss, termination_date
        FROM {schema_name}.employees
        WHERE zk_pin = $1 {nss_sql}
        """,
        pin,
    )
    if not emp:
        raise HTTPException(status_code=404, detail="Empleado no encontrado.")

    # 2. Limitar la fecha fin a termination_date si existe
    effective_end = min(end_date, emp["termination_date"]) if emp["termination_date"] else end_date

    settings = await get_tenant_settings(conn, schema_name)
    if start_date <= effective_end:
        await ensure_summary_for_range(
            conn, schema_name, start_date, effective_end,
            employee_pin=pin, is_intern=tables["is_intern"]
        )

    q_cards = f"""
        WITH weekly_ot AS (
            SELECT DATE_TRUNC('week', date) AS week_start, COALESCE(SUM(overtime_hours), 0) AS week_ot
            FROM {schema_name}.{tables['summary']}
            WHERE employee_pin = $1 AND date BETWEEN $2 AND $3
            GROUP BY DATE_TRUNC('week', date)
        ),
        ot_split AS (
            SELECT
                ROUND(COALESCE(SUM(LEAST(week_ot, 9.0)), 0), 2)::float AS horas_extra_dobles,
                ROUND(COALESCE(SUM(GREATEST(week_ot - 9.0, 0.0)), 0), 2)::float AS horas_extra_triples
            FROM weekly_ot
        )
        SELECT
            COALESCE(SUM(CASE WHEN status IN ('Asistencia', 'Retardo', 'Asistencia en Descanso', 'Festivo Laborado') THEN 1 ELSE 0 END), 0)::int AS dias_trabajados,
            COALESCE(SUM(CASE WHEN status IN ('Falta', 'Falta injustificada') THEN 1 ELSE 0 END), 0)::int AS faltas_injustificadas,
            COALESCE(SUM(CASE WHEN incidence_id IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS incidencias_total,
            ROUND(COALESCE(SUM(regular_hours), 0), 2)::float AS horas_ordinarias,
            COALESCE((SELECT horas_extra_dobles FROM ot_split), 0)::float AS horas_extra_dobles,
            COALESCE((SELECT horas_extra_triples FROM ot_split), 0)::float AS horas_extra_triples,
            COALESCE(SUM(CASE WHEN EXTRACT(ISODOW FROM date) = 7 AND in_time IS NOT NULL THEN 1 ELSE 0 END), 0)::int AS domingos_laborados,
            COALESCE(SUM(CASE WHEN status IN ('Asistencia en Descanso', 'Festivo Laborado') THEN 1 ELSE 0 END), 0)::int AS festivos_descansos_laborados
        FROM {schema_name}.{tables['summary']}
        WHERE employee_pin = $1 AND date BETWEEN $2 AND $3
    """
    cards_row = dict(await conn.fetchrow(q_cards, pin, start_date, effective_end))
    cards_row["dias_periodo"] = max(0, (effective_end - start_date).days + 1)
    if not is_admin:
        cards_row["horas_extra_dobles"] = 0.0
        cards_row["horas_extra_triples"] = 0.0

    q_records = f"""
        SELECT
            d.date, d.in_time, d.out_time,
            COALESCE(d.break_minutes, 0) AS break_minutes,
            COALESCE(d.regular_hours, 0)::float AS regular_hours,
            COALESCE(d.overtime_hours, 0)::float AS overtime_hours,
            d.status, es.is_day_off,
            sh.shift1_start, sh.shift1_end, sh.shift2_start, sh.shift2_end,
            vm.verify_method
        FROM {schema_name}.{tables['summary']} d
        LEFT JOIN {schema_name}.employee_schedules es
            ON es.employee_pin = d.employee_pin
            AND es.day_of_week = EXTRACT(ISODOW FROM d.date)::smallint
        LEFT JOIN {schema_name}.shifts sh ON sh.id = es.shift_id
        LEFT JOIN LATERAL (
            SELECT al.verify_method
            FROM {schema_name}.{tables['logs']} al
            WHERE al.employee_pin = d.employee_pin AND al.check_time::date = d.date
            ORDER BY al.check_time ASC
            LIMIT 1
        ) vm ON TRUE
        WHERE d.employee_pin = $1 AND d.date BETWEEN $2 AND $3
        ORDER BY d.date ASC
    """
    raw_records = await conn.fetch(q_records, pin, start_date, effective_end)

    records = []
    for r in raw_records:
        sched_str = format_schedule(r)

        records.append({
            "date": r["date"].isoformat(),
            "day_name": DAY_NAMES_ES[r["date"].isoweekday()],
            "schedule": sched_str,
            "in_time": r["in_time"].strftime("%H:%M") if r["in_time"] else None,
            "out_time": r["out_time"].strftime("%H:%M") if r["out_time"] else None,
            "break_minutes": r["break_minutes"],
            "regular_hours": r["regular_hours"],
            "overtime_hours": r["overtime_hours"] if is_admin else 0.0,
            "status": r["status"],
            "verify_method": r["verify_method"] or "—",
        })

    return {
        "meta": {
            "company_legal_name": settings.get("company_legal_name", ""),
            "company_rfc": settings.get("company_rfc", ""),
            "imss_employer_reg": settings.get("imss_employer_reg", ""),
            "branch_name": settings.get("branch_name", ""),
            "start_date": start_date.isoformat(),
            "end_date": end_date.isoformat(),
            "generated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        },
        "employee": {
            "zk_pin": emp["zk_pin"],
            "full_name": f"{emp['first_name']} {emp['last_name']}",
            "position": emp["position"] or "General",
            "rfc": emp["rfc"] or "",
            "nss": emp["nss"] or "",
        },
        "cards": cards_row,
        "records": records,
    }

#--- MUESTRA DESCANSOS O JORNADAS NO CERRADAS
@router.get("/anomalies")
async def get_attendance_anomalies(
    start_date: date = Query(...),
    end_date: date = Query(...),
    user: dict = Depends(get_current_user),
    conn = Depends(get_db),
):
    schema_name = get_schema(user)
    tables = get_tables(user)
    nss_sql = nss_filter_sql(user, "e")

    query = f"""
        WITH ordered_logs AS (
            SELECT
                al.employee_pin,
                al.check_time::date AS log_date,
                al.status,
                LAG(al.status) OVER (
                    PARTITION BY al.employee_pin, al.check_time::date
                    ORDER BY al.check_time
                ) AS prev_status
            FROM {schema_name}.{tables['logs']} al
            WHERE al.check_time::date BETWEEN $1 AND $2
        ),
        daily_checks AS (
            SELECT
                employee_pin,
                log_date,
                COUNT(*) FILTER (WHERE status = 'Entrada') AS entries,
                COUNT(*) FILTER (WHERE status = 'Salida') AS exits,
                COUNT(*) FILTER (WHERE status = 'Inicio Descanso') AS break_starts,
                COUNT(*) FILTER (WHERE status = 'Fin Descanso') AS break_ends,
                COUNT(*) FILTER (WHERE status = prev_status) AS duplicates
            FROM ordered_logs
            GROUP BY employee_pin, log_date
        )
        SELECT
            dc.log_date AS date,
            e.zk_pin,
            e.first_name || ' ' || e.last_name AS full_name,
            COALESCE(e.position, 'General') AS position,
            ARRAY_REMOVE(ARRAY[
                CASE WHEN dc.entries > 0 AND dc.exits = 0 THEN 'Sin salida registrada' END,
                CASE WHEN dc.break_starts > dc.break_ends THEN 'Descanso sin cerrar' END,
                CASE WHEN dc.duplicates > 0 THEN 'Checadas duplicadas' END
            ], NULL) AS issues
        FROM daily_checks dc
        JOIN {schema_name}.employees e ON e.zk_pin = dc.employee_pin
        WHERE ((dc.entries > 0 AND dc.exits = 0)
           OR (dc.break_starts > dc.break_ends)
           OR (dc.duplicates > 0))
          AND e.is_active = TRUE
          {nss_sql}
        ORDER BY dc.log_date DESC, e.first_name ASC;
    """
    rows = await conn.fetch(query, start_date, end_date)
    return [dict(r) for r in rows]
