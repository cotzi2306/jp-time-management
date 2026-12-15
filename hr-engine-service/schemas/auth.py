from pydantic import BaseModel


# Auth
class LoginRequest(BaseModel):
    email: str
    password: str
