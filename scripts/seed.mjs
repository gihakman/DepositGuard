// Seed real end-to-end activity on a deployed DepositGuard contract.
//   node scripts/seed.mjs
// Lender = deployer (ACCOUNT_PRIVATE_KEY). A fresh renter account is generated
// and funded from the deployer so it can pay deposits + gas.
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import {
  createClient,
  createAccount,
  generatePrivateKey,
} from "genlayer-js";
import { testnetBradbury } from "genlayer-js/chains";
import { TransactionStatus } from "genlayer-js/types";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
dotenv.config({ path: resolve(root, ".env") });

const ADDRESS = process.env.CONTRACT_ADDRESS;
const pk = process.env.ACCOUNT_PRIVATE_KEY;
if (!ADDRESS || !pk) {
  console.error("CONTRACT_ADDRESS and ACCOUNT_PRIVATE_KEY must be set in .env");
  process.exit(1);
}

const GEN = 10n ** 18n;
const DEPOSIT = GEN / 20n; // 0.05 GEN
const RENTER_FUNDING = GEN / 2n; // 0.5 GEN for 3 deposits + gas

const INTACT = "https://commons.wikimedia.org/wiki/Special:FilePath/IPhone_6.jpg";
const CRACKED = "https://commons.wikimedia.org/wiki/Special:FilePath/Cracked_iPhone.jpg";

const lender = createAccount(pk.startsWith("0x") ? pk : `0x${pk}`);
const renterPk = generatePrivateKey();
const renter = createAccount(renterPk);

const lenderClient = createClient({ chain: testnetBradbury, account: lender });
const renterClient = createClient({ chain: testnetBradbury, account: renter });

const explorer = (h) => `https://explorer-bradbury.genlayer.com/tx/${h}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);
const results = [];

async function send(client, functionName, args, value = 0n) {
  const hash = await client.writeContract({
    address: ADDRESS,
    functionName,
    args,
    value,
  });
  const rc = await client.waitForTransactionReceipt({
    hash,
    status: TransactionStatus.ACCEPTED,
    interval: 5000,
    retries: 90,
  });
  const ok = rc?.txExecutionResultName === "FINISHED_WITH_RETURN";
  log(`  ${functionName} → ${ok ? "OK" : rc?.txExecutionResultName} ${explorer(hash)}`);
  results.push({ step: functionName, hash, ok });
  if (!ok) throw new Error(`${functionName} did not finish with return`);
  return hash;
}

async function currentCount() {
  const s = await lenderClient.readContract({ address: ADDRESS, functionName: "get_stats", args: [] });
  return Number(s.total_agreements);
}

async function fundRenter() {
  log(`Funding renter ${renter.address} with 0.5 GEN…`);
  const hash = await lenderClient.sendTransaction({ to: renter.address, value: RENTER_FUNDING });
  for (let i = 0; i < 12; i++) {
    const b = await lenderClient.getBalance({ address: renter.address });
    if (b >= DEPOSIT) { log(`  renter funded (${b} wei)`); return; }
    await sleep(4000);
  }
  throw new Error("renter funding did not confirm");
  void hash;
}

async function createAndFund(item, beforeUrl) {
  await send(lenderClient, "create_agreement", [renter.address, item, DEPOSIT, beforeUrl, 600]);
  const rid = await currentCount();
  await send(renterClient, "fund", [rid], DEPOSIT);
  return rid;
}

async function scenarioReturned() {
  log("\n[1] No-dispute return (short rental, renter reclaims deposit)");
  await send(lenderClient, "create_agreement", [renter.address, "Apple iPhone 6 (boxed)", DEPOSIT, INTACT, 1]);
  const rid = await currentCount();
  await send(renterClient, "fund", [rid], DEPOSIT);
  await sleep(6000); // let the 1s deadline pass
  await send(renterClient, "claim_refund", [rid]);
  log(`  scenario #${rid} → RETURNED`);
}

async function scenarioDamaged() {
  log("\n[2] Damaged dispute → vision adjudication (deduction)");
  const rid = await createAndFund("Apple iPhone 6", INTACT);
  await send(renterClient, "file_dispute", [rid, CRACKED, "Returned with a cracked screen."]);
  log("  adjudicating (validators render both photos + run a vision model)…");
  await send(lenderClient, "adjudicate", [rid]);
  const a = await lenderClient.readContract({ address: ADDRESS, functionName: "get_agreement", args: [rid] });
  log(`  scenario #${rid} → ${a.status} damaged=${a.damaged} deduction=${a.deduction_wei} wei`);
  log(`  reasoning: ${a.reasoning}`);
}

async function scenarioNoDamage() {
  log("\n[3] Disputed but no damage → vision adjudication (full refund)");
  const rid = await createAndFund("Apple iPhone 6", INTACT);
  await send(renterClient, "file_dispute", [rid, INTACT, "Looks identical to me."]);
  log("  adjudicating…");
  await send(lenderClient, "adjudicate", [rid]);
  const a = await lenderClient.readContract({ address: ADDRESS, functionName: "get_agreement", args: [rid] });
  log(`  scenario #${rid} → ${a.status} damaged=${a.damaged} deduction=${a.deduction_wei} wei`);
}

log(`DepositGuard seeding on ${ADDRESS}`);
log(`Lender: ${lender.address}`);
await fundRenter();

for (const [name, fn] of [
  ["returned", scenarioReturned],
  ["damaged", scenarioDamaged],
  ["no-damage", scenarioNoDamage],
]) {
  try {
    await fn();
  } catch (e) {
    log(`  scenario "${name}" stopped: ${String(e.message).slice(0, 200)}`);
  }
}

log("\n=== tx summary ===");
for (const r of results) log(`${r.ok ? "✓" : "✗"} ${r.step}  ${explorer(r.hash)}`);
