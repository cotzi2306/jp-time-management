from datetime import date
from typing import Optional

from pydantic import BaseModel


# --- Empleados y Horarios ---
#TODO: AGREGAR TIPO DE CONTRATO
class CreateEmployeeRequest(BaseModel):
    zk_pin: str
    first_name: str
    last_name: str
    curp: Optional[str] = None
    rfc: Optional[str] = None
    nss: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    birth_date: Optional[date] = None
    nationality: Optional[str] = "Mexican"
    hire_date: Optional[date] = None
    termination_date: Optional[date] = None
    salary: Optional[float] = None
    salary_period: Optional[str] = None  # 'Semanal', 'Quincenal', 'Mensual'
    working_hours: Optional[float] = None
    workday_type: Optional[str] = None
    position: Optional[str] = "General"
    employee_type: Optional[str] = "Regular"  # 'Regular', 'A prueba', 'En practicas'
    has_benefits: Optional[bool] = False
    is_active: Optional[bool] = True


class UpdateEmployeeRequest(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    curp: Optional[str] = None
    rfc: Optional[str] = None
    nss: Optional[str] = None
    address: Optional[str] = None
    phone: Optional[str] = None
    email: Optional[str] = None
    birth_date: Optional[date] = None
    nationality: Optional[str] = None
    hire_date: Optional[date] = None
    termination_date: Optional[date] = None
    salary: Optional[float] = None
    salary_period: Optional[str] = None
    working_hours: Optional[float] = None
    workday_type: Optional[str] = None
    position: Optional[str] = None
    employee_type: Optional[str] = None  
    has_benefits: Optional[bool] = None
    is_active: Optional[bool] = None
