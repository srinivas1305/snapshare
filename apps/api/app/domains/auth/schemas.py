"""Pydantic schemas for authentication requests and JWT token responses."""

from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class RefreshRequest(BaseModel):
    refreshToken: str = Field(min_length=1)


class UserPublic(BaseModel):
    id: str
    email: EmailStr
    name: str
    createdAt: str


class AuthTokenResponse(BaseModel):
    user: UserPublic
    accessToken: str
    refreshToken: str
    tokenType: str = "bearer"
    expiresIn: int


class DeleteAccountRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)
