"""Publicar y repartir los eventos del Core a los módulos (ADR-0028, OF-1903).

``publish`` anota el evento en la bandeja de salida con el mismo ``UnitOfWork`` que el cambio,
así que se guarda en la misma transacción o no se guarda; si ningún módulo lo recibe en ese
hogar, no se anota nada. ``dispatch`` lo reparte después del ``commit``, cada entrega en su
propia transacción: lo que haga un módulo no deshace el cambio, y un módulo que falla no frena
a los demás.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from contextlib import AbstractContextManager
from dataclasses import dataclass
from datetime import datetime
from uuid import UUID, uuid4

from openfinance.application import extensions
from openfinance.application.errors import NotFoundError
from openfinance.application.ports import UnitOfWork
from openfinance.domain.events import DELIVERED_RETENTION, DomainEvent, Payload
from openfinance.domain.modules import EventName
from openfinance.domain.shared.ids import WorkspaceId
from openfinance.domain.workspaces import Actor

logger = logging.getLogger(__name__)

BATCH = 100
"""Entregas por pasada; lo que quede sale en la siguiente."""

OpenUow = Callable[[], AbstractContextManager[UnitOfWork]]


def publish(
    uow: UnitOfWork,
    household_id: WorkspaceId,
    actor: Actor | None,
    name: EventName,
    payload: Payload,
    now: datetime,
) -> UUID | None:
    """Anota el evento para cada módulo que lo recibe; quien llama hace ``commit``."""
    consumers = extensions.host().consumers(uow, name, household_id)
    if not consumers:
        return None
    event_id = uuid4()
    for consumer in consumers:
        uow.events.add(
            DomainEvent(
                id=uuid4(),
                event_id=event_id,
                consumer=consumer,
                name=name,
                household_id=household_id,
                actor_id=actor.user_id if actor else None,
                payload=payload,
                created_at=now,
            )
        )
    return event_id


@dataclass(frozen=True, slots=True)
class DispatchResult:
    delivered: int
    failed: int


def _actor(uow: UnitOfWork, event: DomainEvent) -> Actor | None:
    """Quien hizo el cambio, con su rol de ahora; ``None`` si ya no está en el hogar."""
    if event.actor_id is None:
        return None
    role = uow.households.role_of(event.household_id, event.actor_id)
    return None if role is None else Actor(event.actor_id, event.household_id, role)


def _deliver(open_uow: OpenUow, event: DomainEvent, now: datetime) -> bool:
    handler = extensions.host().handler(event.consumer)
    try:
        with open_uow() as uow:
            if handler is not None:  # un módulo que ya no está: nada que entregar
                handler.handle(uow, _actor(uow, event), event)
            uow.events.save(event.delivered(now))
            uow.commit()
        return True
    except Exception as exc:  # cualquier fallo del módulo se anota y se reintenta
        logger.warning(
            "El módulo %s no ha podido con el evento %s (%s)",
            event.consumer,
            event.name.value,
            event.event_id,
            exc_info=True,
        )
        with open_uow() as uow:
            uow.events.save(event.failed(f"{type(exc).__name__}: {exc}"))
            uow.commit()
        return False


def dispatch(open_uow: OpenUow, now: datetime) -> DispatchResult:
    """Reparte lo pendiente, los más antiguos primero, y purga lo entregado hace tiempo."""
    delivered = failed = 0
    with open_uow() as uow:
        pending = uow.events.pending(BATCH)
    for event in pending:
        if _deliver(open_uow, event, now):
            delivered += 1
        else:
            failed += 1
    with open_uow() as uow:
        uow.events.purge_delivered_before(now - DELIVERED_RETENTION)
        uow.commit()
    return DispatchResult(delivered, failed)


def stuck(uow: UnitOfWork, household_id: WorkspaceId | None = None) -> list[DomainEvent]:
    """Los que agotaron sus intentos, para que alguien los mire y los reintente."""
    return uow.events.stuck(household_id)


def retry(uow: UnitOfWork, event_id: UUID, household_id: WorkspaceId | None = None) -> DomainEvent:
    """Vuelve a poner en cola una entrega parada (``openfinance events retry``, o quien
    administra el hogar desde Ajustes, Módulos: solo las de su hogar)."""
    event = uow.events.get(event_id)
    if event is not None and household_id is not None and event.household_id != household_id:
        event = None
    if event is None or not event.stuck:
        raise NotFoundError("No hay ninguna entrega parada con ese identificador")
    retried = event.retried()
    uow.events.save(retried)
    uow.commit()
    return retried
