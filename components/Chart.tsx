"use client";
import { useRef, useState } from "react";
import { usd } from "@/lib/format";

export function Spark({ data, up, w = 72, h = 24 }: { data: number[]; up: boolean; w?: number; h?: number }) {
  if (data.length < 2) return <div style={{ width: w, height: h }} />;
  const min = Math.min(...data), max = Math.max(...data);
  const pts = data.map((v, i) => `${(i / (data.length - 1)) * w},${h - 2 - ((v - min) / (max - min || 1)) * (h - 4)}`).join(" ");
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="shrink-0">
      <polyline points={pts} fill="none" stroke={up ? "var(--color-moss)" : "var(--color-brick)"} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function AreaChart({ data, height = 190 }: { data: [number, number][]; height?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  if (data.length < 2) return <div className="text-sm text-ink-3">No chart data.</div>;
  const W = 1000, H = 100, pad = 8;
  const vals = data.map((d) => d[1]);
  const min = Math.min(...vals), max = Math.max(...vals);
  const x = (i: number) => (i / (data.length - 1)) * W;
  const y = (v: number) => pad + (1 - (v - min) / (max - min || 1)) * (H - pad * 2);
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d[1]).toFixed(1)}`).join(" ");
  const area = `${line} L${W},${H} L0,${H} Z`;
  const up = vals[vals.length - 1] >= vals[0];
  const col = up ? "var(--color-moss)" : "var(--color-brick)";
  const gid = "g" + Math.abs(Math.round(vals[0] * 1e6 + vals.length)).toString(36);
  const hi = hover != null ? data[hover] : null;
  return (
    <div
      ref={ref}
      className="relative select-none"
      style={{ height }}
      onPointerMove={(e) => {
        const r = ref.current!.getBoundingClientRect();
        setHover(Math.max(0, Math.min(data.length - 1, Math.round(((e.clientX - r.left) / r.width) * (data.length - 1)))));
      }}
      onPointerLeave={() => setHover(null)}
    >
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <defs>
          <linearGradient id={gid} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={col} stopOpacity=".22" />
            <stop offset="1" stopColor={col} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="var(--color-rule)" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
        ))}
        <path d={area} fill={`url(#${gid})`} />
        <path d={line} fill="none" stroke={col} strokeWidth="1.8" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      </svg>
      <div className="pointer-events-none absolute left-1 top-0 font-mono text-[10px] text-ink-3">{usd(max)}</div>
      <div className="pointer-events-none absolute bottom-0 left-1 font-mono text-[10px] text-ink-3">{usd(min)}</div>
      {hover != null && hi && (
        <>
          <div className="pointer-events-none absolute top-0 bottom-0 w-px bg-ink/40" style={{ left: `${(hover / (data.length - 1)) * 100}%` }} />
          <div className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card" style={{ left: `${(hover / (data.length - 1)) * 100}%`, top: `${(y(hi[1]) / H) * 100}%`, background: col }} />
          <div
            className="pointer-events-none absolute -top-1 z-10 -translate-y-full rounded-md bg-ink px-2 py-1 font-mono text-[11px] text-paper shadow-lg"
            style={{ left: `${Math.min(88, Math.max(12, (hover / (data.length - 1)) * 100))}%`, transform: "translate(-50%,-100%)" }}
          >
            {new Date(hi[0]).toLocaleDateString("en-GB", { day: "2-digit", month: "short" })} · {usd(hi[1])}
          </div>
        </>
      )}
    </div>
  );
}
