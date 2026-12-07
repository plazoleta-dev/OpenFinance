"""OF-1814: la vista previa dice banco, periodo y cuántas filas entran clasificadas."""

from .test_changes_api import category, patch, tx_id
from .test_imports_api import FIXTURE, NEW_ROW, commit, upload


def counts(p: dict) -> tuple[int, int, int, int]:
    return (p["new_count"], p["categorized_count"], p["uncategorized_count"], p["duplicate_count"])


class TestReview:
    def test_reports_bank_and_period(self, as_raul, seed) -> None:
        p = upload(as_raul, seed.joint.id).json()
        assert p["institution"] == "revolut"
        # Las filas pendientes o revertidas no cuentan: el periodo es el de las que entran.
        assert (p["period_start"], p["period_end"]) == ("2026-10-01", "2026-10-10")

    def test_counts_add_up_to_the_new_rows(self, as_raul, seed) -> None:
        p = upload(as_raul, seed.joint.id).json()
        new, categorized, uncategorized, _ = counts(p)
        assert categorized + uncategorized == new == 10
        # Sin reglas: los gastos (Mercadona, dos cafés, cajero, la devolución de Amazon, que es un
        # gasto en positivo, e Iberdrola) quedan sin categoría y el resto entra con su tipo.
        assert uncategorized == sum(
            1 for r in p["rows"] if r["kind"] == "expense" and r["category_id"] is None
        )
        assert uncategorized == 6
        assert not any(r["rule_applied"] for r in p["rows"])

    def test_a_learned_rule_categorizes_and_marks_the_row(self, as_raul, seed) -> None:
        super_id = category(as_raul, "super")
        patch(as_raul, tx_id(as_raul, "Mercadona"), category_id=super_id)
        p = upload(as_raul, seed.joint.id).json()
        row = next(r for r in p["rows"] if r["description"] == "Mercadona")
        assert (row["category_id"], row["rule_applied"]) == (super_id, True)
        assert [r["description"] for r in p["rows"] if r["rule_applied"]] == ["Mercadona"]
        assert counts(p)[:3] == (10, 5, 5)

    def test_a_duplicate_never_counts_as_categorized(self, as_raul, seed) -> None:
        patch(as_raul, tx_id(as_raul, "Mercadona"), category_id=category(as_raul, "super"))
        assert commit(as_raul, upload(as_raul, seed.joint.id).json()["id"]).status_code == 200
        p = upload(as_raul, seed.joint.id, FIXTURE + NEW_ROW).json()
        # Mercadona sigue llevando la regla, pero ya está importado: no suma en ningún contador.
        mercadona = next(r for r in p["rows"] if r["description"] == "Mercadona")
        assert (mercadona["duplicate"], mercadona["rule_applied"]) == (True, True)
        assert counts(p) == (1, 0, 1, 10)
        assert p["period_end"] == "2026-10-12"

    def test_empty_statement_has_no_period(self, as_raul, seed) -> None:
        header = FIXTURE.split(b"\n", 1)[0] + b"\n"
        p = upload(as_raul, seed.joint.id, header).json()
        assert (p["period_start"], p["period_end"]) == (None, None)
        assert counts(p) == (0, 0, 0, 0)


def line_of(p: dict, description: str, duplicate: bool = False) -> int:
    rows = [r for r in p["rows"] if r["description"] == description]
    return next(r["line"] for r in rows if r["duplicate"] == duplicate)


def commit_with(client, import_id: str, *chosen: tuple[int, str]):
    body = {"categories": [{"line": line, "category_id": c} for line, c in chosen]}
    return client.post(f"/api/v1/imports/{import_id}/commit", json=body)


class TestChosenCategories:
    """OF-1815: la categoría elegida en la vista previa se guarda al confirmar."""

    def test_the_chosen_category_is_saved_without_teaching_a_rule(self, as_raul, seed) -> None:
        bills = category(as_raul, "suministros")
        p = upload(as_raul, seed.joint.id).json()
        r = commit_with(as_raul, p["id"], (line_of(p, "Iberdrola, S.A."), bills))
        assert r.status_code == 200
        assert r.json()["created"] == 10
        saved = as_raul.get("/api/v1/transactions", params={"q": "Iberdrola"}).json()
        assert [t["category_id"] for t in saved] == [bills]
        assert as_raul.get("/api/v1/rules").json() == []

    def test_only_new_expenses_can_take_a_category(self, as_raul, seed) -> None:
        bills = category(as_raul, "suministros")
        p = upload(as_raul, seed.joint.id).json()
        r = commit_with(as_raul, p["id"], (line_of(p, "Bizum from Lucia"), bills))
        assert r.status_code == 422
        assert "no es un gasto nuevo" in r.json()["detail"]
        assert commit_with(as_raul, p["id"], (999, bills)).status_code == 422
        # Nada se ha guardado y el lote se puede confirmar después.
        assert commit(as_raul, p["id"]).json()["created"] == 10

    def test_a_duplicate_cannot_take_a_category(self, as_raul, seed) -> None:
        bills = category(as_raul, "suministros")
        commit(as_raul, upload(as_raul, seed.joint.id).json()["id"])
        p = upload(as_raul, seed.joint.id, FIXTURE + NEW_ROW).json()
        line = line_of(p, "Iberdrola, S.A.", duplicate=True)
        assert commit_with(as_raul, p["id"], (line, bills)).status_code == 422

    def test_unknown_or_hidden_categories_are_rejected(self, as_raul, seed) -> None:
        p = upload(as_raul, seed.joint.id).json()
        line = line_of(p, "Mercadona")
        missing = "00000000-0000-0000-0000-000000000000"
        assert commit_with(as_raul, p["id"], (line, missing)).status_code == 404
        super_id = category(as_raul, "super")
        as_raul.patch(f"/api/v1/categories/{super_id}", json={"hidden": True})
        r = commit_with(as_raul, p["id"], (line, super_id))
        assert r.status_code == 422
        assert "oculta" in r.json()["detail"]
