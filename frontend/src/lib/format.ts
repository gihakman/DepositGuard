const WEI = 1_000_000_000_000_000_000n;

export function weiToGen(wei: string | bigint, dp = 4): string {
  let v: bigint;
  try {
    v = typeof wei === "bigint" ? wei : BigInt(wei || "0");
  } catch {
    return "0";
  }
  const whole = v / WEI;
  const frac = v % WEI;
  if (frac === 0n) return whole.toString();
  const fracStr = frac.toString().padStart(18, "0").slice(0, dp).replace(/0+$/, "");
  return fracStr ? `${whole}.${fracStr}` : whole.toString();
}

export function genToWei(gen: string): bigint {
  const trimmed = (gen || "").trim();
  if (!trimmed || isNaN(Number(trimmed))) return 0n;
  const [whole, frac = ""] = trimmed.split(".");
  const fracPadded = (frac + "0".repeat(18)).slice(0, 18);
  return BigInt(whole || "0") * WEI + BigInt(fracPadded || "0");
}

export function shortAddr(addr: string): string {
  if (!addr || addr.length < 10) return addr || "—";
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`;
}

export type Status = "OPEN" | "FUNDED" | "DISPUTED" | "RESOLVED" | "RETURNED";

export const STATUS_META: Record<Status, { label: string; tone: string }> = {
  OPEN: { label: "Awaiting deposit", tone: "slate" },
  FUNDED: { label: "In escrow", tone: "blue" },
  DISPUTED: { label: "Under adjudication", tone: "amber" },
  RESOLVED: { label: "Settled", tone: "violet" },
  RETURNED: { label: "Returned", tone: "green" },
};

export function fmtDate(unixSeconds: number): string {
  if (!unixSeconds) return "—";
  return new Date(unixSeconds * 1000).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
