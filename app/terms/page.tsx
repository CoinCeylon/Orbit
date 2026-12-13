import { DocumentPage } from "@/components/public-pages";
import { latestTerms } from "@/lib/circles";
import { database } from "@/lib/db";
import { formatDate } from "@/lib/format";

export const metadata = { title: "Terms and Conditions" };
export default async function Page({ searchParams }: { searchParams: Promise<{ version?: string }> }) {
  const requested = (await searchParams).version;
  const current = await latestTerms();
  const db = await database();
  const term = requested && /^[1-9][0-9]{0,8}$/.test(requested) ?
    (await db.query<typeof current>("SELECT version,title,body,published_at FROM terms WHERE version=$1", [Number(requested)]))[0] : current;
  return <DocumentPage title="Terms and Conditions">
    {term ? <article className="panel prose">
      <p className="subtle">Version {term.version} · {formatDate(term.published_at)}</p>
      <h2>{term.title}</h2>
      <div className="preserved-text">{term.body}</div>
    </article> : <p className="empty">This version is unavailable.</p>}
  </DocumentPage>;
}
