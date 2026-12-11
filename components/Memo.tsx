"use client";
import { useState } from "react";
import { Buffer } from "buffer";
import { Connection, PublicKey, TransactionInstruction, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";

if (typeof globalThis !== "undefined") {
  (globalThis as unknown as { Buffer?: typeof Buffer }).Buffer = Buffer;
}
import type { Block, DataSource, Flag, LedgerEntry, Memo, Seg } from "@/lib/types";
import { buildCanonicalString } from "@/lib/canonical";
import { compact, pct, timeAgo } from "@/lib/format";
import { AreaChart } from "./Chart";

const MEMO_PROGRAM_ID = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

type Hot = { hot: string | null; setHot: (id: string | null) => void; pin: (id: string) => void };

export function Fig({ seg, ledger, h }: { seg: { ref: string }; ledger: LedgerEntry[]; h: Hot }) {
  const e = ledger.find((l) => l.id === seg.ref);
  if (!e) return null;
  return (
    <button
      type="button"
      className="fig"
      data-hot={h.hot === e.id}
      title={`${e.label} · ${e.endpoint}`}
      onMouseEnter={() => h.setHot(e.id)}
      onMouseLeave={() => h.setHot(null)}
      onClick={() => h.pin(e.id)}
    >
      {e.display}
      <sup>{e.id.slice(1)}</sup>
    </button>
  );
}

export function Segs({ segs, ledger, h }: { segs: Seg[]; ledger: LedgerEntry[]; h: Hot }) {
  return (
    <>
      {segs.map((s, i) => (typeof s === "string" ? <span key={i}>{s}</span> : <Fig key={i} seg={s} ledger={ledger} h={h} />))}
    </>
  );
}

const TONE = {
  good: "bg-moss/10 text-moss border-moss/30",
  warn: "bg-gold/10 text-gold border-gold/30",
  bad: "bg-brick/10 text-brick border-brick/30",
  neutral: "bg-ink/5 text-ink-2 border-ink/15",
} as const;
const DOT = { high: "bg-brick", med: "bg-gold", low: "bg-moss", info: "bg-ink-3" } as const;
const LEVEL = { high: "Risk", med: "Watch", low: "OK", info: "Note" } as const;

export function SourceBadge({ s }: { s: DataSource }) {
  return s === "live" ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-moss/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-moss">
      <i className="h-1.5 w-1.5 rounded-full bg-moss" /> live
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-gold/15 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-gold">
      <i className="h-1.5 w-1.5 rounded-full bg-gold" /> sample
    </span>
  );
}

function Gauge({ score, tone }: { score: number; tone: keyof typeof TONE }) {
  const col = tone === "good" ? "var(--color-moss)" : tone === "warn" ? "var(--color-gold)" : "var(--color-brick)";
  const r = 15, c = 2 * Math.PI * r;
  return (
    <svg width="40" height="40" viewBox="0 0 40 40" className="-rotate-90">
      <circle cx="20" cy="20" r={r} fill="none" stroke="var(--color-rule)" strokeWidth="3.5" />
      <circle cx="20" cy="20" r={r} fill="none" stroke={col} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={`${(score / 100) * c} ${c}`} />
    </svg>
  );
}

function BlockView({ b, m, h, idx }: { b: Block; m: Memo; h: Hot; idx: number }) {
  const head = (
    <div className="mb-2 flex items-baseline gap-3">
      <span className="font-mono text-[11px] text-ember">{String(idx + 1).padStart(2, "0")}</span>
      <h3 className="font-sans text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-2">{b.heading}</h3>
      <span className="rule-dash h-px flex-1" />
    </div>
  );
  if (b.kind === "p")
    return (
      <section className="rise" style={{ animationDelay: `${idx * 90}ms` }}>
        {head}
        <p className="font-serif text-[17px] leading-[1.75] text-ink">
          <Segs segs={b.segs} ledger={m.ledger} h={h} />
        </p>
      </section>
    );
  if (b.kind === "chart")
    return (
      <section className="rise" style={{ animationDelay: `${idx * 90}ms` }}>
        {head}
        <figure className="rounded-xl border border-rule bg-card p-4">
          <AreaChart data={m.charts[b.coinId] ?? []} />
          <figcaption className="mt-2 border-t border-rule/70 pt-2 font-serif text-[13px] italic text-ink-2">
            Fig. {m.blocks.slice(0, idx + 1).filter((x) => x.kind === "chart").length} — <Segs segs={b.caption} ledger={m.ledger} h={h} />
          </figcaption>
        </figure>
      </section>
    );
  if (b.kind === "table")
    return (
      <section className="rise" style={{ animationDelay: `${idx * 90}ms` }}>
        {head}
        <div className="overflow-hidden rounded-xl border border-rule bg-card">
          <table className="w-full text-[15px]">
            <thead>
              <tr className="border-b border-rule bg-paper-2/60 text-left font-mono text-[11px] uppercase tracking-wider text-ink-2">
                {b.cols.map((c, i) => <th key={i} className="px-4 py-2 font-medium">{c}</th>)}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, i) => (
                <tr key={i} className="border-b border-rule/60 last:border-0">
                  {r.map((s, j) => (
                    <td key={j} className={"px-4 py-2 " + (j === 0 ? "font-sans text-[13px] text-ink-2" : "font-serif")}>
                      {typeof s === "string" ? s : <Fig seg={s} ledger={m.ledger} h={h} />}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  return (
    <section className="rise" style={{ animationDelay: `${idx * 90}ms` }}>
      {head}
      <div className="space-y-2">
        {b.pools.map((v) => (
          <div key={v.pool.address} onMouseEnter={() => h.setHot(v.ref)} onMouseLeave={() => h.setHot(null)} onClick={() => h.pin(v.ref)}
            className={"flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border bg-card px-4 py-2.5 transition " + (h.hot === v.ref ? "border-ember" : "border-rule")}>
            <div className="min-w-[130px]">
              <div className="font-sans text-[14px] font-semibold">{v.pool.name}</div>
              <div className="font-mono text-[10px] uppercase tracking-wider text-ink-3">{v.pool.dex} · {timeAgo(v.pool.createdAt)}</div>
            </div>
            <div className="font-mono text-[12px] text-ink-2">liq <b className="text-ink">{compact(v.pool.liquidity)}</b></div>
            <div className="font-mono text-[12px] text-ink-2">vol <b className="text-ink">{compact(v.pool.vol24)}</b></div>
            <div className={"font-mono text-[12px] " + (v.pool.chg1h >= 0 ? "text-moss" : "text-brick")}>1h {pct(v.pool.chg1h)}</div>
            <div className="ml-auto flex flex-wrap justify-end gap-1">
              {v.flags.length === 0 ? (
                <span className="rounded-full bg-moss/10 px-2 py-0.5 font-mono text-[10px] uppercase text-moss">✓ passes all rules</span>
              ) : v.flags.map((f) => <span key={f} className="rounded-full bg-brick/10 px-2 py-0.5 font-mono text-[10px] text-brick">{f}</span>)}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function FlagList({ flags, m, h }: { flags: Flag[]; m: Memo; h: Hot }) {
  if (!flags.length) return null;
  return (
    <ul className="space-y-1.5">
      {flags.map((f, i) => (
        <li key={i} className="flex items-start gap-2.5 font-sans text-[13.5px] leading-relaxed text-ink-2">
          <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${DOT[f.level]}`} />
          <span className="mt-px w-11 shrink-0 font-mono text-[10px] uppercase tracking-wider text-ink-3">{LEVEL[f.level]}</span>
          <span><Segs segs={f.text} ledger={m.ledger} h={h} /></span>
        </li>
      ))}
    </ul>
  );
}

export function MemoView({ m, h, active, onFocus }: { m: Memo; h: Hot; active: boolean; onFocus: () => void }) {
  const { publicKey, sendTransaction, wallet } = useWallet();
  const { setVisible } = useWalletModal();
  const live = m.sources.length > 0 && m.sources.every((s) => s === "live");
  const [anchoring, setAnchoring] = useState(false);
  const [txSig, setTxSig] = useState<string | null>(null);
  const [customSig, setCustomSig] = useState("");
  const [showVerifyInput, setShowVerifyInput] = useState(false);
  const [anchorErr, setAnchorErr] = useState<string | null>(null);
  const [verifyState, setVerifyState] = useState<"idle" | "checking" | "pending" | "not_found" | "error" | "match" | "mismatch">("idle");

  async function computeCanonicalHash() {
    const canonical = buildCanonicalString(m);
    const hashBuf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
    return Array.from(new Uint8Array(hashBuf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async function handleVerifyAnchor(sigOverride?: string) {
    const targetSig = (sigOverride ?? txSig ?? "").trim();
    if (!targetSig) return;
    setVerifyState("checking");
    try {
      const expected = await computeCanonicalHash();
      const conn = new Connection("https://api.devnet.solana.com", "confirmed");
      const statusRes = await conn.getSignatureStatuses([targetSig]);
      const st = statusRes.value[0];
      if (!st) {
        setVerifyState("not_found");
        return;
      }
      if (st.confirmationStatus !== "confirmed" && st.confirmationStatus !== "finalized") {
        setVerifyState("pending");
        return;
      }
      const tx = await conn.getTransaction(targetSig, { maxSupportedTransactionVersion: 0 });
      if (!tx) {
        setVerifyState("not_found");
        return;
      }
      const logs = (tx.meta?.logMessages ?? []).join("\n");
      setVerifyState(logs.includes(expected) ? "match" : "mismatch");
    } catch {
      setVerifyState("error");
    }
  }

  async function handleAnchorDevnet() {
    if (!publicKey) {
      setAnchorErr("Connect a Solana wallet (Devnet enabled) to anchor proof on-chain.");
      setVisible(true);
      return;
    }

    setAnchoring(true);
    setAnchorErr(null);

    try {
      const payer = publicKey;
      const conn = new Connection("https://api.devnet.solana.com", "confirmed");

      const fullHash = await computeCanonicalHash();
      const memoText = `TailNotes|${m.kind}|score=${m.verdict?.score ?? "na"}|sha256=${fullHash}`;
      const ix = new TransactionInstruction({
        keys: [{ pubkey: payer, isSigner: true, isWritable: false }],
        programId: MEMO_PROGRAM_ID,
        data: Buffer.from(memoText, "utf-8"),
      });

      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
      const messageV0 = new TransactionMessage({
        payerKey: payer,
        recentBlockhash: blockhash,
        instructions: [ix],
      }).compileToV0Message();
      const tx = new VersionedTransaction(messageV0);
      const signature = await sendTransaction(tx, conn);
      await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");
      setTxSig(signature);
    } catch (err) {
      const raw = err instanceof Error ? err.message : "";
      const walletName = wallet?.adapter?.name ?? "This wallet";
      if (/Attempt to debit|insufficient|0x1/i.test(raw)) {
        setAnchorErr("Need free Devnet SOL (faucet.solana.com) to pay Devnet gas.");
      } else if (/devnet|chain|network|unsupported|not supported|blockhash/i.test(raw)) {
        setAnchorErr(`${walletName} may not support Solana Devnet; try Phantom or Solflare with Devnet enabled.`);
      } else if (/reject|cancel|denied/i.test(raw)) {
        setAnchorErr("Transaction cancelled in wallet.");
      } else {
        setAnchorErr(`${walletName} could not submit on Solana Devnet. Use Phantom/Solflare/Backpack on Devnet or verify an existing tx.`);
      }
    } finally {
      setAnchoring(false);
    }
  }

  function handleExportJson() {
    const canonical = buildCanonicalString(m);
    const blob = new Blob([canonical], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tailnotes-audit-${m.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <article onMouseEnter={onFocus} className={"rounded-2xl border bg-card shadow-[0_1px_0_rgba(27,26,20,.04),0_18px_40px_-24px_rgba(27,26,20,.25)] transition " + (active ? "border-ink/25" : "border-rule")}>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-rule px-6 pb-4 pt-5 sm:px-8">
        <div>
          <div className="mb-1 flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.16em] text-ember">
            <span>Memo</span><span className="text-ink-3">·</span><span className="text-ink-3">{m.subtitle}</span>
          </div>
          <h2 className="font-serif text-[28px] font-medium leading-tight tracking-tight sm:text-[32px]">{m.title}</h2>
        </div>
        {m.verdict && (
          <div className={`flex items-center gap-3 rounded-xl border px-3.5 py-2 ${TONE[m.verdict.tone]}`}>
            {m.verdict.score != null && (
              <div className="relative">
                <Gauge score={m.verdict.score} tone={m.verdict.tone} />
                <span className="absolute inset-0 grid place-items-center font-mono text-[11px] font-semibold">{m.verdict.score}</span>
              </div>
            )}
            <div>
              <div className="font-mono text-[9.5px] uppercase tracking-wider opacity-70">{m.kind === "dd" ? "Risk screen" : m.kind === "scout" ? "Screen" : "Read"}</div>
              <div className="font-serif text-[17px] font-semibold leading-tight">{m.verdict.label}</div>
            </div>
          </div>
        )}
      </header>
      <div className="space-y-7 px-6 py-6 sm:px-8">
        {m.blocks.map((b, i) => <BlockView key={i} b={b} m={m} h={h} idx={i} />)}
        {m.flags.length > 0 && (
          <section className="rise rounded-xl border border-dashed border-rule bg-paper/60 p-4" style={{ animationDelay: `${m.blocks.length * 90}ms` }}>
            <div className="mb-2.5 font-sans text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-2">Flags</div>
            <FlagList flags={m.flags} m={m} h={h} />
          </section>
        )}
      </div>
      <footer className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-rule px-6 py-3 font-mono text-[10.5px] text-ink-3 sm:px-8">
        {m.sources.length > 0 && <span className="flex items-center gap-1.5">{live ? <SourceBadge s="live" /> : <SourceBadge s="sample" />}</span>}
        <span>{m.ledger.length} figures · {m.ledger.every((e) => Boolean(e.endpoint)) ? "each linked to endpoint" : `${m.ledger.filter((e) => Boolean(e.endpoint)).length}/${m.ledger.length} linked`}</span>
        {txSig ? (
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`https://explorer.solana.com/tx/${txSig}?cluster=devnet`}
              target="_blank"
              rel="noreferrer"
              className="rounded-full border border-moss/40 bg-moss/10 px-2.5 py-0.5 text-[10px] text-moss hover:underline"
            >
              Anchored on Devnet ↗
            </a>
            <button
              type="button"
              onClick={() => handleVerifyAnchor()}
              disabled={verifyState === "checking"}
              className="rounded-full border border-ink/20 bg-paper px-2.5 py-0.5 text-[10px] text-ink hover:border-ember cursor-pointer"
            >
              {verifyState === "checking"
                ? "Verifying..."
                : verifyState === "match"
                ? "Verified ✓"
                : verifyState === "mismatch"
                ? "Mismatch ✗"
                : verifyState === "pending"
                ? "Pending confirmation..."
                : verifyState === "not_found"
                ? "Tx not found"
                : verifyState === "error"
                ? "RPC error — retry"
                : "Verify Anchor"}
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleAnchorDevnet}
              disabled={anchoring}
              title="Write canonical SHA-256 of Evidence Ledger to Solana Devnet"
              className="rounded-full border border-ink/20 bg-paper px-2.5 py-0.5 text-[10px] text-ink hover:border-ember hover:text-ember disabled:opacity-50 cursor-pointer transition-colors"
            >
              {anchoring ? "Confirming on Devnet..." : "Anchor Audit (Devnet)"}
            </button>
          </div>
        )}
        <button
          type="button"
          onClick={() => setShowVerifyInput((v) => !v)}
          className="rounded-full border border-rule bg-card px-2.5 py-0.5 text-[10px] text-ink-2 hover:text-ink cursor-pointer"
        >
          Verify sig
        </button>
        <button
          type="button"
          onClick={handleExportJson}
          title="Download canonical ledger & verdict JSON for offline SHA-256 verification"
          className="rounded-full border border-rule bg-card px-2.5 py-0.5 text-[10px] text-ink-2 hover:text-ink cursor-pointer"
        >
          Export JSON
        </button>
        {showVerifyInput && (
          <span className="inline-flex items-center gap-1">
            <input
              type="text"
              value={customSig}
              onChange={(e) => setCustomSig(e.target.value)}
              placeholder="Paste Devnet tx sig..."
              className="w-40 rounded border border-rule bg-paper px-2 py-0.5 text-[10px] text-ink outline-none focus:border-ember"
            />
            <button
              type="button"
              onClick={() => handleVerifyAnchor(customSig)}
              className="rounded bg-ink px-2 py-0.5 text-[10px] text-paper cursor-pointer"
            >
              Check
            </button>
            {verifyState !== "idle" && (
              <span className={verifyState === "match" ? "text-moss" : "text-brick"}>
                {verifyState}
              </span>
            )}
          </span>
        )}
        {anchorErr && (
          <span className="inline-flex flex-wrap items-center gap-2 text-brick">
            <span>{anchorErr}</span>
            <a href="https://explorer.solana.com/?cluster=devnet" target="_blank" rel="noreferrer" className="underline hover:text-ember">
              Devnet Explorer ↗
            </a>
          </span>
        )}
        <span className="ml-auto">Powered by CoinGecko API · Solana RPC · not financial advice</span>
      </footer>
    </article>
  );
}
