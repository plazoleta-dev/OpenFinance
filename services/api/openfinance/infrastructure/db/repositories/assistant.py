"""Repositorios de propuestas y conversaciones del asistente (ADR-0027, OF-1704)."""

from __future__ import annotations

import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from openfinance.domain.assistant import (
    AgentRun,
    Message,
    Role,
    RunStatus,
    ToolAnswer,
    ToolRequest,
)
from openfinance.domain.proposals import (
    ActionExecution,
    ActionProposal,
    Approval,
    Decision,
    ExecutionOutcome,
    ProposalKind,
    ProposalStatus,
)
from openfinance.domain.shared.ids import UserId, WorkspaceId
from openfinance.infrastructure.db.models import (
    ActionExecutionRow,
    ActionProposalRow,
    AgentMessageRow,
    AgentRunRow,
    ApprovalRow,
)
from openfinance.infrastructure.db.repositories._common import _as_utc, _flush


def _maybe_utc(value: datetime | None) -> datetime | None:
    return _as_utc(value) if value is not None else None


def _proposal(row: ActionProposalRow) -> ActionProposal:
    return ActionProposal(
        id=row.id,
        household_id=WorkspaceId(row.household_id),
        created_by=UserId(row.created_by),
        run_id=row.run_id,
        kind=ProposalKind(row.kind),
        arguments=row.arguments,
        summary=row.summary,
        fingerprint=row.fingerprint,
        accounts=tuple(a for a in row.accounts.split(",") if a),
        owner_id=UserId(row.owner_id) if row.owner_id else None,
        status=ProposalStatus(row.status),
        created_at=_as_utc(row.created_at),
        expires_at=_as_utc(row.expires_at),
        decided_by=UserId(row.decided_by) if row.decided_by else None,
        decided_at=_maybe_utc(row.decided_at),
        reason=row.reason,
        operation_id=row.operation_id,
    )


class SqlProposalRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def add(self, proposal: ActionProposal) -> None:
        self._s.add(
            ActionProposalRow(
                id=proposal.id,
                household_id=proposal.household_id,
                created_by=proposal.created_by,
                run_id=proposal.run_id,
                kind=proposal.kind.value,
                arguments=proposal.arguments,
                summary=proposal.summary,
                fingerprint=proposal.fingerprint,
                accounts=",".join(proposal.accounts),
                owner_id=proposal.owner_id,
                status=proposal.status.value,
                created_at=proposal.created_at,
                expires_at=proposal.expires_at,
                decided_by=proposal.decided_by,
                decided_at=proposal.decided_at,
                reason=proposal.reason,
                operation_id=proposal.operation_id,
            )
        )
        _flush(self._s)

    def get(
        self, household_id: WorkspaceId, proposal_id: UUID, lock: bool = False
    ) -> ActionProposal | None:
        row = self._s.get(
            ActionProposalRow, proposal_id, with_for_update=lock, populate_existing=lock
        )
        if row is None or row.household_id != household_id:
            return None
        return _proposal(row)

    def for_household(
        self, household_id: WorkspaceId, since: datetime, limit: int
    ) -> list[ActionProposal]:
        rows = self._s.scalars(
            select(ActionProposalRow)
            .where(
                ActionProposalRow.household_id == household_id,
                ActionProposalRow.created_at >= since,
            )
            .order_by(ActionProposalRow.created_at.desc(), ActionProposalRow.id)
            .limit(limit)
        )
        return [_proposal(r) for r in rows]

    def for_run(self, household_id: WorkspaceId, run_id: UUID) -> list[ActionProposal]:
        rows = self._s.scalars(
            select(ActionProposalRow)
            .where(
                ActionProposalRow.household_id == household_id,
                ActionProposalRow.run_id == run_id,
            )
            .order_by(ActionProposalRow.created_at, ActionProposalRow.id)
        )
        return [_proposal(r) for r in rows]

    def save(self, proposal: ActionProposal) -> None:
        row = self._s.get(ActionProposalRow, proposal.id)
        if row is None:
            return
        row.status = proposal.status.value
        row.decided_by = proposal.decided_by
        row.decided_at = proposal.decided_at
        row.reason = proposal.reason
        row.operation_id = proposal.operation_id
        _flush(self._s)

    def add_approval(self, approval: Approval) -> None:
        self._s.add(
            ApprovalRow(
                id=approval.id,
                proposal_id=approval.proposal_id,
                fingerprint=approval.fingerprint,
                approver_id=approval.approver_id,
                decision=approval.decision.value,
                decided_at=approval.decided_at,
            )
        )
        _flush(self._s)

    def approvals(self, proposal_id: UUID) -> list[Approval]:
        rows = self._s.scalars(
            select(ApprovalRow)
            .where(ApprovalRow.proposal_id == proposal_id)
            .order_by(ApprovalRow.decided_at)
        )
        return [
            Approval(
                r.id,
                r.proposal_id,
                r.fingerprint,
                UserId(r.approver_id),
                Decision(r.decision),
                _as_utc(r.decided_at),
            )
            for r in rows
        ]

    def add_execution(self, execution: ActionExecution) -> None:
        self._s.add(
            ActionExecutionRow(
                id=execution.id,
                proposal_id=execution.proposal_id,
                idempotency_key=execution.idempotency_key,
                started_at=execution.started_at,
                outcome=execution.outcome.value,
                reason=execution.reason,
                operation_id=execution.operation_id,
            )
        )

    def execution(self, idempotency_key: str) -> ActionExecution | None:
        row = self._s.scalar(
            select(ActionExecutionRow).where(ActionExecutionRow.idempotency_key == idempotency_key)
        )
        if row is None:
            return None
        return ActionExecution(
            row.id,
            row.proposal_id,
            row.idempotency_key,
            _as_utc(row.started_at),
            ExecutionOutcome(row.outcome),
            row.reason,
            row.operation_id,
        )


# --- conversaciones ----------------------------------------------------------------------------


def _encode(message: Message) -> str:
    data: dict[str, Any] = {}
    if message.text:
        data["text"] = message.text
    if message.calls:
        data["calls"] = [
            {"id": c.id, "name": c.name, "arguments": c.arguments} for c in message.calls
        ]
    if message.results:
        data["results"] = [
            {"call_id": r.call_id, "name": r.name, "content": r.content, "is_error": r.is_error}
            for r in message.results
        ]
    if message.raw:
        data["raw"] = list(message.raw)
    return json.dumps(data, ensure_ascii=False)


def _decode(role: str, content: str) -> Message:
    data = json.loads(content)
    return Message(
        role=Role(role),
        text=data.get("text", ""),
        calls=tuple(
            ToolRequest(c["id"], c["name"], c.get("arguments") or {}) for c in data.get("calls", [])
        ),
        results=tuple(
            ToolAnswer(r["call_id"], r["name"], r["content"], bool(r["is_error"]))
            for r in data.get("results", [])
        ),
        raw=tuple(data.get("raw", [])),
    )


def _run(row: AgentRunRow, messages: tuple[Message, ...] = ()) -> AgentRun:
    return AgentRun(
        id=row.id,
        household_id=WorkspaceId(row.household_id),
        user_id=UserId(row.user_id),
        title=row.title,
        created_at=_as_utc(row.created_at),
        updated_at=_as_utc(row.updated_at),
        status=RunStatus(row.status),
        tool_calls=row.tool_calls,
        input_tokens=row.input_tokens,
        output_tokens=row.output_tokens,
        messages=messages,
    )


class SqlAgentRunRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def add(self, run: AgentRun) -> None:
        self._s.add(
            AgentRunRow(
                id=run.id,
                household_id=run.household_id,
                user_id=run.user_id,
                title=run.title,
                status=run.status.value,
                tool_calls=run.tool_calls,
                input_tokens=run.input_tokens,
                output_tokens=run.output_tokens,
                created_at=run.created_at,
                updated_at=run.updated_at,
            )
        )
        _flush(self._s)
        self.append(run.id, 0, list(run.messages))

    def _row(self, household_id: WorkspaceId, user_id: UserId, run_id: UUID) -> AgentRunRow | None:
        row = self._s.get(AgentRunRow, run_id)
        if row is None or row.household_id != household_id or row.user_id != user_id:
            return None
        if row.deleted_at is not None:
            return None
        return row

    def get(self, household_id: WorkspaceId, user_id: UserId, run_id: UUID) -> AgentRun | None:
        row = self._row(household_id, user_id, run_id)
        if row is None:
            return None
        messages = self._s.scalars(
            select(AgentMessageRow)
            .where(AgentMessageRow.run_id == run_id)
            .order_by(AgentMessageRow.position)
        )
        return _run(row, tuple(_decode(m.role, m.content) for m in messages))

    def for_user(self, household_id: WorkspaceId, user_id: UserId, limit: int) -> list[AgentRun]:
        rows = self._s.scalars(
            select(AgentRunRow)
            .where(
                AgentRunRow.household_id == household_id,
                AgentRunRow.user_id == user_id,
                AgentRunRow.deleted_at.is_(None),
            )
            .order_by(AgentRunRow.updated_at.desc(), AgentRunRow.id)
            .limit(limit)
        )
        return [_run(r) for r in rows]

    def count_since(self, household_id: WorkspaceId, user_id: UserId, since: datetime) -> int:
        return int(
            self._s.scalar(
                select(func.count())
                .select_from(AgentRunRow)
                .where(
                    AgentRunRow.household_id == household_id,
                    AgentRunRow.user_id == user_id,
                    AgentRunRow.created_at >= since,
                )
            )
            or 0
        )

    def save(self, run: AgentRun) -> None:
        row = self._row(run.household_id, run.user_id, run.id)
        if row is None:
            return
        row.status = run.status.value
        row.tool_calls = run.tool_calls
        row.input_tokens = run.input_tokens
        row.output_tokens = run.output_tokens
        row.updated_at = run.updated_at
        _flush(self._s)

    def append(self, run_id: UUID, start: int, messages: list[Message]) -> None:
        for offset, message in enumerate(messages):
            self._s.add(
                AgentMessageRow(
                    run_id=run_id,
                    position=start + offset,
                    role=message.role.value,
                    content=_encode(message),
                )
            )
        _flush(self._s)

    def delete(self, household_id: WorkspaceId, user_id: UserId, run_id: UUID) -> bool:
        row = self._row(household_id, user_id, run_id)
        if row is None:
            return False
        # el contenido se borra ya; la fila vacía queda hasta la purga para que borrar no
        # devuelva el cupo del día (revisión OF-1705)
        self._s.execute(delete(AgentMessageRow).where(AgentMessageRow.run_id == run_id))
        row.title = ""
        row.deleted_at = datetime.now(UTC)
        _flush(self._s)
        return True

    def purge_before(self, cutoff: datetime) -> int:
        old = select(AgentRunRow.id).where(AgentRunRow.updated_at < cutoff)
        self._s.execute(delete(AgentMessageRow).where(AgentMessageRow.run_id.in_(old)))
        result = self._s.execute(delete(AgentRunRow).where(AgentRunRow.updated_at < cutoff))
        return int(getattr(result, "rowcount", 0) or 0)
