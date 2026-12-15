import logging
import os
import re
from datetime import timedelta

# Configurar logging estructurado (visible en `docker logs hr_engine_python`)
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s | %(levelname)s | %(name)s | %(message)s"
)
logger = logging.getLogger("hr_engine")

# Los secretos vienen del entorno (.env en la raíz, inyectado por docker-compose).
# Sin valor por defecto: si faltan, la app no arranca.
def _require_env(name: str) -> str:
    value = os.getenv(name)
    if not value:
        raise RuntimeError(f"Variable de entorno requerida no definida: {name}")
    return value


INTERNAL_API_SECRET = _require_env("INTERNAL_API_SECRET")
SECRET_KEY = _require_env("JWT_SECRET")
# Tiempo máximo de inactividad: 15 minutos
IDLE_TIMEOUT = timedelta(minutes=15)
# Tiempo máximo de vida del token: 8 horas
TOKEN_EXPIRE = timedelta(hours=8)

# Nombre de esquema de tenant válido (previene inyección SQL en f-strings)
SCHEMA_PATTERN = re.compile(r"^[a-z0-9_]+$")
