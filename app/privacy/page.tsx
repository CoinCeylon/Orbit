import { DocumentPage } from "@/components/public-pages";

export const metadata = { title: "Privacy" };
export default function Page() {
  return <DocumentPage title="Privacy">
    <article className="panel prose">
      <h2>Your account</h2><p>Orbit uses your email to verify your account and recover access. Session cookies keep you signed in. Staff access is restricted to accounts with administrator permission and two-factor authentication.</p>
      <h2>Your circle</h2><p>Other members see your slot and alias. Circle agreements, dispute records and simulated contributions are stored in the project database. Use fictional details while testing.</p>
      <h2>Wallets and proofs</h2><p>Your own wallet (for example Eternl) handles wallet permissions and holds your keys; Orbit never sees them. Testnet transaction addresses and amounts can be seen on Cardano. Private proof inputs belong on the member’s device. An Orbit demo receipt link exposes only its validity and can be revoked by the member.</p>
      <h2>Video</h2><p>The local guide video is served with Orbit. An administrator may replace it with a YouTube embed, which loads from YouTube’s privacy-enhanced player.</p>
    </article>
  </DocumentPage>;
}
