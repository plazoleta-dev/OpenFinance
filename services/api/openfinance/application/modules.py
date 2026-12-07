"""Activar y desactivar un módulo en un hogar (ADR-0028, OF-1906).

Un módulo oficial está activado en todos los hogares hasta que alguien con el rol de
administración lo desactiva. Desactivarlo no borra nada: sus rutas responden 404 con
``module_disabled``, sus herramientas dejan de ofrecerse, el Core usa la respuesta neutra de sus
puntos de extensión y deja de enviarle eventos. Activarlo de nuevo lo deja todo como estaba.
Las dos cosas van al registro de cambios y se pueden deshacer.
"""

from __future__ import annotations

from collections.abc import Collection
from dataclasses import dataclass
from datetime import datetime

from openfinance.application import changes as change_log
from openfinance.application.errors import NotFoundError
from openfinance.application.members import require_owner
from openfinance.application.ports import UnitOfWork
from openfinance.domain.changes import Change, Entity, Operation
from openfinance.domain.shared.ids import WorkspaceId
from openfinance.domain.workspaces import Actor


def is_enabled(uow: UnitOfWork, household_id: WorkspaceId, module_id: str) -> bool:
    return module_id not in uow.modules.disabled(household_id)


@dataclass(frozen=True, slots=True)
class ModuleToggle:
    enabled: bool
    operation: Operation | None
    """La operación para deshacerlo; ``None`` si ya estaba así."""


def set_enabled(
    uow: UnitOfWork,
    actor: Actor,
    known: Collection[str],
    module_id: str,
    name: str,
    enabled: bool,
    now: datetime,
) -> ModuleToggle:
    """Activa o desactiva un módulo de esta instalación (``known``) en el hogar de quien llama."""
    require_owner(actor)
    if module_id not in known:
        raise NotFoundError("Módulo no encontrado")
    before = is_enabled(uow, actor.household_id, module_id)
    if before == enabled:
        return ModuleToggle(enabled, None)
    uow.modules.set_enabled(actor.household_id, module_id, enabled)
    operation = change_log.record(
        uow,
        actor,
        "module.enable" if enabled else "module.disable",
        f"{'Activado' if enabled else 'Desactivado'} el módulo «{name}»",
        [Change(Entity.MODULE, module_id, "enabled", before, enabled)],
        now,
    )
    uow.commit()
    return ModuleToggle(enabled, operation)
