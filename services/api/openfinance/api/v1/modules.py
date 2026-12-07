"""Módulos oficiales de esta instalación y si están activados en el hogar (ADR-0028).

``GET /modules`` lo ve cualquier persona del hogar (OF-1901); activar o desactivar un módulo y
ver o reintentar sus entregas paradas, solo quien administra el hogar (OF-1906).
"""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Path
from pydantic import BaseModel, Field

from openfinance.api.deps import ActorDep, ModulesDep, UowDep
from openfinance.application import events
from openfinance.application import modules as modules_app
from openfinance.application.errors import NotFoundError
from openfinance.application.members import require_owner
from openfinance.domain.modules import ModuleManifest
from openfinance.domain.workspaces import Actor
from openfinance.infrastructure.time import utc_now

router = APIRouter(tags=["modules"])


class ModuleOut(BaseModel):
    id: str
    name: str
    version: str
    description: str
    permissions: list[str] = Field(description="Lo que puede ver y hacer, del catálogo cerrado")
    extension_points: list[str]
    events: list[str] = Field(description="Eventos del Core que recibe")
    tools: list[str] = Field(description="Herramientas que añade al asistente y a MCP")
    web_routes: list[str] = Field(description="Pantallas de la web que son suyas")
    enabled: bool = Field(description="Si está activado en el hogar de quien pregunta")


class ModuleToggleIn(BaseModel):
    enabled: bool


class ModuleToggleOut(BaseModel):
    module: ModuleOut
    operation_id: UUID | None = Field(description="Para deshacerlo; vacío si ya estaba así")


class StuckEventOut(BaseModel):
    id: UUID
    module: str
    event: str
    created_at: datetime
    attempts: int
    last_error: str | None


def _out(manifest: ModuleManifest, enabled: bool) -> ModuleOut:
    return ModuleOut(
        id=manifest.id,
        name=manifest.name,
        version=manifest.version,
        description=manifest.description,
        permissions=sorted(manifest.permissions),
        extension_points=sorted(manifest.extension_points),
        events=sorted(manifest.events),
        tools=list(manifest.tools),
        web_routes=list(manifest.web_routes),
        enabled=enabled,
    )


def _find(modules: tuple[ModuleManifest, ...], module_id: str) -> ModuleManifest:
    found = next((m for m in modules if m.id == module_id), None)
    if found is None:
        raise NotFoundError("Módulo no encontrado")
    return found


def _owner(actor: Actor) -> Actor:
    require_owner(actor)
    return actor


@router.get("/modules", response_model=list[ModuleOut])
def list_modules(actor: ActorDep, uow: UowDep, modules: ModulesDep) -> list[ModuleOut]:
    """Los módulos de esta instalación, con lo que piden y si están activados en el hogar."""
    disabled = uow.modules.disabled(actor.household_id)
    return [_out(m, m.id not in disabled) for m in modules]


@router.put("/modules/{module_id}", response_model=ModuleToggleOut)
def set_module(
    module_id: Annotated[str, Path(max_length=32)],
    body: ModuleToggleIn,
    actor: ActorDep,
    uow: UowDep,
    modules: ModulesDep,
) -> ModuleToggleOut:
    """Activa o desactiva un módulo en el hogar. Solo quien administra; no borra nada."""
    manifest = _find(modules, module_id)
    toggle = modules_app.set_enabled(
        uow,
        actor,
        [m.id for m in modules],
        module_id,
        manifest.name,
        body.enabled,
        utc_now(),
    )
    return ModuleToggleOut(
        module=_out(manifest, toggle.enabled),
        operation_id=toggle.operation.id if toggle.operation else None,
    )


@router.get("/modules/stuck-events", response_model=list[StuckEventOut])
def list_stuck_events(actor: ActorDep, uow: UowDep) -> list[StuckEventOut]:
    """Las entregas a un módulo que agotaron sus intentos en este hogar (solo quien
    administra). No llevan el contenido del evento: solo qué, a quién y por qué falló."""
    _owner(actor)
    return [
        StuckEventOut(
            id=e.id,
            module=e.consumer,
            event=e.name.value,
            created_at=e.created_at,
            attempts=e.attempts,
            last_error=e.last_error,
        )
        for e in events.stuck(uow, actor.household_id)
    ]


@router.post("/modules/stuck-events/{event_id}/retry", status_code=204)
def retry_stuck_event(event_id: UUID, actor: ActorDep, uow: UowDep) -> None:
    """Vuelve a poner en cola una entrega parada; sale en el siguiente reparto."""
    _owner(actor)
    events.retry(uow, event_id, actor.household_id)
