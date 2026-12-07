"""Módulos oficiales cargados en esta instalación (ADR-0028, OF-1901)."""

from fastapi import APIRouter
from pydantic import BaseModel, Field

from openfinance.api.deps import ActorDep, ModulesDep

router = APIRouter(tags=["modules"])


class ModuleOut(BaseModel):
    id: str
    name: str
    version: str
    description: str
    permissions: list[str] = Field(description="Lo que puede ver y hacer, del catálogo cerrado")
    extension_points: list[str]
    events: list[str] = Field(description="Eventos del Core que recibe")


@router.get("/modules", response_model=list[ModuleOut])
def list_modules(actor: ActorDep, modules: ModulesDep) -> list[ModuleOut]:
    """Los módulos de esta instalación, con lo que piden; cualquier persona del hogar."""
    del actor  # basta con tener sesión
    return [
        ModuleOut(
            id=m.id,
            name=m.name,
            version=m.version,
            description=m.description,
            permissions=sorted(m.permissions),
            extension_points=sorted(m.extension_points),
            events=sorted(m.events),
        )
        for m in modules
    ]
