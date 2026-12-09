"""Pure Pydantic schemas shared across photo reactions, galleries, faces, and groups."""

from pydantic import BaseModel, Field


class PhotoReactionCount(BaseModel):
    emoji: str
    count: int
    reacted: bool = False


class PhotoReactorPublic(BaseModel):
    name: str
    emojis: list[str] = Field(default_factory=list)
    reactedAt: str


class PhotoReactionSummary(BaseModel):
    totalCount: int = 0
    peopleCount: int = 0
    likePeopleCount: int = 0
    counts: list[PhotoReactionCount] = Field(default_factory=list)
    reactors: list[PhotoReactorPublic] = Field(default_factory=list)


class PhotoReactionToggleRequest(BaseModel):
    emoji: str = Field(min_length=1, max_length=16)
    token: str | None = Field(default=None, max_length=4096)


class PhotoReactionToggleResponse(BaseModel):
    photoId: str
    occasionId: str
    emoji: str
    added: bool
    summary: PhotoReactionSummary
