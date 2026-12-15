from datetime import date
from typing import Optional

from pydantic import BaseModel


# --- Incidencias ---
# El modelo ahora exige incidence_type_id (entero) en lugar de string
class IncidenceRequest(BaseModel):
    employee_pin: str
    incidence_type_id: int
    start_date: date
    end_date: date
    notes: Optional[str] = ""
    status: str = "Aprobada" # Debe coincidir con el CHECK: Pendiente, Aprobada, Rechazada, Cancelada
