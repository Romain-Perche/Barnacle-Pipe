// SF-135: the email panel docked on the right of a deal, person, organisation or conversation page (design A). It wraps
// the page's content in a two-column frame (page | panel) and reads what the panel needs: the Gmail state, the new email
// box, the box `?email=` asks for (`new`, `reply-<id>`, `reply-all-<id>`, `forward-<id>`) and the user's folded / open
// choice (an ask always unfolds). No panel with Gmail off, nor on a record page whose record is hidden or archived.
// The text of `?email=` is never shown: only its parse drives the box; the client gets it as an opaque change key.
import { connectionOf, emailBox, gmailState, readRecord, type ComposeTarget } from "@/server/emails/compose";
import { emailPanelFolded } from "@/server/emails/panel-pref";
import { dockMode } from "@/server/emails/panel-rules";
import { replyBox } from "@/server/emails/reply";
import { parseEmailParam } from "@/server/emails/reply-rules";
import { sql } from "@/server/db";
import type { Target } from "@/server/records/timeline";
import { EmailPanel } from "./EmailPanel";

const composeTarget = (t: Target): ComposeTarget =>
  "dealId" in t ? { kind: "deal", id: t.dealId } : "personId" in t ? { kind: "person", id: t.personId } : { kind: "organisation", id: t.organisationId };

export async function EmailDock({ viewerId, target, email, back, recordPage, children }: {
  viewerId: number; target: Target | null; email?: string; back: string; recordPage: boolean; children: React.ReactNode;
}) {
  const ask = parseEmailParam(email);
  const gmail = gmailState(await connectionOf(viewerId));
  const record = target ? composeTarget(target) : null;
  const fresh = record ? await emailBox(viewerId, record) : null;
  if (dockMode(recordPage, fresh, gmail) === "none") return <>{children}</>;
  let box = fresh;
  if (ask && ask.mode !== "new") {
    // A record page whose record is hidden or archived is not reached here (no panel); on the conversation page the
    // record is only used for its files while it is visible and not archived (replyBox checks).
    const r = record ? await readRecord(sql, viewerId, record) : null;
    box = await replyBox(viewerId, ask, record && r && !r.archived ? record : null);
  }
  const folded = ask ? false : await emailPanelFolded(viewerId);
  return (
    <div className="withpanel">
      <div className="pagecol">{children}</div>
      <EmailPanel box={box} fresh={fresh} ask={ask ? (email ?? null) : null} gmail={gmail} folded={folded} back={back} />
    </div>
  );
}
