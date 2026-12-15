import hashlib
from datetime import date


DAY_NAMES_ES = {
    1: "Lunes", 2: "Martes", 3: "Miércoles",
    4: "Jueves", 5: "Viernes", 6: "Sábado", 7: "Domingo"
}


def _offset_mins(pin: str, target_date: date, salt: str, max_mins: int = 9) -> int:
    seed = f"{pin}-{target_date.isoformat()}-{salt}".encode()
    return int(hashlib.md5(seed).hexdigest(), 16) % (max_mins + 1)


def format_schedule(row) -> str:
    """Texto del horario del día: 'Descanso', 'Sin horario' o 'HH:MM-HH:MM[ / HH:MM-HH:MM]'.

    `row` debe exponer is_day_off, shift1_start/end y shift2_start/end.
    """
    if row["is_day_off"]:
        return "Descanso"
    if row["shift1_start"] and row["shift1_end"]:
        s1 = f"{row['shift1_start'].strftime('%H:%M')}-{row['shift1_end'].strftime('%H:%M')}"
        s2 = f" / {row['shift2_start'].strftime('%H:%M')}-{row['shift2_end'].strftime('%H:%M')}" if row["shift2_start"] else ""
        return s1 + s2
    return "Sin horario"
