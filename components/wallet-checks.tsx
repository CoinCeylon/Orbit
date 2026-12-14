"use client";

import { useCallback, useEffect, useState } from "react";
import { Fingerprint, RefreshCw, Wallet } from "lucide-react";
import {
  DEFAULT_CARDANO_WALLET, listCardanoWallets, listMidnightWallets, walletErrorMessage,
  type CardanoWalletOption, type MidnightWalletOption,
} from "@/lib/browser-wallets";

type DataSignature = { signature: string; key: string };
// The part of the CIP-30 wallet API that Orbit uses. Every CIP-30 wallet offers it.
type CardanoAPI = {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  signData(address: string, payload: string): Promise<DataSignature>;
};
type Cip30Wallet = { enable(): Promise<CardanoAPI> };
type MidnightConnector = {
  connect(network: string): Promise<{ getConnectionStatus(): Promise<{ status: string; networkId: string }> }>;
};
type BrowserWindow = Window & { cardano?: Record<string, unknown>; midnight?: Record<string, unknown> };

type Result = { message: string; ok?: boolean };

async function post(data: object) {
  const response = await fetch("/api/wallet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The wallet request failed.");
  return result;
}

export function WalletChecks({ linked }: { linked: string | null }) {
  const [pending, setPending] = useState("");
  const [cardanoWallets, setCardanoWallets] = useState<CardanoWalletOption[]>([]);
  const [midnightWallets, setMidnightWallets] = useState<MidnightWalletOption[]>([]);
  const [cardanoChoice, setCardanoChoice] = useState("");
  const [midnightChoice, setMidnightChoice] = useState("");
  const [cardano, setCardano] = useState<Result | null>(linked ? { message: "Linked · " + linked.slice(0, 20) + "…", ok: true } : null);
  const [midnight, setMidnight] = useState<Result | null>(null);

  // Wallet extensions add themselves to the page shortly after it loads, so scan
  // now, again a moment later, and whenever the member presses "Find wallets".
  const scan = useCallback(() => {
    const w = window as BrowserWindow;
    const found = listCardanoWallets(w.cardano);
    setCardanoWallets(found);
    setCardanoChoice(current => found.some(o => o.key === current) ? current : found[0]?.key ?? "");
    const foundMidnight = listMidnightWallets(w.midnight);
    setMidnightWallets(foundMidnight);
    setMidnightChoice(current => foundMidnight.some(o => o.key === current) ? current : foundMidnight[0]?.key ?? "");
  }, []);
  useEffect(() => {
    scan();
    const later = setTimeout(scan, 800);
    return () => clearTimeout(later);
  }, [scan]);

  const cardanoName = cardanoWallets.find(o => o.key === cardanoChoice)?.name ?? "your wallet";

  async function checkCardano() {
    setPending("cardano");
    try {
      const wallet = (window as BrowserWindow).cardano?.[cardanoChoice] as Cip30Wallet | undefined;
      if (!wallet || typeof wallet.enable !== "function") throw new Error("Install or unlock a Cardano wallet such as Eternl, then press Find wallets.");
      const api = await wallet.enable();
      // CIP-30 reports 0 for every Cardano testnet, so Preprod itself is checked in the wallet.
      if (await api.getNetworkId() !== 0) throw new Error(`Switch ${cardanoName} to Cardano Preprod (testnet).`);
      const address = await api.getChangeAddress();
      const { id, payload } = await post({ action: "challenge", address });
      const signature = await api.signData(address, payload);
      const result = await post({ action: "link", id, signature: signature.signature, key: signature.key });
      setCardano({ message: `Linked with ${cardanoName} · ${result.address.slice(0, 20)}… Confirm Preprod in ${cardanoName}.`, ok: true });
    } catch (error) {
      setCardano({ message: walletErrorMessage(error, "Cardano linking was declined or unavailable.") });
    } finally { setPending(""); }
  }

  async function checkMidnight() {
    setPending("midnight");
    try {
      const connector = (window as BrowserWindow).midnight?.[midnightChoice] as MidnightConnector | undefined;
      if (!connector) throw new Error("No Midnight wallet found. This step is optional.");
      const api = await connector.connect("preview");
      const status = await api.getConnectionStatus();
      if (status.status !== "connected" || status.networkId !== "preview") throw new Error("Choose Midnight Preview in your Midnight wallet and try again.");
      setMidnight({ message: "Connected to Midnight Preview.", ok: true });
    } catch (error) {
      setMidnight({ message: walletErrorMessage(error, "Midnight connection was declined or unavailable.") });
    } finally { setPending(""); }
  }

  return <div className="wallet-grid">
    <section className="panel">
      <Wallet size={24} /><h2>Cardano</h2>
      <p>Pick any CIP-30 Cardano wallet (Orbit is tested with Eternl), set it to Preprod and sign the Orbit wallet-link message.</p>
      {cardanoWallets.length > 0
        ? <label>Cardano wallet
            <select value={cardanoChoice} onChange={e => setCardanoChoice(e.target.value)} disabled={!!pending}>
              {cardanoWallets.map(o => <option key={o.key} value={o.key}>{o.name}{o.key === DEFAULT_CARDANO_WALLET ? " (tested)" : ""}</option>)}
            </select>
          </label>
        : <p className="subtle">No Cardano wallet found yet. Install or unlock one (for example Eternl), then press Find wallets.</p>}
      <p className={"wallet-output " + (cardano?.ok ? "wallet-ok" : cardano ? "wallet-error" : "subtle")} role="status">{cardano?.message || "Waiting for a wallet link."}</p>
      <div className="button-row">
        <button className="button primary" onClick={checkCardano} disabled={!!pending || !cardanoChoice}>{pending === "cardano" ? `Check ${cardanoName}…` : "Link Cardano wallet"}</button>
        <button className="button secondary" onClick={scan} disabled={!!pending} type="button"><RefreshCw size={16} /> Find wallets</button>
      </div>
    </section>
    <section className="panel">
      <Fingerprint size={24} /><h2>Midnight <span className="subtle">(optional)</span></h2>
      <p>You do not need a Midnight wallet to use Orbit or to check a proof: the verifier reads the receipt contract directly. If you have a Midnight wallet, you can connect it to Preview here.</p>
      {midnightWallets.length > 1 && <label>Midnight wallet
        <select value={midnightChoice} onChange={e => setMidnightChoice(e.target.value)} disabled={!!pending}>
          {midnightWallets.map(o => <option key={o.key} value={o.key}>{o.name}</option>)}
        </select>
      </label>}
      <p className={"wallet-output " + (midnight?.ok ? "wallet-ok" : midnight ? "wallet-error" : "subtle")} role="status">
        {midnight?.message || (midnightWallets.length ? "Not connected (optional)." : "No Midnight wallet found. That is fine: this step is optional.")}
      </p>
      {midnightWallets.length > 0 && <button className="button secondary" onClick={checkMidnight} disabled={!!pending}>{pending === "midnight" ? "Connecting…" : "Connect Midnight (optional)"}</button>}
    </section>
  </div>;
}
