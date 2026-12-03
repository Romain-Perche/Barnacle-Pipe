// A campaign's page (SF-119 design A, contracts/routes.md § Pages). Any signed-in user may open any campaign.
// `?delete=1` (exactly) opens the delete confirmation; nothing from the address is shown. SF-157: a draft or a scheduled
// campaign shows the editor with // SEND (sendPanel); once sending has started, the read-only report.
import { notFound } from "next/navigation";
import { requireUser } from "@/server/auth/session";
import { getCampaignById, isEditable } from "@/server/campaigns/campaigns";
import { mergeFields } from "@/server/campaigns/merge";
import { getCampaignReport } from "@/server/campaigns/report";
import { sendPanel } from "@/server/campaigns/sending";
import { listFields } from "@/server/custom-fields/fields";
import { readFlash } from "@/server/records/flash";
import { toId } from "@/server/records/rules";
import { CampaignDeleteConfirm } from "../CampaignDeleteConfirm";
import { CampaignEditor } from "../CampaignEditor";
import { CampaignReport } from "../CampaignReport";

type Params = Record<string, string | string[] | undefined>;

// The first part after [ SEND NOW ] may run after the answer (runAfterResponse).
export const maxDuration = 60;

export default async function CampaignPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Params> }) {
  const user = await requireUser();
  const id = toId((await params).id);
  if (id === null) notFound();
  const [view, custom] = await Promise.all([getCampaignById(id), listFields("person")]);
  if (!view) notFound();
  const flash = await readFlash(["campaign_sent", "campaign_resumed", "campaign_scheduled", "campaign_unscheduled", "campaign_started"]);
  if (!isEditable(view.state)) {
    const report = await getCampaignReport(user.id, id);
    if (!report) notFound();
    return <CampaignReport report={report} notice={flash?.text} />;
  }
  const confirmDelete = (await searchParams).delete === "1";
  return (
    <>
      <CampaignEditor view={view} fields={mergeFields(custom)} send={await sendPanel(user.id, view)} notice={flash?.text} />
      {confirmDelete && <CampaignDeleteConfirm id={view.id} name={view.name} cancelHref={`/campaigns/${view.id}`} />}
    </>
  );
}
