"""Access control, input validation, and fee-bound tests."""

import pytest

CONTRACT = "contracts/deposit_guard.py"
FEE_WALLET = "0x1111111111111111111111111111111111111111"
GEN = 10**18


def _deploy(direct_deploy, fee_bps=500):
    return direct_deploy(CONTRACT, FEE_WALLET, fee_bps, sdk_version="v0.2.1")


def test_constructor_rejects_excessive_fee(direct_deploy):
    with pytest.raises(Exception):
        _deploy(direct_deploy, fee_bps=2500)  # > MAX_FEE_BPS (2000)


def test_create_rejects_bad_inputs(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("deposit must be positive"):
        c.create_agreement(to_hex(direct_bob), "x", 0, "https://e.com/b.png", 3600)
    with direct_vm.expect_revert("item description required"):
        c.create_agreement(to_hex(direct_bob), "   ", 1 * GEN, "https://e.com/b.png", 3600)
    with direct_vm.expect_revert("before_url must be a URL"):
        c.create_agreement(to_hex(direct_bob), "lens", 1 * GEN, "ftp://nope", 3600)
    with direct_vm.expect_revert("renter must differ"):
        c.create_agreement(to_hex(direct_alice), "lens", 1 * GEN, "https://e.com/b.png", 3600)


def test_only_renter_can_fund(direct_deploy, direct_vm, direct_alice, direct_bob, direct_charlie, to_hex):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    rid = c.create_agreement(to_hex(direct_bob), "lens", 1 * GEN, "https://e.com/b.png", 3600)
    direct_vm.sender = direct_charlie
    direct_vm.value = 1 * GEN
    with direct_vm.expect_revert("only the renter can fund"):
        c.fund(rid)


def test_fund_requires_minimum_value(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    rid = c.create_agreement(to_hex(direct_bob), "lens", 2 * GEN, "https://e.com/b.png", 3600)
    direct_vm.sender = direct_bob
    direct_vm.value = 1 * GEN  # below the 2 GEN deposit
    with direct_vm.expect_revert("value below required deposit"):
        c.fund(rid)


def test_dispute_requires_funding_and_party(direct_deploy, direct_vm, direct_alice, direct_bob, direct_charlie, to_hex):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    rid = c.create_agreement(to_hex(direct_bob), "lens", 1 * GEN, "https://e.com/b.png", 3600)
    # cannot dispute before funding
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("only funded rentals"):
        c.file_dispute(rid, "https://e.com/a.png", "scratched")
    # fund it
    direct_vm.sender = direct_bob
    direct_vm.value = 1 * GEN
    c.fund(rid)
    # outsider cannot dispute
    direct_vm.sender = direct_charlie
    with direct_vm.expect_revert("only a party can dispute"):
        c.file_dispute(rid, "https://e.com/a.png", "scratched")


def test_refund_blocked_before_deadline(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    rid = c.create_agreement(to_hex(direct_bob), "lens", 1 * GEN, "https://e.com/b.png", 10**9)
    direct_vm.sender = direct_bob
    direct_vm.value = 1 * GEN
    c.fund(rid)
    with direct_vm.expect_revert("rental period not over"):
        c.claim_refund(rid)


def test_unknown_agreement_reverts(direct_deploy, direct_vm, direct_alice):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    with direct_vm.expect_revert("agreement not found"):
        c.get_agreement(999)
