// Campaign sending (SF-157 plan.md §7). A draft gets a saved segment; Send now or Schedule make the user its sender.
// When sending starts, one transaction locks the campaign and the sender's users row, works out the recipients once
// (SF-120's reachedPeople, the sender's visibility), checks the 1,000-in-24-hours limit and lists one
// campaign_recipients row per person. Sending then runs in parts under a lease column (as SF-128's past fetch): right
// after the confirmation (runAfterResponse), every second from the sender's open campaign page, and in the 15-minute
// check. Each recipient is claimed in a committed transaction BEFORE the Gmail call (and checked again there), so
// nobody is emailed twice: a claim whose outcome is unknown becomes "Failed · Not known whether it was sent". No
// Google call inside sql.begin().
import { randomBytes } from "node:crypto";
import { runAfterResponse } from "@/server/calendar/soon";
import { getCampaignById, isEditable, type CampaignView, type SegmentSnapshot } from "@/server/campaigns/campaigns";
import { contentTexts } from "@/server/campaigns/content";
import { campaignEmail } from "@/server/campaigns/email";
import { mergeFields, unknownTags, type MergeField } from "@/server/campaigns/merge";
import { previewValues } from "@/server/campaigns/preview";
import { stillEmpty } from "@/server/campaigns/rules";
import {
  canResume, classifyFailure, campaignMessageId, DAILY_LIMIT, limitCheck, notReadyProblem, parseSchedule, scheduleCheck, sendProblems,
  stopText, testSubject, ukInputs, whenText, WINDOW_MS, type CampaignState, type Refusal, type StopArgs, type StopReason,
} from "@/server/campaigns/send-rules";
import { listFields } from "@/server/custom-fields/fields";
import { sql, type Sql } from "@/server/db";
import { gmailConfig } from "@/server/env";
import { sendGmail } from "@/server/gmail/send";
import { inChunks } from "@/server/imports/bulk";
import { messages, templates } from "@/server/messages";
import { unsubscribeLinksFor } from "@/server/records/unsubscribe";
import { visiblePerson } from "@/server/records/visibility";
import { countReach, reachedPeople } from "@/server/segments/reach";
import { listSegments, readStoredSegment } from "@/server/segments/segments";

const LEASE_MS = 90_000;
const STALE_CLAIM_MS = 90_000;
let PART_SIZE = 50;
let PART_BUDGET_MS = 20_000;

// Tests only: a smaller part (the background test sends 120 people in parts of 50 by default).
export function setCampaignPartForTests(o: { size?: number; budgetMs?: number } | null): void {
  if (process.env.APP_ENV !== "test") throw new Error("setCampaignPartForTests is for tests only.");
  PART_SIZE = o?.size ?? 50;
  PART_BUDGET_MS = o?.budgetMs ?? 20_000;
}

type Fail = { ok: false } & Refusal;
const fail = (code: string, text: string): Fail => ({ ok: false, code, text });
const refusal = (code: keyof typeof messages): Fail => fail(code, messages[code]);

// ---- Gmail and the limit -------------------------------------------------------------------------------------------

export type GmailState = "off" | "none" | "needs_reconnect" | "working";

async function gmailOf(userId: number, db: Sql = sql): Promise<{ state: GmailState; address: string | null }> {
  if (gmailConfig().mode === "off") return { state: "off", address: null };
  const [row] = await db<{ state: string; email: string }[]>`select state, email from gmail_connections where user_id = ${userId}`;
  if (!row || row.state === "disconnected") return { state: "none", address: null };
  return { state: row.state === "working" ? "working" : "needs_reconnect", address: row.email };
}

function gmailRefusal(state: GmailState): Fail | null {
  if (state === "working") return null;
  if (state === "needs_reconnect") return refusal("send_reconnect_first");
  if (state === "off") return refusal("send_off");
  return refusal("send_connect_first");
}

// Campaign emails of the sender in the 24 hours before `now`: sent, being sent, or whose fate is unknown (tests and
// refused emails never count).
export async function usedInWindow(db: Sql, senderId: number, now: Date): Promise<number> {
  const [r] = await db<{ n: number }[]>`
    select count(*)::int as n from campaign_recipients
    where sender_id = ${senderId} and claimed_at > ${new Date(now.getTime() - WINDOW_MS)}
      and (state in ('sending', 'sent') or reason = 'unknown')`;
  return r.n;
}

// What is left of the 1,000: also less the people still waiting in the sender's other campaigns that are sending.
export async function leftFor(db: Sql, senderId: number, now: Date, exceptCampaignId: number | null = null): Promise<number> {
  const used = await usedInWindow(db, senderId, now);
  const [w] = await db<{ n: number }[]>`
    select count(*)::int as n from campaign_recipients r join campaigns c on c.id = r.campaign_id
    where c.sender_id = ${senderId} and c.state = 'sending' and r.state = 'waiting'
      ${exceptCampaignId === null ? db`` : db`and c.id <> ${exceptCampaignId}`}`;
  return Math.max(0, DAILY_LIMIT - used - w.n);
}

// ---- The // SEND section -------------------------------------------------------------------------------------------

export type SendPanel = {
  gmail: GmailState;
  address: string | null;
  segments: { id: number; name: string }[];
  segmentId: number | null;
  reach: number | null;
  broken: boolean;
  left: number;
  scheduled: null | { by: string; when: string; date: string; time: string; isSender: boolean };
};

export async function sendPanel(viewerId: number, view: CampaignView, now = new Date()): Promise<SendPanel> {
  const gmail = await gmailOf(viewerId);
  const list = await listSegments(viewerId);
  const chosen = list.find((s) => s.id === view.segmentId) ?? null;
  return {
    gmail: gmail.state,
    address: gmail.address,
    segments: list.map((s) => ({ id: s.id, name: s.name })),
    segmentId: chosen?.id ?? null,
    reach: chosen?.reaches ?? null,
    broken: chosen?.broken ?? false,
    left: await leftFor(sql, viewerId, now),
    scheduled:
      view.state === "scheduled" && view.scheduledFor && view.sender
        ? { by: view.sender.name, when: whenText(view.scheduledFor), ...ukInputs(view.scheduledFor), isSender: view.sender.id === viewerId }
        : null,
  };
}

// ---- Choosing the segment ------------------------------------------------------------------------------------------

// Only `segment_id` changes (never `version`), so an editor open elsewhere still saves (FR-001).
export async function chooseSegment(_actorId: number, id: number, segmentId: number | null): Promise<{ ok: true } | Fail> {
  return sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    const [c] = await tx<{ state: CampaignState }[]>`select state from campaigns where id = ${id} for update`;
    if (!c) return refusal("campaign_gone");
    if (!isEditable(c.state)) return refusal("campaign_locked");
    if (segmentId !== null && (await tx`select 1 from segments where id = ${segmentId}`).length === 0) return refusal("send_segment_gone");
    await tx`update campaigns set segment_id = ${segmentId} where id = ${id}`;
    return { ok: true } as const;
  });
}

// ---- The draft's checks --------------------------------------------------------------------------------------------

function draftProblem(view: CampaignView, fields: MergeField[], segment: { id: number; broken: boolean } | null, withSegment = true): Fail | null {
  const texts = [view.subject, view.previewText, ...contentTexts(view.content)];
  const p = sendProblems(
    { stillEmpty: stillEmpty(view), unknownTags: unknownTags(texts, view.links, fields), segmentId: segment?.id ?? null, segmentBroken: segment?.broken ?? false },
    { segment: withSegment },
  );
  return p ? { ok: false, ...p } : null;
}

async function fieldsOf(db: Sql = sql): Promise<MergeField[]> {
  return mergeFields(await listFields("person", db));
}

export type Prepared = { name: string; segmentName: string; segmentId: number; reach: number; from: string; left: number; version: number };

// The confirmation box (FR-003): the stored draft (never what the browser has), counted now; nothing is sent.
export async function prepareSend(actorId: number, id: number, mode: "now" | "schedule", now = new Date()): Promise<({ ok: true } & Prepared) | Fail> {
  const gmail = await gmailOf(actorId);
  const g = gmailRefusal(gmail.state);
  if (g) return g;
  const view = await getCampaignById(id);
  if (!view) return refusal("campaign_gone");
  if (view.state !== "draft") return refusal("send_already_started");
  const segment = view.segmentId === null ? null : await readStoredSegment(sql, view.segmentId);
  const problem = draftProblem(view, await fieldsOf(), segment && { id: segment.id, broken: segment.description.broken });
  if (problem) return problem;
  const reach = (await countReach(actorId, segment!.definition)).reaches;
  const left = await leftFor(sql, actorId, now);
  const check = mode === "now" ? limitCheck(reach, left) : scheduleCheck(reach);
  if (!check.ok) return check;
  return {
    ok: true, name: view.name, segmentName: segment!.name, segmentId: segment!.id, reach, from: `${view.senderName} <${gmail.address}>`,
    left: Math.max(0, left - reach), version: view.version,
  };
}

// ---- Starting ------------------------------------------------------------------------------------------------------

type Locked = { id: number; state: CampaignState; version: number; segment_id: number | null; sender_id: number | null; scheduled_for: Date | null };

async function lockCampaign(tx: Sql, id: number): Promise<Locked | undefined> {
  const [c] = await tx<Locked[]>`
    select id::int as id, state, version, segment_id::int as segment_id, sender_id::int as sender_id, scheduled_for
    from campaigns where id = ${id} for update`;
  return c;
}

async function stop(db: Sql, id: number, reason: StopReason, args: StopArgs = null) {
  await db`
    update campaigns set state = 'stopped', stop_reason = ${reason}, stop_args = ${args ? db.json(args) : null}, lease_until = null, wait_until = null
    where id = ${id}`;
}

export type Started = { ok: true; state: CampaignState };

// Makes the recipient list and starts sending, in the caller's transaction (the campaign row already locked).
// `refuseOverLimit` (send now): a refusal instead of a stopped campaign.
export async function startSending(tx: Sql, c: Locked, senderId: number, now: Date, o: { refuseOverLimit: boolean }): Promise<Started | Fail> {
  const [u] = await tx<{ status: string }[]>`select status from users where id = ${senderId} for update`;
  const begin = tx`sender_id = ${senderId}, started_at = ${now}, scheduled_for = null`;
  if (u?.status !== "active") {
    await tx`update campaigns set ${begin} where id = ${c.id}`;
    await stop(tx, c.id, "sender_deactivated");
    return { ok: true, state: "stopped" };
  }
  const segment = c.segment_id === null ? null : await readStoredSegment(tx, c.segment_id, { lock: true });
  if (!segment) {
    if (o.refuseOverLimit) return refusal("send_pick_segment");
    await tx`update campaigns set ${begin} where id = ${c.id}`;
    await stop(tx, c.id, "segment_deleted");
    return { ok: true, state: "stopped" };
  }
  if (o.refuseOverLimit && segment.description.broken) return refusal("send_segment_broken");
  if (!o.refuseOverLimit) {
    // A scheduled start: the stored draft checked again (a teammate's save, a deleted custom field or a segment made
    // broken since scheduling); not ready → stopped, nobody listed, nothing sent, never resumable.
    const view = await getCampaignById(c.id, tx);
    const fail = view && draftProblem(view, await fieldsOf(tx), { id: segment.id, broken: segment.description.broken });
    const problem = fail ? notReadyProblem(fail.code) : null;
    if (problem) {
      await tx`update campaigns set ${begin} where id = ${c.id}`;
      await stop(tx, c.id, "not_ready", { problem });
      return { ok: true, state: "stopped" };
    }
  }
  const snapshot: SegmentSnapshot = { name: segment.name, summary: segment.description.summary, who: segment.description.who, conditions: segment.description.conditions };
  const people = await reachedPeople(tx, senderId, segment.definition);
  const left = await leftFor(tx, senderId, now, c.id);
  if (o.refuseOverLimit) {
    const check = limitCheck(people.length, left);
    if (!check.ok) return check;
  }
  await inChunks(
    people.map((p, i) => ({ campaign_id: c.id, sender_id: senderId, person_id: p.personId, position: i + 1, email: p.email })),
    (chunk) => tx`insert into campaign_recipients ${tx(chunk, "campaign_id", "sender_id", "person_id", "position", "email")}`,
  );
  await tx`update campaigns set ${begin}, segment_snapshot = ${tx.json(snapshot as never)}, state = 'sending', stop_reason = null, stop_args = null where id = ${c.id}`;
  if (people.length === 0) {
    await tx`update campaigns set state = 'sent', ended_at = ${now} where id = ${c.id}`;
    return { ok: true, state: "sent" };
  }
  if (people.length > left) {
    await stop(tx, c.id, "daily_limit", { toSend: people.length, left });
    return { ok: true, state: "stopped" };
  }
  const gmail = await gmailOf(senderId, tx);
  if (gmail.state !== "working") {
    await stop(tx, c.id, gmail.state === "needs_reconnect" ? "gmail_reconnect" : "gmail_disconnected");
    return { ok: true, state: "stopped" };
  }
  return { ok: true, state: "sending" };
}

function startPartSoon(id: number, now: Date) {
  runAfterResponse(() => runCampaignPart(id, { now }));
}

// [ SEND TO n PEOPLE ]: sends only what the confirmation showed (same version, same segment), once (FR-003, edge cases
// "Two presses", "Draft changed while confirming").
export async function sendNow(actorId: number, id: number, seen: { version: number; segmentId: number }, now = new Date()): Promise<({ ok: true; name: string }) | Fail> {
  const g = gmailRefusal((await gmailOf(actorId)).state);
  if (g) return g;
  const r = await sql.begin(async (t): Promise<({ ok: true; name: string; state: CampaignState }) | Fail> => {
    const tx = t as unknown as Sql;
    const c = await lockCampaign(tx, id);
    if (!c) return refusal("campaign_gone");
    if (c.state !== "draft") return refusal("send_already_started");
    if (c.version !== seen.version || c.segment_id !== seen.segmentId) return refusal("send_changed");
    const view = await getCampaignById(id, tx);
    const segment = await readStoredSegment(tx, seen.segmentId);
    const problem = draftProblem(view!, await fieldsOf(tx), segment && { id: segment.id, broken: segment.description.broken });
    if (problem) return problem;
    const started = await startSending(tx, c, actorId, now, { refuseOverLimit: true });
    if (!started.ok) return started;
    return { ok: true, name: view!.name, state: started.state };
  });
  if (!r.ok) return r;
  if (r.state === "sending") startPartSoon(id, now);
  return { ok: true, name: r.name };
}

async function scheduleChecks(actorId: number, id: number, date: string, time: string, now: Date): Promise<({ ok: true; at: Date }) | Fail> {
  const g = gmailRefusal((await gmailOf(actorId)).state);
  if (g) return g;
  const at = parseSchedule(date, time, now);
  if (!at.ok) return fail("send_bad_time", at.text);
  return { ok: true, at: at.at };
}

// FR-011: a draft scheduled for a future UK time; the user becomes its sender.
export async function scheduleCampaign(
  actorId: number,
  id: number,
  seen: { version: number; segmentId: number; date: string; time: string },
  now = new Date(),
): Promise<{ ok: true; name: string } | Fail> {
  const checked = await scheduleChecks(actorId, id, seen.date, seen.time, now);
  if (!checked.ok) return checked;
  return sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    const c = await lockCampaign(tx, id);
    if (!c) return refusal("campaign_gone");
    if (c.state !== "draft") return refusal("send_already_started");
    if (c.version !== seen.version || c.segment_id !== seen.segmentId) return refusal("send_changed");
    const view = (await getCampaignById(id, tx))!;
    const segment = await readStoredSegment(tx, seen.segmentId);
    const problem = draftProblem(view, await fieldsOf(tx), segment && { id: segment.id, broken: segment.description.broken });
    if (problem) return problem;
    const check = scheduleCheck((await countReach(actorId, segment!.definition, tx)).reaches);
    if (!check.ok) return check;
    await tx`update campaigns set state = 'scheduled', sender_id = ${actorId}, scheduled_for = ${checked.at} where id = ${id}`;
    return { ok: true as const, name: view.name };
  });
}

async function scheduledBySender(tx: Sql, actorId: number, id: number): Promise<Locked | Fail> {
  const c = await lockCampaign(tx, id);
  if (!c) return refusal("campaign_gone");
  if (c.state !== "scheduled") return refusal("send_already_started");
  if (c.sender_id !== actorId) return refusal("send_not_sender");
  return c;
}

// FR-015: only its sender moves it.
export async function reschedule(actorId: number, id: number, when: { date: string; time: string }, now = new Date()): Promise<{ ok: true } | Fail> {
  const at = parseSchedule(when.date, when.time, now);
  return sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    const c = await scheduledBySender(tx, actorId, id);
    if ("ok" in c) return c;
    if (!at.ok) return fail("send_bad_time", at.text);
    await tx`update campaigns set scheduled_for = ${at.at} where id = ${id}`;
    return { ok: true as const };
  });
}

// Back to a Draft, the segment kept (US3 scenario 3).
export async function cancelSchedule(actorId: number, id: number): Promise<{ ok: true; name: string } | Fail> {
  return sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    const c = await scheduledBySender(tx, actorId, id);
    if ("ok" in c) return c;
    const [r] = await tx<{ name: string }[]>`
      update campaigns set state = 'draft', sender_id = null, scheduled_for = null where id = ${id} returning name`;
    return { ok: true as const, name: r.name };
  });
}

// The 15-minute check: every scheduled campaign whose time has come starts, one transaction each.
export async function startDueCampaigns(now: Date): Promise<number[]> {
  const due = await sql<{ id: number }[]>`
    select id::int as id from campaigns where state = 'scheduled' and scheduled_for <= ${now} order by scheduled_for, id`;
  const started: number[] = [];
  for (const { id } of due) {
    await sql.begin(async (t) => {
      const tx = t as unknown as Sql;
      const [c] = await tx<Locked[]>`
        select id::int as id, state, version, segment_id::int as segment_id, sender_id::int as sender_id, scheduled_for
        from campaigns where id = ${id} and state = 'scheduled' and scheduled_for <= ${now} for update skip locked`;
      if (!c || c.sender_id === null) return;
      const r = await startSending(tx, c, c.sender_id, now, { refuseOverLimit: false });
      if (r.ok && r.state === "sending") started.push(id);
    });
  }
  return started;
}

// ---- Sending in parts ----------------------------------------------------------------------------------------------

export type PartResult = { next: "more" | "wait" | "stop"; seconds?: number };

type Claim =
  | { kind: "none" }
  | { kind: "stop" }
  | { kind: "left_out" }
  | { kind: "send"; recipientId: number; personId: number; email: string; messageId: string };

// One recipient, claimed in a committed transaction before the Gmail call: the campaign still sending, the sender
// still active and under the limit (SC-003), the person checked again (FR-004).
async function claimNext(campaignId: number, now: Date): Promise<Claim> {
  return sql.begin(async (t): Promise<Claim> => {
    const tx = t as unknown as Sql;
    const [c] = await tx<{ state: string; sender_id: number }[]>`
      select state, sender_id::int as sender_id from campaigns where id = ${campaignId} for update`;
    if (!c || c.state !== "sending") return { kind: "stop" };
    const [u] = await tx<{ status: string }[]>`select status from users where id = ${c.sender_id} for update`;
    if (u?.status !== "active") {
      await stop(tx, campaignId, "sender_deactivated");
      return { kind: "stop" };
    }
    const [r] = await tx<{ id: number; person_id: number | null }[]>`
      select id::int as id, person_id::int as person_id from campaign_recipients
      where campaign_id = ${campaignId} and state = 'waiting' order by position limit 1 for update skip locked`;
    if (!r) return { kind: "none" };
    const used = await usedInWindow(tx, c.sender_id, now);
    if (used >= DAILY_LIMIT) {
      const [w] = await tx<{ n: number }[]>`select count(*)::int as n from campaign_recipients where campaign_id = ${campaignId} and state = 'waiting'`;
      await stop(tx, campaignId, "daily_limit", { toSend: w.n, left: 0 });
      return { kind: "stop" };
    }
    const [p] =
      r.person_id === null
        ? []
        : await tx<{ visible: boolean; archived: boolean; consent: string; email: string | null }[]>`
            select ${visiblePerson(tx, c.sender_id, "p")} as visible, p.archived_at is not null as archived, p.consent,
                   (select e.email from person_emails e where e.person_id = p.id order by e.position limit 1) as email
            from persons p where p.id = ${r.person_id}`;
    const reason = !p ? "deleted" : !p.visible ? "hidden" : p.archived ? "archived" : p.consent === "unsubscribed" ? "unsubscribed" : !p.email ? "no_email" : null;
    if (reason) {
      await tx`update campaign_recipients set state = 'left_out', reason = ${reason}, done_at = ${now} where id = ${r.id}`;
      return { kind: "left_out" };
    }
    const messageId = campaignMessageId(campaignId, r.id, randomBytes(8).toString("hex"));
    await tx`
      update campaign_recipients set state = 'sending', claimed_at = ${now}, email = ${p.email!}, message_id = ${messageId} where id = ${r.id}`;
    return { kind: "send", recipientId: r.id, personId: r.person_id!, email: p.email!, messageId };
  });
}

async function endIfDone(id: number, at: Date): Promise<boolean> {
  const [r] = await sql<{ id: number }[]>`
    update campaigns set state = 'sent', ended_at = ${at}, lease_until = null
    where id = ${id} and state = 'sending'
      and not exists (select 1 from campaign_recipients where campaign_id = ${id} and state in ('waiting', 'sending'))
    returning id::int as id`;
  return Boolean(r);
}

// One part of a sending campaign: at most PART_SIZE emails or PART_BUDGET_MS, whichever comes first.
export async function runCampaignPart(campaignId: number, o: { now?: Date; deadline?: number } = {}): Promise<PartResult> {
  const now = o.now ?? new Date();
  const started = Date.now();
  // The time of each step: `now` moved on by the real time this part has taken.
  const clock = () => new Date(now.getTime() + (Date.now() - started));
  const [lease] = await sql<{ sender_id: number }[]>`
    update campaigns set lease_until = ${new Date(now.getTime() + LEASE_MS)}
    where id = ${campaignId} and state = 'sending' and (lease_until is null or lease_until < ${now})
      and (wait_until is null or wait_until <= ${now})
    returning sender_id::int as sender_id`;
  if (!lease) {
    const [c] = await sql<{ state: string; wait_until: Date | null }[]>`select state, wait_until from campaigns where id = ${campaignId}`;
    if (c?.state !== "sending") return { next: "stop" };
    const wait = c.wait_until ? Math.ceil((c.wait_until.getTime() - now.getTime()) / 1000) : 1;
    return { next: "wait", seconds: Math.max(1, wait) };
  }
  const release = () => sql`update campaigns set lease_until = null where id = ${campaignId}`;
  try {
    // A claim left by a part that was cut off: Gmail may have sent it, so it is never sent again (SC-002).
    await sql`
      update campaign_recipients set state = 'failed', reason = 'unknown', done_at = ${now}
      where campaign_id = ${campaignId} and state = 'sending' and claimed_at < ${new Date(now.getTime() - STALE_CLAIM_MS)}`;
    const view = await getCampaignById(campaignId);
    if (!view) return { next: "stop" };
    const fields = await fieldsOf();
    const senderId = lease.sender_id;
    for (let i = 0; i < PART_SIZE; i++) {
      if (Date.now() - started > PART_BUDGET_MS || (o.deadline !== undefined && Date.now() > o.deadline)) break;
      const claim = await claimNext(campaignId, clock());
      if (claim.kind === "none") break;
      if (claim.kind === "stop") return { next: "stop" };
      if (claim.kind === "left_out") continue;
      const outcome = await sendOne(view, fields, senderId, claim);
      const at = clock();
      if (outcome.kind === "sent") {
        await sql`update campaign_recipients set state = 'sent', gmail_id = ${outcome.gmailId}, done_at = ${at} where id = ${claim.recipientId}`;
        continue;
      }
      const fate = outcome.fate;
      if (fate.kind === "failed") {
        await sql`update campaign_recipients set state = 'failed', reason = ${fate.reason}, done_at = ${at} where id = ${claim.recipientId}`;
        continue;
      }
      if (fate.kind === "left_out") {
        await sql`update campaign_recipients set state = 'left_out', reason = ${fate.reason}, done_at = ${at} where id = ${claim.recipientId}`;
        continue;
      }
      // Not sent: the recipient waits again (tried later, or after a resume).
      await sql`update campaign_recipients set state = 'waiting', claimed_at = null, message_id = null where id = ${claim.recipientId}`;
      if (fate.kind === "retry") {
        await sql`update campaigns set wait_until = ${new Date(now.getTime() + fate.seconds * 1000)} where id = ${campaignId}`;
        return { next: "wait", seconds: fate.seconds };
      }
      await stop(sql, campaignId, fate.reason);
      return { next: "stop" };
    }
    if (await endIfDone(campaignId, clock())) return { next: "stop" };
    return { next: "more" };
  } finally {
    await release();
  }
}

type Outcome =
  | { kind: "sent"; gmailId: string }
  | { kind: "not_sent"; fate: ReturnType<typeof classifyFailure> | { kind: "left_out"; reason: "hidden" } };

// One email, outside any transaction (FR-006, FR-007): the person's values as the sender sees them, their own
// unsubscribe link and headers, one address in To.
async function sendOne(view: CampaignView, fields: MergeField[], senderId: number, claim: Extract<Claim, { kind: "send" }>): Promise<Outcome> {
  const values = await previewValues(senderId, claim.personId);
  const links = await unsubscribeLinksFor(claim.personId);
  if (!values || !links) return { kind: "not_sent", fate: { kind: "left_out", reason: "hidden" } };
  const email = campaignEmail({
    subject: view.subject, previewText: view.previewText, content: view.content, links: view.links, fields, values, unsubscribeUrl: links.pageUrl,
  });
  try {
    const sent = await sendGmail(senderId, {
      to: [{ email: claim.email, name: null }], subject: email.subject, text: email.text, html: email.html, fromName: view.senderName,
      replyTo: view.replyTo || null, messageId: claim.messageId, listUnsubscribe: { url: links.listUnsubscribe, post: links.listUnsubscribePost },
    });
    return { kind: "sent", gmailId: sent.messageId };
  } catch (e) {
    return { kind: "not_sent", fate: classifyFailure(e) };
  }
}

// The open campaign page's part: only for its sender.
export async function runCampaignPartFor(userId: number, campaignId: number, now = new Date()): Promise<PartResult> {
  const [c] = await sql<{ sender_id: number | null; state: string }[]>`select sender_id::int as sender_id, state from campaigns where id = ${campaignId}`;
  if (!c || c.sender_id !== userId || c.state !== "sending") return { next: "stop" };
  return runCampaignPart(campaignId, { now });
}

// The 15-minute check's sending (FR-009, FR-011): due scheduled campaigns start, then every sending campaign goes on,
// oldest first, until `deadline`. One campaign's error never stops the others.
export async function runCampaignSends(now: Date, deadline: number): Promise<void> {
  try {
    await startDueCampaigns(now);
  } catch {
    // The next check tries again.
  }
  const rows = await sql<{ id: number }[]>`select id::int as id from campaigns where state = 'sending' order by started_at, id`;
  for (const { id } of rows) {
    for (;;) {
      if (Date.now() > deadline) return;
      let r: PartResult;
      try {
        r = await runCampaignPart(id, { now, deadline });
      } catch {
        break;
      }
      if (r.next !== "more") break;
    }
  }
}

// [ RESUME ] (FR-010, FR-015): its sender, after a stop they can undo, with Gmail working again and room left.
export async function resumeCampaign(actorId: number, id: number, now = new Date()): Promise<{ ok: true; name: string } | Fail> {
  const view = await getCampaignById(id);
  if (!view) return refusal("campaign_gone");
  const resumable = { state: view.state, senderId: view.sender?.id ?? null, stopReason: view.stopReason };
  if (!canResume(resumable, actorId)) return view.state === "stopped" && resumable.senderId !== actorId ? refusal("send_not_sender") : refusal("send_cannot_resume");
  const g = gmailRefusal((await gmailOf(actorId)).state);
  if (g) return g.code === "send_connect_first" ? g : refusal("send_reconnect_first");
  const r = await sql.begin(async (t): Promise<{ ok: true } | Fail> => {
    const tx = t as unknown as Sql;
    const [c] = await tx<{ state: CampaignState; sender_id: number | null; stop_reason: StopReason | null }[]>`
      select state, sender_id::int as sender_id, stop_reason from campaigns where id = ${id} for update`;
    if (!c || !canResume({ state: c.state, senderId: c.sender_id, stopReason: c.stop_reason }, actorId)) return refusal("send_cannot_resume");
    await tx`select 1 from users where id = ${actorId} for update`;
    const [w] = await tx<{ n: number }[]>`select count(*)::int as n from campaign_recipients where campaign_id = ${id} and state = 'waiting'`;
    const left = await leftFor(tx, actorId, now, id);
    if (w.n > left) {
      await stop(tx, id, "daily_limit", { toSend: w.n, left });
      return fail("daily_limit", stopText("daily_limit", { toSend: w.n, left }));
    }
    await tx`update campaigns set state = 'sending', stop_reason = null, stop_args = null, lease_until = null, wait_until = null where id = ${id}`;
    return { ok: true };
  });
  if (!r.ok) return r;
  startPartSoon(id, now);
  return { ok: true, name: view.name };
}

// [ SEND ME A TEST ] (FR-005): the saved draft, filled for the preview person, to the user's own address only, with
// "[TEST] " and the unsubscribe line that goes nowhere; nothing is stored or counted.
export async function sendTest(actorId: number, id: number, personId: number | null): Promise<{ ok: true; text: string } | Fail> {
  const gmail = await gmailOf(actorId);
  const g = gmailRefusal(gmail.state);
  if (g) return g;
  const view = await getCampaignById(id);
  if (!view) return refusal("campaign_gone");
  const fields = await fieldsOf();
  const problem = draftProblem(view, fields, null, false);
  if (problem) return problem;
  const values = personId === null ? null : await previewValues(actorId, personId);
  if (!values) return refusal("test_choose_person");
  const email = campaignEmail({ subject: view.subject, previewText: view.previewText, content: view.content, links: view.links, fields, values, unsubscribeUrl: null });
  try {
    await sendGmail(actorId, {
      to: [{ email: gmail.address!, name: null }], subject: testSubject(email.subject), text: email.text, html: email.html,
      fromName: view.senderName, replyTo: view.replyTo || null,
    });
  } catch (e) {
    const fate = classifyFailure(e);
    if (fate.kind === "stop") return refusal(fate.reason === "gmail_reconnect" ? "send_reconnect_first" : "send_connect_first");
    return refusal("test_failed");
  }
  return { ok: true, text: templates.test_sent(gmail.address!) };
}

// A deactivated sender's scheduled, sending and stopped campaigns stop for good (edge case "Sender deactivated").
export async function stopCampaignsOfSender(db: Sql, userId: number): Promise<void> {
  await db`
    update campaigns set state = 'stopped', stop_reason = 'sender_deactivated', stop_args = null, lease_until = null, wait_until = null,
      started_at = coalesce(started_at, now()), scheduled_for = null
    where sender_id = ${userId} and state in ('scheduled', 'sending', 'stopped')`;
}
