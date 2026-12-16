"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { ExternalLink, Wallet as WalletIcon } from "lucide-react";
import { useMe } from "@/components/Identity";
import { updateMyProfile } from "@/lib/store";
import { formatUsdc, shortAddress } from "@/lib/format";
import {
  explainChainError,
  NETWORK,
  stellarConfigured,
  USDC_FAUCET,
} from "@/lib/stellar/config";
import {
  addUsdc,
  connectWallet,
  disconnectWallet,
  fundWithFriendbot,
  getBalances,
  prepareWallet,
  savedWalletStore,
  type Balances,
} from "@/lib/stellar/wallet";

interface WalletCtx {
  address: string | null;
  balances: Balances | null;
  connect: () => Promise<string | null>;
  disconnect: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<WalletCtx>({
  address: null,
  balances: null,
  connect: async () => null,
  disconnect: async () => {},
  refresh: async () => {},
});

export const useWallet = () => useContext(Ctx);

export function WalletProvider({ children }: { children: React.ReactNode }) {
  // Remembered between visits; read in the browser only
  const address = useSyncExternalStore(
    savedWalletStore.subscribe,
    savedWalletStore.get,
    savedWalletStore.getServer,
  );
  const [loaded, setLoaded] = useState<{
    address: string;
    balances: Balances | null;
  } | null>(null);

  // Check the saved wallet is still one we offer (clears it if not)
  useEffect(() => {
    if (address) prepareWallet().catch(() => {});
  }, [address]);

  useEffect(() => {
    if (!address) return;
    let live = true;
    getBalances(address)
      .catch(() => null)
      .then((b) => live && setLoaded({ address, balances: b }));
    return () => {
      live = false;
    };
  }, [address]);

  const balances = address && loaded?.address === address ? loaded.balances : null;

  const refresh = useCallback(async () => {
    if (!address) return;
    const b = await getBalances(address).catch(() => null);
    setLoaded({ address, balances: b });
  }, [address]);

  const connect = useCallback(async () => (await connectWallet()).address, []);

  const disconnect = useCallback(async () => {
    await disconnectWallet();
    setLoaded(null);
  }, []);

  return (
    <Ctx.Provider value={{ address, balances, connect, disconnect, refresh }}>
      {children}
    </Ctx.Provider>
  );
}

/**
 * Everything a person needs before they can post or take a task: a wallet,
 * linked to their profile, active on Stellar, and able to hold USDC.
 * Renders `children` once all of that is true.
 */
export function WalletGate({
  needUsdc = 0,
  children,
}: {
  needUsdc?: number;
  children: React.ReactNode;
}) {
  const { me } = useMe();
  const { address, balances, connect, refresh } = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function step(label: string, fn: () => Promise<unknown>) {
    setBusy(label);
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(explainChainError(e));
    } finally {
      setBusy(null);
    }
  }

  if (!stellarConfigured())
    return (
      <Note title="Payments aren't switched on">
        This copy of Taskwell isn&apos;t connected to the Stellar escrow
        contract yet.
      </Note>
    );

  let body: React.ReactNode = null;
  if (!address) {
    body = (
      <Step
        title="Connect a Stellar wallet"
        text="Taskwell never holds your money. Payments go through the Taskwell escrow contract on Stellar, signed from your own wallet."
        action="Connect wallet"
        busy={busy}
        onClick={() => step("Connecting…", connect)}
      />
    );
  } else if (me && me.stellar_address !== address) {
    body = (
      <Step
        title={
          me.stellar_address
            ? "Switch your profile to this wallet?"
            : "Use this wallet for Taskwell"
        }
        text={`Payments for your tasks will go to and from ${shortAddress(address)}.${
          me.stellar_address
            ? ` Your profile uses ${shortAddress(me.stellar_address)} at the moment.`
            : ""
        }`}
        action="Use this wallet"
        busy={busy}
        onClick={() =>
          step("Saving…", () =>
            updateMyProfile(me.id, { stellar_address: address }),
          )
        }
      />
    );
  } else if (!balances) {
    body = <p className="text-ink-soft">Checking your wallet…</p>;
  } else if (!balances.funded) {
    body =
      NETWORK === "testnet" ? (
        <Step
          title="Activate your wallet"
          text="New Stellar accounts need a little XLM to exist. On testnet it's free."
          action="Get free test XLM"
          busy={busy}
          onClick={() => step("Funding…", () => fundWithFriendbot(address))}
        />
      ) : (
        <Note title="Activate your wallet">
          Send a few XLM to {shortAddress(address)} so the account exists on
          Stellar.
        </Note>
      );
  } else if (balances.usdc === null) {
    body = (
      <Step
        title="Add USDC to your wallet"
        text="Your wallet needs to accept USDC before it can pay or be paid. This is a one-time step."
        action="Add USDC"
        busy={busy}
        onClick={() => step("Confirm in your wallet…", () => addUsdc(address))}
      />
    );
  } else if (balances.usdc < needUsdc) {
    body = (
      <Note title={`You need ${formatUsdc(needUsdc)} USDC`}>
        Your wallet has {formatUsdc(balances.usdc)} USDC.{" "}
        {NETWORK === "testnet" && (
          <>
            Get free test USDC from{" "}
            <a
              href={USDC_FAUCET}
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline"
            >
              Circle&apos;s faucet
            </a>{" "}
            (choose Stellar testnet), then{" "}
          </>
        )}
        <button
          className="font-semibold underline"
          onClick={() => step("Checking…", refresh)}
        >
          check again
        </button>
        .
      </Note>
    );
  }

  if (!body) return <>{children}</>;
  return (
    <div className="space-y-3">
      {body}
      {error && <p className="text-sm font-semibold text-danger">{error}</p>}
    </div>
  );
}

function Step({
  title,
  text,
  action,
  busy,
  onClick,
}: {
  title: string;
  text: string;
  action: string;
  busy: string | null;
  onClick: () => void;
}) {
  return (
    <div className="space-y-3">
      <h3 className="flex items-center gap-2 font-display text-lg font-bold">
        <WalletIcon size={18} aria-hidden /> {title}
      </h3>
      <p className="text-ink-soft">{text}</p>
      <button className="btn-primary" disabled={!!busy} onClick={onClick}>
        {busy ?? action}
      </button>
    </div>
  );
}

function Note({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <h3 className="font-display text-lg font-bold">{title}</h3>
      <p className="text-ink-soft">{children}</p>
    </div>
  );
}

/** Wallet summary for the profile page. */
export function WalletPanel() {
  const { me } = useMe();
  const { address, balances, disconnect, refresh } = useWallet();
  const ready =
    !!address && me?.stellar_address === address && !!balances?.funded &&
    balances.usdc !== null;

  return (
    <section className="rounded-[20px] bg-plum p-5 text-paper sm:p-7">
      <div className="flex items-center gap-2">
        <WalletIcon className="text-gold" size={22} aria-hidden />
        <h2 className="font-display text-lg font-bold">Stellar wallet</h2>
        <span className="ml-auto rounded-full bg-plum-2 px-2.5 py-0.5 text-xs font-semibold capitalize text-[#cfc6e0]">
          {NETWORK}
        </span>
      </div>
      {address && (
        <div className="mt-4 space-y-1">
          <p className="break-all font-mono text-sm">{address}</p>
          {balances?.funded && (
            <p className="text-[#e4ddef]">
              {balances.usdc === null
                ? "USDC not added yet"
                : `${formatUsdc(balances.usdc)} USDC`}
              {" · "}
              {balances.xlm.toFixed(2)} XLM
            </p>
          )}
        </div>
      )}
      <div className="mt-4 rounded-xl bg-paper p-4 text-ink">
        {ready ? (
          <p>
            Ready. You post and get paid from this wallet.{" "}
            <a
              href={`https://stellar.expert/explorer/${NETWORK === "mainnet" ? "public" : "testnet"}/account/${address}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              See it on Stellar <ExternalLink size={14} aria-hidden />
            </a>
          </p>
        ) : (
          <WalletGate>{null}</WalletGate>
        )}
      </div>
      {address && (
        <div className="mt-4 flex flex-wrap gap-4 text-sm font-semibold">
          <button className="text-gold underline" onClick={refresh}>
            Refresh balances
          </button>
          <button className="text-[#cfc6e0] underline" onClick={disconnect}>
            Disconnect
          </button>
        </div>
      )}
    </section>
  );
}
