"""Vision-consensus adjudication: settlement math and validator agreement."""

import json

import pytest

CONTRACT = "contracts/deposit_guard.py"
FEE_WALLET = "0x1111111111111111111111111111111111111111"
GEN = 10**18

DAMAGED_40 = json.dumps(
    {"damaged": True, "severity": "functional", "deduction_pct": 40,
     "reasoning": "Fresh crack across the front element not present before."}
)
NO_DAMAGE = json.dumps(
    {"damaged": False, "severity": "none", "deduction_pct": 0,
     "reasoning": "Condition matches the baseline; only light dust."}
)


def _deploy(direct_deploy):
    return direct_deploy(CONTRACT, FEE_WALLET, 500, sdk_version="v0.2.1")


def _disputed_agreement(c, direct_vm, alice, bob, to_hex, deposit=2 * GEN):
    direct_vm.sender = alice
    rid = c.create_agreement(to_hex(bob), "Canon RF 50mm lens", deposit,
                             "https://example.com/before.png", 3600)
    direct_vm.sender = bob
    direct_vm.value = deposit
    c.fund(rid)
    direct_vm.sender = bob
    c.file_dispute(rid, "https://example.com/after.png", "Looks fine to me")
    return rid


def _mock_evidence(direct_vm):
    direct_vm.mock_web(r".*", {"status": 200, "body": ""})


def test_adjudicate_damaged_settles_with_fee(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    c = _deploy(direct_deploy)
    rid = _disputed_agreement(c, direct_vm, direct_alice, direct_bob, to_hex)
    _mock_evidence(direct_vm)
    direct_vm.mock_llm(r".*impartial adjudicator.*", DAMAGED_40)

    c.adjudicate(rid)
    a = c.get_agreement(rid)
    assert a["status"] == "RESOLVED"
    assert a["damaged"] is True
    assert a["deduction_wei"] == str((2 * GEN * 40) // 100)   # 0.8 GEN
    assert a["fee_wei"] == str(((2 * GEN * 40) // 100) * 500 // 10000)  # 5% of deduction
    assert "crack" in a["reasoning"].lower()
    stats = c.get_stats()
    assert stats["resolved"] == 1


def test_adjudicate_no_damage_zero_deduction(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    c = _deploy(direct_deploy)
    rid = _disputed_agreement(c, direct_vm, direct_alice, direct_bob, to_hex)
    _mock_evidence(direct_vm)
    direct_vm.mock_llm(r".*impartial adjudicator.*", NO_DAMAGE)

    c.adjudicate(rid)
    a = c.get_agreement(rid)
    assert a["status"] == "RESOLVED"
    assert a["damaged"] is False
    assert a["deduction_wei"] == "0"
    assert a["fee_wei"] == "0"


def test_adjudicate_requires_dispute(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    c = _deploy(direct_deploy)
    direct_vm.sender = direct_alice
    rid = c.create_agreement(to_hex(direct_bob), "lens", 1 * GEN, "https://e.com/b.png", 3600)
    _mock_evidence(direct_vm)
    direct_vm.mock_llm(r".*", DAMAGED_40)
    with direct_vm.expect_revert("not under dispute"):
        c.adjudicate(rid)


def test_validator_agreement_and_disagreement(direct_deploy, direct_vm, direct_alice, direct_bob, to_hex):
    """The leader proposes a 40% deduction; validators re-derive and compare only
    the stable decision fields (damaged flag + deduction within tolerance)."""
    c = _deploy(direct_deploy)
    rid = _disputed_agreement(c, direct_vm, direct_alice, direct_bob, to_hex)
    _mock_evidence(direct_vm)
    direct_vm.mock_llm(r".*impartial adjudicator.*", DAMAGED_40)
    c.adjudicate(rid)

    if not hasattr(direct_vm, "run_validator"):
        pytest.skip("run_validator cheatcode not available in this gltest build")

    def revalidate_with(llm_response) -> bool:
        # Clear stacked mocks so the freshly registered response is the one matched.
        direct_vm.clear_mocks()
        _mock_evidence(direct_vm)
        direct_vm.mock_llm(r".*impartial adjudicator.*", llm_response)
        return direct_vm.run_validator()

    # Same evidence -> agree
    assert revalidate_with(DAMAGED_40) is True

    # Within +/-15 pts (50 vs 40) -> agree
    assert revalidate_with(
        json.dumps({"damaged": True, "deduction_pct": 50, "reasoning": "x"})
    ) is True

    # Far outside tolerance (85 vs 40) -> disagree
    assert revalidate_with(
        json.dumps({"damaged": True, "deduction_pct": 85, "reasoning": "x"})
    ) is False

    # Different damage verdict -> disagree
    assert revalidate_with(NO_DAMAGE) is False
