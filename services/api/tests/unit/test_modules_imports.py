"""OF-1901: ``import-linter`` no deja que un módulo use el Core por dentro ni otro módulo.

Copia el paquete a un directorio temporal, le añade módulos que rompen las reglas y pasa
``lint-imports`` con la misma configuración: los contratos tienen que saltar.
"""

import os
import shutil
import subprocess
import sys
from pathlib import Path

API = Path(__file__).resolve().parents[2]


def lint(tmp_path: Path, modules: dict[str, str]) -> subprocess.CompletedProcess[str]:
    shutil.copytree(
        API / "openfinance", tmp_path / "openfinance", ignore=shutil.ignore_patterns("__pycache__")
    )
    shutil.copy(API / "pyproject.toml", tmp_path / "pyproject.toml")
    for name, source in modules.items():
        package = tmp_path / "openfinance" / "modules" / name
        package.mkdir()
        (package / "__init__.py").write_text(source)
    return run_lint(tmp_path)


def run_lint(tmp_path: Path) -> subprocess.CompletedProcess[str]:
    lint_imports = Path(sys.executable).with_name("lint-imports")
    return subprocess.run(
        [str(lint_imports), "--no-cache"],
        cwd=tmp_path,
        env={**os.environ, "PYTHONPATH": str(tmp_path)},
        capture_output=True,
        text=True,
        check=False,
    )


def test_a_well_behaved_module_keeps_every_contract(tmp_path: Path) -> None:
    result = lint(
        tmp_path,
        {
            "good": "from openfinance.modules.sdk import ModuleManifest\n"
            "from openfinance.domain.ledger import Transaction\n",
        },
    )
    assert result.returncode == 0, result.stdout


def test_a_module_that_uses_the_core_from_inside_breaks_the_contract(tmp_path: Path) -> None:
    result = lint(tmp_path, {"bad": "from openfinance.application import categories\n"})
    assert result.returncode != 0
    assert "Un módulo solo importa el SDK y el dominio" in result.stdout
    assert "openfinance.modules.bad -> openfinance.application" in result.stdout


def test_a_module_that_imports_another_module_breaks_the_contract(tmp_path: Path) -> None:
    result = lint(
        tmp_path,
        {"first": "VALUE = 1\n", "second": "from openfinance.modules.first import VALUE\n"},
    )
    assert result.returncode != 0
    assert "Un módulo no importa otro módulo" in result.stdout


def test_the_core_cannot_import_a_module(tmp_path: Path) -> None:
    result = lint(tmp_path, {"first": "VALUE = 1\n"})
    assert result.returncode == 0, result.stdout
    target = tmp_path / "openfinance" / "application" / "categories.py"
    target.write_text("from openfinance.modules.first import VALUE\n" + target.read_text())
    result = run_lint(tmp_path)
    assert result.returncode != 0
    assert "Capas del Core" in result.stdout
