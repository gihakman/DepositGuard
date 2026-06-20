import { useState } from "react";
import { motion } from "framer-motion";

export interface CreateValues {
  renter: string;
  item: string;
  depositGen: string;
  beforeUrl: string;
  durationDays: string;
}

export function CreateModal({
  busy,
  onClose,
  onSubmit,
}: {
  busy: boolean;
  onClose: () => void;
  onSubmit: (v: CreateValues) => void;
}) {
  const [v, setV] = useState<CreateValues>({
    renter: "",
    item: "",
    depositGen: "",
    beforeUrl: "",
    durationDays: "7",
  });
  const set = (k: keyof CreateValues) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setV((s) => ({ ...s, [k]: e.target.value }));

  const valid =
    /^0x[0-9a-fA-F]{40}$/.test(v.renter.trim()) &&
    v.item.trim().length > 0 &&
    Number(v.depositGen) > 0 &&
    /^https?:\/\//.test(v.beforeUrl.trim()) &&
    Number(v.durationDays) > 0;

  return (
    <Shell onClose={onClose} title="New rental agreement" sub="As the lender, set the terms. The renter funds the deposit from their own wallet.">
      <div className="field">
        <label>Renter wallet address</label>
        <input className="mono" placeholder="0x…" value={v.renter} onChange={set("renter")} />
      </div>
      <div className="field">
        <label>Item</label>
        <input placeholder="Canon RF 50mm f/1.2 lens" value={v.item} onChange={set("item")} />
      </div>
      <div className="field-row">
        <div className="field">
          <label>Deposit (GEN)</label>
          <input className="mono" placeholder="2.0" value={v.depositGen} onChange={set("depositGen")} />
        </div>
        <div className="field">
          <label>Rental length (days)</label>
          <input className="mono" placeholder="7" value={v.durationDays} onChange={set("durationDays")} />
        </div>
      </div>
      <div className="field">
        <label>Before-rental photo URL</label>
        <input className="mono" placeholder="https://…/before.jpg" value={v.beforeUrl} onChange={set("beforeUrl")} />
        <div className="hint">A public image URL. Validators render it in a browser and inspect it during adjudication.</div>
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" disabled={!valid || busy} onClick={() => onSubmit(v)}>
          {busy ? <span className="spinner" /> : null}
          Create agreement
        </button>
      </div>
    </Shell>
  );
}

export interface DisputeValues {
  afterUrl: string;
  statement: string;
}

export function DisputeModal({
  item,
  busy,
  onClose,
  onSubmit,
}: {
  item: string;
  busy: boolean;
  onClose: () => void;
  onSubmit: (v: DisputeValues) => void;
}) {
  const [afterUrl, setAfterUrl] = useState("");
  const [statement, setStatement] = useState("");
  const valid = /^https?:\/\//.test(afterUrl.trim());

  return (
    <Shell onClose={onClose} title="File a dispute" sub={`Submit post-rental evidence for “${item}”. Both photos go to validator consensus.`}>
      <div className="field">
        <label>After-rental photo URL</label>
        <input className="mono" placeholder="https://…/after.jpg" value={afterUrl} onChange={(e) => setAfterUrl(e.target.value)} />
        <div className="hint">A public image URL showing the item's returned condition.</div>
      </div>
      <div className="field">
        <label>Statement (optional)</label>
        <textarea rows={3} placeholder="Describe what changed, if anything." value={statement} onChange={(e) => setStatement(e.target.value)} />
      </div>
      <div className="modal-actions">
        <button className="btn btn-ghost" onClick={onClose} disabled={busy}>Cancel</button>
        <button className="btn btn-primary" disabled={!valid || busy} onClick={() => onSubmit({ afterUrl, statement })}>
          {busy ? <span className="spinner" /> : null}
          Submit evidence
        </button>
      </div>
    </Shell>
  );
}

function Shell({
  title,
  sub,
  onClose,
  children,
}: {
  title: string;
  sub: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="overlay" onClick={onClose}>
      <motion.div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: 16, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2 }}
      >
        <h3>{title}</h3>
        <p className="sub">{sub}</p>
        {children}
      </motion.div>
    </div>
  );
}
