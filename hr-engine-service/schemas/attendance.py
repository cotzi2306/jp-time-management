from datetime import date, datetime
from typing import Optional

from pydantic import BaseModel


# --- Asistencias ---
class CalculateSummaryRequest(BaseModel):
    target_date: date
    employee_pin: Optional[str] = None # Si es nulo, calcula para TODOS los empleados

class AttendanceLogCreate(BaseModel):
    employee_pin: str
    check_time: datetime
    status: str  # 'Entrada', 'Salida', 'Inicio Descanso', 'Fin Descanso'
    reason: Optional[str] = "Registro manual"

class AttendanceLogUpdate(BaseModel):
    check_time: datetime
    status: str
    reason: Optional[str] = "Corrección manual"

class InternalRecalculateRequest(BaseModel):
    employee_pin: str
    schema_name: str
    target_date: date
