# ruff: noqa: DTZ001  (la hora local del banco no lleva zona)
"""OF-1821: sugerencia de categoría para un gasto sin categoría, solo con lo que ves."""

from datetime import datetime
from uuid import uuid4

from openfinance.domain.ledger import Transaction, TransactionKind
from openfinance.domain.shared import Money
from openfinance.domain.shared.ids import TransactionId
from openfinance.infrastructure.db.repositories import SqlUnitOfWork


def add_tx(
    session_factory,
    account,
    description: str,
    when: datetime,
    *,
    category: str | None = None,
    amount: str = "-20.00",
    kind: TransactionKind = TransactionKind.EXPENSE,
) -> str:
    """Añade un movimiento (con la categoría de serie de ese slug, si se da) y devuelve su id."""
    with session_factory() as s:
        uow = SqlUnitOfWork(s)
        category_id = (
            next(
                c.id
                for c in uow.categories.for_household(account.household_id)
                if c.slug == category
            )
            if category
            else None
        )
        tid = TransactionId(uuid4())
        uow.transactions.add(
            Transaction(
                id=tid,
                household_id=account.household_id,
                account_id=account.id,
                booked_at=when,
                value_date=when.date(),
                description=description,
                amount=Money.of(amount, "EUR"),
                kind=kind,
                category_id=category_id,
            )
        )
        s.commit()
        return str(tid)


def category_id(client, slug: str) -> str:
    return next(c["id"] for c in client.get("/api/v1/categories").json() if c["slug"] == slug)


def suggestion(client, tid: str):
    r = client.get(f"/api/v1/transactions/{tid}/category-suggestion")
    assert r.status_code == 200
    return r.json()


class TestSuggestion:
    def test_the_most_frequent_category_of_the_merchant_with_its_support(
        self, as_raul, seed, session_factory
    ) -> None:
        # En el ejemplo hay dos «Mercadona» de la conjunta en Supermercado.
        tid = add_tx(session_factory, seed.joint, "MERCADONA 0087", datetime(2026, 10, 20, 10))
        got = suggestion(as_raul, tid)
        assert got == {
            "category_id": category_id(as_raul, "super"),
            "count": 2,
            "merchant": "Mercadona",
        }

    def test_no_suggestion_without_support(self, as_raul, seed, session_factory) -> None:
        tid = add_tx(session_factory, seed.joint, "Ferreteria Pepe", datetime(2026, 10, 20, 10))
        assert suggestion(as_raul, tid) is None

    def test_other_uncategorized_ones_do_not_support_anything(
        self, as_raul, seed, session_factory
    ) -> None:
        add_tx(session_factory, seed.joint, "Ikea", datetime(2026, 10, 19, 10))
        tid = add_tx(session_factory, seed.joint, "Ikea", datetime(2026, 10, 20, 10))
        assert suggestion(as_raul, tid) is None

    def test_majority_wins_and_a_tie_goes_to_the_most_recent(
        self, as_raul, seed, session_factory
    ) -> None:
        add_tx(session_factory, seed.joint, "Amazon", datetime(2026, 9, 1, 10), category="hogar")
        add_tx(session_factory, seed.joint, "Amazon", datetime(2026, 10, 1, 10), category="ocio")
        tid = add_tx(session_factory, seed.joint, "Amazon", datetime(2026, 10, 20, 10))
        assert suggestion(as_raul, tid)["category_id"] == category_id(as_raul, "ocio")
        add_tx(session_factory, seed.joint, "Amazon", datetime(2026, 8, 1, 10), category="hogar")
        got = suggestion(as_raul, tid)
        assert (got["category_id"], got["count"]) == (category_id(as_raul, "hogar"), 2)

    def test_counts_every_variant_of_a_merged_merchant(
        self, as_raul, seed, session_factory
    ) -> None:
        add_tx(
            session_factory, seed.joint, "Mercadona Valencia", datetime(2026, 10, 5, 10),
            category="super",
        )  # fmt: skip
        r = as_raul.post(
            "/api/v1/merchants/merge",
            json={"target_key": "MERCADONA", "source_key": "MERCADONA VALENCIA"},
        )
        assert r.status_code == 200
        tid = add_tx(session_factory, seed.joint, "Mercadona Valencia", datetime(2026, 10, 20, 10))
        assert suggestion(as_raul, tid)["count"] == 3

    def test_a_hidden_category_is_not_suggested(self, as_raul, seed, session_factory) -> None:
        super_ = category_id(as_raul, "super")
        assert (
            as_raul.patch(f"/api/v1/categories/{super_}", json={"hidden": True}).status_code == 200
        )
        tid = add_tx(session_factory, seed.joint, "Mercadona", datetime(2026, 10, 20, 10))
        assert suggestion(as_raul, tid) is None


class TestOnlyUncategorizedExpenses:
    def test_none_for_a_categorized_one(self, as_raul, seed, session_factory) -> None:
        tid = add_tx(
            session_factory, seed.joint, "Mercadona", datetime(2026, 10, 20, 10), category="ocio"
        )
        assert suggestion(as_raul, tid) is None

    def test_none_for_an_income(self, as_raul, seed, session_factory) -> None:
        add_tx(
            session_factory, seed.joint, "Mercadona", datetime(2026, 10, 19, 10),
            amount="20.00", kind=TransactionKind.INCOME,
        )  # fmt: skip
        tid = add_tx(
            session_factory, seed.joint, "Mercadona", datetime(2026, 10, 20, 10),
            amount="20.00", kind=TransactionKind.INCOME,
        )  # fmt: skip
        assert suggestion(as_raul, tid) is None

    def test_none_for_a_split_one(self, as_raul, seed, session_factory) -> None:
        tid = add_tx(session_factory, seed.joint, "Mercadona", datetime(2026, 10, 20, 10))
        super_, ocio = category_id(as_raul, "super"), category_id(as_raul, "ocio")
        r = as_raul.put(
            f"/api/v1/transactions/{tid}/split",
            json={
                "parts": [
                    {"category_id": super_, "amount": "-15.00"},
                    {"category_id": ocio, "amount": "-5.00"},
                ]
            },
        )
        assert r.status_code == 200, r.text
        assert suggestion(as_raul, tid) is None


class TestPrivacy:
    def test_never_from_the_partners_personal_account(
        self, as_raul, as_elena, seed, session_factory
    ) -> None:
        for day in (1, 2, 3):
            add_tx(
                session_factory, seed.elena_personal, "Peluqueria", datetime(2026, 10, day, 10),
                category="ocio",
            )  # fmt: skip
        tid = add_tx(session_factory, seed.joint, "Peluqueria", datetime(2026, 10, 20, 10))
        assert suggestion(as_raul, tid) is None
        # Elena sí ve su cuenta: para ella, lo respaldan sus tres movimientos.
        assert suggestion(as_elena, tid)["count"] == 3

    def test_the_partners_personal_account_does_not_sway_the_majority(
        self, as_raul, seed, session_factory
    ) -> None:
        for day in (1, 2, 3, 4, 5):
            add_tx(
                session_factory, seed.elena_personal, "Mercadona", datetime(2026, 10, day, 10),
                category="ocio",
            )  # fmt: skip
        tid = add_tx(session_factory, seed.joint, "Mercadona", datetime(2026, 10, 20, 10))
        got = suggestion(as_raul, tid)
        assert (got["category_id"], got["count"]) == (category_id(as_raul, "super"), 2)

    def test_a_transaction_you_cannot_see_is_not_found(
        self, as_raul, as_ana, seed, session_factory
    ) -> None:
        theirs = add_tx(session_factory, seed.elena_personal, "Peluqueria", datetime(2026, 10, 20))
        ours = add_tx(session_factory, seed.joint, "Mercadona", datetime(2026, 10, 20, 10))
        assert as_raul.get(f"/api/v1/transactions/{theirs}/category-suggestion").status_code == 404
        assert as_ana.get(f"/api/v1/transactions/{ours}/category-suggestion").status_code == 404
        assert as_raul.get(f"/api/v1/transactions/{uuid4()}/category-suggestion").status_code == 404
