import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

export function getSolanaRpcUrl(): string {
  return process.env.SOLANA_RPC_URL?.trim() || "https://api.mainnet-beta.solana.com";
}

export function isValidSolanaAddress(address: string): boolean {
  try {
    new PublicKey(address.trim());
    return true;
  } catch {
    return false;
  }
}

export type MintAudit = {
  kind: "mint";
  mint: string;
  decimals: number;
  supply: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  top10HolderPct: number | null;
  largestHolders: Array<{ address: string; amount: number; pct: number }>;
};

export type WalletAccountItem = {
  mint: string;
  symbol?: string;
  amount: number;
  decimals: number;
  priceUsd?: number | null;
  valueUsd?: number | null;
};

export type WalletAudit = {
  kind: "wallet";
  address: string;
  solBalance: number;
  solPriceUsd?: number | null;
  totalUsd?: number;
  recentTxCount: number;
  lastTxTime: string | null;
  splTokenCount: number;
  topAccounts: WalletAccountItem[];
};

export type ProgramAudit = {
  kind: "program";
  address: string;
  executable: true;
  owner: string;
  solBalance: number;
};

export async function inspectSolanaAddress(address: string): Promise<MintAudit | WalletAudit | ProgramAudit> {
  const clean = address.trim();
  const connection = new Connection(getSolanaRpcUrl(), { commitment: "confirmed" });
  const pubkey = new PublicKey(clean);

  const info = await connection.getParsedAccountInfo(pubkey);
  if (info.value?.executable) {
    return {
      kind: "program",
      address: clean,
      executable: true,
      owner: info.value.owner.toBase58(),
      solBalance: Number(info.value.lamports) / LAMPORTS_PER_SOL,
    };
  }
  const data = info.value?.data;

  if (data && typeof data === "object" && "parsed" in data) {
    const parsed = data.parsed as {
      type?: string;
      info?: {
        decimals?: number;
        supply?: string;
        mintAuthority?: string | null;
        freezeAuthority?: string | null;
      };
    };

    if (parsed?.type === "mint") {
      const decimals = parsed.info?.decimals ?? 0;
      const rawSupply = Number(parsed.info?.supply ?? "0");
      const supply = decimals > 0 ? rawSupply / Math.pow(10, decimals) : rawSupply;
      const largest = await connection.getTokenLargestAccounts(pubkey).catch(() => ({ value: [] }));

      const largestHolders = largest.value.slice(0, 10).map((acc) => {
        const amount = acc.uiAmount ?? 0;
        const pct = supply > 0 ? (amount / supply) * 100 : 0;
        return { address: acc.address.toBase58(), amount, pct };
      });

      const top10HolderPct =
        supply > 0 && largestHolders.length > 0
          ? largestHolders.reduce((sum, h) => sum + h.pct, 0)
          : null;

      return {
        kind: "mint",
        mint: clean,
        decimals,
        supply,
        mintAuthority: parsed.info?.mintAuthority ?? null,
        freezeAuthority: parsed.info?.freezeAuthority ?? null,
        top10HolderPct,
        largestHolders,
      };
    }
  }

  // Otherwise treat as Wallet
  const [lamports, sigs, spl, t22] = await Promise.all([
    connection.getBalance(pubkey),
    connection.getSignaturesForAddress(pubkey, { limit: 20 }).catch(() => []),
    connection.getParsedTokenAccountsByOwner(pubkey, { programId: TOKEN_PROGRAM_ID }),
    connection.getParsedTokenAccountsByOwner(pubkey, { programId: TOKEN_2022_PROGRAM_ID }).catch(() => ({ value: [] })),
  ]);

  const byMint = new Map<string, { mint: string; amount: number; decimals: number }>();
  for (const acc of [...spl.value, ...t22.value]) {
    const p = acc.account.data.parsed as {
      info?: { mint?: string; tokenAmount?: { uiAmount?: number | null; decimals?: number } };
    };
    const mint = p?.info?.mint;
    const amount = p?.info?.tokenAmount?.uiAmount ?? 0;
    const decimals = p?.info?.tokenAmount?.decimals ?? 0;
    if (!mint || amount <= 0) continue;
    const prev = byMint.get(mint);
    if (prev) prev.amount += amount;
    else byMint.set(mint, { mint, amount, decimals });
  }

  const topAccounts = Array.from(byMint.values())
    .filter((a) => !(a.decimals === 0 && a.amount <= 1)) // exclude 1-unit NFTs from fungible list
    .sort((a, b) => b.amount - a.amount);
  const lastBlock = sigs[0]?.blockTime;

  return {
    kind: "wallet",
    address: clean,
    solBalance: Number(lamports) / LAMPORTS_PER_SOL,
    recentTxCount: sigs.length,
    lastTxTime: lastBlock ? new Date(Number(lastBlock) * 1000).toISOString() : null,
    splTokenCount: byMint.size,
    topAccounts: topAccounts.slice(0, 60),
  };
}
