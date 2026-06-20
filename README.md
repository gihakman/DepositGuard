# DepositGuard

**Trustless deposit protection for peer-to-peer rentals.** DepositGuard locks a
rental security deposit in escrow and lets decentralized AI validators settle
damage disputes from before-and-after photographs — no middleman, no biased
claims desk, no human court.

Built on [GenLayer](https://genlayer.com) and live on the **Testnet Bradbury**.

- **Contract:** [`0x6B19E8808137824031Ef473d4880306AdD754754`](https://explorer-bradbury.genlayer.com/address/0x6B19E8808137824031Ef473d4880306AdD754754)
- **Network:** GenLayer Testnet Bradbury (chain id `4221`, currency `GEN`)

---

## The problem

In peer-to-peer rentals of physical goods — camera gear, drones, power tools,
instruments — damage disputes are the single biggest reason deals fall through.
Lenders fear losing their equipment; renters fear being charged unfairly. The
only options today are centralized platforms with opaque, slow claims desks, or
nothing at all.

A normal smart contract can hold a deposit and release it on a timer, but it
**cannot look at two photos of a lens and decide whether the new scratch is
real damage or just wear**. That judgment is irreducibly subjective.

## Why GenLayer is required

GenLayer validators run vision-capable LLMs and reach **consensus on
subjective outcomes**. DepositGuard puts exactly one decision on-chain — the
part that needs neutral, verifiable judgment:

> Given the before and after photos, is the item damaged beyond normal wear,
> and what fraction of the deposit is a fair deduction?

Each validator independently renders both photos in a headless browser,
inspects them with a vision model, and votes. They agree only when the **damage
verdict matches exactly** and the **deduction is within a bounded tolerance**.
Everything that moves money is plain deterministic code that runs *after*
consensus is reached. No oracle, no centralized backend, no trusted operator.

## How it works

1. **Agree on terms.** The lender opens an agreement naming the renter, the
   deposit, and a *before-rental* photo of the item.
2. **Fund the escrow.** The renter locks the deposit in native GEN. The contract
   holds it — neither party can touch it.
3. **Dispute with evidence.** If the item comes back damaged, either party
   submits an *after-rental* photo and a short statement.
4. **Validators adjudicate.** GenLayer validators render both photos, judge the
   damage by consensus, and the contract settles the split on-chain: the lender
   receives the deduction (minus a protocol fee), the renter is refunded the
   remainder.

If no dispute is filed, the renter reclaims the full deposit once the rental
deadline passes.

## Contract

`contracts/deposit_guard.py` — a single GenLayer intelligent contract.

| Method | Kind | Description |
|---|---|---|
| `create_agreement(renter, item, deposit, before_url, duration_secs)` | write | Lender opens an agreement; returns the id. |
| `fund(agreement_id)` | write · payable | Renter funds the escrow with native GEN. |
| `file_dispute(agreement_id, after_url, statement)` | write | A party submits after-rental evidence. |
| `adjudicate(agreement_id)` | write | Runs vision-consensus and settles the escrow. |
| `claim_refund(agreement_id)` | write | Renter reclaims the deposit after the deadline. |
| `get_agreement(id)` / `get_agreements()` | view | Read one / all agreements. |
| `get_stats()` / `get_config()` | view | Aggregate stats and configuration. |

### Equivalence strategy

Adjudication uses `gl.vm.run_nondet_unsafe(leader_fn, validator_fn)`:

- **Leader** renders both screenshots (`gl.nondet.web.render(..., mode="screenshot")`),
  passes them to a vision model (`gl.nondet.exec_prompt(prompt, images=[before, after])`),
  and parses a structured verdict: `{ damaged, severity, deduction_pct, reasoning }`.
- **Validators** independently re-derive the verdict and compare only the
  **stable decision fields** — the boolean `damaged` flag (exact match) and
  `deduction_pct` (within a ±15 percentage-point tolerance). The free-text
  reasoning is stored but never used for consensus, because two models will
  always word it differently.

Deduction amounts are computed deterministically from the agreed deposit after
consensus, denominated in wei (`u256`). Errors are classified with
`[EXPECTED]` / `[EXTERNAL]` / `[TRANSIENT]` / `[LLM_ERROR]` prefixes so
validators agree on failure paths instead of locking in bad state.

The contract pins a concrete GenVM runner version and never uses `test` /
`latest` aliases.

## Live on-chain activity

Real transactions seeded on Bradbury (`node scripts/seed.mjs`). View any hash at
`https://explorer-bradbury.genlayer.com/tx/<hash>`.

**Agreement #1 — clean return, deposit reclaimed (`RETURNED`)**

| Step | Transaction |
|---|---|
| Create agreement | [`0x7e57792d…fa68055`](https://explorer-bradbury.genlayer.com/tx/0x7e57792d2685ce64e20e7a357eb9293dfa20cde58331e5e1d1e7e7cccfa68055) |
| Fund deposit | [`0x1cbc55f9…04671e1`](https://explorer-bradbury.genlayer.com/tx/0x1cbc55f95c66afe1104c2196fe9857ec9cfdd82e2b0287f29ce9fe71e04671e1) |
| Claim refund | [`0x47910de6…4bb27ed9`](https://explorer-bradbury.genlayer.com/tx/0x47910de677d458efab56886211c8e1f7ea29f98b4bb6ba1aef2469da4bb27ed9) |

**Agreement #3 — disputed, vision-consensus adjudication → no damage, full refund (`RESOLVED`)**

| Step | Transaction |
|---|---|
| Create agreement | [`0x3786e6e2…f147f676`](https://explorer-bradbury.genlayer.com/tx/0x3786e6e2d3f85381e09c420e83f1c66435d8b1c8bbdafa242ada8942f147f676) |
| Fund deposit | [`0x1c8989da…44b101a3`](https://explorer-bradbury.genlayer.com/tx/0x1c8989da0d1a5810402911bd9b407315ec629674e24893a141f386c844b101a3) |
| File dispute | [`0xded7b301…16a500c62`](https://explorer-bradbury.genlayer.com/tx/0xded7b301acf2b5263ebf724d6a79257efd674e28a14ab5781ba3b7316a500c62) |
| **Adjudicate** (validators voted `AGREE`) | [`0xce2a680b…afa86615`](https://explorer-bradbury.genlayer.com/tx/0xce2a680b06d720ab57156a11567cc652dad64f798867d8877176779bafa86615) |

The adjudication leader rendered both photos, ran a vision model, and validators
independently agreed on the verdict: *“The before and after images are virtually
identical with no visible new damage … the renter's statement is accurate.”*

**Agreement #2 — funded dispute, open for adjudication (`DISPUTED`)**

| Step | Transaction |
|---|---|
| Create agreement | [`0xe0606e51…1b003196`](https://explorer-bradbury.genlayer.com/tx/0xe0606e5168bc3cc419641787e3f9d003bad9e878e474303eb8c823b91b003196) |
| Fund deposit | [`0x7c8a120c…b8a8e86b`](https://explorer-bradbury.genlayer.com/tx/0x7c8a120c36a022fc770d50fd895d9bfb565c24a1ebc6c84b14fccf8db8a8e86b) |
| File dispute (cracked screen) | [`0x0545aff4…633fee8e`](https://explorer-bradbury.genlayer.com/tx/0x0545aff4607aed6545f006a0d9af5b4a8104560125da0dc6a6c0acc4633fee8e) |

## Tech stack

- **Intelligent contract:** Python on GenVM (`genlayer` SDK).
- **Frontend:** Vite + React 18 + TypeScript, Framer Motion, Privy wallet login,
  [`genlayer-js`](https://www.npmjs.com/package/genlayer-js) for reads/writes.
- **Tooling:** `genvm-linter` (lint + SDK validation) and `genlayer-test`
  (direct-mode tests) on Python 3.12 via `uv`.

## Local development

### Contract

```bash
uv venv --python 3.12 .venv
uv pip install --python .venv genvm-linter genlayer-test pillow
.venv/bin/genvm-lint check contracts/deposit_guard.py
.venv/bin/pytest tests/direct/ -v
```

The direct-mode tests cover storage, access control, input/fee validation, the
full settlement math, and validator agreement/disagreement (with mocked web and
LLM responses).

### Frontend

```bash
cd frontend
npm install
cp .env.example .env   # set VITE_PRIVY_APP_ID and VITE_CONTRACT_ADDRESS
npm run dev            # or: npm run build
```

## Deploy & seed

```bash
cd scripts && npm install && cd ..
cp .env.example .env    # set ACCOUNT_PRIVATE_KEY (a funded Bradbury account)
node scripts/deploy.mjs  # prints the deployed contract address
node scripts/seed.mjs    # creates real agreements and adjudications
```

Fund a Bradbury account at https://testnet-faucet.genlayer.foundation.

## Deploy the frontend (Cloudflare Pages)

- **Root directory:** `frontend`
- **Build command:** `npm run build`
- **Output directory:** `dist`
- **Environment variables:** `NODE_VERSION=20`, `VITE_PRIVY_APP_ID`,
  `VITE_CONTRACT_ADDRESS`

After the first deploy, add your `*.pages.dev` origin to the Privy dashboard
under **Allowed domains** so wallet login works in production.

## License

[MIT](./LICENSE)
