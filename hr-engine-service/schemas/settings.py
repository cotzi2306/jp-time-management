from pydantic import BaseModel


class TenantSettingsUpdate(BaseModel):
    late_tolerance_minutes: int
    overtime_threshold_hours: float
    paid_incidence_hours: float
    deduct_break_minutes: bool
    max_break_minutes: int
