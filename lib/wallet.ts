import type { VersionedTransaction } from "@solana/web3.js";

export type SolanaWalletProvider = {
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
  signAndSendTransaction?: (tx: VersionedTransaction) => Promise<{ signature: string }>;
};

/** Detects any injected Solana browser wallet (Phantom, Solflare, Backpack, OKX, etc.). */
export function getSolanaProvider(): SolanaWalletProvider | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    phantom?: { solana?: SolanaWalletProvider };
    solflare?: SolanaWalletProvider;
    backpack?: SolanaWalletProvider;
    okxwallet?: { solana?: SolanaWalletProvider };
    solana?: SolanaWalletProvider;
  };
  const candidates = [w.phantom?.solana, w.solflare, w.backpack, w.okxwallet?.solana, w.solana];
  return candidates.find((p) => p && typeof p.connect === "function") ?? null;
}
