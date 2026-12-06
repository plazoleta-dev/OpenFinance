"""El asistente y sus propuestas (ADR-0027, OF-1704). Solo con sesión, nunca con un token."""

from __future__ import annotations

import threading
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Response, status
from pydantic import BaseModel, Field

from openfinance.api.deps import ActorDep, LanguageModelDep, SettingsDep, UowDep
from openfinance.application import assistant, proposals
from openfinance.domain.assistant import MAX_QUESTION, AgentRun, Role
from openfinance.domain.proposals import ActionProposal
from openfinance.domain.workspaces import Actor
from openfinance.infrastructure.db.repositories import SqlUnitOfWork
from openfinance.infrastructure.time import local_today, utc_now

router = APIRouter(prefix="/assistant", tags=["assistant"])

MAX_RUNNING = 3
"""Preguntas al modelo a la vez en toda la instalación. Cada una tiene una conexión a la base de
datos mientras el modelo piensa (minutos): sin tope, unas cuantas agotarían el pool (OF-1705)."""

_lock = threading.Lock()
_running: set[UUID] = set()


@contextmanager
def _one_at_a_time(actor: Actor) -> Iterator[None]:
    """Una pregunta en curso por persona y como mucho ``MAX_RUNNING`` en total."""
    with _lock:
        if actor.user_id in _running:
            raise HTTPException(
                status.HTTP_409_CONFLICT, "Espera a que termine tu pregunta anterior"
            )
        if len(_running) >= MAX_RUNNING:
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "El asistente está ocupado con otras preguntas: prueba en un momento",
            )
        _running.add(actor.user_id)
    try:
        yield
    finally:
        with _lock:
            _running.discard(actor.user_id)


class QuestionIn(BaseModel):
    question: str = Field(min_length=1, max_length=MAX_QUESTION)


class DecisionIn(BaseModel):
    fingerprint: str = Field(
        min_length=64,
        max_length=64,
        description="La huella de la propuesta que has revisado: si no coincide, no se decide",
    )


class ProposalOut(BaseModel):
    id: UUID
    kind: Literal["categorize", "rule", "tag", "budget", "schedule"]
    summary: str
    details: list[str] = Field(
        description="Todo lo que hará, línea a línea, mientras está pendiente de decidir"
    )
    status: Literal[
        "draft",
        "pending_approval",
        "approved",
        "executing",
        "succeeded",
        "rejected",
        "expired",
        "cancelled",
        "failed",
    ]
    fingerprint: str
    created_at: datetime
    expires_at: datetime
    mine: bool = Field(description="Si la pediste tú")
    decided_by_me: bool = Field(description="Si la decidiste tú: solo tú puedes deshacerla")
    can_decide: bool = Field(description="Si puedes aprobarla o rechazarla ahora")
    decided_at: datetime | None
    reason: str | None = Field(description="Por qué falló, si falló")
    operation_id: UUID | None = Field(
        description="Operación del registro de cambios, para deshacer"
    )

    @classmethod
    def of(cls, p: ActionProposal, actor: Actor, uow: SqlUnitOfWork) -> ProposalOut:
        pending = p.status.value == "pending_approval"
        return cls(
            id=p.id,
            kind=p.kind.value,
            summary=p.summary,
            details=proposals.describe(uow, actor, p) if pending else [],
            status=p.status.value,
            fingerprint=p.fingerprint,
            created_at=p.created_at,
            expires_at=p.expires_at,
            mine=p.created_by == actor.user_id,
            decided_by_me=p.decided_by == actor.user_id,
            can_decide=pending and proposals.can_decide(uow, actor, p),
            decided_at=p.decided_at,
            reason=p.reason,
            operation_id=p.operation_id,
        )


class MessageOut(BaseModel):
    role: Literal["user", "assistant"]
    text: str
    tools: list[str] = Field(description="Herramientas que consultó en este paso")


class RunSummaryOut(BaseModel):
    id: UUID
    title: str
    status: Literal["ok", "limit", "error"]
    created_at: datetime
    updated_at: datetime


class RunOut(RunSummaryOut):
    tool_calls: int
    tokens: int
    messages: list[MessageOut]
    proposals: list[ProposalOut]


class AssistantInfoOut(BaseModel):
    enabled: bool
    provider: str | None
    model: str | None
    sends_data_out: bool = Field(
        description="Si las preguntas y los datos consultados salen de la instalación"
    )


def _summary(run: AgentRun) -> RunSummaryOut:
    return RunSummaryOut(
        id=run.id,
        title=run.title,
        status=run.status.value,
        created_at=run.created_at,
        updated_at=run.updated_at,
    )


def _run(run: AgentRun, actor: Actor, uow: SqlUnitOfWork) -> RunOut:
    messages = [
        MessageOut(
            role="user" if m.role is Role.USER else "assistant",
            text=m.text,
            tools=[c.name.replace("_", ".", 1) for c in m.calls],
        )
        for m in run.messages
        if m.role is not Role.TOOL and (m.text or m.calls)
    ]
    found = assistant.run_proposals(uow, actor, run, utc_now())
    return RunOut(
        **_summary(run).model_dump(),
        tool_calls=run.tool_calls,
        tokens=run.tokens,
        messages=messages,
        proposals=[ProposalOut.of(p, actor, uow) for p in found],
    )


@router.get("", response_model=AssistantInfoOut)
def info(_: ActorDep, model: LanguageModelDep) -> AssistantInfoOut:
    """Si el asistente está encendido y con qué modelo, para decir qué sale de casa."""
    if model is None:
        return AssistantInfoOut(enabled=False, provider=None, model=None, sends_data_out=False)
    return AssistantInfoOut(
        enabled=True,
        provider=model.provider,
        model=model.model,
        sends_data_out=model.sends_data_out,
    )


@router.get("/runs", response_model=list[RunSummaryOut])
def list_runs(actor: ActorDep, uow: UowDep) -> list[RunSummaryOut]:
    """Tus conversaciones. Nadie más las ve; se borran a los 90 días."""
    found = assistant.list_runs(uow, actor, utc_now())
    uow.commit()
    return [_summary(r) for r in found]


@router.post("/runs", response_model=RunOut, status_code=status.HTTP_201_CREATED)
def start_run(
    body: QuestionIn, actor: ActorDep, uow: UowDep, model: LanguageModelDep, settings: SettingsDep
) -> RunOut:
    with _one_at_a_time(actor):
        run = assistant.ask(
            uow,
            actor,
            model,
            body.question,
            now=utc_now(),
            today=local_today(),
            token_budget=settings.llm_max_tokens_per_run,
        )
    return _run(run, actor, uow)


@router.get("/runs/{run_id}", response_model=RunOut)
def get_run(run_id: UUID, actor: ActorDep, uow: UowDep) -> RunOut:
    return _run(assistant.get_run(uow, actor, run_id), actor, uow)


@router.post("/runs/{run_id}/messages", response_model=RunOut)
def continue_run(
    run_id: UUID,
    body: QuestionIn,
    actor: ActorDep,
    uow: UowDep,
    model: LanguageModelDep,
    settings: SettingsDep,
) -> RunOut:
    with _one_at_a_time(actor):
        run = assistant.ask(
            uow,
            actor,
            model,
            body.question,
            now=utc_now(),
            today=local_today(),
            token_budget=settings.llm_max_tokens_per_run,
            run_id=run_id,
        )
    return _run(run, actor, uow)


@router.delete("/runs/{run_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_run(run_id: UUID, actor: ActorDep, uow: UowDep) -> Response:
    assistant.delete_run(uow, actor, run_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/proposals", response_model=list[ProposalOut])
def list_proposals(actor: ActorDep, uow: UowDep) -> list[ProposalOut]:
    """Las propuestas de los últimos 30 días que tocan solo lo que ves."""
    return [ProposalOut.of(p, actor, uow) for p in proposals.list_proposals(uow, actor, utc_now())]


@router.post("/proposals/{proposal_id}/approve", response_model=ProposalOut)
def approve(proposal_id: UUID, body: DecisionIn, actor: ActorDep, uow: UowDep) -> ProposalOut:
    """Aprueba y ejecuta. Si algo cambió desde la propuesta, termina en «failed» sin escribir."""
    done = proposals.approve(uow, actor, proposal_id, utc_now(), body.fingerprint)
    return ProposalOut.of(done, actor, uow)


@router.post("/proposals/{proposal_id}/reject", response_model=ProposalOut)
def reject(proposal_id: UUID, body: DecisionIn, actor: ActorDep, uow: UowDep) -> ProposalOut:
    done = proposals.reject(uow, actor, proposal_id, utc_now(), body.fingerprint)
    return ProposalOut.of(done, actor, uow)


@router.post("/proposals/{proposal_id}/cancel", response_model=ProposalOut)
def cancel(proposal_id: UUID, actor: ActorDep, uow: UowDep) -> ProposalOut:
    done = proposals.cancel(uow, actor, proposal_id, utc_now())
    return ProposalOut.of(done, actor, uow)
