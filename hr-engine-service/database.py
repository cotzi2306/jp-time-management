
import asyncpg
import os
import logging

logger = logging.getLogger("uvicorn.error")

async def get_db_pool():
    try:
        pool = await asyncpg.create_pool(dsn=os.getenv("DATABASE_URL"), min_size=1, max_size=10)
        return pool
    except Exception as e:
        logger.error(f"Error conectando a PostgreSQL: {e}")
        raise e