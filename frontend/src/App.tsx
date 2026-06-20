import { useCallback, useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";

import { Logo, GithubIcon, XIcon } from "./components/icons";
import { useWallet } from "./components/Providers";
import { AgreementCard } from "./components/AgreementCard";
import {
  CreateModal,
  DisputeModal,
  type CreateValues,
  type DisputeValues,
} from "./components/Modals";
import {
  fetchAgreements,
  fetchStats,
  writeContract,
  type Agreement,
  type Stats,
} from "./lib/genlayer";
import { genToWei, weiToGen, shortAddr } from "./lib/format";
import {
  CONTRACT_ADDRESS,
  HAS_CONTRACT,
  LINKS,
  explorerAddress,
  explorerTx,
} from "./lib/chain";

interface Toast {
  id: number;
  msg: string;
  tone: "ok" | "err" | "info";
  href?: string;
}

const STEPS = [
  { t: "Agree on terms", d: "The lender opens an agreement naming the renter, the deposit, and a before-rental photo of the item." },
  { t: "Fund the escrow", d: "The renter locks the deposit in native GEN. The contract holds it — neither party can touch it." },
  { t: "Dispute with evidence", d: "If the item comes back damaged, either side submits an after photo and a short statement." },
  { t: "Validators adjudicate", d: "GenLayer validators render both photos, judge the damage, and the contract settles the split on-chain." },
];

function CountUp({ value, decimals = 0, suffix }: { value: number; decimals?: number; suffix?: string }) {
  const reduce = useReducedMotion();
  const [n, setN] = useState(reduce ? value : 0);
  const ref = useRef<number>(0);
  useEffect(() => {
    if (reduce) { setN(value); return; }
    const start = performance.now();
    const from = ref.current;
    const dur = 700;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min((t - start) / dur, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      setN(from + (value - from) * eased);
      if (p < 1) raf = requestAnimationFrame(tick);
      else ref.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduce]);
  return <>{n.toFixed(decimals)}{suffix ?? ""}</>;
}

export default function App() {
  const wallet = useWallet();
  const [agreements, setAgreements] = useState<Agreement[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [disputeFor, setDisputeFor] = useState<Agreement | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const toast = useCallback((msg: string, tone: Toast["tone"] = "info", href?: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, tone, href }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 9000);
  }, []);

  const refresh = useCallback(async () => {
    if (!HAS_CONTRACT) return;
    setLoading(true);
    try {
      // Sequential reads — Bradbury rate-limits gen_call.
      const s = await fetchStats();
      setStats(s);
      const list = await fetchAgreements();
      setAgreements([...list].reverse());
    } catch (e) {
      toast(`Could not load on-chain data: ${(e as Error).message}`, "err");
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void refresh(); }, [refresh]);

  const ensureWallet = useCallback(async () => {
    if (!wallet.configured) {
      toast("Wallet login isn't configured for this deployment yet.", "err");
      return null;
    }
    if (!wallet.authenticated) {
      wallet.login();
      return null;
    }
    const provider = await wallet.getProvider();
    if (!provider || !wallet.address) {
      toast("No wallet provider available. Reconnect and try again.", "err");
      return null;
    }
    return { address: wallet.address as `0x${string}`, provider };
  }, [wallet, toast]);

  const run = useCallback(
    async (key: string, functionName: string, args: unknown[], value?: bigint, after?: () => void) => {
      const w = await ensureWallet();
      if (!w) return;
      setBusy(key);
      try {
        const res = await writeContract({ address: w.address, provider: w.provider, functionName, args, value });
        if (res.ok) {
          toast("Transaction confirmed.", "ok", explorerTx(res.hash));
          after?.();
          await refresh();
        } else {
          toast("Transaction executed but did not finish with a return.", "err", explorerTx(res.hash));
        }
      } catch (e) {
        toast(`Transaction failed: ${(e as Error).message}`, "err");
      } finally {
        setBusy(null);
      }
    },
    [ensureWallet, refresh, toast],
  );

  const onCreate = (v: CreateValues) =>
    run(
      "create",
      "create_agreement",
      [v.renter.trim(), v.item.trim(), genToWei(v.depositGen), v.beforeUrl.trim(), Math.round(Number(v.durationDays) * 86400)],
      undefined,
      () => setShowCreate(false),
    );

  const onFund = (a: Agreement) =>
    run(`fund:${a.id}`, "fund", [a.id], BigInt(a.deposit_wei || "0"));

  const onDispute = (a: Agreement) => setDisputeFor(a);

  const submitDispute = (v: DisputeValues) => {
    const a = disputeFor;
    if (!a) return;
    void run(`dispute:${a.id}`, "file_dispute", [a.id, v.afterUrl.trim(), v.statement], undefined, () => setDisputeFor(null));
  };

  const onAdjudicate = (a: Agreement) => run(`adjudicate:${a.id}`, "adjudicate", [a.id]);
  const onClaim = (a: Agreement) => run(`claim:${a.id}`, "claim_refund", [a.id]);

  const connectLabel = !wallet.configured
    ? "Connect wallet"
    : wallet.authenticated && wallet.address
      ? shortAddr(wallet.address)
      : "Connect wallet";

  return (
    <>
      <nav className="nav">
        <div className="shell nav-inner">
          <div className="brand">
            <Logo />
            <b>DepositGuard</b>
          </div>
          <div className="nav-actions">
            <a className="icon-btn" href={LINKS.github} target="_blank" rel="noreferrer" aria-label="GitHub">
              <GithubIcon />
            </a>
            <a className="icon-btn" href={LINKS.x} target="_blank" rel="noreferrer" aria-label="X">
              <XIcon />
            </a>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => (wallet.authenticated ? wallet.logout() : ensureWallet())}
            >
              {connectLabel}
            </button>
          </div>
        </div>
      </nav>

      <header className="hero shell">
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
          <span className="eyebrow"><span className="dot" /> Live on GenLayer Testnet Bradbury</span>
          <h1>
            Trustless deposit protection for <span className="grad">peer-to-peer rentals</span>
          </h1>
          <p className="lead">
            Lock a rental deposit in escrow, and let decentralized AI validators settle damage
            disputes from before-and-after photos — no middleman, no biased claims desk.
          </p>
          <div className="hero-cta">
            <button className="btn btn-primary" onClick={() => (HAS_CONTRACT ? setShowCreate(true) : toast("Contract address not configured.", "err"))}>
              Start an agreement
            </button>
            <a className="btn btn-ghost" href="#how">How it works</a>
          </div>
        </motion.div>
      </header>

      <main className="shell">
        <section className="stats" aria-label="Network activity">
          <div className="stat">
            <div className="v"><CountUp value={stats?.total_agreements ?? 0} /></div>
            <div className="k">Agreements created</div>
          </div>
          <div className="stat">
            <div className="v">
              <CountUp value={Number(weiToGen(stats?.locked_wei ?? "0"))} decimals={2} /> <small>GEN</small>
            </div>
            <div className="k">Locked in escrow</div>
          </div>
          <div className="stat">
            <div className="v"><CountUp value={stats?.resolved ?? 0} /></div>
            <div className="k">Disputes adjudicated</div>
          </div>
          <div className="stat">
            <div className="v"><CountUp value={(stats?.fee_bps ?? 500) / 100} decimals={1} suffix="%" /></div>
            <div className="k">Protocol fee on deductions</div>
          </div>
        </section>

        <section className="section" id="how">
          <div className="section-head">
            <h2>How DepositGuard works</h2>
            <p>Four steps from handshake to a settled, on-chain outcome.</p>
          </div>
          <div className="steps">
            {STEPS.map((s, i) => (
              <motion.div
                className="step"
                key={s.t}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-40px" }}
                transition={{ duration: 0.4, delay: i * 0.06 }}
              >
                <div className="n mono">{i + 1}</div>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
              </motion.div>
            ))}
          </div>
        </section>

        <section className="section" id="agreements">
          <div className="section-head">
            <div className="row">
              <div>
                <h2>Live agreements</h2>
                <p>Read directly from the contract on Bradbury{loading ? " · refreshing…" : ""}.</p>
              </div>
              <button className="btn btn-primary btn-sm" onClick={() => (HAS_CONTRACT ? setShowCreate(true) : toast("Contract address not configured.", "err"))}>
                + New agreement
              </button>
            </div>
          </div>

          {!HAS_CONTRACT ? (
            <div className="banner">
              <h3>Contract address not set</h3>
              <p>Set <span className="mono">VITE_CONTRACT_ADDRESS</span> to the deployed DepositGuard address to load live data.</p>
            </div>
          ) : agreements.length === 0 ? (
            <div className="banner">
              <h3>{loading ? "Loading agreements…" : "No agreements yet"}</h3>
              <p>{loading ? "Fetching on-chain state." : "Be the first to open a rental agreement."}</p>
            </div>
          ) : (
            <div className="cards">
              {agreements.map((a, i) => (
                <AgreementCard
                  key={a.id}
                  a={a}
                  index={i}
                  account={wallet.address}
                  busy={busy}
                  onFund={onFund}
                  onDispute={onDispute}
                  onAdjudicate={onAdjudicate}
                  onClaim={onClaim}
                />
              ))}
            </div>
          )}

          {HAS_CONTRACT && (
            <p className="notice">
              Contract:{" "}
              <a className="mono" href={explorerAddress(CONTRACT_ADDRESS)} target="_blank" rel="noreferrer">
                {CONTRACT_ADDRESS}
              </a>
            </p>
          )}
        </section>
      </main>

      <footer className="footer">
        <div className="shell footer-inner">
          <div className="brand">
            <Logo size={24} />
            <span className="muted">DepositGuard · settlement layer for rental deposits</span>
          </div>
          <div className="footer-links">
            <a className="icon-btn" href={LINKS.github} target="_blank" rel="noreferrer" aria-label="GitHub"><GithubIcon /></a>
            <a className="icon-btn" href={LINKS.x} target="_blank" rel="noreferrer" aria-label="X"><XIcon /></a>
          </div>
        </div>
      </footer>

      {showCreate && (
        <CreateModal busy={busy === "create"} onClose={() => setShowCreate(false)} onSubmit={onCreate} />
      )}
      {disputeFor && (
        <DisputeModal
          item={disputeFor.item}
          busy={busy === `dispute:${disputeFor.id}`}
          onClose={() => setDisputeFor(null)}
          onSubmit={submitDispute}
        />
      )}

      <div className="toasts">
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            className={`toast ${t.tone === "ok" ? "ok" : t.tone === "err" ? "err" : ""}`}
            initial={{ opacity: 0, x: 30 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0 }}
          >
            <span>
              {t.msg}
              {t.href && (
                <>
                  {" "}
                  <a href={t.href} target="_blank" rel="noreferrer">View on explorer</a>
                </>
              )}
            </span>
          </motion.div>
        ))}
      </div>
    </>
  );
}
