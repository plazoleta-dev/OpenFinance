from collections.abc import Iterator

import pytest

from openfinance.application import extensions


@pytest.fixture(autouse=True)
def _keep_the_extension_host() -> Iterator[None]:
    """Crear una aplicación cambia el host de los puntos de extensión del proceso (OF-1904):
    cada test lo deja como estaba."""
    previous = extensions.host()
    yield
    extensions.use_host(previous)
