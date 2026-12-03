// SF-157 test helpers: the spec's fake world. Ada Fake (ada.fake@barnacle.ai) and Bob Fake (bob.fake@barnacle.ai), both
// with the fake Gmail connected through the real connect path; the segment "Sales open" (pipeline "Sales", open deals)
// reaching Fake Person One, Two and Three (one subscribed address each); the draft "December update" saved through the
// real saveCampaign with "Sales open" picked. The test file mocks next/headers, next/navigation and next/cache before
// importing this (as gmail-helpers.ts needs).
import { afterResponseSettled } from "@/server/calendar/soon";
import { createCampaign, getCampaignById, saveCampaign, type CampaignForm } from "@/server/campaigns/campaigns";
import { chooseSegment, prepareSend, runCampaignPart, sendNow } from "@/server/campaigns/sending";
import { sql } from "@/server/db";
import type { Definition } from "@/server/segments/rules";
import type { GmailFake } from "../fakes/gmail";
import { makePerson, makeUser } from "./db-helpers";
import { makeDeal, makePipeline } from "./deal-helpers";
import { connect } from "./email-helpers";

export const ADA = "ada.fake@barnacle.ai";
export const BOB = "bob.fake@barnacle.ai";
export const ONE = "one@fake.example";
export const TWO = "two@fake.example";
export const THREE = "three@fake.example";
export const NOW = new Date("2026-12-03T10:00:00Z");

export type SendWorld = {
  ada: number; bob: number; adaConn: number; bobConn: number; pipeline: number; stage: number;
  one: number; two: number; three: number; segment: number; campaign: number;
};

export async function makeSegment(name: string, def: Definition, by: number): Promise<number> {
  const [r] = await sql<{ id: number }[]>`
    insert into segments (name, who, pipeline_id, stage_id, deal_status, conditions, created_by, updated_by)
    values (${name}, ${def.who}, ${def.pipelineId}, ${def.stageId}, ${def.dealStatus}, ${sql.json(def.conditions as never)}, ${by}, ${by})
    returning id::int as id`;
  return r.id;
}

export const draftForm = (over: Partial<CampaignForm> = {}): CampaignForm => ({
  name: "December update", senderName: "Ada Fake", replyTo: "", subject: "What's new, {{first name | there}}",
  previewText: "News for {{first name | you}}", contentKind: "blocks",
  blocks: JSON.stringify([{ type: "text", text: "Hello {{first name | there}}, here is what's new." }]), html: "", ...over,
});

export async function makeDraft(by: number, over: Partial<CampaignForm> = {}): Promise<number> {
  const c = await createCampaign(by, over.name ?? "December update");
  if (!c.ok) throw new Error(c.error);
  const view = (await getCampaignById(c.id))!;
  const r = await saveCampaign(by, c.id, view.version, draftForm(over));
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return c.id;
}

// A person on an open deal of "Sales" (so in "Sales open").
export async function salesPerson(w: Pick<SendWorld, "ada" | "stage">, p: Parameters<typeof makePerson>[0], title = "Deal"): Promise<number> {
  const id = await makePerson(p);
  await makeDeal({ title, stageId: w.stage, createdBy: w.ada, personId: id });
  return id;
}

export async function sendWorld(fake: GmailFake, jar: Map<string, string>, o: { replyTo?: string } = {}): Promise<SendWorld> {
  const ada = (await makeUser({ email: ADA, name: "Ada Fake" })).id;
  const bob = (await makeUser({ email: BOB, name: "Bob Fake" })).id;
  const p = await makePipeline("Sales", ["Lead", "Proposal"]);
  const base = { ada, stage: p.stages[0] };
  const one = await salesPerson(base, { firstName: "Fake", lastName: "Person One", createdBy: ada, emails: [ONE] }, "One's deal");
  const two = await salesPerson(base, { firstName: "Fake", lastName: "Person Two", createdBy: ada, emails: [TWO] }, "Two's deal");
  const three = await salesPerson(base, { firstName: "Fake", lastName: "Person Three", createdBy: ada, emails: [THREE] }, "Three's deal");
  const segment = await makeSegment("Sales open", { who: "pipeline", pipelineId: p.id, stageId: null, dealStatus: "open", conditions: [] }, ada);
  const campaign = await makeDraft(ada, { replyTo: o.replyTo ?? "" });
  const chosen = await chooseSegment(ada, campaign, segment);
  if (!chosen.ok) throw new Error(chosen.code);
  const adaConn = await connect(fake, jar, ada);
  const bobConn = await connect(fake, jar, bob);
  return { ada, bob, adaConn, bobConn, pipeline: p.id, stage: p.stages[0], one, two, three, segment, campaign };
}

// Every part until the campaign stops, waits or is done (at most 100 parts).
export async function runParts(campaignId: number, now = NOW): Promise<void> {
  await afterResponseSettled();
  for (let i = 0; i < 100; i++) {
    const r = await runCampaignPart(campaignId, { now });
    if (r.next !== "more") return;
  }
  throw new Error("still sending after 100 parts");
}

// [ SEND NOW ], the confirmation as shown, then every part.
export async function sendAll(actorId: number, campaignId: number, now = NOW) {
  const p = await prepareSend(actorId, campaignId, "now", now);
  if (!p.ok) throw new Error(`prepareSend refused: ${p.code}`);
  const r = await sendNow(actorId, campaignId, { version: p.version, segmentId: p.segmentId }, now);
  if (!r.ok) throw new Error(`sendNow refused: ${r.code}`);
  await runParts(campaignId, now);
  return p;
}

export type RecipientRow = { person_id: number | null; email: string; state: string; reason: string | null; position: number; message_id: string | null };

export async function recipients(campaignId: number): Promise<RecipientRow[]> {
  return sql<RecipientRow[]>`
    select person_id::int as person_id, email, state, reason, position, message_id from campaign_recipients
    where campaign_id = ${campaignId} order by position`;
}

export async function campaignRow(id: number) {
  const [r] = await sql<{ state: string; stop_reason: string | null; stop_args: unknown; sender_id: number | null; segment_id: number | null; version: number; scheduled_for: Date | null }[]>`
    select state, stop_reason, stop_args, sender_id::int as sender_id, segment_id::int as segment_id, version, scheduled_for from campaigns where id = ${id}`;
  return r;
}

// The addresses in To of every message a user sent, in order.
export const sentTo = (fake: GmailFake, email = ADA) => fake.sentMessages(email).map((m) => m.to);
