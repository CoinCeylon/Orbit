import { requireAccount } from "@/lib/auth";
import { acceptedTerms } from "@/lib/circles";
import { ActionForm } from "@/components/action-form";
import { PageHeading, TermsNotice } from "@/components/workspace-ui";
import { createCircleAction } from "@/app/actions";

export const metadata = { title: "Create circle" };
export default async function Page() {
  const user = await requireAccount();
  const terms = await acceptedTerms(user.id);
  return <>
    <PageHeading title="Create a circle" detail="Set the agreement for a ten-member practice circle." />
    {!terms.accepted ? <TermsNotice version={terms.version} /> :
      <section className="panel form-panel">
        <ActionForm action={createCircleAction} label="Create draft circle">
          <label>Circle name<input name="name" required minLength={2} maxLength={60} placeholder="Campus savings circle" /></label>
          <div className="fields-row">
            <label>Payment window (hours)<input name="hours" type="number" min={1} max={720} defaultValue={24} required /></label>
            <label>Grace period (hours)<input name="grace" type="number" min={0} max={168} defaultValue={2} required /></label>
          </div>
          <label>Reserve funder’s slot<select name="funder" defaultValue={1}>{Array.from({ length: 10 }, (_, i) =>
            <option value={i + 1} key={i}>Member {String(i + 1).padStart(2, "0")}</option>)}</select></label>
          <div className="agreement-line"><span>Contribution <strong>5 tADA</strong></span><span>Pot <strong>50 tADA</strong></span><span>Rounds <strong>10</strong></span></div>
          <label className="check-label"><input type="checkbox" name="agreed" value="yes" required />I approve these rules and take payout slot 01.</label>
        </ActionForm>
      </section>}
  </>;
}
