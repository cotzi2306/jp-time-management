# core/permissions.py
ROLE_CONFIG = {
    "tenant_admin": {
        "use_intern_tables": False,
        "require_nss_filter": False,
        "permissions": [
            "dashboard:view",
            "employees:view", "employees:manage",
            "shifts:view", "shifts:manage",
            "attendance:view","attendance:manage",
            "incidences:view","incidences:manage",
            "reports:view", "reports:advanced_filters","reports:manage",
            "settings:view", "settings:manage",
            "audit:view",
        ],
    },
    "supervisor": {
            "use_intern_tables": True,
            "require_nss_filter": True,
            "permissions": [
                "dashboard:view",
                "employees:view", "employees:manage", 
                "shifts:view", "shifts:manage",
                "attendance:view","attendance:manage",
                "incidences:view","incidences:manage",
                "reports:view","reports:manage",
                
                "audit:view",
            ],
        },
    "cashier": {
        "use_intern_tables": True,
        "require_nss_filter": False,
        "permissions": [
            "dashboard:view",
            "employees:view",
            "attendance:view",
            "shifts:view",
            "incidences:view",
            "reports:view",
            "settings:view"
        ],
    },
}

def get_role_config(role: str) -> dict:
    if role not in ROLE_CONFIG:
        raise ValueError(f"Rol no válido: {role}")

    return ROLE_CONFIG[role]