from datetime import date, datetime, time, timedelta
from typing import Optional

from services.settings_service import get_tenant_settings
from utils.formatters import _offset_mins


async def recalculate_daily_summary(
    conn,
    schema_name: str,
    target_date: date,
    employee_pin: Optional[str] = None,
):
    day_of_week = target_date.isoweekday()
    settings = await get_tenant_settings(conn, schema_name)

    late_tol = int(settings["late_tolerance_minutes"])
    overtime_min = float(settings["overtime_threshold_hours"])
    paid_inc_hrs = float(settings["paid_incidence_hours"])
    deduct_break = bool(settings["deduct_break_minutes"])

    # 0. Verificar si el día es festivo oficial
    holiday = await conn.fetchrow(
        f"SELECT name FROM {schema_name}.holidays WHERE holiday_date = $1 LIMIT 1",
        target_date,
    )

    # 1. Obtener empleados activos (o el empleado específico)
    # En recalculate_daily_summary:
    if employee_pin:
        employees = await conn.fetch(
            f"""
            SELECT zk_pin FROM {schema_name}.employees
            WHERE zk_pin = $1
            AND (termination_date IS NULL OR termination_date >= $2)
            AND (hire_date IS NULL OR hire_date <= $2)
            """,
            employee_pin, target_date,
        )
    else:
        employees = await conn.fetch(
            f"""
            SELECT zk_pin FROM {schema_name}.employees
            WHERE (termination_date IS NULL OR termination_date >= $1)
            AND (hire_date IS NULL OR hire_date <= $1)
            """,
            target_date,
        )

    for emp in employees:
        pin = emp["zk_pin"]
        final_status = "Sin Horario"
        in_time_val = None
        out_time_val = None
        late_mins = 0
        reg_hours = 0.0
        over_hours = 0.0
        break_minutes = 0
        inc_id = None

        # 2. Incidencia aprobada
        incidence = await conn.fetchrow(
            f"""
            SELECT ei.id, it.name AS type_name, it.paid
            FROM {schema_name}.employee_incidences ei
            JOIN {schema_name}.incidence_types it ON ei.incidence_type_id = it.id
            WHERE ei.employee_pin = $1 AND $2 BETWEEN ei.start_date AND ei.end_date
              AND ei.status = 'Aprobada'
            LIMIT 1
            """,
            pin,
            target_date,
        )

        # 3. Horario asignado para el día
        sched = await conn.fetchrow(
            f"""
            SELECT es.is_day_off, sh.shift1_start, sh.shift1_end, sh.shift2_start, sh.shift2_end
            FROM {schema_name}.employee_schedules es
            LEFT JOIN {schema_name}.shifts sh ON sh.id = es.shift_id
            WHERE es.employee_pin = $1 AND es.day_of_week = $2
            """,
            pin,
            day_of_week,
        )

        # 4. Ventana de búsqueda y duración exacta del horario (soporta turnos nocturnos y cortados)
        scheduled_hours = 0.0
        if sched and sched["shift1_start"] and sched["shift1_end"]:
            s1_start = datetime.combine(target_date, sched["shift1_start"])
            s1_end = datetime.combine(target_date, sched["shift1_end"])
            if sched["shift1_end"] <= sched["shift1_start"]:
                s1_end += timedelta(days=1)
            scheduled_hours += (s1_end - s1_start).total_seconds() / 3600

            window_start = s1_start - timedelta(hours=8)
            end_dt_sched = s1_end

            if sched["shift2_start"] and sched["shift2_end"]:
                s2_start = datetime.combine(target_date, sched["shift2_start"])
                s2_end = datetime.combine(target_date, sched["shift2_end"])
                if sched["shift2_start"] < sched["shift1_start"]:
                    s2_start += timedelta(days=1)
                if sched["shift2_end"] <= sched["shift2_start"]:
                    s2_end += timedelta(days=1)
                scheduled_hours += (s2_end - s2_start).total_seconds() / 3600
                end_dt_sched = s2_end

            window_end = end_dt_sched + timedelta(hours=8)
        else:
            window_start = datetime.combine(target_date, time.min)
            window_end = window_start + timedelta(days=1)

        # 5. Checadas en la ventana
        events = await conn.fetch(
            f"""
            SELECT check_time, status
            FROM {schema_name}.attendance_logs
            WHERE employee_pin = $1
              AND check_time >= $2 AND check_time <= $3
            ORDER BY check_time ASC
            """,
            pin,
            window_start,
            window_end,
        )

        in_dt = None
        out_dt = None
        if events:
            entradas = [e["check_time"].replace(tzinfo=None) for e in events if e["status"] == "Entrada"]
            salidas = [e["check_time"].replace(tzinfo=None) for e in events if e["status"] == "Salida"]
            # Antes:
            # in_dt = entradas[0] if entradas else events[0]["check_time"].replace(tzinfo=None)
            # if salidas:
            #     out_dt = salidas[-1]
            # elif len(events) > 1 and events[-1]["check_time"].replace(tzinfo=None) != in_dt:
            #     out_dt = events[-1]["check_time"].replace(tzinfo=None)

            # Después:
            in_dt = entradas[0] if entradas else None
            out_dt = salidas[-1] if salidas else None

            in_time_val = in_dt.time() if in_dt else None
            out_time_val = out_dt.time() if out_dt else None

            break_start = None
            total_break_secs = 0.0
            for ev in events:
                ev_time = ev["check_time"].replace(tzinfo=None)
                if ev["status"] == "Inicio Descanso":
                    break_start = ev_time
                elif ev["status"] == "Fin Descanso" and break_start is not None:
                    diff = (ev_time - break_start).total_seconds()
                    if diff > 0:
                        total_break_secs += diff
                    break_start = None
            break_minutes = int(round(total_break_secs / 60))

        # Helper local: horas netas trabajadas
        net_worked_hrs = 0.0
        if in_dt and out_dt and out_dt > in_dt:
            net_worked_hrs = (out_dt - in_dt).total_seconds() / 3600
            if deduct_break:
                net_worked_hrs = max(0.0, net_worked_hrs - (break_minutes / 60))

        # --- REGLAS DE NEGOCIO (ORDEN DE PRIORIDAD) ---
        if holiday:
            if in_dt:
                final_status = "Festivo Laborado"
                reg_hours = round(net_worked_hrs, 2)
            else:
                final_status = "Día festivo"
                reg_hours = paid_inc_hrs

        elif sched and sched["is_day_off"]:
            if in_dt:
                final_status = "Asistencia en Día Descanso"
                reg_hours = round(net_worked_hrs, 2)
            else:
                final_status = "Descanso"
                
        elif incidence:
                    final_status = incidence["type_name"]
                    inc_id = incidence["id"]
                    if incidence["paid"]:
                        reg_hours = paid_inc_hrs

        elif sched and not sched["is_day_off"] and sched["shift1_start"]:
            if not in_dt:
                final_status = "Falta injustificada"
            else:
                sched_start_dt = datetime.combine(target_date, sched["shift1_start"])
                if in_dt > (sched_start_dt + timedelta(minutes=late_tol)):
                    final_status = "Retardo"
                    late_mins = int((in_dt - sched_start_dt).total_seconds() / 60)
                else:
                    final_status = "Asistencia"

                if net_worked_hrs > 0:
                    # Regulares: hasta el número de horas que abarca el horario
                    reg_hours = round(min(net_worked_hrs, scheduled_hours), 2)
                    # Extra: excedente exacto sobre el horario
                    extra_hours = max(0.0, net_worked_hrs - scheduled_hours)
                    over_hours = round(extra_hours, 2) if extra_hours >= overtime_min and extra_hours > 0 else 0.0

        await conn.execute(
            f"""
            INSERT INTO {schema_name}.daily_attendance_summary
            (employee_pin, date, status, in_time, out_time, late_minutes, break_minutes, incidence_id, regular_hours, overtime_hours)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            ON CONFLICT (employee_pin, date) DO UPDATE SET
                status = EXCLUDED.status,
                in_time = EXCLUDED.in_time,
                out_time = EXCLUDED.out_time,
                late_minutes = EXCLUDED.late_minutes,
                break_minutes = EXCLUDED.break_minutes,
                incidence_id = EXCLUDED.incidence_id,
                regular_hours = EXCLUDED.regular_hours,
                overtime_hours = EXCLUDED.overtime_hours
            """,
            pin, target_date, final_status, in_time_val, out_time_val,
            late_mins, break_minutes, inc_id, reg_hours, over_hours,
        )


async def recalculate_daily_summary_intern(
    conn,
    schema_name: str,
    target_date: date,
    employee_pin: Optional[str] = None,
    sync_logs: bool = True,
):
    day_of_week = target_date.isoweekday()
    settings = await get_tenant_settings(conn, schema_name)

    late_tol = int(settings["late_tolerance_minutes"])
    paid_inc_hrs = float(settings["paid_incidence_hours"])
    deduct_break = bool(settings["deduct_break_minutes"])

    holiday = await conn.fetchrow(
        f"SELECT name FROM {schema_name}.holidays WHERE holiday_date = $1 LIMIT 1",
        target_date,
    )

    # Solo empleados activos CON NSS
    if employee_pin:
        employees = await conn.fetch(
            f"""
            SELECT zk_pin FROM {schema_name}.employees
            WHERE zk_pin = $1
            AND nss IS NOT NULL AND TRIM(nss) != ''
            AND (termination_date IS NULL OR termination_date >= $2)
            AND (hire_date IS NULL OR hire_date <= $2)
            """,
            employee_pin, target_date,
        )
    else:
        employees = await conn.fetch(
            f"""
            SELECT zk_pin FROM {schema_name}.employees
            WHERE nss IS NOT NULL AND TRIM(nss) != ''
            AND (termination_date IS NULL OR termination_date >= $1)
            AND (hire_date IS NULL OR hire_date <= $1)
            """,
            target_date,
        )

    for emp in employees:
        pin = emp["zk_pin"]
        final_status = "Sin Horario"
        in_time_val = None
        out_time_val = None
        late_mins = 0
        reg_hours = 0.0
        over_hours = 0.0  # Siempre 0 en _intern
        break_minutes = 0
        inc_id = None

        incidence = await conn.fetchrow(
            f"""
            SELECT ei.id, it.name AS type_name, it.paid
            FROM {schema_name}.employee_incidences ei
            JOIN {schema_name}.incidence_types it ON ei.incidence_type_id = it.id
            WHERE ei.employee_pin = $1 AND $2 BETWEEN ei.start_date AND ei.end_date
              AND ei.status = 'Aprobada'
            LIMIT 1
            """,
            pin,
            target_date,
        )

        sched = await conn.fetchrow(
            f"""
            SELECT es.is_day_off, sh.shift1_start, sh.shift1_end, sh.shift2_start, sh.shift2_end
            FROM {schema_name}.employee_schedules es
            LEFT JOIN {schema_name}.shifts sh ON sh.id = es.shift_id
            WHERE es.employee_pin = $1 AND es.day_of_week = $2
            """,
            pin,
            day_of_week,
        )

        # Sincronizar logs reales -> _intern si corresponde
        if sync_logs:
            await sync_intern_logs(conn, schema_name, target_date, pin, sched)

        scheduled_hours = 0.0
        if sched and sched["shift1_start"] and sched["shift1_end"]:
            s1_start = datetime.combine(target_date, sched["shift1_start"])
            s1_end = datetime.combine(target_date, sched["shift1_end"])
            if sched["shift1_end"] <= sched["shift1_start"]:
                s1_end += timedelta(days=1)
            scheduled_hours += (s1_end - s1_start).total_seconds() / 3600

            window_start = s1_start - timedelta(hours=8)
            end_dt_sched = s1_end

            if sched["shift2_start"] and sched["shift2_end"]:
                s2_start = datetime.combine(target_date, sched["shift2_start"])
                s2_end = datetime.combine(target_date, sched["shift2_end"])
                if sched["shift2_start"] < sched["shift1_start"]:
                    s2_start += timedelta(days=1)
                if sched["shift2_end"] <= sched["shift2_start"]:
                    s2_end += timedelta(days=1)
                scheduled_hours += (s2_end - s2_start).total_seconds() / 3600
                end_dt_sched = s2_end

            window_end = end_dt_sched + timedelta(hours=8)
        else:
            window_start = datetime.combine(target_date, time.min)
            window_end = window_start + timedelta(days=1)

        events = await conn.fetch(
            f"""
            SELECT check_time, status
            FROM {schema_name}.attendance_logs_intern
            WHERE employee_pin = $1
              AND check_time >= $2 AND check_time <= $3
            ORDER BY check_time ASC
            """,
            pin,
            window_start,
            window_end,
        )

        in_dt = None
        out_dt = None
        if events:
            entradas = [e["check_time"].replace(tzinfo=None) for e in events if e["status"] == "Entrada"]
            salidas = [e["check_time"].replace(tzinfo=None) for e in events if e["status"] == "Salida"]
            # Antes:
            # in_dt = entradas[0] if entradas else events[0]["check_time"].replace(tzinfo=None)
            # if salidas:
            #     out_dt = salidas[-1]
            # elif len(events) > 1 and events[-1]["check_time"].replace(tzinfo=None) != in_dt:
            #     out_dt = events[-1]["check_time"].replace(tzinfo=None)

            # Después:
            in_dt = entradas[0] if entradas else None
            out_dt = salidas[-1] if salidas else None
            
            in_time_val = in_dt.time() if in_dt else None
            out_time_val = out_dt.time() if out_dt else None

            break_start = None
            total_break_secs = 0.0
            for ev in events:
                ev_time = ev["check_time"].replace(tzinfo=None)
                if ev["status"] == "Inicio Descanso":
                    break_start = ev_time
                elif ev["status"] == "Fin Descanso" and break_start is not None:
                    diff = (ev_time - break_start).total_seconds()
                    if diff > 0:
                        total_break_secs += diff
                    break_start = None
            break_minutes = int(round(total_break_secs / 60))

        net_worked_hrs = 0.0
        if in_dt and out_dt and out_dt > in_dt:
            net_worked_hrs = (out_dt - in_dt).total_seconds() / 3600
            if deduct_break:
                net_worked_hrs = max(0.0, net_worked_hrs - (break_minutes / 60))

        # --- REGLAS DE NEGOCIO IDEALES (SIN DÍAS NI HORAS EXTRA) ---
        if holiday:
            if in_dt:
                final_status = "Festivo Laborado"
                reg_hours = round(min(net_worked_hrs, scheduled_hours) if scheduled_hours > 0 else net_worked_hrs, 2)
            else:
                final_status = "Día festivo"
                reg_hours = paid_inc_hrs

        elif sched and sched["is_day_off"]:
            # En _intern nunca se muestra asistencia en día de descanso
            final_status = "Descanso"
            in_time_val = None
            out_time_val = None
            break_minutes = 0
            reg_hours = 0.0

        elif incidence:
            final_status = incidence["type_name"]
            inc_id = incidence["id"]
            if incidence["paid"]:
                reg_hours = paid_inc_hrs

        elif sched and not sched["is_day_off"] and sched["shift1_start"]:
            if not in_dt:
                final_status = "Falta injustificada"
            else:
                sched_start_dt = datetime.combine(target_date, sched["shift1_start"])
                if in_dt > (sched_start_dt + timedelta(minutes=late_tol)):
                    final_status = "Retardo"
                    late_mins = int((in_dt - sched_start_dt).total_seconds() / 60)
                else:
                    final_status = "Asistencia"

                if net_worked_hrs > 0:
                    reg_hours = round(min(net_worked_hrs, scheduled_hours), 2)

        await conn.execute(
            f"""
            INSERT INTO {schema_name}.daily_attendance_summary_intern
            (employee_pin, date, status, in_time, out_time, late_minutes, break_minutes, incidence_id, regular_hours, overtime_hours)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 0.0)
            ON CONFLICT (employee_pin, date) DO UPDATE SET
                status = EXCLUDED.status,
                in_time = EXCLUDED.in_time,
                out_time = EXCLUDED.out_time,
                late_minutes = EXCLUDED.late_minutes,
                break_minutes = EXCLUDED.break_minutes,
                incidence_id = EXCLUDED.incidence_id,
                regular_hours = EXCLUDED.regular_hours,
                overtime_hours = 0.0
            """,
            pin, target_date, final_status, in_time_val, out_time_val,
            late_mins, break_minutes, inc_id, reg_hours,
        )


async def ensure_summary_for_range(
    conn,
    schema_name: str,
    start_date: date,
    end_date: date,
    employee_pin: Optional[str] = None,
    max_auto_days: int = 31,
    is_intern: bool = False,
):
    effective_end = min(end_date, date.today())
    if start_date > effective_end:
        return

    summary_table = "daily_attendance_summary_intern" if is_intern else "daily_attendance_summary"
    nss_cond = "AND nss IS NOT NULL AND TRIM(nss) != ''" if is_intern else ""

    expected_count = 1 if employee_pin else await conn.fetchval(
        f"SELECT COUNT(*) FROM {schema_name}.employees WHERE is_active = TRUE {nss_cond}"
    )
    if expected_count == 0:
        return

    if employee_pin:
        # Acotar el rango al día de terminación del empleado si existe
        emp_dates = await conn.fetchrow(
            f"SELECT termination_date, hire_date FROM {schema_name}.employees WHERE zk_pin = $1",
            employee_pin,
        )
        term_date = emp_dates["termination_date"] if emp_dates else None
        hire_date = emp_dates["hire_date"] if emp_dates else None
        if term_date:
            effective_end = min(effective_end, term_date)
        # No generar resúmenes antes de la fecha de ingreso
        if hire_date:
            start_date = max(start_date, hire_date)
        if start_date > effective_end:
            return

        rows = await conn.fetch(
            f"""
            SELECT d::date AS missing_date
            FROM generate_series($1::date, $2::date, INTERVAL '1 day') AS d
            LEFT JOIN {schema_name}.{summary_table} das
                ON das.date = d::date AND das.employee_pin = $3
            WHERE das.id IS NULL
            ORDER BY d::date ASC
            """,
            start_date, effective_end, employee_pin,
        )
    else:
        rows = await conn.fetch(
            f"""
            WITH dates AS (
                SELECT gs::date AS day
                FROM generate_series($1::date, $2::date, INTERVAL '1 day') AS gs
            )
            SELECT dt.day AS missing_date
            FROM dates dt
            LEFT JOIN {schema_name}.{summary_table} das
                ON das.date = dt.day
            GROUP BY dt.day
            HAVING COUNT(DISTINCT das.employee_pin) < (
                SELECT COUNT(*)
                FROM {schema_name}.employees e
                WHERE e.is_active = TRUE {nss_cond}
                  AND (e.termination_date IS NULL OR e.termination_date >= dt.day)
                  AND (e.hire_date IS NULL OR e.hire_date <= dt.day)
            )
            ORDER BY dt.day ASC
            """,
            start_date, effective_end,
        )

    missing_dates = [r["missing_date"] for r in rows][:max_auto_days]

    for missing_day in missing_dates:
        if is_intern:
            await recalculate_daily_summary_intern(conn, schema_name, missing_day, employee_pin, sync_logs=True)
        else:
            await recalculate_daily_summary(conn, schema_name, missing_day, employee_pin)


async def sync_intern_logs(
    conn,
    schema_name: str,
    target_date: date,
    employee_pin: str,
    sched: Optional[dict],
):
    if not sched or sched["is_day_off"] or not sched["shift1_start"]:
        return

    # Respetar ediciones manuales del supervisor
    has_manual = await conn.fetchval(
        f"""
        SELECT EXISTS(
            SELECT 1 FROM {schema_name}.attendance_logs_intern
            WHERE employee_pin = $1 AND check_time::date = $2 AND verify_method = 'Manual'
        )
        """,
        employee_pin, target_date,
    )
    if has_manual:
        return

    sched_start = datetime.combine(target_date, sched["shift1_start"])
    end_time = sched["shift2_end"] or sched["shift1_end"]
    sched_end = datetime.combine(target_date, end_time)
    if end_time <= sched["shift1_start"]:
        sched_end += timedelta(days=1)

    real_logs = await conn.fetch(
        f"""
        SELECT id, check_time, status, verify_method
        FROM {schema_name}.attendance_logs
        WHERE employee_pin = $1
          AND check_time >= $2 AND check_time <= $3
        ORDER BY check_time ASC
        """,
        employee_pin, sched_start - timedelta(hours=8), sched_end + timedelta(hours=8),
    )
    if not real_logs:
        return

    # Identificar primera entrada y última salida reales
    # entradas = [l["check_time"].replace(tzinfo=None) for l in real_logs if l["status"] == "Entrada"]
    # salidas = [l["check_time"].replace(tzinfo=None) for l in real_logs if l["status"] == "Salida"]
    # real_in = entradas[0] if entradas else real_logs[0]["check_time"].replace(tzinfo=None)
    # real_out = salidas[-1] if salidas else None
    entradas = [l["check_time"].replace(tzinfo=None) for l in real_logs if l["status"] == "Entrada"]
    salidas = [l["check_time"].replace(tzinfo=None) for l in real_logs if l["status"] == "Salida"]
    real_in = entradas[0] if entradas else None
    real_out = salidas[-1] if salidas else None

    is_displaced = (
        real_in is not None
        and (
            real_in >= sched_end
            or (real_out is not None and real_out <= sched_start)
            or (real_in > sched_start + timedelta(hours=3) and real_out is not None and real_out > sched_end)
        )
    )

    # Detectar si trabajó fuera de su horario regular (turno desplazado)
    # is_displaced = (
    #     real_in >= sched_end
    #     or (real_out is not None and real_out <= sched_start)
    #     or (real_in > sched_start + timedelta(hours=1) and real_out is not None and real_out > sched_end)
    # )

    in_offset = timedelta(minutes=_offset_mins(employee_pin, target_date, "in"))
    out_offset = timedelta(minutes=_offset_mins(employee_pin, target_date, "out"))
    shift_delta = (sched_start - in_offset) - real_in if is_displaced else timedelta(0)

    for log in real_logs:
        adj_time = log["check_time"].replace(tzinfo=None)

        if is_displaced:
            # Recorrer todo el bloque (entrada, descansos y salida) dentro del horario normal
            adj_time = adj_time + shift_delta
            if adj_time > sched_end:
                adj_time = sched_end + out_offset
        else:
            # Horario normal: solo recortar entrada temprana y salida tardía
            if log["status"] == "Entrada" and adj_time < sched_start:
                adj_time = sched_start - in_offset
            elif log["status"] == "Salida" and adj_time > sched_end:
                adj_time = sched_end + out_offset

        await conn.execute(
            f"""
            INSERT INTO {schema_name}.attendance_logs_intern
                (employee_pin, check_time, status, verify_method, source_log_id)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (source_log_id) DO UPDATE SET
                check_time = EXCLUDED.check_time,
                status = EXCLUDED.status
            """,
            employee_pin, adj_time, log["status"], log["verify_method"], log["id"],
        )


async def recalculate_day(
    conn,
    schema_name: str,
    day: date,
    employee_pin: Optional[str],
    supervisor: bool,
):
    """Recalcula el resumen de un día según el rol (supervisor = solo tabla _intern)."""
    if supervisor:
        await recalculate_daily_summary_intern(conn, schema_name, day, employee_pin, sync_logs=False)
    else:
        await recalculate_daily_summary(conn, schema_name, day, employee_pin)
        await recalculate_daily_summary_intern(conn, schema_name, day, employee_pin, sync_logs=True)


async def recalculate_date_range(
    conn,
    schema_name: str,
    start_date: date,
    end_date: date,
    employee_pin: Optional[str],
    supervisor: bool,
):
    """Recalcula el resumen de cada día en [start_date, end_date] (inclusive)."""
    current_day = start_date
    while current_day <= end_date:
        await recalculate_day(conn, schema_name, current_day, employee_pin, supervisor)
        current_day += timedelta(days=1)
