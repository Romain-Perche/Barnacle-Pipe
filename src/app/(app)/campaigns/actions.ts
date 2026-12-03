"use server";
// Campaign actions (SF-119 contracts/routes.md § Server actions). Each checks the signed-in user first, on every request
// (FR-018); drafts are shared, so no admin check. Redirects go to fixed paths built from numeric ids only.
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/server/auth/session";
import * as campaigns from "@/server/campaigns/campaigns";
import type { Link, PreviewValues } from "@/server/campaigns/merge";
import { previewValues, searchPreviewPeople, type PreviewPerson } from "@/server/campaigns/preview";
import { messages } from "@/server/messages";
import * as sending from "@/server/campaigns/sending";
import { parseSchedule, whenText } from "@/server/campaigns/send-rules";
import { setFlash } from "@/server/records/flash";
import { toId } from "@/server/records/rules";

export type NewCampaignState = { error: string; name: string; seq: number } | null;
export type SaveCampaignState =
  | { ok: true; version: number; lastEdited: string; links: Link[]; message: string; previewPersonId: number | null; preview: PreviewValues | null; seq: number }
  | { ok: false; errors: Record<string, string>; seq: number }
  | null;

function text(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
}

export async function createCampaignAction(prev: NewCampaignState, fd: FormData): Promise<NewCampaignState> {
  const user = await requireUser();
  const name = text(fd, "name");
  const r = await campaigns.createCampaign(user.id, name);
  if (!r.ok) return { error: r.error, name, seq: (prev?.seq ?? 0) + 1 };
  revalidatePath("/campaigns");
  redirect(`/campaigns/${r.id}`);
}

export async function saveCampaignAction(prev: SaveCampaignState, fd: FormData): Promise<SaveCampaignState> {
  const user = await requireUser();
  const seq = (prev?.seq ?? 0) + 1;
  const id = toId(text(fd, "id"));
  const version = toId(text(fd, "version"));
  if (id === null || version === null) return { ok: false, errors: { form: messages.campaign_gone }, seq };
  const r = await campaigns.saveCampaign(user.id, id, version, {
    name: text(fd, "name"), senderName: text(fd, "senderName"), replyTo: text(fd, "replyTo"), subject: text(fd, "subject"),
    previewText: text(fd, "previewText"), contentKind: text(fd, "contentKind"), blocks: text(fd, "blocks"), html: text(fd, "html"),
  });
  if (!r.ok) return { ok: false, errors: r.errors, seq };
  revalidatePath("/campaigns");
  // The chosen person is asked again on every save: someone may have hidden or archived them since (research.md §6).
  const previewPersonId = toId(text(fd, "previewPersonId"));
  const preview = previewPersonId === null ? null : await previewValues(user.id, previewPersonId);
  return { ok: true, version: r.version, lastEdited: r.lastEdited, links: r.links, message: r.message, previewPersonId, preview, seq };
}

// Copies the draft as last saved (only the id is posted).
export async function duplicateCampaignAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = toId(text(fd, "id"));
  const r = id === null ? ({ ok: false } as const) : await campaigns.duplicateCampaign(user.id, id);
  revalidatePath("/campaigns");
  if (r.ok) redirect(`/campaigns/${r.id}`);
  await setFlash({ code: "campaign_gone", name: "" });
  redirect("/campaigns");
}

export async function deleteCampaignAction(fd: FormData): Promise<void> {
  const user = await requireUser();
  const id = toId(text(fd, "id"));
  const r = id === null ? ({ ok: false, code: "campaign_gone" } as const) : await campaigns.deleteCampaign(user.id, id);
  revalidatePath("/campaigns");
  // SF-157 FR-018: a started campaign is never deleted (an old page may still post this).
  if (!r.ok && r.code === "campaign_started") {
    await setFlash({ code: "campaign_started", name: "" });
    redirect(`/campaigns/${id}`);
  }
  await setFlash(r.ok ? { code: "campaign_deleted", name: r.name } : { code: "campaign_gone", name: "" });
  redirect("/campaigns");
}

export async function findPreviewPeople(query: string): Promise<PreviewPerson[]> {
  const user = await requireUser();
  return searchPreviewPeople(user.id, typeof query === "string" ? query : "");
}

export async function previewPerson(personId: number): Promise<PreviewValues | null> {
  const user = await requireUser();
  const id = toId(personId);
  return id === null ? null : previewValues(user.id, id);
}

// ---- SF-157: sending (contracts in plan.md §10). Each action checks the signed-in user first; every sender-only rule is
// checked again by src/server/campaigns/sending.ts. Redirects only to /campaigns/<numeric id>.

// A message under the // SEND buttons (`seq` makes the same text show again).
export type SendState = { ok: boolean; text: string; seq: number } | null;
// The confirmation box: what it shows, and what its form posts back.
export type ConfirmState =
  | { kind: "confirm"; mode: "now" | "schedule"; id: number; name: string; segmentName: string; segmentId: number; reach: number; from: string;
      left: number; version: number; date: string; time: string; when: string; seq: number }
  | { kind: "error"; text: string; seq: number }
  | null;

const next = (prev: { seq: number } | null) => (prev?.seq ?? 0) + 1;
const page = (id: number) => `/campaigns/${id}`;

export async function chooseSegmentAction(prev: SendState, fd: FormData): Promise<SendState> {
  const user = await requireUser();
  const id = toId(text(fd, "id"));
  if (id === null) return { ok: false, text: messages.campaign_gone, seq: next(prev) };
  const raw = text(fd, "segmentId");
  const segmentId = raw === "" ? null : toId(raw);
  if (raw !== "" && segmentId === null) return { ok: false, text: messages.send_segment_gone, seq: next(prev) };
  const r = await sending.chooseSegment(user.id, id, segmentId);
  revalidatePath(page(id));
  return r.ok ? { ok: true, text: "", seq: next(prev) } : { ok: false, text: r.text, seq: next(prev) };
}

export async function sendTestAction(prev: SendState, fd: FormData): Promise<SendState> {
  const user = await requireUser();
  const id = toId(text(fd, "id"));
  if (id === null) return { ok: false, text: messages.campaign_gone, seq: next(prev) };
  const r = await sending.sendTest(user.id, id, toId(text(fd, "personId")));
  return { ok: r.ok, text: r.text, seq: next(prev) };
}

export async function prepareSendAction(prev: ConfirmState, fd: FormData): Promise<ConfirmState> {
  const user = await requireUser();
  const seq = next(prev);
  const id = toId(text(fd, "id"));
  if (id === null) return { kind: "error", text: messages.campaign_gone, seq };
  const mode = text(fd, "mode") === "schedule" ? "schedule" : "now";
  const date = text(fd, "date");
  const time = text(fd, "time");
  const now = new Date();
  let when = "";
  if (mode === "schedule") {
    const at = parseSchedule(date, time, now);
    if (!at.ok) return { kind: "error", text: at.text, seq };
    when = whenText(at.at);
  }
  const r = await sending.prepareSend(user.id, id, mode, now);
  if (!r.ok) return { kind: "error", text: r.text, seq };
  return { kind: "confirm", mode, id, ...r, date, time, when, seq };
}

export async function sendNowAction(prev: SendState, fd: FormData): Promise<SendState> {
  const user = await requireUser();
  const id = toId(text(fd, "id"));
  const version = toId(text(fd, "version"));
  const segmentId = toId(text(fd, "segmentId"));
  if (id === null || version === null || segmentId === null) return { ok: false, text: messages.send_changed, seq: next(prev) };
  const r = await sending.sendNow(user.id, id, { version, segmentId });
  if (!r.ok) return { ok: false, text: r.text, seq: next(prev) };
  await setFlash({ code: "campaign_sent", name: r.name });
  revalidatePath("/campaigns");
  redirect(page(id));
}

export async function scheduleAction(prev: SendState, fd: FormData): Promise<SendState> {
  const user = await requireUser();
  const id = toId(text(fd, "id"));
  const version = toId(text(fd, "version"));
  const segmentId = toId(text(fd, "segmentId"));
  if (id === null || version === null || segmentId === null) return { ok: false, text: messages.send_changed, seq: next(prev) };
  const r = await sending.scheduleCampaign(user.id, id, { version, segmentId, date: text(fd, "date"), time: text(fd, "time") });
  if (!r.ok) return { ok: false, text: r.text, seq: next(prev) };
  await setFlash({ code: "campaign_scheduled", name: r.name });
  revalidatePath("/campaigns");
  redirect(page(id));
}

export async function rescheduleAction(prev: SendState, fd: FormData): Promise<SendState> {
  const user = await requireUser();
  const id = toId(text(fd, "id"));
  if (id === null) return { ok: false, text: messages.campaign_gone, seq: next(prev) };
  const r = await sending.reschedule(user.id, id, { date: text(fd, "date"), time: text(fd, "time") });
  if (!r.ok) return { ok: false, text: r.text, seq: next(prev) };
  revalidatePath("/campaigns");
  revalidatePath(page(id));
  return { ok: true, text: "", seq: next(prev) };
}

export async function cancelScheduleAction(prev: SendState, fd: FormData): Promise<SendState> {
  const user = await requireUser();
  const id = toId(text(fd, "id"));
  if (id === null) return { ok: false, text: messages.campaign_gone, seq: next(prev) };
  const r = await sending.cancelSchedule(user.id, id);
  if (!r.ok) return { ok: false, text: r.text, seq: next(prev) };
  await setFlash({ code: "campaign_unscheduled", name: r.name });
  revalidatePath("/campaigns");
  redirect(page(id));
}

export async function resumeCampaignAction(prev: SendState, fd: FormData): Promise<SendState> {
  const user = await requireUser();
  const id = toId(text(fd, "id"));
  if (id === null) return { ok: false, text: messages.campaign_gone, seq: next(prev) };
  const r = await sending.resumeCampaign(user.id, id);
  revalidatePath("/campaigns");
  if (!r.ok) {
    revalidatePath(page(id));
    return { ok: false, text: r.text, seq: next(prev) };
  }
  await setFlash({ code: "campaign_resumed", name: r.name });
  redirect(page(id));
}

// The open campaign page's sending part (CampaignSendRunner): its sender only.
export async function runCampaignPartAction(campaignId: number): Promise<sending.PartResult> {
  const user = await requireUser();
  const id = toId(campaignId);
  if (id === null) return { next: "stop" };
  return sending.runCampaignPartFor(user.id, id);
}
