import { createClient } from "genlayer-js";
import { testnetBradbury } from "genlayer-js/chains";
import { TransactionStatus } from "genlayer-js/types";

import { BRADBURY_CHAIN_NAME, CONTRACT_ADDRESS } from "./chain";

// genlayer-js ships its own types; we keep our domain types explicit and treat
// the client surface loosely to stay resilient across minor SDK revisions.
type AnyClient = ReturnType<typeof createClient>;

export interface Agreement {
  id: number;
  lender: string;
  renter: string;
  item: string;
  deposit_wei: string;
  funded_wei: string;
  before_url: string;
  after_url: string;
  renter_statement: string;
  deadline: number;
  status: string;
  damaged: boolean;
  deduction_wei: string;
  fee_wei: string;
  reasoning: string;
  created_at: number;
}

export interface Stats {
  total_agreements: number;
  open_disputes: number;
  resolved: number;
  locked_wei: string;
  deducted_wei: string;
  fee_bps: number;
  fee_wallet: string;
}

let readClient: AnyClient | null = null;
function getReadClient(): AnyClient {
  if (!readClient) readClient = createClient({ chain: testnetBradbury });
  return readClient;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function isRateLimit(err: unknown): boolean {
  const msg = String((err as { message?: string })?.message ?? err ?? "").toLowerCase();
  return (
    msg.includes("rate limit") ||
    msg.includes("exceeds defined limit") ||
    msg.includes("429") ||
    msg.includes("too many requests")
  );
}

// Bradbury rate-limits gen_call, so every read goes through a backoff retry and
// callers must invoke these sequentially (never Promise.all).
async function readWithRetry<T>(functionName: string, args: unknown[] = []): Promise<T> {
  const client = getReadClient();
  let attempt = 0;
  const maxAttempts = 6;
  while (true) {
    try {
      return (await client.readContract({
        address: CONTRACT_ADDRESS as `0x${string}`,
        functionName,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        args: args as any,
      })) as T;
    } catch (err) {
      attempt += 1;
      if (attempt >= maxAttempts || !isRateLimit(err)) throw err;
      await sleep(Math.min(800 * 2 ** (attempt - 1), 8000));
    }
  }
}

export async function fetchStats(): Promise<Stats> {
  return readWithRetry<Stats>("get_stats");
}

export async function fetchAgreements(): Promise<Agreement[]> {
  const raw = await readWithRetry<Agreement[]>("get_agreements");
  return (raw ?? []).map((a) => ({ ...a, id: Number(a.id) }));
}

export interface WriteResult {
  hash: string;
  ok: boolean;
}

export interface WriteOptions {
  address: `0x${string}`;
  provider: unknown;
  functionName: string;
  args: unknown[];
  value?: bigint;
}

// Build a wallet-bound client from a Privy EIP-1193 provider, switch the wallet
// to Bradbury, submit, and confirm the execution actually returned.
export async function writeContract(opts: WriteOptions): Promise<WriteResult> {
  // Provider is passed straight into createClient (documented wallet pattern).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client: any = createClient({
    chain: testnetBradbury,
    account: opts.address,
    provider: opts.provider,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any);

  // Switch the wallet to Bradbury (adds the network if absent) before writing.
  await client.connect(BRADBURY_CHAIN_NAME);

  const hash: string = await client.writeContract({
    address: CONTRACT_ADDRESS as `0x${string}`,
    functionName: opts.functionName,
    args: opts.args,
    value: opts.value ?? 0n,
  });

  const receipt: { txExecutionResultName?: string } =
    await client.waitForTransactionReceipt({
      hash,
      status: TransactionStatus.ACCEPTED,
    });

  const ok = receipt?.txExecutionResultName === "FINISHED_WITH_RETURN";
  return { hash, ok };
}
