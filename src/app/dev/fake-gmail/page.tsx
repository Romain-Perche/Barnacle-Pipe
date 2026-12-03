// The fake Gmail mailbox (SF-118 research.md §14, FR-018), development and tests only: pick a user, put a received or
// sent message in their fake mailbox (with or without delivering its notice), run the 15-minute check, refuse the key,
// fail renewals, forget history; SF-128: put 100 past conversations, put a message days ago, slow down the next call,
// make Gmail unreachable; see the mailbox's messages with their labels, the key's status and the watch's. SF-157: refuse
// sends to an address, refuse the key after n sends; each message's Reply-To, List-Unsubscribe headers and text part.
// 404 unless fakes are allowed and Gmail runs on the fake.
import { notFound } from "next/navigation";
import { sql } from "@/server/db";
import { gmailConfig, isFakeAllowed } from "@/server/env";
import { fakeGmail } from "@/server/gmail/fake-gmail";
import type { GmailPart } from "@/server/gmail/rules";
import {
  forgetFakeHistory,
  putFakeMessage,
  putPastConversations,
  refuseFakeKey,
  refuseFakeKeyAfter,
  refuseFakeRecipient,
  runFakeCheck,
  slowDownFakeGmail,
  toggleFakeRenewals,
  toggleFakeUnreachable,
} from "./actions";

export const dynamic = "force-dynamic";

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : "");
const DONE: Record<string, string> = {
  delivered: "Message put in and its notice delivered.",
  dropped: "Message put in; its notice was dropped.",
  no_watch: "Message put in; no notice (no active watch).",
  checked: "The 15-minute check ran.",
  refused: "Google no longer accepts this user's key.",
  renewals: "Renewals switched.",
  forgot: "Gmail forgot its history.",
  no_user: "Pick a user first.",
  past_mailbox: "100 past conversations put in (no notices).",
  slowed: "The next Gmail call will ask to slow down for 30 seconds.",
  unreachable_on: "Gmail can't be reached.",
  unreachable_off: "Gmail can be reached again.",
  no_address: "Type an address first.",
  recipient_refused: "Gmail now refuses emails to that address.",
  recipient_ok: "Gmail accepts emails to that address again.",
  key_after: "Google will refuse this user's key after that many more sends.",
};

// SF-157: the text/plain part of a message (the campaign email's unsubscribe address readable).
function textOf(part: GmailPart): string {
  if (part.parts) return part.parts.map(textOf).find((t) => t !== "") ?? "";
  return part.mimeType === "text/plain" && !part.filename && part.body?.data ? Buffer.from(part.body.data, "base64url").toString("utf8") : "";
}

export default async function FakeGmailPage({ searchParams }: Props) {
  if (!isFakeAllowed() || gmailConfig().mode !== "fake") notFound();
  const q = await searchParams;
  const users = await sql<{ email: string; name: string }[]>`select email, name from users order by lower(name)`;
  const user = users.find((u) => u.email === one(q.user).toLowerCase())?.email ?? "";
  const fake = fakeGmail();
  const box = user ? fake.mailbox(user) : [];
  const watch = user ? fake.watchOf(user) : null;
  const head = (m: (typeof box)[number], name: string) => m.payload.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? "";
  const threads = [...new Set(box.map((m) => m.threadId))];
  const userField = <input type="hidden" name="user" value={user} />;
  return (
    <main className="main" style={{ maxWidth: 960, margin: "0 auto" }}>
      <div className="label">
        <span className="c">//</span> FAKE GMAIL · DEVELOPMENT AND TEST ONLY
      </div>
      <h1>Fake mailbox</h1>
      {DONE[one(q.done)] && <p className="notice">{DONE[one(q.done)]}</p>}
      <form method="get" className="form-acts">
        <select className="input" name="user" defaultValue={user}>
          <option value="">Pick a user</option>
          {users.map((u) => (
            <option key={u.email} value={u.email}>
              {u.name} ({u.email})
            </option>
          ))}
        </select>
        <button className="btn" type="submit">
          [ OPEN ]
        </button>
      </form>
      {user && (
        <>
          <p className="hint">
            Key: {fake.keyStatusOf(user)} · Watch: {watch ? `active until ${new Date(watch.expiration).toISOString()}` : "none"} · Renewals:{" "}
            {fake.isFailingWatch() ? "failing" : "working"}
          </p>
          <div className="form-acts">
            <form action={runFakeCheck}>
              {userField}
              <button className="btn solid" type="submit">
                [ RUN THE 15-MINUTE CHECK ]
              </button>
            </form>
            <form action={refuseFakeKey}>
              {userField}
              <button className="btn" type="submit">
                [ REFUSE THE KEY ]
              </button>
            </form>
            <form action={toggleFakeRenewals}>
              {userField}
              <button className="btn" type="submit">
                [ FAIL RENEWALS ]
              </button>
            </form>
            <form action={forgetFakeHistory}>
              {userField}
              <button className="btn" type="submit">
                [ FORGET HISTORY ]
              </button>
            </form>
            <form action={putPastConversations}>
              {userField}
              <button className="btn" type="submit">
                [ PUT 100 PAST CONVERSATIONS ]
              </button>
            </form>
            <form action={slowDownFakeGmail}>
              {userField}
              <button className="btn" type="submit">
                [ SLOW DOWN NEXT CALL ]
              </button>
            </form>
            <form action={toggleFakeUnreachable}>
              {userField}
              <button className="btn" type="submit">
                {fake.isUnreachable() ? "[ GMAIL UNREACHABLE: OFF ]" : "[ GMAIL UNREACHABLE: ON ]"}
              </button>
            </form>
          </div>
          <h2>Campaign sending switches</h2>
          <p className="hint">
            Refused addresses: {fake.refusedRecipientList().map((r) => `${r.address} (${r.status})`).join(", ") || "none"} · Key refused after:{" "}
            {fake.refuseKeyAfterList().map((r) => `${r.email} in ${r.n} sends`).join(", ") || "never"}
          </p>
          <form action={refuseFakeRecipient} className="form-acts">
            {userField}
            <label className="field">
              <span>Refuse sends to address</span>
              <input className="input" name="address" type="email" placeholder="fake.bulk.1@fake.example" />
            </label>
            <select className="input" name="how" defaultValue="400">
              <option value="400">Refuse (400)</option>
              <option value="503">Unavailable (503)</option>
              <option value="off">Accept again</option>
            </select>
            <button className="btn" type="submit">
              [ APPLY ]
            </button>
          </form>
          <form action={refuseFakeKeyAfter} className="form-acts">
            {userField}
            <label className="field">
              <span>Refuse the key after n sends</span>
              <input className="input" name="n" type="number" min={1} defaultValue={1} />
            </label>
            <button className="btn" type="submit">
              [ REFUSE THE KEY AFTER N SENDS ]
            </button>
          </form>
          <h2>Put in a message</h2>
          <form action={putFakeMessage} className="stack">
            {userField}
            <label className="field">
              <span>Received or sent</span>
              <select className="input" name="direction" defaultValue="received">
                <option value="received">Received</option>
                <option value="sent">Sent</option>
              </select>
            </label>
            {(["from", "to", "cc", "bcc", "subject"] as const).map((k) => (
              <label key={k} className="field">
                <span>{k === "cc" || k === "bcc" ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)}</span>
                <input className="input" name={k} type="text" autoComplete="off" />
              </label>
            ))}
            <label className="field">
              <span>Text</span>
              <textarea className="input" name="text" rows={3} />
            </label>
            <label className="field">
              <span>HTML</span>
              <textarea className="input" name="html" rows={2} />
            </label>
            <label className="field">
              <span>Attachments (one &quot;name:size&quot; per line)</span>
              <textarea className="input" name="attachments" rows={2} placeholder="contract.pdf:20971520" />
            </label>
            <label className="field">
              <span>Message-ID (optional; the same in two mailboxes: one email copied twice)</span>
              <input className="input" name="messageId" placeholder="<shared-1@example.test>" />
            </label>
            <label className="field">
              <span>Date offset in minutes (negative: earlier)</span>
              <input className="input" name="offset" type="number" defaultValue={0} />
            </label>
            <label className="field">
              <span>Days ago</span>
              <input className="input" name="days" type="number" min={0} defaultValue={0} />
            </label>
            <label className="field">
              <span>Label</span>
              <select className="input" name="label" defaultValue="INBOX">
                {["INBOX", "SPAM", "DRAFT", "TRASH"].map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Conversation</span>
              <select className="input" name="thread" defaultValue="">
                <option value="">New conversation</option>
                {threads.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" name="deliver" defaultChecked /> Deliver its notice
            </label>
            <button className="btn solid" type="submit">
              [ PUT IN THE MAILBOX ]
            </button>
          </form>
          <h2>Messages ({box.length})</h2>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>From</th>
                <th>To</th>
                <th>Subject</th>
                <th>Labels</th>
                <th>Conversation</th>
              </tr>
            </thead>
            <tbody>
              {[...box].reverse().map((m) => (
                <tr key={m.id}>
                  <td>{new Date(Number(m.internalDate)).toISOString()}</td>
                  <td>{head(m, "from")}</td>
                  <td>{head(m, "to")}</td>
                  <td>
                    {head(m, "subject")}
                    {head(m, "reply-to") && <div>{`Reply-To ${head(m, "reply-to")}`}</div>}
                    {head(m, "list-unsubscribe") && <div>{`List-Unsubscribe ${head(m, "list-unsubscribe")}`}</div>}
                    {head(m, "list-unsubscribe-post") && <div>{`List-Unsubscribe-Post ${head(m, "list-unsubscribe-post")}`}</div>}
                    {textOf(m.payload) && (
                      <details>
                        <summary>Text</summary>
                        <pre style={{ whiteSpace: "pre-wrap" }}>{textOf(m.payload)}</pre>
                      </details>
                    )}
                  </td>
                  <td>{m.labelIds.join(", ")}</td>
                  <td>
                    {`thread ${m.threadId}`}
                    {head(m, "in-reply-to") && <div>{`In-Reply-To ${head(m, "in-reply-to")}`}</div>}
                    {head(m, "references") && <div>{`References ${head(m, "references")}`}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}
