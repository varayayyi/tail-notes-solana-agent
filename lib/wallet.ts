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

type WalletAccount = { address: string; publicKey?: Uint8Array };
type StandardWallet = {
  name: string;
  chains?: string[];
  accounts?: WalletAccount[];
  features?: {
    "standard:connect"?: { connect: () => Promise<{ accounts: WalletAccount[] }> };
    "solana:signAndSendTransaction"?: {
      signAndSendTransaction: (input: {
        account: WalletAccount;
        chain: string;
        transaction: Uint8Array;
      }) => Promise<Array<{ signature: Uint8Array | string }>>;
    };
  };
};

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function toBase58(bytes: Uint8Array): string {
  const digits = [0];
  for (let i = 0; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length && bytes[i] === 0; i++) out += "1";
  for (let i = digits.length - 1; i >= 0; i--) out += BASE58_ALPHABET[digits[i]];
  return out;
}

const standardWallets = new Map<string, DetectedWallet>();
let standardInitialized = false;
let activeProvider: SolanaWalletProvider | null = null;

function wrapStandardWallet(wallet: StandardWallet): DetectedWallet | null {
  const connectFeat = wallet.features?.["standard:connect"];
  if (!connectFeat || typeof connectFeat.connect !== "function") return null;
  if (wallet.chains && wallet.chains.length > 0 && !wallet.chains.some((c) => c.startsWith("solana:"))) {
    return null;
  }

  let currentAccount: WalletAccount | null = wallet.accounts?.[0] ?? null;
  const signFeat = wallet.features?.["solana:signAndSendTransaction"];

  const provider: SolanaWalletProvider = {
    connect: async () => {
      const res = await connectFeat.connect();
      const acc = res.accounts?.[0];
      if (!acc?.address) throw new Error(`${wallet.name} returned no account`);
      currentAccount = acc;
      return { publicKey: { toString: () => acc.address } };
    },
    signAndSendTransaction: signFeat
      ? async (tx: VersionedTransaction) => {
          if (!currentAccount) {
            const res = await connectFeat.connect();
            currentAccount = res.accounts?.[0] ?? null;
          }
          if (!currentAccount) throw new Error(`Connect ${wallet.name} first`);
          const [{ signature }] = await signFeat.signAndSendTransaction({
            account: currentAccount,
            chain: "solana:devnet",
            transaction: tx.serialize(),
          });
          return { signature: typeof signature === "string" ? signature : toBase58(signature) };
        }
      : undefined,
  };

  return {
    id: `std:${wallet.name.toLowerCase().replace(/\s+/g, "-")}`,
    name: wallet.name,
    provider,
  };
}

/** Registers all Wallet Standard Solana wallets installed in the browser. */
export function initWalletStandard(): void {
  if (typeof window === "undefined" || standardInitialized) return;
  standardInitialized = true;

  const register = (...wallets: StandardWallet[]) => {
    for (const w of wallets) {
      const wrapped = wrapStandardWallet(w);
      if (wrapped) standardWallets.set(w.name.toLowerCase(), wrapped);
    }
    return () => {};
  };

  window.addEventListener("wallet-standard:register-wallet", (event: Event) => {
    const detail = (event as CustomEvent<(api: { register: typeof register }) => void>).detail;
    if (typeof detail === "function") detail({ register });
  });

  window.dispatchEvent(
    new CustomEvent("wallet-standard:app-ready", {
      detail: { register },
    })
  );
}

export function setActiveSolanaProvider(p: SolanaWalletProvider | null) {
  activeProvider = p;
}

/** Returns all detected Solana browser wallets (Wallet Standard + legacy window providers). */
export function getAvailableSolanaWallets(): DetectedWallet[] {
  if (typeof window === "undefined") return [];
  initWalletStandard();

  const found: DetectedWallet[] = Array.from(standardWallets.values());
  const seenNames = new Set(found.map((w) => w.name.toLowerCase()));
  const seenProviders = new Set(found.map((w) => w.provider));

  const w = window as unknown as {
    phantom?: { solana?: SolanaWalletProvider };
    solflare?: SolanaWalletProvider;
    backpack?: SolanaWalletProvider;
    okxwallet?: { solana?: SolanaWalletProvider };
    solana?: SolanaWalletProvider & { isPhantom?: boolean; isSolflare?: boolean };
  };

  const addLegacy = (id: string, name: string, p?: SolanaWalletProvider) => {
    if (p && typeof p.connect === "function" && !seenNames.has(name.toLowerCase()) && !seenProviders.has(p)) {
      seenNames.add(name.toLowerCase());
      seenProviders.add(p);
      found.push({ id, name, provider: p });
    }
  };

  addLegacy("phantom", "Phantom", w.phantom?.solana);
  addLegacy("solflare", "Solflare", w.solflare);
  addLegacy("backpack", "Backpack", w.backpack);
  addLegacy("okx", "OKX Wallet", w.okxwallet?.solana);
  if (w.solana && !seenProviders.has(w.solana)) {
    const label = w.solana.isSolflare ? "Solflare" : w.solana.isPhantom ? "Phantom" : "Solana Wallet";
    addLegacy("solana", label, w.solana);
  }

  return found;
}

/** Returns the user-selected wallet provider, or the first available detected Solana wallet. */
export function getSolanaProvider(): SolanaWalletProvider | null {
  if (activeProvider) return activeProvider;
  return getAvailableSolanaWallets()[0]?.provider ?? null;
}
