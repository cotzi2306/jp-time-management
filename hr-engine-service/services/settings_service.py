async def get_tenant_settings(conn, schema_name: str) -> dict:
    row = await conn.fetchrow(f"SELECT * FROM {schema_name}.tenant_settings WHERE id = 1")
    if not row:
        return {
            "late_tolerance_minutes": 10,
            "overtime_threshold_hours": 1.0,
            "paid_incidence_hours": 8.0,
            "deduct_break_minutes": False,
            "max_break_minutes": 30,
        }
    return dict(row)
