"""Repositorio de tokens personales de la API (ADR-0027, OF-1701)."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from openfinance.domain.shared.ids import UserId, WorkspaceId
from openfinance.domain.tokens import ApiToken, TokenScope
from openfinance.infrastructure.db.models import ApiTokenRow
from openfinance.infrastructure.db.repositories._common import _as_utc, _flush


def _domain(row: ApiTokenRow) -> ApiToken:
    return ApiToken(
        id=row.id,
        user_id=UserId(row.user_id),
        household_id=WorkspaceId(row.household_id),
        name=row.name,
        scope=TokenScope(row.scope),
        token_hash=row.token_hash,
        created_at=_as_utc(row.created_at),
        expires_at=_as_utc(row.expires_at),
        last_used_at=_as_utc(row.last_used_at) if row.last_used_at else None,
        revoked_at=_as_utc(row.revoked_at) if row.revoked_at else None,
    )


def _count(result: object) -> int:
    return int(getattr(result, "rowcount", 0) or 0)


class SqlApiTokenRepository:
    def __init__(self, session: Session) -> None:
        self._s = session

    def add(self, token: ApiToken) -> None:
        self._s.add(
            ApiTokenRow(
                id=token.id,
                user_id=token.user_id,
                household_id=token.household_id,
                name=token.name,
                scope=token.scope.value,
                token_hash=token.token_hash,
                created_at=token.created_at,
                expires_at=token.expires_at,
            )
        )
        _flush(self._s)

    def by_hash(self, token_hash: str) -> ApiToken | None:
        row = self._s.scalar(select(ApiTokenRow).where(ApiTokenRow.token_hash == token_hash))
        return _domain(row) if row else None

    def for_user(self, user_id: UserId) -> list[ApiToken]:
        rows = self._s.scalars(
            select(ApiTokenRow)
            .where(ApiTokenRow.user_id == user_id, ApiTokenRow.revoked_at.is_(None))
            .order_by(ApiTokenRow.created_at.desc(), ApiTokenRow.id)
        )
        return [_domain(r) for r in rows]

    def touch(self, token_id: UUID, now: datetime) -> None:
        self._s.execute(
            update(ApiTokenRow).where(ApiTokenRow.id == token_id).values(last_used_at=now)
        )

    def revoke(self, user_id: UserId, token_id: UUID, now: datetime) -> bool:
        result = self._s.execute(
            update(ApiTokenRow)
            .where(
                ApiTokenRow.id == token_id,
                ApiTokenRow.user_id == user_id,
                ApiTokenRow.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )
        return _count(result) > 0

    def revoke_for_user(self, user_id: UserId, now: datetime) -> int:
        result = self._s.execute(
            update(ApiTokenRow)
            .where(ApiTokenRow.user_id == user_id, ApiTokenRow.revoked_at.is_(None))
            .values(revoked_at=now)
        )
        return _count(result)

    def revoke_all(self, now: datetime) -> int:
        result = self._s.execute(
            update(ApiTokenRow).where(ApiTokenRow.revoked_at.is_(None)).values(revoked_at=now)
        )
        return _count(result)
