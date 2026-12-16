from datetime import datetime, timezone
from typing import Optional

import jwt
from passlib.context import CryptContext

from core.config import SECRET_KEY, TOKEN_EXPIRE

# Configuración de Seguridad
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def create_access_token(data: dict) -> str:
    """Genera un JWT (HS256) con `exp` = ahora + TOKEN_EXPIRE."""
    payload = {**data, "exp": datetime.now(timezone.utc) + TOKEN_EXPIRE}
    return jwt.encode(payload, SECRET_KEY, algorithm="HS256")


def decode_access_token(token: str) -> dict:
    """Decodifica y valida un JWT. Lanza jwt.ExpiredSignatureError / jwt.InvalidTokenError."""
    return jwt.decode(token, SECRET_KEY, algorithms=["HS256"])


def refresh_access_token(token: str) -> Optional[str]:
    """Si el token es válido, emite uno nuevo con el contador de inactividad reiniciado."""
    try:
        payload = decode_access_token(token)
    except jwt.InvalidTokenError:  # incluye ExpiredSignatureError
        return None
    payload.pop("exp", None)
    return create_access_token(payload)
