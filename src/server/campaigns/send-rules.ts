// Pure rules of campaign sending (SF-157 plan.md §3): the refusal order, the 24-hour limit, the schedule's UK time, the
// Campaigns table's Status texts, what a send error does to one recipient, the CRM's own Message-ID and the recipient
// lines of the report. Client-safe: no database, no Next.js, no server-only import (errors are told apart by name).
import { existsInUk, ukInstant } from "@/server/activities/rules";
import { formatDate, ukParts } from "@/server/format";
import { messages, templates } from "@/server/messages";

export const DAILY_LIMIT = 1000;
export const WINDOW_MS = 24 * 60 * 60 * 1000;

export type CampaignState = "draft" | "scheduled" | "sending" | "sent" | "stopped";
export type StopReason = "gmail_reconnect" | "gmail_disconnected" | "daily_limit" | "segment_deleted" | "sender_deactivated" | "not_ready";
export type NotReadyProblem = "still_empty" | "unknown_tags" | "segment_broken";
export type StopArgs = { toSend: number; left: number } | { problem: NotReadyProblem } | null;
export type RecipientState = "waiting" | "sending" | "sent" | "failed" | "left_out";
export type LeftOutReason = "unsubscribed" | "archived" | "deleted" | "no_email" | "hidden";
export type FailReason = "refused" | "unknown";
export type RecipientReason = LeftOutReason | FailReason;

export type Refusal = { code: string; text: string };

// The first thing that stops a draft from being sent, in this order (a test skips the segment rules).
export function sendProblems(
  d: { stillEmpty: readonly string[]; unknownTags: readonly string[]; segmentId: number | null; segmentBroken: boolean },
  o: { segment: boolean } = { segment: true },
): Refusal | null {
  if (d.stillEmpty.length > 0) return { code: "send_still_empty", text: templates.send_still_empty(d.stillEmpty.join(", ")) };
  if (d.unknownTags.length > 0) return { code: "send_unknown_tags", text: templates.send_unknown_tags(d.unknownTags.join(", ")) };
  if (!o.segment) return null;
  if (d.segmentId === null) return { code: "send_pick_segment", text: messages.send_pick_segment };
  if (d.segmentBroken) return { code: "send_segment_broken", text: messages.send_segment_broken };
  return null;
}

export type Check = { ok: true } | ({ ok: false } & Refusal);

// Send now: somebody to send to, and no more than what is left of the sender's 1,000 in 24 hours.
export function limitCheck(reach: number, left: number): Check {
  if (reach === 0) return { ok: false, code: "send_nobody", text: messages.send_nobody };
  if (reach > left) return { ok: false, code: "send_over_limit", text: templates.send_over_limit(reach, left) };
  return { ok: true };
}

// Schedule: somebody, and at most 1,000 (the limit is checked again when it starts).
export function scheduleCheck(reach: number): Check {
  if (reach === 0) return { ok: false, code: "send_nobody", text: messages.send_nobody };
  if (reach > DAILY_LIMIT) return { ok: false, code: "send_over_1000", text: messages.send_over_1000 };
  return { ok: true };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// A UK date (YYYY-MM-DD) and time (HH:MM) in the future that exists in UK time (the spring hour is skipped).
export function parseSchedule(date: string, time: string, now: Date): { ok: true; at: Date } | { ok: false; text: string } {
  const bad = { ok: false as const, text: messages.send_bad_time };
  if (!DATE.test(date) || !TIME.test(time)) return bad;
  if (!existsInUk(date, time)) return bad;
  const at = ukInstant(date, time);
  return at.getTime() > now.getTime() ? { ok: true, at } : bad;
}

// "4 Dec 2026" in UK time (the day without a leading zero, as the spec writes it).
export function dayText(at: Date): string {
  return formatDate(at).replace(/^0/, "");
}

// "4 Dec 2026 09:00" in UK time.
export function whenText(at: Date): string {
  const p = ukParts(at);
  return `${dayText(at)} ${p.hour}:${p.minute}`;
}

// The <input type="date"> / <input type="time"> values of a time, in UK time.
export function ukInputs(at: Date): { date: string; time: string } {
  const p = ukParts(at);
  return { date: `${p.year}-${p.month.padStart(2, "0")}-${p.day}`, time: `${p.hour}:${p.minute}` };
}

export function stopText(reason: StopReason | null, args: StopArgs): string {
  switch (reason) {
    case "gmail_reconnect":
      return messages.stop_gmail_reconnect;
    case "gmail_disconnected":
      return messages.stop_gmail_disconnected;
    case "daily_limit":
      return args && "toSend" in args ? templates.stop_daily_limit(args.toSend, args.left) : templates.stop_daily_limit(0, 0);
    case "segment_deleted":
      return messages.stop_segment_deleted;
    case "sender_deactivated":
      return messages.stop_sender_deactivated;
    case "not_ready":
      return args && "problem" in args ? messages[`stop_not_ready_${args.problem}`] : "";
    default:
      return "";
  }
}

// A scheduled campaign checked again when it starts: the refusal codes that stop it as "not ready" (a missing segment
// stays the "segment deleted" stop).
export function notReadyProblem(code: string): NotReadyProblem | null {
  switch (code) {
    case "send_still_empty":
      return "still_empty";
    case "send_unknown_tags":
      return "unknown_tags";
    case "send_segment_broken":
      return "segment_broken";
    default:
      return null;
  }
}

export type Counts = { sent: number; failed: number; done: number; total: number };
export type StatusInput = {
  state: CampaignState; scheduledFor: Date | null; endedAt: Date | null; stopReason: StopReason | null; stopArgs: StopArgs; counts: Counts;
};

// The Campaigns table's Status (FR-013); done = sent + failed + left out.
export function statusLine(c: StatusInput): string {
  switch (c.state) {
    case "draft":
      return messages.campaign_status_draft;
    case "scheduled":
      return `${messages.campaign_status_scheduled} · ${c.scheduledFor ? whenText(c.scheduledFor) : ""}`;
    case "sending":
      return templates.report_progress(c.counts.done, c.counts.total);
    case "sent":
      return [
        messages.campaign_status_sent,
        ...(c.endedAt ? [dayText(c.endedAt)] : []),
        `${c.counts.sent.toLocaleString("en-GB")} sent`,
        `${c.counts.failed.toLocaleString("en-GB")} failed`,
      ].join(" · ");
    case "stopped":
      return `${messages.campaign_status_stopped} · ${stopText(c.stopReason, c.stopArgs)}`;
  }
}

const RESUMABLE: readonly (StopReason | null)[] = ["gmail_reconnect", "gmail_disconnected", "daily_limit"];

// [ RESUME ]: only its sender, and only after a stop they can undo.
export function canResume(c: { state: CampaignState; senderId: number | null; stopReason: StopReason | null }, viewerId: number): boolean {
  return c.state === "stopped" && c.senderId === viewerId && RESUMABLE.includes(c.stopReason);
}

export type Fate = { kind: "failed"; reason: FailReason } | { kind: "retry"; seconds: number } | { kind: "stop"; reason: StopReason };

// What a send error does to the claimed recipient: failed (Gmail refused this email, or it may have gone), back to
// waiting and tried again later (slow down, Gmail unreachable), or back to waiting and the campaign stopped (the key).
export function classifyFailure(e: unknown): Fate {
  const name = e instanceof Error ? e.name : "";
  if (name === "GmailUnavailable") {
    const { kind, seconds } = e as unknown as { kind?: string; seconds?: number };
    if (kind === "refused") return { kind: "failed", reason: "refused" };
    if (kind === "slow_down" || kind === "unreachable") return { kind: "retry", seconds: Math.max(1, seconds ?? 30) };
    return { kind: "failed", reason: "unknown" };
  }
  if (name === "GmailNeedsReconnect") return { kind: "stop", reason: "gmail_reconnect" };
  if (name === "GmailNotConnected") return { kind: "stop", reason: "gmail_disconnected" };
  if (name === "BadHeader" || name === "GmailTooLarge") return { kind: "failed", reason: "refused" };
  return { kind: "failed", reason: "unknown" };
}

export function campaignMessageId(campaignId: number, recipientId: number, random: string): string {
  return `<campaign-${campaignId}-${recipientId}-${random}@crm.barnacle.ai>`;
}

export function testSubject(subject: string): string {
  return `[TEST] ${subject}`;
}

const LEFT_OUT: Record<LeftOutReason, string> = {
  unsubscribed: messages.recipient_left_unsubscribed,
  archived: messages.recipient_left_archived,
  deleted: messages.recipient_left_deleted,
  no_email: messages.recipient_left_no_email,
  hidden: messages.recipient_left_hidden,
};

export function resultText(state: RecipientState, reason: RecipientReason | null): string {
  if (state === "sent") return messages.recipient_sent;
  if (state === "failed") return reason === "unknown" ? messages.recipient_unknown : messages.recipient_failed;
  if (state === "left_out") return LEFT_OUT[reason as LeftOutReason] ?? messages.report_left_out;
  return messages.recipient_waiting;
}

// One row of // RECIPIENTS: a person the viewer cannot see is "A private person", a deleted one "A deleted person",
// both without address.
export function recipientLine(
  row: { name: string | null; email: string; state: RecipientState; reason: RecipientReason | null; exists: boolean },
  visible: boolean,
): { name: string; address: string; result: string } {
  const result = resultText(row.state, row.reason);
  if (!row.exists) return { name: messages.report_deleted, address: "", result };
  if (!visible) return { name: messages.report_private, address: "", result };
  return { name: row.name ?? "", address: row.email, result };
}
