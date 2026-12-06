"""Propuestas de acción y su aprobación por una persona (ADR-0005, ADR-0027, OF-1704).

Una propuesta describe **una** operación interna y deshacible (operación + argumentos) y queda
fijada por su huella: el SHA-256 de su JSON canónico. Es inmutable; solo cambia su estado. Una
aprobación autoriza esa huella una sola vez y caduca con la propuesta.
"""

from __future__ import annotations

import hashlib
import json
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timedelta
from enum import StrEnum
from typing import Any
from uuid import UUID

from openfinance.domain.shared.ids import UserId, WorkspaceId

PROPOSAL_LIFETIME = timedelta(hours=24)
MAX_SUMMARY = 300
MAX_REASON = 300
EXECUTE_ACTION = "proposal.execute"
"""Tipo de la operación del registro de cambios que deja cada propuesta ejecutada."""


class ProposalError(ValueError):
    pass


class ProposalKind(StrEnum):
    """Lo único que se puede proponer en 1.0: todo interno y todo deshacible."""

    CATEGORIZE = "categorize"
    """Poner una categoría a uno o varios gastos."""
    RULE = "rule"
    """Crear una regla con condiciones (ADR-0020)."""
    TAG = "tag"
    """Añadir una etiqueta a uno o varios movimientos."""
    BUDGET = "budget"
    """Crear el presupuesto mensual de una categoría que no tiene."""
    SCHEDULE = "schedule"
    """Crear un pago programado."""


class ProposalStatus(StrEnum):
    DRAFT = "draft"
    PENDING = "pending_approval"
    APPROVED = "approved"
    EXECUTING = "executing"
    SUCCEEDED = "succeeded"
    REJECTED = "rejected"
    EXPIRED = "expired"
    CANCELLED = "cancelled"
    FAILED = "failed"

    @property
    def is_final(self) -> bool:
        return self in _FINAL


_FINAL = frozenset(
    {
        ProposalStatus.SUCCEEDED,
        ProposalStatus.REJECTED,
        ProposalStatus.EXPIRED,
        ProposalStatus.CANCELLED,
        ProposalStatus.FAILED,
    }
)

_TRANSITIONS: dict[ProposalStatus, frozenset[ProposalStatus]] = {
    ProposalStatus.DRAFT: frozenset({ProposalStatus.PENDING, ProposalStatus.CANCELLED}),
    ProposalStatus.PENDING: frozenset(
        {
            ProposalStatus.APPROVED,
            ProposalStatus.REJECTED,
            ProposalStatus.EXPIRED,
            ProposalStatus.CANCELLED,
        }
    ),
    ProposalStatus.APPROVED: frozenset({ProposalStatus.EXECUTING, ProposalStatus.EXPIRED}),
    ProposalStatus.EXECUTING: frozenset({ProposalStatus.SUCCEEDED, ProposalStatus.FAILED}),
}


def can_move(current: ProposalStatus, target: ProposalStatus) -> bool:
    return target in _TRANSITIONS.get(current, frozenset())


class Decision(StrEnum):
    APPROVED = "approved"
    REJECTED = "rejected"


def canonical(arguments: Mapping[str, Any]) -> str:
    """JSON canónico: claves ordenadas, sin espacios, UTF-8 tal cual."""
    return json.dumps(arguments, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def fingerprint(household_id: WorkspaceId, kind: ProposalKind, arguments: str) -> str:
    """La huella de lo que se aprueba: hogar, operación y argumentos canónicos."""
    payload = canonical(
        {"household": str(household_id), "kind": kind.value, "arguments": arguments}
    )
    return hashlib.sha256(payload.encode()).hexdigest()


@dataclass(frozen=True, slots=True)
class ActionProposal:
    id: UUID
    household_id: WorkspaceId
    created_by: UserId
    run_id: UUID | None
    kind: ProposalKind
    arguments: str
    """JSON canónico de los argumentos, con el estado esperado de cada recurso."""
    summary: str
    """Qué hará, en palabras, para quien decide."""
    fingerprint: str
    accounts: tuple[str, ...]
    """Cuentas que toca: solo quien las ve todas la ve y la decide."""
    owner_id: UserId | None
    """Si toca algo personal, la única persona que puede aprobarla."""
    status: ProposalStatus
    created_at: datetime
    expires_at: datetime
    decided_by: UserId | None = None
    decided_at: datetime | None = None
    reason: str | None = None
    """Por qué falló, si falló."""
    operation_id: UUID | None = None
    """Operación del registro de cambios que dejó al ejecutarse, para deshacerla."""

    def __post_init__(self) -> None:
        if not self.summary.strip() or len(self.summary) > MAX_SUMMARY:
            raise ProposalError("Una propuesta necesita un resumen corto")
        if self.expires_at <= self.created_at:
            raise ProposalError("Una propuesta caduca después de crearse")

    def expired(self, now: datetime) -> bool:
        return now >= self.expires_at

    def matches(self) -> bool:
        """La huella sigue correspondiendo a la operación y los argumentos guardados."""
        return self.fingerprint == fingerprint(self.household_id, self.kind, self.arguments)

    def parsed(self) -> dict[str, Any]:
        value = json.loads(self.arguments)
        if not isinstance(value, dict):
            raise ProposalError("Argumentos no válidos")
        return value


@dataclass(frozen=True, slots=True)
class Approval:
    id: UUID
    proposal_id: UUID
    fingerprint: str
    approver_id: UserId
    decision: Decision
    decided_at: datetime


class ExecutionOutcome(StrEnum):
    SUCCEEDED = "succeeded"
    FAILED = "failed"


@dataclass(frozen=True, slots=True)
class ActionExecution:
    """Un intento de ejecutar una propuesta aprobada. La clave impide repetirla."""

    id: UUID
    proposal_id: UUID
    idempotency_key: str
    started_at: datetime
    outcome: ExecutionOutcome
    reason: str | None
    operation_id: UUID | None


def idempotency_key(proposal_id: UUID, print_: str) -> str:
    return f"{proposal_id}:{print_}"
