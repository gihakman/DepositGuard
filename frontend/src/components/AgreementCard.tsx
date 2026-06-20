import { motion } from "framer-motion";

import type { Agreement } from "../lib/genlayer";
import {
  STATUS_META,
  type Status,
  fmtDate,
  shortAddr,
  weiToGen,
} from "../lib/format";
import { explorerAddress } from "../lib/chain";
import { LinkIcon } from "./icons";

interface Props {
  a: Agreement;
  index: number;
  account?: string;
  busy: string | null;
  onFund: (a: Agreement) => void;
  onDispute: (a: Agreement) => void;
  onAdjudicate: (a: Agreement) => void;
  onClaim: (a: Agreement) => void;
}

export function AgreementCard({
  a,
  index,
  account,
  busy,
  onFund,
  onDispute,
  onAdjudicate,
  onClaim,
}: Props) {
  const meta = STATUS_META[(a.status as Status)] ?? STATUS_META.OPEN;
  const me = account?.toLowerCase();
  const isRenter = me && me === a.renter.toLowerCase();
  const isParty = isRenter || (me && me === a.lender.toLowerCase());
  const expired = a.deadline > 0 && Date.now() / 1000 > a.deadline;
  const lockKey = (k: string) => busy === `${k}:${a.id}`;

  return (
    <motion.div
      className="card"
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.4, delay: Math.min(index * 0.05, 0.3) }}
    >
      <div className="card-top">
        <div>
          <h3>{a.item}</h3>
          <span className="card-id mono">Agreement #{a.id}</span>
        </div>
        <span className={`badge ${meta.tone}`}>{meta.label}</span>
      </div>

      <div className="kv">
        <div>
          <div className="k">Deposit</div>
          <div className="val mono">{weiToGen(a.deposit_wei)} GEN</div>
        </div>
        <div>
          <div className="k">{a.status === "OPEN" ? "Due by" : "In escrow"}</div>
          <div className="val mono">
            {a.status === "OPEN" ? fmtDate(a.deadline) : `${weiToGen(a.funded_wei)} GEN`}
          </div>
        </div>
        <div>
          <div className="k">Lender</div>
          <a className="val mono" href={explorerAddress(a.lender)} target="_blank" rel="noreferrer">
            {shortAddr(a.lender)}
          </a>
        </div>
        <div>
          <div className="k">Renter</div>
          <a className="val mono" href={explorerAddress(a.renter)} target="_blank" rel="noreferrer">
            {shortAddr(a.renter)}
          </a>
        </div>
      </div>

      <div className="evidence">
        {a.before_url && (
          <a className="chip" href={a.before_url} target="_blank" rel="noreferrer">
            <LinkIcon /> Before evidence
          </a>
        )}
        {a.after_url && (
          <a className="chip" href={a.after_url} target="_blank" rel="noreferrer">
            <LinkIcon /> After evidence
          </a>
        )}
      </div>

      {a.status === "RESOLVED" && (
        <div className="verdict">
          <span className={`tag ${a.damaged ? "dmg" : "ok"}`}>
            {a.damaged ? "Damage confirmed" : "No damage"}
          </span>
          {a.damaged && (
            <>
              {" · "}
              {weiToGen(a.deduction_wei)} GEN deducted
              {Number(a.fee_wei) > 0 ? ` (incl. ${weiToGen(a.fee_wei)} GEN fee)` : ""}
            </>
          )}
          {a.reasoning && <div style={{ marginTop: 6 }}>“{a.reasoning}”</div>}
        </div>
      )}

      <div className="card-actions">
        {a.status === "OPEN" && (
          <button
            className="btn btn-primary btn-sm"
            disabled={lockKey("fund") || (!!me && !isRenter)}
            onClick={() => onFund(a)}
            title={!!me && !isRenter ? "Only the named renter can fund" : undefined}
          >
            {lockKey("fund") ? <span className="spinner" /> : null}
            Fund deposit
          </button>
        )}
        {a.status === "FUNDED" && (
          <>
            <button
              className="btn btn-ghost btn-sm"
              disabled={lockKey("dispute") || (!!me && !isParty)}
              onClick={() => onDispute(a)}
            >
              File dispute
            </button>
            {isRenter && expired && (
              <button
                className="btn btn-primary btn-sm"
                disabled={lockKey("claim")}
                onClick={() => onClaim(a)}
              >
                {lockKey("claim") ? <span className="spinner" /> : null}
                Claim refund
              </button>
            )}
          </>
        )}
        {a.status === "DISPUTED" && (
          <button
            className="btn btn-primary btn-sm"
            disabled={lockKey("adjudicate")}
            onClick={() => onAdjudicate(a)}
          >
            {lockKey("adjudicate") ? <span className="spinner" /> : null}
            Run adjudication
          </button>
        )}
      </div>
    </motion.div>
  );
}
