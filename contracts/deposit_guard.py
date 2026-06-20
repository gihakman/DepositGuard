# { "Depends": "py-genlayer:1jb45aa8ynh2a9c9xn3b7qqh8sm5q93hwfp7jqmwsfhh8jpz09h6" }
"""DepositGuard — trustless damage adjudication and security-deposit escrow for
peer-to-peer rentals of physical goods.

A lender and a renter agree on a deposit for a rented item. The renter funds the
deposit in native GEN, which the contract holds in escrow. If the item is returned
without issue, the renter reclaims the full deposit after the rental deadline.

If a dispute is filed, GenLayer validators independently render the before/after
photographic evidence in a headless browser, inspect it with a vision LLM, and
reach consensus on two stable decision fields: whether the item is damaged beyond
normal wear, and what fraction of the deposit is a fair deduction. The contract
then settles the escrow deterministically from that consensus outcome.

The subjective, vision-based judgement is the part that genuinely needs GenLayer:
no deterministic smart contract can look at two photographs and decide whether a
lens is scratched. Everything that moves money is deterministic and runs only
after consensus is reached.
"""

from genlayer import *

import json
import re
import typing
from dataclasses import dataclass
from datetime import datetime, timezone

# --- Error classification (compared by validators to decide agreement) --------
ERROR_EXPECTED = "[EXPECTED]"  # business-logic error, deterministic, must match
ERROR_EXTERNAL = "[EXTERNAL]"  # external 4xx, deterministic, must match
ERROR_TRANSIENT = "[TRANSIENT]"  # network/5xx, non-deterministic, both => agree
ERROR_LLM = "[LLM_ERROR]"  # malformed model output, disagree to force rotation

# --- Lifecycle states (stored as plain strings, never enums) ------------------
STATUS_OPEN = "OPEN"  # created, awaiting deposit
STATUS_FUNDED = "FUNDED"  # deposit held in escrow
STATUS_DISPUTED = "DISPUTED"  # evidence submitted, awaiting adjudication
STATUS_RESOLVED = "RESOLVED"  # adjudicated and settled
STATUS_RETURNED = "RETURNED"  # returned to renter, no dispute

MAX_FEE_BPS = 2000  # protocol fee is capped at 20%
PCT_TOLERANCE = 15  # validators accept deduction within +/- 15 percentage points


@allow_storage
@dataclass
class Agreement:
    rid: u256
    lender: Address
    renter: Address
    item: str
    deposit: u256  # agreed deposit, in wei (1 GEN = 1e18 wei)
    funded: u256  # GEN actually received into escrow, in wei
    before_url: str  # baseline ("before rental") evidence, web-renderable
    after_url: str  # post-rental evidence, web-renderable
    renter_statement: str
    deadline: u256  # unix seconds; deposit auto-returnable to renter after this
    status: str
    damaged: bool
    deduction: u256  # amount awarded to lender from the deposit, in wei
    fee: u256  # protocol fee taken from the deduction, in wei
    reasoning: str  # human-readable consensus explanation
    created_at: u256


def _now() -> int:
    return int(datetime.now(timezone.utc).timestamp())


def _parse_json(text: str) -> dict:
    """Best-effort extraction of a JSON object from an LLM text response."""
    if isinstance(text, dict):
        return text
    if not isinstance(text, str):
        raise gl.vm.UserError(f"{ERROR_LLM} model returned non-text: {type(text)}")
    first = text.find("{")
    last = text.rfind("}")
    if first == -1 or last == -1 or last <= first:
        raise gl.vm.UserError(f"{ERROR_LLM} no JSON object in model output")
    blob = text[first : last + 1]
    blob = re.sub(r",(?!\s*?[\{\[\"'\w])", "", blob)  # strip trailing commas
    try:
        return json.loads(blob)
    except Exception:
        raise gl.vm.UserError(f"{ERROR_LLM} unparseable JSON from model")


def _coerce_pct(raw: typing.Any) -> int:
    """Coerce an LLM deduction value into an int percentage in [0, 100]."""
    if raw is None:
        return 0
    try:
        val = int(round(float(str(raw).strip())))
    except (ValueError, TypeError):
        raise gl.vm.UserError(f"{ERROR_LLM} non-numeric deduction: {raw}")
    return max(0, min(100, val))


def _decision(data: dict) -> tuple[bool, int]:
    """Reduce a model response to the two stable consensus fields."""
    if not isinstance(data, dict):
        raise gl.vm.UserError(f"{ERROR_LLM} expected JSON object, got {type(data)}")
    damaged = bool(data.get("damaged", False))
    pct = _coerce_pct(data.get("deduction_pct", data.get("deduction", 0)))
    if not damaged:
        pct = 0  # no damage => no deduction, regardless of model noise
    return damaged, pct


class DepositGuard(gl.Contract):
    owner: Address
    fee_wallet: Address
    fee_bps: u256
    agreement_count: u256
    agreements: TreeMap[u256, Agreement]
    agreement_ids: DynArray[u256]

    def __init__(self, fee_wallet: str, fee_bps: int):
        if fee_bps < 0 or fee_bps > MAX_FEE_BPS:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} fee_bps out of range")
        self.owner = gl.message.sender_address
        self.fee_wallet = Address(fee_wallet)
        self.fee_bps = u256(fee_bps)
        self.agreement_count = u256(0)

    # ------------------------------------------------------------------ writes
    @gl.public.write
    def create_agreement(
        self,
        renter: str,
        item: str,
        deposit: u256,
        before_url: str,
        duration_secs: u256,
    ) -> u256:
        """Lender opens a rental agreement and names the deposit + baseline photo."""
        if int(deposit) <= 0:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} deposit must be positive")
        if not item or not item.strip():
            raise gl.vm.UserError(f"{ERROR_EXPECTED} item description required")
        if not before_url.startswith("http"):
            raise gl.vm.UserError(f"{ERROR_EXPECTED} before_url must be a URL")
        if int(duration_secs) <= 0:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} duration must be positive")

        renter_addr = Address(renter)
        lender = gl.message.sender_address
        if renter_addr == lender:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} renter must differ from lender")

        rid = u256(int(self.agreement_count) + 1)
        self.agreement_count = rid
        now = _now()
        self.agreements[rid] = Agreement(
            rid=rid,
            lender=lender,
            renter=renter_addr,
            item=item,
            deposit=deposit,
            funded=u256(0),
            before_url=before_url,
            after_url="",
            renter_statement="",
            deadline=u256(now + int(duration_secs)),
            status=STATUS_OPEN,
            damaged=False,
            deduction=u256(0),
            fee=u256(0),
            reasoning="",
            created_at=u256(now),
        )
        self.agreement_ids.append(rid)
        return rid

    @gl.public.write.payable
    def fund(self, agreement_id: u256) -> None:
        """Renter funds the escrow with native GEN equal to (or above) the deposit."""
        a = self._require(agreement_id)
        if a.status != STATUS_OPEN:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} agreement not open for funding")
        if gl.message.sender_address != a.renter:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} only the renter can fund")
        value = int(gl.message.value)
        if value < int(a.deposit):
            raise gl.vm.UserError(f"{ERROR_EXPECTED} value below required deposit")
        a.funded = u256(value)
        a.status = STATUS_FUNDED

    @gl.public.write
    def file_dispute(
        self, agreement_id: u256, after_url: str, statement: str
    ) -> None:
        """Either party submits post-rental evidence to open a dispute."""
        a = self._require(agreement_id)
        if a.status != STATUS_FUNDED:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} only funded rentals can be disputed")
        sender = gl.message.sender_address
        if sender != a.lender and sender != a.renter:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} only a party can dispute")
        if not after_url.startswith("http"):
            raise gl.vm.UserError(f"{ERROR_EXPECTED} after_url must be a URL")
        a.after_url = after_url
        a.renter_statement = statement
        a.status = STATUS_DISPUTED

    @gl.public.write
    def adjudicate(self, agreement_id: u256) -> None:
        """Run vision-consensus adjudication and settle the escrow on-chain.

        Validators each render both photos and re-run the vision judgement; they
        agree only when the damage verdict matches exactly and the deduction is
        within a bounded tolerance. Funds move only after consensus, here in the
        deterministic context.
        """
        a = self._require(agreement_id)
        if a.status != STATUS_DISPUTED:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} agreement is not under dispute")

        # Copy storage out before the non-deterministic block (storage is
        # inaccessible inside nondet blocks).
        item = a.item
        before_url = a.before_url
        after_url = a.after_url
        statement = a.renter_statement

        def leader_fn() -> dict:
            before_img = gl.nondet.web.render(before_url, mode="screenshot")
            after_img = gl.nondet.web.render(after_url, mode="screenshot")
            prompt = (
                "You are an impartial adjudicator settling a peer-to-peer rental "
                "deposit dispute. The FIRST image is the item's condition BEFORE "
                "the rental (the agreed baseline). The SECOND image is its "
                "condition AFTER the rental.\n\n"
                f"Item: {item}\n"
                f"Renter's statement: {statement or '(none provided)'}\n\n"
                "Compare the two images. Ignore normal, expected wear and tear "
                "(light dust, minor handling marks). Only count NEW damage that "
                "materially reduces the item's value: scratches, cracks, dents, "
                "stains, or missing parts.\n\n"
                "Respond with ONLY a JSON object, no prose:\n"
                '{"damaged": true|false, '
                '"severity": "none|cosmetic|functional|missing", '
                '"deduction_pct": <integer 0-100, fair deduction as a percentage '
                'of the deposit>, '
                '"reasoning": "<one or two sentences>"}'
            )
            res = gl.nondet.exec_prompt(prompt, images=[before_img, after_img])
            return _parse_json(res)

        def validator_fn(leaders_res: gl.vm.Result) -> bool:
            if not isinstance(leaders_res, gl.vm.Return):
                return self._agree_on_error(leaders_res, leader_fn)
            try:
                mine = leader_fn()
                my_damaged, my_pct = _decision(mine)
                ld_damaged, ld_pct = _decision(leaders_res.calldata)
            except gl.vm.UserError:
                return False
            if my_damaged != ld_damaged:
                return False
            return abs(my_pct - ld_pct) <= PCT_TOLERANCE

        result = gl.vm.run_nondet_unsafe(leader_fn, validator_fn)

        # --- deterministic settlement (post-consensus) ------------------------
        damaged, pct = _decision(result)
        reasoning = str(result.get("reasoning", ""))[:600]

        funded = int(a.funded)
        deposit = int(a.deposit)
        deduction = (deposit * pct) // 100
        if deduction > funded:
            deduction = funded
        fee = (deduction * int(self.fee_bps)) // 10000
        lender_award = deduction - fee
        renter_refund = funded - deduction

        a.damaged = damaged
        a.deduction = u256(deduction)
        a.fee = u256(fee)
        a.reasoning = reasoning
        a.status = STATUS_RESOLVED

        self._pay(self.fee_wallet, fee)
        self._pay(a.lender, lender_award)
        self._pay(a.renter, renter_refund)

    @gl.public.write
    def claim_refund(self, agreement_id: u256) -> None:
        """After the deadline with no dispute, the renter reclaims the full deposit."""
        a = self._require(agreement_id)
        if a.status != STATUS_FUNDED:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} nothing to refund")
        if gl.message.sender_address != a.renter:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} only the renter can reclaim")
        if _now() < int(a.deadline):
            raise gl.vm.UserError(f"{ERROR_EXPECTED} rental period not over")
        refund = int(a.funded)
        a.status = STATUS_RETURNED
        self._pay(a.renter, refund)

    # ------------------------------------------------------------------- views
    @gl.public.view
    def get_agreement(self, agreement_id: u256) -> dict:
        return self._to_dict(self._require(agreement_id))

    @gl.public.view
    def get_agreements(self) -> list:
        return [self._to_dict(self.agreements[rid]) for rid in self.agreement_ids]

    @gl.public.view
    def get_stats(self) -> dict:
        locked = 0
        deducted = 0
        disputed = 0
        resolved = 0
        for rid in self.agreement_ids:
            a = self.agreements[rid]
            if a.status == STATUS_FUNDED or a.status == STATUS_DISPUTED:
                locked += int(a.funded)
            if a.status == STATUS_DISPUTED:
                disputed += 1
            if a.status == STATUS_RESOLVED:
                resolved += 1
                deducted += int(a.deduction)
        return {
            "total_agreements": int(self.agreement_count),
            "open_disputes": disputed,
            "resolved": resolved,
            "locked_wei": str(locked),
            "deducted_wei": str(deducted),
            "fee_bps": int(self.fee_bps),
            "fee_wallet": self.fee_wallet.as_hex,
        }

    @gl.public.view
    def get_config(self) -> dict:
        return {
            "owner": self.owner.as_hex,
            "fee_wallet": self.fee_wallet.as_hex,
            "fee_bps": int(self.fee_bps),
        }

    # --------------------------------------------------------------- internals
    def _require(self, agreement_id: u256) -> Agreement:
        if agreement_id not in self.agreements:
            raise gl.vm.UserError(f"{ERROR_EXPECTED} agreement not found")
        return self.agreements[agreement_id]

    def _pay(self, to: Address, amount: int) -> None:
        if amount > 0:
            gl.get_contract_at(to).emit_transfer(value=u256(amount), on="finalized")

    def _agree_on_error(self, leaders_res: gl.vm.Result, leader_fn) -> bool:
        leader_msg = getattr(leaders_res, "message", "") or ""
        try:
            leader_fn()
            return False  # leader errored, validator succeeded -> disagree
        except gl.vm.UserError as e:
            validator_msg = getattr(e, "message", "") or str(e)
            if validator_msg.startswith(ERROR_EXPECTED) or validator_msg.startswith(
                ERROR_EXTERNAL
            ):
                return validator_msg == leader_msg
            if validator_msg.startswith(ERROR_TRANSIENT) and leader_msg.startswith(
                ERROR_TRANSIENT
            ):
                return True
            return False
        except Exception:
            return False

    def _to_dict(self, a: Agreement) -> dict:
        return {
            "id": int(a.rid),
            "lender": a.lender.as_hex,
            "renter": a.renter.as_hex,
            "item": a.item,
            "deposit_wei": str(int(a.deposit)),
            "funded_wei": str(int(a.funded)),
            "before_url": a.before_url,
            "after_url": a.after_url,
            "renter_statement": a.renter_statement,
            "deadline": int(a.deadline),
            "status": a.status,
            "damaged": bool(a.damaged),
            "deduction_wei": str(int(a.deduction)),
            "fee_wei": str(int(a.fee)),
            "reasoning": a.reasoning,
            "created_at": int(a.created_at),
        }
