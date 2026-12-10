"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Coin, DataSource, Envelope, Memo, Pool, Step } from "@/lib/types";
import { runAgent } from "@/lib/agent";
import { getAvailableSolanaWallets, initWalletStandard, setActiveSolanaProvider, type DetectedWallet } from "@/lib/wallet";
import { MemoView } from "@/components/Memo";
import { FreshPools, Ledger, Steps, Tape } from "@/components/Side";

type Turn = { id: string; q: string; steps: Step[]; memo: Memo | null; running: boolean };

const PROMPTS = [
  { n: "01", t: "Due diligence", q: "Write a due-diligence memo on POPCAT", d: "Price, dilution, liquidity & risk flags" },
  { n: "02", t: "Why did it move?", q: "Why did WIF move today?", d: "Attribution vs. peers, volume & pools" },
  { n: "03", t: "Head to head", q: "Compare JUP vs RAY", d: "Side-by-side, every cell sourced" },
  { n: "04", t: "New-pool scout", q: "Scout new Solana pools", d: "Six risk rules on fresh liquidity" },
];

export default function Home() {
  const [coins, setCoins] = useState<Coin[]>([]);
  const [src, setSrc] = useState<DataSource | null>(null);
  const [pools, setPools] = useState<Pool[]>([]);
  const [poolSrc, setPoolSrc] = useState<DataSource | null>(null);
  const [loading, setLoading] = useState(true);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [hot, setHot] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [tab, setTab] = useState<"ledger" | "pools">("pools");
  const [updated, setUpdated] = useState<string | null>(null);
  const [phantomHint, setPhantomHint] = useState<string | null>(null);
  const [connectedAddr, setConnectedAddr] = useState<string | null>(null);
  const [walletMenu, setWalletMenu] = useState<DetectedWallet[] | null>(null);
  const [drawer, setDrawer] = useState<"none" | "ledger" | "tape">("none");
  const endRef = useRef<HTMLDivElement>(null);
  const pendingQuery = useRef<string | null>(null);
  const busy = turns.some((t) => t.running);

  useEffect(() => {
    initWalletStandard();
    fetch("/api/markets").then((r) => r.json()).then((e: Envelope<Coin[]>) => { setCoins(e.data); setSrc(e.source); setUpdated(e.fetchedAt); }).finally(() => setLoading(false));
    fetch("/api/pools?kind=new").then((r) => r.json()).then((e: Envelope<Pool[]>) => { setPools(e.data); setPoolSrc(e.source); });
  }, []);

  const auto = useRef(false);
  const memos = turns.map((t) => t.memo).filter(Boolean) as Memo[];
  const activeMemo = memos.find((m) => m.id === activeId) ?? memos[memos.length - 1] ?? null;

  const ask = useCallback(async (q: string, bypassGate = false) => {
    q = q.trim();
    if (!q || busy) return;
    if (!connectedAddr && !bypassGate) {
      pendingQuery.current = q;
      setWalletMenu(getAvailableSolanaWallets());
      return;
    }
    const id = crypto.randomUUID();
    setInput("");
    setTurns((t) => [...t, { id, q, steps: [], memo: null, running: true }]);
    const onStep = (s: Step) =>
      setTurns((all) => all.map((t) => (t.id !== id ? t : { ...t, steps: t.steps.some((x) => x.id === s.id) ? t.steps.map((x) => (x.id === s.id ? s : x)) : [...t.steps, s] })));
    try {
      const memo = await runAgent(q, { universe: coins, onStep });
      setTurns((all) => all.map((t) => (t.id === id ? { ...t, memo, running: false } : t)));
      setActiveId(memo.id);
      setTab("ledger");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unexpected error while running agent.";
      const errMemo: Memo = {
        id: crypto.randomUUID(),
        kind: "unknown",
        title: "Research interrupted",
        subtitle: "Agent error",
        verdict: { label: "Error", tone: "bad" },
        blocks: [{ kind: "p", heading: "Details", segs: [msg] }],
        flags: [],
        ledger: [],
        charts: {},
        sources: [],
      };
      setTurns((all) => all.map((t) => (t.id === id ? { ...t, memo: errMemo, running: false } : t)));
    }
  }, [busy, coins, connectedAddr]);

  useEffect(() => {
    // deep-link for demos: /?ask=Compare%20JUP%20vs%20RAY
    if (auto.current || loading || !coins.length) return;
    const q = new URLSearchParams(window.location.search).get("ask");
    auto.current = true;
    if (q) ask(q);
  }, [loading, coins, ask]);

  useEffect(() => {
    const last = turns[turns.length - 1];
    if (!last) return;
    if (last.memo && !last.running) {
      document.getElementById(`turn-${last.id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  const h = useMemo(() => ({ hot, setHot, pin: (id: string) => { setPinned(id); setTab("ledger"); setTimeout(() => setPinned(null), 2200); } }), [hot]);
  const anySample = src === "sample" || poolSrc === "sample" || memos.some((m) => m.sources.includes("sample"));

  return (
    <div className="flex h-screen flex-col">
      {/* top bar */}
      <header className="flex h-14 shrink-0 items-center gap-4 border-b border-rule bg-paper/85 px-4 backdrop-blur sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="h-7 w-7 overflow-hidden rounded-[7px] bg-[#1b1a14] shrink-0">
            <img src="/tail-notes-logo.jpg" alt="Tail Notes" className="h-full w-full object-cover scale-[1.48]" />
          </div>
          <div className="leading-none">
            <div className="font-serif text-[19px] font-semibold tracking-tight">Tail Notes</div>
            <div className="mt-0.5 hidden font-mono text-[9.5px] uppercase tracking-[0.16em] text-ink-3 sm:block">grounded research · solana long tail</div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setWalletMenu(getAvailableSolanaWallets())}
            title={connectedAddr ? `Connected: ${connectedAddr}` : "Connect a Solana wallet (read-only)"}
            className={"rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider transition-colors cursor-pointer " + (connectedAddr ? "border-moss/40 bg-moss/10 text-moss" : "border-ink/20 bg-card text-ink hover:border-ember hover:text-ember")}
          >
            {connectedAddr ? `● ${connectedAddr.slice(0, 4)}…${connectedAddr.slice(-4)}` : "Connect Wallet"}
          </button>
          {phantomHint && <span className="font-mono text-[10px] text-brick">{phantomHint}</span>}
          <span title="Grounded AI agent combining Solana Mainnet-Beta RPC, CoinGecko API, and Gemini 3.5 Flash Lite synthesis." className="hidden rounded-full border border-ember/40 bg-ember/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-ember sm:inline">Solana · AI Agent</span>
          <span className={"flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider " + (anySample ? "border-gold/40 bg-gold/10 text-gold" : "border-moss/30 bg-moss/10 text-moss")}>
            <i className={"h-1.5 w-1.5 rounded-full " + (anySample ? "bg-gold" : "bg-moss pulse-dot")} />
            {anySample ? "Sample data" : "Powered by CoinGecko"}
          </span>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[250px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)_350px]">
        {/* left: tape */}
        <aside className="hidden min-h-0 border-r border-rule bg-paper/50 lg:block">
          <Tape coins={coins} source={src} loading={loading} onPick={(c) => ask(`Write a due-diligence memo on ${c.symbol}`)} />
        </aside>

        {/* center */}
        <main className="relative flex min-h-0 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[760px] px-4 pb-8 pt-8 sm:px-6">
              {turns.length === 0 ? (
                <div className="rise pt-6 sm:pt-12">
                  <div className="mb-3 font-mono text-[11px] uppercase tracking-[0.2em] text-ember">Long-tail research desk</div>
                  <h1 className="font-serif text-[40px] font-medium leading-[1.05] tracking-tight sm:text-[56px]">
                    Every number in the answer<br /> <em className="font-normal text-ember">has a receipt.</em>
                  </h1>
                  <p className="mt-5 max-w-xl font-serif text-[18px] leading-relaxed text-ink-2">
                    Ask about a Solana long-tail token. The agent pulls live CoinGecko data, writes a short memo, and pins each figure to the exact endpoint and timestamp it came from — hover any <span className="fig">dotted figure</span> to see it.
                  </p>
                  <div className="mt-9 grid gap-3 sm:grid-cols-2">
                    {PROMPTS.map((p, i) => (
                      <button key={p.n} onClick={() => ask(p.q)} className="rise group rounded-2xl border border-rule bg-card p-4 text-left transition hover:-translate-y-0.5 hover:border-ink/40 hover:shadow-[0_14px_30px_-18px_rgba(27,26,20,.35)]" style={{ animationDelay: `${150 + i * 70}ms` }}>
                        <div className="flex items-center justify-between font-mono text-[10.5px] text-ink-3"><span>{p.n}</span><span className="text-ember opacity-0 transition group-hover:opacity-100">ask →</span></div>
                        <div className="mt-2 font-serif text-[20px] font-medium">{p.t}</div>
                        <div className="mt-0.5 font-sans text-[12.5px] text-ink-2">{p.d}</div>
                        <div className="mt-3 border-t border-dashed border-rule pt-2 font-serif text-[13px] italic text-ink-3">“{p.q}”</div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-10">
                  {turns.map((t) => (
                    <div key={t.id} id={`turn-${t.id}`} className="space-y-4">
                      <div className="flex justify-end">
                        <div className="max-w-[85%] rounded-2xl rounded-br-md bg-ink px-4 py-2.5 font-sans text-[14.5px] text-paper">{t.q}</div>
                      </div>
                      <Steps steps={t.steps} running={t.running} />
                      {t.memo && <MemoView m={t.memo} h={h} active={activeMemo?.id === t.memo.id} onFocus={() => setActiveId(t.memo!.id)} />}
                    </div>
                  ))}
                  <div ref={endRef} />
                </div>
              )}
            </div>
          </div>

          {/* composer */}
          <div className="shrink-0 border-t border-rule bg-paper/90 px-4 pb-3 pt-3 backdrop-blur sm:px-6">
            <form onSubmit={(e) => { e.preventDefault(); if (!connectedAddr) { setWalletMenu(getAvailableSolanaWallets()); return; } ask(input); }} className="mx-auto flex max-w-[760px] items-center gap-2 rounded-2xl border border-ink/25 bg-card p-1.5 pl-4 shadow-[0_8px_24px_-14px_rgba(27,26,20,.4)] focus-within:border-ink">
              <span className="font-mono text-ember">›</span>
              <input value={input} onChange={(e) => setInput(e.target.value)} disabled={busy || !connectedAddr} placeholder={connectedAddr ? "Ask about a token — “Due diligence on BONK”, “Compare JUP vs RAY”…" : "Connect a Solana wallet first to start researching…"} className="min-w-0 flex-1 bg-transparent py-2 font-sans text-[15px] outline-none placeholder:text-ink-3" />
              <button type={connectedAddr ? "submit" : "button"} onClick={!connectedAddr ? () => setWalletMenu(getAvailableSolanaWallets()) : undefined} disabled={busy || (!!connectedAddr && !input.trim())} className="rounded-xl bg-ink px-4 py-2 font-sans text-[13px] font-medium text-paper transition enabled:hover:bg-ember disabled:opacity-35 cursor-pointer">{!connectedAddr ? "Connect Wallet" : busy ? "Working…" : "Research"}</button>
            </form>
            <div className="mx-auto mt-2 flex max-w-[760px] flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-ink-3">
              <span>Powered by <a className="text-ink-2 underline decoration-dotted hover:text-ember" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a>{updated && <> · tape updated {new Date(updated).toLocaleTimeString("en-GB")}</>}</span>
              <span className="flex items-center gap-2">
                <button type="button" onClick={() => setDrawer("tape")} className="rounded border border-rule bg-card px-2 py-0.5 text-[10px] text-ink-2 hover:text-ink lg:hidden">Tape ({coins.length})</button>
                <button type="button" onClick={() => setDrawer("ledger")} className="rounded border border-rule bg-card px-2 py-0.5 text-[10px] text-ink-2 hover:text-ink xl:hidden">Ledger {activeMemo ? `(${activeMemo.ledger.length})` : ""}</button>
                <span>Solana RPC + Grounded AI · not financial advice</span>
              </span>
            </div>
          </div>
        </main>

        {/* right: ledger / pools */}
        <aside className="hidden min-h-0 flex-col border-l border-rule bg-paper/50 xl:flex">
          <div className="flex shrink-0 items-center gap-1 border-b border-rule px-3 pt-3">
            {(["ledger", "pools"] as const).map((k) => (
              <button key={k} onClick={() => setTab(k)} className={"relative -mb-px rounded-t-lg border border-b-0 px-3.5 py-2 font-mono text-[10.5px] uppercase tracking-[0.14em] transition " + (tab === k ? "border-rule bg-paper text-ink" : "border-transparent text-ink-3 hover:text-ink")}>
                {k === "ledger" ? <>Evidence ledger{activeMemo ? <span className="ml-1.5 rounded bg-ember px-1 text-paper">{activeMemo.ledger.length}</span> : null}</> : "Fresh pools"}
              </button>
            ))}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pt-3">
            {tab === "ledger" ? <Ledger entries={activeMemo?.ledger ?? []} hot={hot} pinned={pinned} setHot={setHot} /> : <FreshPools pools={pools} source={poolSrc} loading={!pools.length && !poolSrc} />}
          </div>
          <div className="shrink-0 border-t border-rule px-4 py-2.5 font-mono text-[10px] leading-relaxed text-ink-3">
            Market data & onchain pools via <a className="text-ink-2 underline decoration-dotted" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">CoinGecko API</a> · Solana network <span className="text-ink-2">solana</span>
          </div>
        </aside>
      </div>

      {walletMenu && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/40 p-4 backdrop-blur-[2px]" onClick={() => setWalletMenu(null)}>
          <div className="w-full max-w-[380px] rounded-2xl border border-rule bg-card p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-rule pb-3">
              <div>
                <div className="font-serif text-[20px] font-semibold">Connect Solana Wallet</div>
                <div className="font-mono text-[10px] uppercase tracking-wider text-ink-3">Wallet Standard · Devnet & Mainnet</div>
              </div>
              <button type="button" onClick={() => setWalletMenu(null)} className="rounded-lg border border-rule bg-paper px-2 py-1 font-mono text-[10px] text-ink-2 hover:text-ink cursor-pointer">ESC</button>
            </div>

            {connectedAddr && (
              <div className="mt-3 flex items-center justify-between rounded-xl border border-moss/30 bg-moss/10 px-3 py-2 font-mono text-[11px] text-moss">
                <span>Connected: {connectedAddr.slice(0, 6)}…{connectedAddr.slice(-6)}</span>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => { setWalletMenu(null); ask(`Audit wallet ${connectedAddr}`); }} className="underline cursor-pointer">Audit</button>
                  <button type="button" onClick={() => { setConnectedAddr(null); setActiveSolanaProvider(null); setWalletMenu(null); }} className="text-brick underline cursor-pointer">Disconnect</button>
                </div>
              </div>
            )}

            <div className="mt-4 space-y-2">
              {walletMenu.length > 0 ? (
                walletMenu.map((w) => (
                  <button
                    key={w.id}
                    type="button"
                    onClick={async () => {
                      setWalletMenu(null);
                      try {
                        setActiveSolanaProvider(w.provider);
                        const resp = await w.provider.connect();
                        const addr = resp.publicKey.toString();
                        setConnectedAddr(addr);
                        const nextQ = pendingQuery.current;
                        pendingQuery.current = null;
                        ask(nextQ || `Audit wallet ${addr}`, true);
                      } catch { /* cancelled */ }
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-rule bg-paper px-3.5 py-2.5 text-left transition hover:border-ember cursor-pointer"
                  >
                    <span className="font-sans text-[14px] font-medium text-ink">{w.name}</span>
                    <span className="rounded-full bg-moss/10 px-2 py-0.5 font-mono text-[10px] uppercase text-moss">Detected →</span>
                  </button>
                ))
              ) : (
                <div className="rounded-xl border border-dashed border-rule bg-paper p-4 text-center font-sans text-[13px] text-ink-2">
                  No Solana wallet extension detected in this browser. Install Phantom, Solflare, Backpack, or OKX Wallet to connect.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {drawer !== "none" && (
        <div className="fixed inset-0 z-50 flex justify-end bg-ink/35 backdrop-blur-[1px] xl:hidden" onClick={() => setDrawer("none")}>
          <div className="flex h-full w-full max-w-[360px] flex-col border-l border-rule bg-paper shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-rule px-4 py-3 font-mono text-[11px] uppercase tracking-[0.14em]">
              <span>{drawer === "tape" ? "The Tape" : "Evidence ledger"}</span>
              <button type="button" onClick={() => setDrawer("none")} className="rounded border border-rule bg-card px-2 py-0.5 text-[10px] text-ink-2 hover:text-ink">Close</button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto pt-2">
              {drawer === "tape" ? (
                <Tape coins={coins} source={src} loading={loading} onPick={(c) => { setDrawer("none"); ask(`Write a due-diligence memo on ${c.symbol}`); }} />
              ) : (
                <Ledger entries={activeMemo?.ledger ?? []} hot={hot} pinned={pinned} setHot={setHot} />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
