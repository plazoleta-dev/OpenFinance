"""OF-1812: dónde debería ir un objetivo hoy según su calendario."""

from datetime import UTC, date, datetime
from uuid import UUID

import pytest
from sqlalchemy import update

from openfinance.api.v1 import savings as savings_api
from openfinance.infrastructure.db.models import GoalRow

TODAY = date(2026, 7, 2)


@pytest.fixture(autouse=True)
def july(monkeypatch):
    monkeypatch.setattr(savings_api, "local_today", lambda: TODAY)


def create(client, **body):
    r = client.post("/api/v1/goals", json={"name": "Coche", "target": "1000", **body})
    assert r.status_code == 201, r.text
    return r.json()


def started(session_factory, goal_id: str, on: date) -> None:
    with session_factory() as s:
        s.execute(
            update(GoalRow)
            .where(GoalRow.id == UUID(goal_id))
            .values(created_at=datetime(on.year, on.month, on.day, 10, tzinfo=UTC))
        )
        s.commit()


def listed(client, goal_id: str) -> dict:
    return next(g for g in client.get("/api/v1/goals").json() if g["id"] == goal_id)


class TestExpectedProgress:
    def test_a_new_goal_starts_at_zero(self, as_raul) -> None:
        g = create(as_raul, deadline="2026-12")
        assert g["expected_progress"] == 0

    def test_it_follows_the_calendar_from_the_creation_day(self, as_raul, session_factory) -> None:
        g = create(as_raul, deadline="2026-12", saved="200")
        started(session_factory, g["id"], date(2026, 1, 1))
        got = listed(as_raul, g["id"])
        # 182 de 364 días: debería ir por la mitad y va por el 20 %.
        assert (got["expected_progress"], got["progress"]) == (50, 20)

    def test_without_deadline_it_is_null(self, as_raul) -> None:
        g = create(as_raul)
        assert g["expected_progress"] is None
        assert listed(as_raul, g["id"])["expected_progress"] is None

    def test_past_the_deadline_it_is_100(self, as_raul, session_factory) -> None:
        g = create(as_raul, deadline="2026-03")
        started(session_factory, g["id"], date(2026, 1, 1))
        got = listed(as_raul, g["id"])
        assert (got["expected_progress"], got["on_track"]) == (100, False)

    def test_a_reached_goal_keeps_its_calendar_point(self, as_raul, session_factory) -> None:
        g = create(as_raul, deadline="2026-12", saved="1200")
        started(session_factory, g["id"], date(2026, 1, 1))
        got = listed(as_raul, g["id"])
        assert (got["progress"], got["expected_progress"], got["on_track"]) == (120, 50, True)

    def test_editing_a_goal_does_not_restart_its_calendar(self, as_raul, session_factory) -> None:
        g = create(as_raul, deadline="2026-12")
        started(session_factory, g["id"], date(2026, 1, 1))
        r = as_raul.patch(f"/api/v1/goals/{g['id']}", json={"monthly": "50"})
        assert r.status_code == 200, r.text
        assert r.json()["expected_progress"] == 50
