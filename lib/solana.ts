import { Connection, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";
import { computeTop10Holders, findDexVaultAddresses } from "./holders";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const TOKEN_2022_PROGRAM_ID = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
const BURN_OWNERS = new Set([
  "11111111111111111111111111111111",
  "1nc1nerator11111111111111111111111111111111",
]);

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
  tokenProgram: "spl-token" | "spl-token-2022";
  extensions: string[];
  decimals: number;
  supply: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  top10HolderPct: number | null;
  top10RawPct?: number | null;
  poolSupplyPct?: number | null;
  largeUnlabeledPct?: number | null;
  programOwnedPct?: number | null;
  excludedHolders?: Array<{ address: string; reason: string; pct: number }>;
  holdersSource?: "coingecko-pro" | "solana-rpc" | "unavailable";
  largestHolders: Array<{ address: string; owner?: string; amount: number; pct: number; isBurn?: boolean }>;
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
  token2022Partial?: boolean;
  topAccounts: WalletAccountItem[];
};

export type ProgramAudit = {
  kind: "program";
  address: string;
  executable: true;
  owner: string;
  solBalance: number;
};

export async function inspectSolanaAddress(
  address: string,
  poolAddresses: string[] = []
): Promise<MintAudit | WalletAudit | ProgramAudit> {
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
        extensions?: Array<{ extension?: string }>;
      };
    };

    if (parsed?.type === "mint") {
      const isT22 = info.value?.owner.toBase58() === TOKEN_2022_PROGRAM_ID.toBase58();
      const extensions = (parsed.info?.extensions ?? [])
        .map((e) => e.extension)
        .filter((e): e is string => Boolean(e));
      const decimals = parsed.info?.decimals ?? 0;
      const rawSupply = Number(parsed.info?.supply ?? "0");
      const supply = decimals > 0 ? rawSupply / Math.pow(10, decimals) : rawSupply;
      const largest = await connection.getTokenLargestAccounts(pubkey).catch((err) => {
        console.warn("[solana] getTokenLargestAccounts failed:", clean, err instanceof Error ? err.message : String(err));
        return { value: [] };
      });

      const topRaw = largest.value.slice(0, 10);
      const ownerMap = new Map<string, string>();
      if (topRaw.length > 0) {
        const parsedHolders = await connection
          .getMultipleParsedAccounts(topRaw.map((a) => a.address))
          .catch(() => null);
        parsedHolders?.value?.forEach((acc, i) => {
          const d = acc?.data;
          if (d && typeof d === "object" && "parsed" in d) {
            const owner = (d.parsed as { info?: { owner?: string } })?.info?.owner;
            if (owner) ownerMap.set(topRaw[i].address.toBase58(), owner);
          }
        });
      }

      const largestHolders = topRaw.map((acc) => {
        const addrStr = acc.address.toBase58();
        const owner = ownerMap.get(addrStr);
        const amount = acc.uiAmount ?? 0;
        const pct = supply > 0 ? (amount / supply) * 100 : 0;
        const isBurn = owner ? BURN_OWNERS.has(owner) : false;
        return { address: addrStr, owner, amount, pct, isBurn };
      });

      const rpcHoldersInput = largestHolders.map((h) => ({
        address: h.owner ?? h.address,
        label: null,
        amount: h.amount,
        pct: h.pct,
      }));
      const dexVaults = rpcHoldersInput.length > 0
        ? await findDexVaultAddresses(rpcHoldersInput.map((h) => h.address), getSolanaRpcUrl())
        : new Set<string>();
      const computed =
        supply > 0 && rpcHoldersInput.length > 0
          ? computeTop10Holders(rpcHoldersInput, poolAddresses, dexVaults)
          : null;

      return {
        kind: "mint",
        mint: clean,
        tokenProgram: isT22 ? "spl-token-2022" : "spl-token",
        extensions,
        decimals,
        supply,
        mintAuthority: parsed.info?.mintAuthority ?? null,
        freezeAuthority: parsed.info?.freezeAuthority ?? null,
        top10HolderPct: computed ? computed.top10ExLpPct : null,
        top10RawPct: computed ? computed.top10RawPct : null,
        poolSupplyPct: computed ? computed.poolSupplyPct : null,
        largeUnlabeledPct: computed ? computed.largeUnlabeledPct : null,
        programOwnedPct: computed ? computed.programOwnedPct : null,
        excludedHolders: computed ? computed.excluded : [],
        holdersSource: computed ? "solana-rpc" : "unavailable",
        largestHolders,
      };
    }
  }

  // Otherwise treat as Wallet
  const [lamportsRes, sigsRes, splRes, t22Res] = await Promise.allSettled([
    connection.getBalance(pubkey),
    connection.getSignaturesForAddress(pubkey, { limit: 20 }),
    connection.getParsedTokenAccountsByOwner(pubkey, { programId: TOKEN_PROGRAM_ID }),
    connection.getParsedTokenAccountsByOwner(pubkey, { programId: TOKEN_2022_PROGRAM_ID }),
  ]);

  if (lamportsRes.status === "rejected") throw lamportsRes.reason;
  if (splRes.status === "rejected") throw splRes.reason;
  const lamports = lamportsRes.value;
  const sigs = sigsRes.status === "fulfilled" ? sigsRes.value : [];
  const spl = splRes.value;
  const t22 = t22Res.status === "fulfilled" ? t22Res.value : { value: [] };
  const token2022Partial = t22Res.status === "rejected";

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
    token2022Partial,
    topAccounts: topAccounts.slice(0, 60),
  };
}
