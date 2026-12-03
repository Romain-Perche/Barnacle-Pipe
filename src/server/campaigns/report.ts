// A started campaign's page (SF-157 plan.md §8, FR-012, FR-014): who sent it, when it started and ended, the counts,
// the segment as it was when sending started, and every recipient with their result. A person the viewer cannot see
// is "A private person" and a deleted one "A deleted person", both without address (visiblePerson in the join).
import { getCampaignById, type CampaignView } from "@/server/campaigns/campaigns";
import { canResume, recipientLine, statusLine, stopText, type RecipientReason, type RecipientState } from "@/server/campaigns/send-rules";
import { sql } from "@/server/db";
import { formatDateTime } from "@/server/format";
import { visiblePerson } from "@/server/records/visibility";

export type CampaignReport = {
  view: CampaignView;
  status: string;
  stopLine: string | null;
  canResume: boolean;
  isSender: boolean;
  started: string | null;
  ended: string | null;
  counts: { sent: number; failed: number; leftOut: number; waiting: number; done: number; total: number };
  recipients: { position: number; name: string; address: string; result: string }[];
};

export async function getCampaignReport(viewerId: number, id: number): Promise<CampaignReport | null> {
  const view = await getCampaignById(id);
  if (!view) return null;
  const rows = await sql<{ position: number; email: string; state: RecipientState; reason: RecipientReason | null; visible: boolean; exists: boolean; name: string | null }[]>`
    select r.position, r.email, r.state, r.reason, p.id is not null as visible,
           exists (select 1 from persons x where x.id = r.person_id) as exists, btrim(p.first_name || ' ' || p.last_name) as name
    from campaign_recipients r left join persons p on p.id = r.person_id and ${visiblePerson(sql, viewerId, "p")}
    where r.campaign_id = ${id} order by r.position`;
  const n = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length;
  const counts = {
    sent: n((r) => r.state === "sent"),
    failed: n((r) => r.state === "failed"),
    leftOut: n((r) => r.state === "left_out"),
    waiting: n((r) => r.state === "waiting" || r.state === "sending"),
    done: n((r) => r.state === "sent" || r.state === "failed" || r.state === "left_out"),
    total: rows.length,
  };
  return {
    view,
    status: statusLine({ state: view.state, scheduledFor: view.scheduledFor, endedAt: view.endedAt, stopReason: view.stopReason, stopArgs: view.stopArgs, counts }),
    stopLine: view.state === "stopped" ? stopText(view.stopReason, view.stopArgs) : null,
    canResume: canResume({ state: view.state, senderId: view.sender?.id ?? null, stopReason: view.stopReason }, viewerId),
    isSender: view.sender?.id === viewerId,
    started: view.startedAt ? formatDateTime(view.startedAt) : null,
    ended: view.endedAt ? formatDateTime(view.endedAt) : null,
    counts,
    recipients: rows.map((r) => ({ position: r.position, ...recipientLine(r, r.visible) })),
  };
}
