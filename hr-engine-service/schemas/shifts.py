from datetime import time
from typing import List, Optional

from pydantic import BaseModel, Field


class BulkScheduleItem(BaseModel):
    employee_pin: str
    day_of_week: int = Field(..., ge=1, le=7)
    is_day_off: bool = False
    shift_id: Optional[int] = None

class BulkScheduleUpdateRequest(BaseModel):
    updates: List[BulkScheduleItem]

class ShiftRequest(BaseModel):
    name: str
    shift1_start: time
    shift1_end: time
    shift2_start: Optional[time] = None
    shift2_end: Optional[time] = None

class EmployeeDaySchedule(BaseModel):
    day_of_week: int  # 1=Lunes ... 7=Domingo
    is_day_off: bool = False
    shift_id: Optional[int] = None

class EmployeeWeeklyScheduleRequest(BaseModel):
    days: List[EmployeeDaySchedule]

class CopyScheduleRequest(BaseModel):
    source_employee_pin: str

