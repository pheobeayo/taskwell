"use client";

import {
  BASE_FEE,
  Contract,
  Horizon,
  nativeToScVal,
  Operation,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { rpcServer } from "./chain";
import {
  CONTRACT_ID,
  HORIZON_URL,
  NETWORK,
  PASSPHRASE,
  USDC_ISSUER,
  usdcAsset,
} from "./config";

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;

const WALLET_KEY = "taskwell.wallet";
let kitPromise: Promise<Kit> | null = null;

/** The wallet kit, loaded only in the browser and only when needed. */
function kit(): Promise<Kit> {
  if (!kitPromise)
    kitPromise = (async () => {
      const [
        { StellarWalletsKit },
        { VarialModule },
        { xBullModule },
        { LobstrModule },
        { AlbedoModule },
        { HanaModule },
        { RabetModule },
      ] = await Promise.all([
        import("@creit.tech/stellar-wallets-kit/sdk"),
        import("@creit.tech/stellar-wallets-kit/modules/varial"),
        import("@creit.tech/stellar-wallets-kit/modules/xbull"),
        import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
        import("@creit.tech/stellar-wallets-kit/modules/albedo"),
        import("@creit.tech/stellar-wallets-kit/modules/hana"),
        import("@creit.tech/stellar-wallets-kit/modules/rabet"),
      ]);
      // The main Stellar wallets only. Each availability check is made safe,
      // so one wallet that throws can't leave the picker stuck on "Loading".
      const list: { isAvailable: () => Promise<boolean> }[] = [
        new VarialModule(),
        new xBullModule(),
        new LobstrModule(),
        new AlbedoModule(),
        new HanaModule(),
        new RabetModule(),
      ];
      // MetaMask signs Stellar transactions on mainnet only
      if (NETWORK === "mainnet") {
        const { MetaMaskModule } = await import(
          "@creit.tech/stellar-wallets-kit/modules/metamask"
        );
        list.unshift(new MetaMaskModule());
      }
      const modules = list.map(safeModule) as Parameters<
        typeof StellarWalletsKit.init
      >[0]["modules"];
      // A wallet saved earlier that isn't offered here any more (such as
      // MetaMask on testnet) is forgotten, so the person connects again
      const saved = readSaved();
      const ids = (modules as { productId?: string }[]).map((m) => m.productId);
      const keep = !!saved?.walletId && ids.includes(saved.walletId);
      if (saved && saved.walletId && !keep) writeSaved(null);
      StellarWalletsKit.init({
        modules,
        network: PASSPHRASE as never,
        selectedWalletId: keep ? saved!.walletId : undefined,
      });
      return StellarWalletsKit;
    })();
  return kitPromise;
}

/** Make a wallet module's availability check unable to throw or hang. */
function safeModule<T extends { isAvailable: () => Promise<boolean> }>(m: T): T {
  const check = m.isAvailable.bind(m);
  m.isAvailable = () =>
    Promise.race([
      Promise.resolve().then(check).catch(() => false),
      new Promise<boolean>((r) => setTimeout(() => r(false), 1500)),
    ]);
  return m;
}

/** Load the wallet kit early, which also forgets a saved wallet that's no longer offered. */
export function prepareWallet(): Promise<void> {
  return kit().then(() => undefined);
}

export interface SavedWallet {
  address: string;
  walletId?: string;
}

export function readSaved(): SavedWallet | null {
  try {
    const raw = localStorage.getItem(WALLET_KEY);
    return raw ? (JSON.parse(raw) as SavedWallet) : null;
  } catch {
    return null;
  }
}

const savedListeners = new Set<() => void>();
let savedAddress: string | null | undefined;

function writeSaved(w: SavedWallet | null) {
  try {
    if (w) localStorage.setItem(WALLET_KEY, JSON.stringify(w));
    else localStorage.removeItem(WALLET_KEY);
  } catch {
    // storage blocked: the wallet just won't be remembered
  }
  savedAddress = w?.address ?? null;
  savedListeners.forEach((l) => l());
}

/** For useSyncExternalStore: the remembered wallet address. */
export const savedWalletStore = {
  subscribe(listener: () => void) {
    savedListeners.add(listener);
    return () => savedListeners.delete(listener);
  },
  get(): string | null {
    if (savedAddress === undefined) savedAddress = readSaved()?.address ?? null;
    return savedAddress;
  },
  getServer: (): string | null => null,
};

/** Open the wallet picker and return the chosen account. */
export async function connectWallet(): Promise<SavedWallet> {
  const k = await kit();
  const { address } = await k.authModal();
  let walletId: string | undefined;
  try {
    walletId = k.selectedModule?.productId;
  } catch {
    walletId = undefined;
  }
  const saved = { address, walletId };
  writeSaved(saved);
  return saved;
}

export async function disconnectWallet() {
  writeSaved(null);
  try {
    await (await kit()).disconnect();
  } catch {
    // nothing to disconnect
  }
}

async function sign(tx: Transaction, address: string): Promise<Transaction> {
  const k = await kit();
  // Make sure this site is still allowed in the wallet (the wallet asks if
  // not) and that the wallet is on the account the transaction is for.
  let wallet;
  try {
    wallet = k.selectedModule;
  } catch {
    throw new Error("Reconnect your wallet: click Disconnect, then Connect wallet.");
  }
  const { address: current } = await wallet.getAddress();
  if (current !== address)
    throw new Error(
      `Your wallet is on a different account (${current.slice(0, 4)}…${current.slice(-4)}). Switch it to ${address.slice(0, 4)}…${address.slice(-4)}, or disconnect and connect again.`,
    );
  const { signedTxXdr } = await k.signTransaction(tx.toXDR(), {
    networkPassphrase: PASSPHRASE,
    address,
  });
  return TransactionBuilder.fromXDR(signedTxXdr, PASSPHRASE) as Transaction;
}

async function submit(tx: Transaction): Promise<rpc.Api.GetSuccessfulTransactionResponse> {
  const server = rpcServer();
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR" || sent.status === "DUPLICATE")
    throw new Error(`Stellar refused the transaction (${sent.status}).`);
  const res = await server.pollTransaction(sent.hash, { attempts: 40 });
  if (res.status !== rpc.Api.GetTransactionStatus.SUCCESS)
    throw new Error("The transaction failed on Stellar.");
  return res as rpc.Api.GetSuccessfulTransactionResponse;
}

export interface CallResult {
  hash: string;
  value: unknown;
}

/**
 * Call an escrow function as `address`: simulate, ask the wallet to sign,
 * send, and wait for Stellar to confirm.
 */
export async function callEscrow(
  address: string,
  fn: string,
  args: xdr.ScVal[],
  onStep?: (step: "sign" | "confirm") => void,
): Promise<CallResult> {
  const server = rpcServer();
  const account = await server.getAccount(address);
  const built = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(new Contract(CONTRACT_ID).call(fn, ...args))
    .setTimeout(300)
    .build();
  const prepared = await server.prepareTransaction(built);
  onStep?.("sign");
  const signed = await sign(prepared, address);
  onStep?.("confirm");
  const res = await submit(signed);
  return {
    hash: res.txHash,
    value: res.returnValue ? scValToNative(res.returnValue) : undefined,
  };
}

// ---------- argument helpers ----------

export const arg = {
  address: (a: string) => nativeToScVal(a, { type: "address" }),
  u64: (n: bigint | number) => nativeToScVal(BigInt(n), { type: "u64" }),
  i128: (n: bigint) => nativeToScVal(n, { type: "i128" }),
  bytes: (b: Uint8Array) => nativeToScVal(b, { type: "bytes" }),
};

// ---------- account, balances and USDC ----------

export interface Balances {
  funded: boolean; // the account exists on Stellar
  xlm: number;
  usdc: number | null; // null: USDC not added to this wallet yet
}

export async function getBalances(address: string): Promise<Balances> {
  const horizon = new Horizon.Server(HORIZON_URL);
  try {
    const acc = await horizon.loadAccount(address);
    let xlm = 0;
    let usdc: number | null = null;
    for (const b of acc.balances) {
      if (b.asset_type === "native") xlm = Number(b.balance);
      else if (
        "asset_code" in b &&
        b.asset_code === "USDC" &&
        b.asset_issuer === USDC_ISSUER
      )
        usdc = Number(b.balance);
    }
    return { funded: true, xlm, usdc };
  } catch (e) {
    if ((e as { response?: { status?: number } }).response?.status === 404)
      return { funded: false, xlm: 0, usdc: null };
    throw e;
  }
}

/** Let the wallet hold USDC (a Stellar "trustline"). */
export async function addUsdc(address: string): Promise<string> {
  const server = rpcServer();
  const account = await server.getAccount(address);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(Operation.changeTrust({ asset: usdcAsset() }))
    .setTimeout(300)
    .build();
  const res = await submit(await sign(tx, address));
  return res.txHash;
}

/** Testnet only: get free test XLM so the account exists. */
export async function fundWithFriendbot(address: string) {
  if (NETWORK !== "testnet") throw new Error("Friendbot only works on testnet.");
  const res = await fetch(
    `https://friendbot.stellar.org?addr=${encodeURIComponent(address)}`,
  );
  if (!res.ok && res.status !== 400)
    throw new Error("Friendbot didn't respond. Try again in a minute.");
}
