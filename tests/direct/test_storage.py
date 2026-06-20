"""Storage, configuration, and happy-path lifecycle tests."""

CONTRACT = "contracts/deposit_guard.py"
FEE_WALLET = "0x1111111111111111111111111111111111111111"
GEN = 10**18


def _deploy(direct_deploy):
    return direct_deploy(CONTRACT, FEE_WALLET, 500, sdk_version="v0.2.1")


def test_config_and_empty_state(direct_deploy, direct_owner):
    c = _deploy(direct_deploy)
    cfg = c.get_config()
    assert cfg["fee_bps"] == 500
    assert cfg["fee_wallet"].lower() == FEE_WALLET.lower()
    assert c.get_agreements() == []
    stats = c.get_stats()
    assert stats["total_agreements"] == 0
    assert stats["locked_wei"] == "0"


def test_create_and_read_agreement(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    rid = c.create_agreement(
        to_hex(direct_bob), "Canon RF 50mm lens", 2 * GEN,
        "https://example.com/before.png", 7 * 24 * 3600,
    )
    assert rid == 1
    a = c.get_agreement(1)
    assert a["lender"].lower() == to_hex(direct_alice).lower()
    assert a["renter"].lower() == to_hex(direct_bob).lower()
    assert a["item"] == "Canon RF 50mm lens"
    assert a["deposit_wei"] == str(2 * GEN)
    assert a["status"] == "OPEN"
    assert a["deadline"] > a["created_at"]
    assert len(c.get_agreements()) == 1


def test_fund_moves_to_funded(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    rid = c.create_agreement(
        to_hex(direct_bob), "DJI Mini 4 drone", 1 * GEN,
        "https://example.com/before.png", 3600,
    )
    direct_vm.sender = direct_bob
    direct_vm.value = 1 * GEN
    c.fund(rid)
    a = c.get_agreement(rid)
    assert a["status"] == "FUNDED"
    assert a["funded_wei"] == str(1 * GEN)
    assert c.get_stats()["locked_wei"] == str(1 * GEN)


def test_claim_refund_after_deadline(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    rid = c.create_agreement(
        to_hex(direct_bob), "Fender Stratocaster", 1 * GEN,
        "https://example.com/before.png", 1,
    )
    direct_vm.sender = direct_bob
    direct_vm.value = 1 * GEN
    c.fund(rid)
    direct_vm.warp("2099-01-01T00:00:00Z")
    c.claim_refund(rid)
    assert c.get_agreement(rid)["status"] == "RETURNED"
