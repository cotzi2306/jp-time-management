import traceback

import asyncpg
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from core.config import logger


def register_exception_handlers(app: FastAPI) -> None:
    # 1. Errores de validación de datos (Pydantic / parámetros faltantes o mal tipados)
    @app.exception_handler(RequestValidationError)
    async def validation_exception_handler(request: Request, exc: RequestValidationError):
        logger.warning(f"Validación fallida en {request.method} {request.url.path}: {exc.errors()}")
        return JSONResponse(
            status_code=422,
            content={
                "error": True,
                "code": "VALIDATION_ERROR",
                "message": "Los datos enviados no tienen el formato correcto.",
                "details": exc.errors()
            }
        )

    # 2. Errores de PostgreSQL (llaves duplicadas, FK inválidas, tipos de dato)
    @app.exception_handler(asyncpg.PostgresError)
    async def postgres_exception_handler(request: Request, exc: asyncpg.PostgresError):
        logger.error(f"Error de BD en {request.method} {request.url.path} [{exc.sqlstate}]: {exc}")

        # Mapear códigos comunes de PostgreSQL a mensajes claros
        pg_messages = {
            "23505": "Ya existe un registro con estos datos (valor duplicado).",
            "23503": "Referencia inválida: el registro relacionado no existe.",
            "23514": "Los datos no cumplen con las reglas permitidas (restricción CHECK).",
            "22P02": "Formato de dato inválido para la base de datos.",
        }
        user_msg = pg_messages.get(exc.sqlstate, "Error al consultar o guardar en la base de datos.")
        status_code = 400 if exc.sqlstate in pg_messages else 500

        return JSONResponse(
            status_code=status_code,
            content={
                "error": True,
                "code": f"DB_{exc.sqlstate or 'ERROR'}",
                "message": user_msg,
                "details": str(exc)  # Eliminar en producción
            }
        )

    # 3. Errores HTTP controlados (401, 403, 404, 400)
    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException):
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "error": True,
                "code": f"HTTP_{exc.status_code}",
                "message": exc.detail
            }
        )

    # 4. Cualquier otro error inesperado (evita caídas silenciosas y registra el traceback)
    @app.exception_handler(Exception)
    async def generic_exception_handler(request: Request, exc: Exception):
        logger.error(f"Error no controlado en {request.method} {request.url.path}:\n{traceback.format_exc()}")
        return JSONResponse(
            status_code=500,
            content={
                "error": True,
                "code": "INTERNAL_SERVER_ERROR",
                "message": "Ocurrió un error inesperado en el servidor.",
                "details": str(exc)  # En producción puedes omitir esta línea si no quieres exponer el detalle
            }
        )
