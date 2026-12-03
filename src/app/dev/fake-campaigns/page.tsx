// Fake campaign data (SF-157), development and test only (404 otherwise): put n campaign emails sent by a user in the
// last 24 hours (a Sent "Fake earlier campaign"), add n "Fake Bulk Person" people with the label "Fake bulk", and run
// campaign sending now (what the 15-minute check does first).
import { notFound } from "next/navigation";
import { sql } from "@/server/db";
import { isFakeAllowed } from "@/server/env";
import { addFakeBulkPeople, putSentCampaignEmails, runCampaignSendingNow } from "./actions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const DONE: Record<string, string> = {
  sent_put: "Campaign emails put in the last 24 hours.",
  people_added: "Fake people added with the label Fake bulk.",
  ran: "Campaign sending ran.",
  bad: "Pick a user and a number first.",
};

export default async function FakeCampaignsPage({ searchParams }: Props) {
  if (!isFakeAllowed()) notFound();
  const done = (await searchParams).done;
  const users = await sql<{ id: number; name: string; email: string }[]>`select id::int as id, name, email from users order by lower(name)`;
  const userSelect = (
    <select className="input" name="user" defaultValue="">
      <option value="">Pick a user</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.name} ({u.email})
        </option>
      ))}
    </select>
  );
  return (
    <main className="main" style={{ maxWidth: 960, margin: "0 auto" }}>
      <div className="label">
        <span className="c">//</span> FAKE CAMPAIGNS · DEVELOPMENT AND TEST ONLY
      </div>
      <h1>Fake campaign data</h1>
      {typeof done === "string" && DONE[done] && <p className="notice">{DONE[done]}</p>}
      <h2>Put n campaign emails sent by a user in the last 24 hours</h2>
      <form action={putSentCampaignEmails} className="form-acts">
        {userSelect}
        <input className="input" name="n" type="number" min={1} max={1000} defaultValue={900} aria-label="How many" />
        <button className="btn" type="submit">
          [ PUT SENT EMAILS ]
        </button>
      </form>
      <h2>Add n fake people with the label Fake bulk</h2>
      <form action={addFakeBulkPeople} className="form-acts">
        {userSelect}
        <input className="input" name="n" type="number" min={1} max={2000} defaultValue={150} aria-label="How many" />
        <button className="btn" type="submit">
          [ ADD PEOPLE ]
        </button>
      </form>
      <h2>Run campaign sending now</h2>
      <form action={runCampaignSendingNow}>
        <button className="btn solid" type="submit">
          [ RUN CAMPAIGN SENDING NOW ]
        </button>
      </form>
    </main>
  );
}
