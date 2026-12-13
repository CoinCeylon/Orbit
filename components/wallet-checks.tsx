"use client";

import { useState } from "react";
import { Fingerprint, Wallet } from "lucide-react";

type DataSignature = { signature: string; key: string };
type CardanoAPI = {
  getNetworkId(): Promise<number>;
  getChangeAddress(): Promise<string>;
  signData(address: string, payload: string): Promise<DataSignature>;
};
type MidnightProvider = {
  rdns?: string; apiVersion?: string;
  connect?(network: string): Promise<{ getConnectionStatus(): Promise<{ status: string; networkId: string }> }>;
};
type Providers = Window & {
  cardano?: { lace?: { enable(): Promise<CardanoAPI> } };
  midnight?: Record<string, MidnightProvider>;
};

type Result = { message: string; ok?: boolean };

async function post(data: object) {
  const response = await fetch("/api/wallet", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "The wallet request failed.");
  return result;
}

export function WalletChecks({ linked }: { linked: string | null }) {
  const [pending, setPending] = useState("");
  const [cardano, setCardano] = useState<Result | null>(linked ? {message: "Linked · " + linked.slice(0, 20) + "…", ok: true} : null);
  const [midnight, setMidnight] = useState<Result | null>(null);

  async function checkCardano() {
    setPending("cardano");
    try {
      const provider = (window as Providers).cardano?.lace;
      if (!provider) throw new Error("Open the Lace Cardano wallet, unlock it and reload Orbit.");
      const api = await provider.enable();
      if (await api.getNetworkId() !== 0) throw new Error("Switch Cardano to Preprod in Lace.");
      const address = await api.getChangeAddress();
      const { id, payload } = await post({ action: "challenge", address });
      const signature = await api.signData(address, payload);
      const result = await post({ action: "link", id, signature: signature.signature, key: signature.key });
      setCardano({ message: "Linked · " + result.address.slice(0, 20) + "… Confirm Preprod in Lace.", ok: true });
    } catch (error) {
      const text = error instanceof Error ? error.message : "Cardano linking was declined or unavailable.";
      setCardano({message: text});
    } finally { setPending(""); }
  }

  async function checkMidnight() {
    setPending("midnight");
    try {
      const providers = Object.values((window as Providers).midnight || {}).filter(p =>
        p?.rdns === "io.lace.wallet" && typeof p.connect === "function" &&
        typeof p.apiVersion === "string" && /^4\.\d+\.\d+(?:-canary\.[0-9a-z.-]+)?$/.test(p.apiVersion),
      );
      if (providers.length !== 1) throw new Error(providers.length ? "Enable one Lace connector and reload Orbit." : "Unlock Lace and enable its Midnight account, then reload Orbit.");
      const api = await providers[0].connect!("preview");
      const status = await api.getConnectionStatus();
      if (status.status !== "connected" || status.networkId !== "preview") throw new Error("Choose Midnight Preview in Lace and try again.");
      setMidnight({ message: "Connected to Midnight Preview.", ok: true });
    } catch (error) {
      setMidnight({message: error instanceof Error ? error.message : "Midnight connection was declined or unavailable."});
    } finally { setPending(""); }
  }

  return <div className="wallet-grid">
    <section className="panel">
      <Wallet size={24} /><h2>Cardano</h2>
      <p>Switch to Cardano Preprod. Sign the Orbit wallet-link message in Lace.</p>
      <p className={"wallet-output " + (cardano?.ok ? "wallet-ok" : cardano ? "wallet-error" : "subtle")} role="status">{cardano?.message || "Waiting for a wallet link."}</p>
      <button className="button primary" onClick={checkCardano} disabled={!!pending}>{pending === "cardano" ? "Check Lace…" : "Link Cardano wallet"}</button>
    </section>
    <section className="panel">
      <Fingerprint size={24} /><h2>Midnight</h2>
      <p>Switch to Midnight Preview and approve the connection in Lace.</p>
      <p className={"wallet-output " + (midnight?.ok ? "wallet-ok" : midnight ? "wallet-error" : "subtle")} role="status">{midnight?.message || "Waiting for a connection."}</p>
      <button className="button primary" onClick={checkMidnight} disabled={!!pending}>{pending === "midnight" ? "Check Lace…" : "Connect Midnight"}</button>
    </section>
  </div>;
}
