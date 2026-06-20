"""Shared fixtures for DepositGuard direct-mode tests.

Direct mode returns an empty body (``b""``) for mocked ``web.render`` screenshot
calls, which makes ``PIL.Image.open`` raise. We wrap it so the empty mock decodes
to a tiny placeholder image, letting the contract pass the (mocked) screenshots
to the (mocked) LLM without the image decoder getting in the way.
"""

import io

import PIL.Image as _PILImage
import pytest

_orig_open = _PILImage.open


def _safe_open(fp, *args, **kwargs):
    try:
        return _orig_open(fp, *args, **kwargs)
    except Exception:
        return _PILImage.new("RGB", (1, 1), (255, 255, 255))


_PILImage.open = _safe_open


def address_hex(account) -> str:
    """Normalize a direct-mode account fixture (raw bytes or Address) to 0x hex."""
    if hasattr(account, "as_hex"):
        return account.as_hex
    if hasattr(account, "address"):
        return address_hex(account.address)
    try:
        return "0x" + bytes(account).hex()
    except Exception:
        return str(account)


@pytest.fixture
def to_hex():
    return address_hex
