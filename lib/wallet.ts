import type { VersionedTransaction } from "@solana/web3.js";

export type SolanaWalletProvider = {
  connect: () => Promise<{ publicKey: { toString: () => string } }>;
  signAndSendTransaction?: (tx: VersionedTransaction) => Promise<{ signature: string }>;
};

export type DetectedWallet = {
  id: string;
  name: string;
  provider: SolanaWalletProvider;
};

let activeProvider: SolanaWalletProvider | null = null;

export function setActiveSolanaProvider(p: SolanaWalletProvider | null) {
  activeProvider = p;
}

/** Returns all injected Solana browser wallets detected on window. */
export function getAvailableSolanaWallets(): DetectedWallet[] {
  if (typeof window === "undefined") return [];
  const w = window as unknown as {
    phantom?: { solana?: SolanaWalletProvider };
    solflare?: SolanaWalletProvider;
    backpack?: SolanaWalletProvider;
    okxwallet?: { solana?: SolanaWalletProvider };
    solana?: SolanaWalletProvider & { isPhantom?: boolean; isSolflare?: boolean };
  };
  const found: DetectedWallet[] = [];
  const seen = new Set<SolanaWalletProvider>();
  const add = (id: string, name: string, p?: SolanaWalletProvider) => {
    if (p && typeof p.connect === "function" && !seen.has(p)) {
      seen.add(p);
      found.push({ id, name, provider: p });
    }
  };
  add("phantom", "Phantom", w.phantom?.solana);
  add("solflare", "Solflare", w.solflare);
  add("backpack", "Backpack", w.backpack);
  add("okx", "OKX Wallet", w.okxwallet?.solana);
  if (w.solana && !seen.has(w.solana)) {
    const label = w.solana.isSolflare ? "Solflare" : w.solana.isPhantom ? "Phantom" : "Solana Wallet";
    add("solana", label, w.solana);
  }
  return found;
}

/** Returns the user-selected wallet provider, or the first available injected wallet. */
export function getSolanaProvider(): SolanaWalletProvider | null {
  if (activeProvider) return activeProvider;
  return getAvailableSolanaWallets()[0]?.provider ?? null;
}
