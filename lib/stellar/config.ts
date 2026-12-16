import { Asset, Networks } from "@stellar/stellar-sdk";

/**
 * Stellar settings. All are public (NEXT_PUBLIC_*), so the browser and the
 * server read the same network, contract and stablecoin.
 */
export const NETWORK: "testnet" | "mainnet" =
  process.env.NEXT_PUBLIC_STELLAR_NETWORK === "mainnet" ? "mainnet" : "testnet";

export const PASSPHRASE =
  NETWORK === "mainnet" ? Networks.PUBLIC : Networks.TESTNET;

export const RPC_URL =
  process.env.NEXT_PUBLIC_STELLAR_RPC_URL ||
  (NETWORK === "mainnet" ? "" : "https://soroban-testnet.stellar.org");

export const HORIZON_URL =
  process.env.NEXT_PUBLIC_HORIZON_URL ||
  (NETWORK === "mainnet"
    ? "https://horizon.stellar.org"
    : "https://horizon-testnet.stellar.org");

/** The deployed Taskwell escrow contract (C…). */
export const CONTRACT_ID = process.env.NEXT_PUBLIC_TASKWELL_CONTRACT_ID ?? "";

/** Issuer of the USDC the contract was deployed with (G…). */
export const USDC_ISSUER = process.env.NEXT_PUBLIC_USDC_ISSUER ?? "";

export const stellarConfigured = () =>
  !!(CONTRACT_ID && USDC_ISSUER && RPC_URL);

export const usdcAsset = () => new Asset("USDC", USDC_ISSUER);

/** Where testnet users can get free USDC. */
export const USDC_FAUCET = "https://faucet.circle.com";

// ---------- amounts and times shared by the app, the server and the contract ----------

/** USDC on Stellar has 7 decimals. Prices are whole cents. */
export function toUnits(priceUsdc: number): bigint {
  return BigInt(Math.round(priceUsdc * 100)) * BigInt(100_000);
}

/** Work is due by 23:59:59 UTC on the deadline date. */
export function deadlineSeconds(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return Date.UTC(y, m - 1, d, 23, 59, 59) / 1000;
}

export const DAY_SECONDS = 86_400;

/** The 16 bytes of a UUID, which the contract stores as the listing reference. */
export function uuidBytes(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, "");
  if (!/^[0-9a-f]{32}$/i.test(hex)) throw new Error("Not a task id.");
  return Uint8Array.from(hex.match(/../g)!.map((b) => parseInt(b, 16)));
}

export const isStellarAddress = (a: string) => /^G[A-Z2-7]{55}$/.test(a);

export function explorerTx(hash: string) {
  return `https://stellar.expert/explorer/${NETWORK === "mainnet" ? "public" : "testnet"}/tx/${hash}`;
}

export function explorerContract(id: string) {
  return `https://stellar.expert/explorer/${NETWORK === "mainnet" ? "public" : "testnet"}/contract/${id}`;
}

// ---------- contract errors, in plain words ----------

/** Wallets often reject with plain objects like { code, message }, not Errors. */
function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "string") return e;
  if (e && typeof e === "object") {
    const o = e as { message?: unknown; error?: unknown; code?: unknown };
    if (typeof o.message === "string" && o.message) return o.message;
    if (typeof o.error === "string" && o.error) return o.error;
    if (o.error && typeof o.error === "object") return errorText(o.error);
    try {
      return JSON.stringify(e);
    } catch {
      return "Unknown error";
    }
  }
  return String(e ?? "");
}

const CONTRACT_ERRORS: Record<number, string> = {
  1: "This task isn't on Stellar.",
  2: "The price must be more than zero.",
  3: "The deadline has to be in the future.",
  4: "The review period isn't allowed.",
  5: "The task has already moved on. Refresh the page.",
  6: "You posted this task, so you can't take it.",
  7: "Only the freelancer on this task can do that.",
  8: "The deadline has passed.",
  9: "The deadline hasn't passed yet.",
  10: "The review period isn't over yet.",
};

/** Turn a Stellar or wallet error into a sentence a person can act on. */
export function explainChainError(e: unknown): string {
  const text = errorText(e);
  const code = text.match(/Error\(Contract, #(\d+)\)/);
  if (code && CONTRACT_ERRORS[Number(code[1])])
    return CONTRACT_ERRORS[Number(code[1])];
  if (/trustline/i.test(text))
    return "One of the wallets hasn't added USDC yet. Add USDC in the wallet panel first.";
  if (/balance|insufficient|underfunded/i.test(text))
    return "There isn't enough USDC or XLM in the wallet for this.";
  if (/not found|does not exist|404/i.test(text) && /account/i.test(text))
    return "This wallet isn't active on Stellar yet. Fund it with a little XLM first.";
  if (/reject|declin|cancel|denied/i.test(text))
    return "The wallet didn't sign, so nothing changed.";
  if (/network|passphrase/i.test(text))
    return `Your wallet seems to be on a different network. Switch it to Testnet and try again. (${text})`;
  return text || "Something went wrong on Stellar. Try again.";
}
