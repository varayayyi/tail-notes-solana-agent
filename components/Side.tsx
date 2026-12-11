"use client";
import { useEffect, useRef, useState } from "react";
import type { Coin, DataSource, LedgerEntry, Pool, Step } from "@/lib/types";
import { clock, compact, pct, timeAgo, usd } from "@/lib/format";
import { Spark } from "./Chart";
import { SourceBadge } from "./Memo";

export function Avatar({ c, size = 28 }: { c: Pick<Coin, "image" | "symbol">; size?: number }) {
  return c.image ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={c.image} alt="" width={size} height={size} className="shrink-0 rounded-full bg-paper-2" style={{ width: size, height: size }} />
  ) : (
    <span className="grid shrink-0 place-items-center rounded-full bg-ink font-mono text-[10px] font-semibold text-paper" style={{ width: size, height: size }}>{c.symbol.slice(0, 2)}</span>
  );
}

export function Tape({ coins, source, onPick, loading }: { coins: Coin[]; source: DataSource | null; onPick: (c: Coin) => void; loading: boolean }) {
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const visible = q ? coins.filter((c) => c.symbol.toLowerCase().includes(q) || c.name.toLowerCase().includes(q)) : coins;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pb-2 pt-4">
        <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-ink-2">The tape ({coins.length})</div>
        {source && <SourceBadge s={source} />}
      </div>
      <div className="px-4 pb-2 font-serif text-[12px] italic leading-snug text-ink-3">Solana long-tail tokens (rank #120–#3000). Click any to open a memo.</div>
      <div className="px-3 pb-2">
        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Search 100+ Solana tokens..."
          className="w-full rounded-lg border border-rule bg-card px-2.5 py-1.5 font-mono text-[11px] text-ink placeholder:text-ink-3 focus:border-ember focus:outline-none"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {loading && Array.from({ length: 9 }).map((_, i) => <div key={i} className="mx-2 my-2 h-9 animate-pulse rounded-lg bg-paper-2" />)}
        {visible.map((c) => {
          const up = c.chg24 >= 0;
          return (
            <button key={c.id} onClick={() => onPick(c)} className="group flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition hover:bg-paper-2/80">
              <Avatar c={c} size={26} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-1.5">
                  <span className="font-sans text-[13px] font-semibold">{c.symbol}</span>
                  <span className="truncate font-sans text-[11px] text-ink-3">{c.name}</span>
                </div>
                <div className="font-mono text-[11px] text-ink-2">{usd(c.price)}</div>
              </div>
              <Spark data={c.spark.filter((_, i) => i % 4 === 0)} up={(c.chg7d ?? c.chg24) >= 0} w={54} h={22} />
              <div className={"w-[52px] text-right font-mono text-[11.5px] font-medium " + (up ? "text-moss" : "text-brick")}>{pct(c.chg24)}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Ledger({ entries, hot, pinned, setHot }: { entries: LedgerEntry[]; hot: string | null; pinned: string | null; setHot: (id: string | null) => void }) {
  const refs = useRef<Record<string, HTMLDivElement | null>>({});
  useEffect(() => {
    if (pinned && refs.current[pinned]) refs.current[pinned]!.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [pinned]);
  if (!entries.length)
    return (
      <div className="px-5 py-10 text-center">
        <div className="mx-auto mb-3 grid h-10 w-10 place-items-center rounded-full border border-dashed border-ink-3 font-mono text-ink-3">§</div>
        <p className="font-serif text-[14px] italic leading-relaxed text-ink-3">The evidence ledger fills in as the agent works. Every figure in a memo lands here with its endpoint and timestamp.</p>
      </div>
    );
  return (
    <div className="space-y-1.5 px-3 pb-6">
      {entries.map((e) => {
        const on = hot === e.id || pinned === e.id;
        return (
          <div
            key={e.id}
            ref={(el) => { refs.current[e.id] = el; }}
            onMouseEnter={() => setHot(e.id)}
            onMouseLeave={() => setHot(null)}
            className={"rounded-lg border px-3 py-2 transition " + (on ? "border-ember bg-card shadow-sm" : "border-transparent hover:border-rule hover:bg-card/70")}
          >
            <div className="flex items-center gap-2">
              <span className="rounded bg-ink px-1.5 py-px font-mono text-[10px] font-semibold text-paper">{e.id}</span>
              <span className="min-w-0 flex-1 truncate font-sans text-[12px] text-ink-2">{e.label}</span>
              <span className="font-mono text-[13px] font-semibold">{e.display}</span>
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono text-[10px] leading-snug text-ink-3">
              <span className="min-w-0 flex-1 break-all">GET {e.endpoint}</span>
              <span className="shrink-0">{clock(e.fetchedAt)}</span>
              {e.source === "sample" && <span className="shrink-0 rounded bg-gold/15 px-1 text-gold">SAMPLE</span>}
              {e.url && <a href={e.url} target="_blank" rel="noreferrer" className="shrink-0 text-ember hover:underline">↗</a>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function FreshPools({ pools, source, loading }: { pools: Pool[]; source: DataSource | null; loading: boolean }) {
  return (
    <div className="px-3 pb-6">
      <div className="flex items-center justify-between px-2 pb-2">
        <p className="font-serif text-[12.5px] italic text-ink-3">Newest Solana pools — ask “scout new pools” to screen them.</p>
        {source && <SourceBadge s={source} />}
      </div>
      {loading && Array.from({ length: 5 }).map((_, i) => <div key={i} className="my-1.5 h-12 animate-pulse rounded-lg bg-paper-2" />)}
      {pools.slice(0, 8).map((p) => (
        <a key={p.address} href={`https://www.geckoterminal.com/solana/pools/${p.address}`} target="_blank" rel="noreferrer" className="block rounded-lg px-2.5 py-2 hover:bg-card">
          <div className="flex items-center justify-between">
            <span className="font-sans text-[13px] font-semibold">{p.name}</span>
            <span className="font-mono text-[10px] text-ink-3">{timeAgo(p.createdAt)}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-3 font-mono text-[11px] text-ink-2">
            <span>liq {compact(p.liquidity)}</span><span>vol {compact(p.vol24)}</span>
            <span className={p.chg24 >= 0 ? "text-moss" : "text-brick"}>{pct(p.chg24, 0)}</span>
            <span className="ml-auto uppercase text-ink-3">{p.dex}</span>
          </div>
        </a>
      ))}
    </div>
  );
}

export type BriefResponse = {
  available: boolean;
  reason?: string;
  history?: Array<{
    generatedAt: string;
    trigger?: "cron" | "manual";
    totalScreened: number;
    counts: { pass: number; wait: number; fail: number };
  }>;
  brief?: {
    generatedAt: string;
    trigger?: "cron" | "manual";
    endpoint: string;
    totalScreened: number;
    counts: { pass: number; wait: number; fail: number };
    picked: Array<{
      name: string;
      dex: string;
      address: string;
      liquidity: number;
      vol24: number;
      risk: number;
      status: "pass" | "wait" | "fail";
      flags: string[];
    }>;
    dropped: Array<{ name: string; address: string; why: string[] }>;
  };
};

export function DailyBriefPanel({ data, loading }: { data: BriefResponse | null; loading: boolean }) {
  if (loading) {
    return (
      <div className="space-y-2 px-4 pb-6">
        {Array.from({ length: 4 }).map((_, i) => <div key={i} className="h-14 animate-pulse rounded-lg bg-paper-2" />)}
      </div>
    );
  }
  if (!data?.available || !data.brief) {
    return (
      <div className="px-4 py-6">
        <div className="rounded-xl border border-dashed border-rule bg-card p-4 font-sans text-[12.5px] leading-relaxed text-ink-2">
          <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-ember">Autonomous Cron · ~06:00 WIB</div>
          {data?.reason || "First autonomous Daily Brief is scheduled around 06:00 WIB (23:00 UTC) with zero human input."}
        </div>
      </div>
    );
  }
  const b = data.brief;
  const wibTime = new Date(b.generatedAt).toLocaleTimeString("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit" });
  const hist = data.history ?? [];
  const triggerLabel = b.trigger === "cron" ? "no human input (cron)" : "manual run";
  return (
    <div className="space-y-3 px-3 pb-6">
      <div className="rounded-xl border border-moss/30 bg-moss/10 px-3 py-2 font-mono text-[10px] text-moss">
        Generated {wibTime} WIB · {triggerLabel} · {b.counts.pass} pass / {b.counts.wait} wait / {b.counts.fail} fail
      </div>
      {b.picked.length === 0 && (
        <div className="rounded-lg border border-dashed border-rule px-3 py-2 font-mono text-[10.5px] text-ink-2">
          All {b.totalScreened} screened pools hit hard safety flags in this run.
        </div>
      )}
      {b.picked.map((p) => (
        <a key={p.address} href={`https://www.geckoterminal.com/solana/pools/${p.address}`} target="_blank" rel="noreferrer" className="block rounded-lg border border-rule bg-card px-3 py-2 hover:border-ember">
          <div className="flex items-center justify-between">
            <span className="font-sans text-[13px] font-semibold">{p.name}</span>
            <span className="font-mono text-[10px] uppercase text-ink-3">{p.status} · risk {p.risk}</span>
          </div>
          <div className="mt-0.5 flex items-center gap-3 font-mono text-[11px] text-ink-2">
            <span>liq {compact(p.liquidity)}</span>
            <span>vol {compact(p.vol24)}</span>
            <span className="ml-auto uppercase text-ink-3">{p.dex}</span>
          </div>
        </a>
      ))}
      {b.dropped.length > 0 && (
        <div className="rounded-lg border border-dashed border-rule px-3 py-2 font-mono text-[10px] text-ink-3">
          Dropped {b.dropped.length} pool(s): {b.dropped.slice(0, 3).map((d) => `${d.name} (${d.why[0]})`).join(" · ")}
        </div>
      )}
      {hist.length > 1 && (
        <div className="rounded-lg border border-rule bg-card/60 px-3 py-2">
          <div className="mb-1.5 font-mono text-[9.5px] uppercase tracking-wider text-ink-3">Recent runs ({hist.length})</div>
          <ul className="space-y-1 font-mono text-[10px] text-ink-2">
            {hist.slice(0, 7).map((h, i) => (
              <li key={`${h.generatedAt}-${i}`} className="flex items-center justify-between">
                <span>{new Date(h.generatedAt).toLocaleString("en-GB", { timeZone: "Asia/Jakarta", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" })} WIB · {h.trigger ?? "manual"}</span>
                <span>{h.counts.pass}p / {h.counts.wait}w / {h.counts.fail}f</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

export function Steps({ steps, running }: { steps: Step[]; running: boolean }) {
  const total = steps.reduce((a, s) => a + (s.ms ?? 0), 0);
  return (
    <details open={running} className="group rounded-xl border border-rule bg-card/70 px-4 py-2.5">
      <summary className="flex cursor-pointer list-none items-center gap-2 font-mono text-[11.5px] text-ink-2">
        {running ? <i className="pulse-dot h-2 w-2 rounded-full bg-ember" /> : <i className="h-2 w-2 rounded-full bg-moss" />}
        <span>{running ? "Researching…" : `Researched · ${steps.length} steps · ${(total / 1000).toFixed(1)}s of API time`}</span>
        <span className="ml-auto text-ink-3 transition group-open:rotate-90">›</span>
      </summary>
      <ol className="mt-2 space-y-1.5 border-t border-dashed border-rule pt-2.5">
        {steps.map((s) => (
          <li key={s.id} className="flex items-start gap-2.5 text-[12.5px]">
            <span className="mt-1 w-3 shrink-0 text-center font-mono text-[10px]">
              {s.status === "run" ? <i className="pulse-dot inline-block h-2 w-2 rounded-full bg-ember" /> : s.status === "ok" ? <span className="text-moss">✓</span> : s.status === "skip" ? <span className="text-ink-3">–</span> : <span className="text-brick">✕</span>}
            </span>
            <div className="min-w-0 flex-1">
              <span className={s.status === "skip" ? "text-ink-3" : "text-ink"}>{s.label}</span>
              {s.detail && <span className="ml-2 rounded bg-gold/15 px-1 font-mono text-[10px] text-gold">{s.detail}</span>}
              {s.endpoint && <div className="truncate font-mono text-[10.5px] text-ink-3">GET {s.endpoint}</div>}
            </div>
            {s.ms != null && <span className="font-mono text-[10.5px] text-ink-3">{s.ms}ms</span>}
          </li>
        ))}
      </ol>
    </details>
  );
}
