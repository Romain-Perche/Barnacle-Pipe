// covers SF-157 T030: FR-009, FR-010, FR-015, SC-002, US5 scenarios 1–6, edge cases "Gmail slows sending down",
// "Sender deactivated", "Gmail disconnected", "Cut off while sending", "Gmail briefly unavailable": one refused
// recipient fails while the rest carry on; a refused key or a disconnect stops the campaign until its sender
// reconnects and resumes; a slow-down or a 503 waits and tries again; a claim cut off is never sent again.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string, o?: { maxAge?: number }) => void (o?.maxAge === 0 ? jar.delete(name) : jar.set(name, value)),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers({ "x-pathname": "/campaigns/1" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("redirect"), { to });
  },
  notFound: () => {
    throw Object.assign(new Error("not found"), { to: "not-found" });
  },
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));

const { closeDb, sql } = await import("@/server/db");
const { afterResponseSettled } = await import("@/server/calendar/soon");
const { installGmailFake, TEST_GMAIL_KEY } = await import("../fakes/gmail");
const { resetDb } = await import("./db-helpers");
const h = await import("./campaign-send-helpers");
const s = await import("@/server/campaigns/sending");

let fake: ReturnType<typeof installGmailFake>;
let w: Awaited<ReturnType<typeof h.sendWorld>>;

beforeEach(async () => {
  vi.stubEnv("GMAIL_TOKEN_KEY", TEST_GMAIL_KEY);
  vi.stubEnv("GMAIL_PUBSUB_TOPIC", "");
  await resetDb();
  jar.clear();
  fake = installGmailFake();
  w = await h.sendWorld(fake, jar);
  fake.requests.length = 0;
});
afterAll(async () => {
  await afterResponseSettled();
  vi.unstubAllEnvs();
  await closeDb();
});
const { getCampaignReport } = await import("@/server/campaigns/report");
const { settingsWarning, disconnect } = await import("@/server/gmail/connections");
const { connect } = await import("./email-helpers");
const { makeUser } = await import("./db-helpers");
const { deactivate } = await import("@/server/users");
const { duplicateCampaign, listCampaigns } = await import("@/server/campaigns/campaigns");

const later = (seconds: number) => new Date(h.NOW.getTime() + seconds * 1000);
const states = async () => (await h.recipients(w.campaign)).map((r) => [r.state, r.reason]);
const status = async () => (await listCampaigns(w.ada)).find((c) => c.id === w.campaign)!.status;
// The list is made, nothing sent yet.
async function listOnly() {
  s.setCampaignPartForTests({ size: 0 });
  try {
    const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
    if (!p.ok) throw new Error(p.code);
    expect((await s.sendNow(w.ada, w.campaign, { version: p.version, segmentId: p.segmentId }, h.NOW)).ok).toBe(true);
    await afterResponseSettled();
  } finally {
    s.setCampaignPartForTests(null);
  }
}
const expectOnceEach = () => expect(h.sentTo(fake).sort()).toEqual([h.ONE, h.THREE, h.TWO]);

describe("US5 scenario 1: one recipient refused", () => {
  it("Sent, 2 sent and 1 failed; Fake Person Two Failed", async () => {
    fake.refuseRecipient(h.TWO);
    await h.sendAll(w.ada, w.campaign);
    expect(await status()).toBe("Sent · 3 Dec 2026 · 2 sent · 1 failed");
    expect(await states()).toEqual([["sent", null], ["failed", "refused"], ["sent", null]]);
    expect((await getCampaignReport(w.ada, w.campaign))!.recipients[1].result).toBe("Failed");
  });
});

describe("US5 scenarios 2–5: the key refused, then reconnect and resume", () => {
  it("stops after the first email, needs reconnecting; resume refused before reconnecting and for Bob; after reconnecting each gets one email", async () => {
    fake.refuseKeyAfterSends(h.ADA, 1);
    await h.sendAll(w.ada, w.campaign);
    expect(await status()).toBe("Stopped · Gmail needs reconnecting");
    expect(h.sentTo(fake)).toEqual([h.ONE]);
    expect(await states()).toEqual([["sent", null], ["waiting", null], ["waiting", null]]);
    expect(await settingsWarning(w.ada)).toBe("gmail");
    await h.runParts(w.campaign, later(60));
    expect(h.sentTo(fake)).toEqual([h.ONE]);

    expect(await s.resumeCampaign(w.ada, w.campaign, h.NOW)).toMatchObject({ ok: false, code: "send_reconnect_first", text: "Reconnect Gmail in Settings first." });
    expect(await s.resumeCampaign(w.bob, w.campaign, h.NOW)).toMatchObject({ ok: false, code: "send_not_sender" });
    expect((await getCampaignReport(w.bob, w.campaign))!.canResume).toBe(false);
    expect((await listCampaigns(w.bob)).find((c) => c.id === w.campaign)!.canResume).toBe(false);
    expect((await listCampaigns(w.ada)).find((c) => c.id === w.campaign)!.canResume).toBe(true);
    expect((await h.campaignRow(w.campaign)).state).toBe("stopped");

    await connect(fake, jar, w.ada);
    expect(await s.resumeCampaign(w.ada, w.campaign, later(120))).toEqual({ ok: true, name: "December update" });
    await h.runParts(w.campaign, later(120));
    expect((await h.campaignRow(w.campaign)).state).toBe("sent");
    expectOnceEach();
  });

  it("Gmail disconnected during sending: Stopped · Gmail is disconnected; reconnect and resume carries on", async () => {
    await listOnly();
    await disconnect(w.ada);
    await h.runParts(w.campaign);
    expect(await status()).toBe("Stopped · Gmail is disconnected");
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    expect(await s.resumeCampaign(w.ada, w.campaign, h.NOW)).toMatchObject({ ok: false, code: "send_connect_first" });
    await connect(fake, jar, w.ada);
    expect((await s.resumeCampaign(w.ada, w.campaign, h.NOW)).ok).toBe(true);
    await h.runParts(w.campaign);
    expectOnceEach();
  });
});

describe("Gmail slows down or is briefly unavailable", () => {
  it("a 429: still Sending, nobody failed; carries on after the wait", async () => {
    fake.slowDown(120, 1);
    await h.sendAll(w.ada, w.campaign);
    expect((await h.campaignRow(w.campaign)).state).toBe("sending");
    expect(await states()).toEqual([["waiting", null], ["waiting", null], ["waiting", null]]);
    expect(await s.runCampaignPart(w.campaign, { now: later(60) })).toEqual({ next: "wait", seconds: 60 });
    await h.runParts(w.campaign, later(121));
    expect((await h.campaignRow(w.campaign)).state).toBe("sent");
    expectOnceEach();
  });

  it("a 503 for one email: that person waits and is tried again later", async () => {
    fake.refuseRecipient(h.TWO, true, 503);
    await h.sendAll(w.ada, w.campaign);
    expect(await states()).toEqual([["sent", null], ["waiting", null], ["waiting", null]]);
    fake.refuseRecipient(h.TWO, false);
    await h.runParts(w.campaign, later(31));
    expect(await states()).toEqual([["sent", null], ["sent", null], ["sent", null]]);
    expectOnceEach();
  });
});

describe("US5 scenario 6: cut off while sending", () => {
  it("a claim left by a part that stopped is Failed · Not known whether it was sent, never sent again; the rest are sent", async () => {
    await listOnly();
    // A part claimed Fake Person One, then the function was restarted while Gmail answered.
    await sql`update campaign_recipients set state = 'sending', claimed_at = ${later(-300)} where campaign_id = ${w.campaign} and position = 1`;
    await sql`update campaigns set lease_until = ${later(-200)} where id = ${w.campaign}`;
    await h.runParts(w.campaign);
    expect(await states()).toEqual([["failed", "unknown"], ["sent", null], ["sent", null]]);
    expect(h.sentTo(fake).sort()).toEqual([h.THREE, h.TWO]);
    expect((await getCampaignReport(w.ada, w.campaign))!.recipients[0].result).toBe("Failed · Not known whether it was sent");
    // It counts towards the limit: 3 used.
    expect(await s.usedInWindow(sql, w.ada, h.NOW)).toBe(3);
  });

  it("a part while another holds the lease does nothing", async () => {
    await listOnly();
    await sql`update campaigns set lease_until = ${later(60)} where id = ${w.campaign}`;
    expect((await s.runCampaignPart(w.campaign, { now: h.NOW })).next).toBe("wait");
    expect(fake.sentMessages(h.ADA)).toEqual([]);
  });
});

describe("Sender deactivated", () => {
  it("before a scheduled start: Stopped · The sender was deactivated., nothing sent, no resume for anyone, duplicate works", async () => {
    const admin = (await makeUser({ email: "admin.fake@barnacle.ai", name: "Admin Fake", role: "admin" })).id;
    const v = (await h.campaignRow(w.campaign)).version;
    expect((await s.scheduleCampaign(w.ada, w.campaign, { version: v, segmentId: w.segment, date: "2026-12-04", time: "09:00" }, h.NOW)).ok).toBe(true);
    expect((await deactivate(admin, w.ada)).ok).toBe(true);
    expect(await status()).toBe("Stopped · The sender was deactivated.");
    await s.runCampaignSends(new Date("2026-12-04T09:00:00Z"), Date.now() + 60_000);
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    expect(await s.resumeCampaign(w.ada, w.campaign, h.NOW)).toMatchObject({ ok: false, code: "send_cannot_resume" });
    expect(await s.resumeCampaign(w.bob, w.campaign, h.NOW)).toMatchObject({ ok: false });
    expect((await duplicateCampaign(w.bob, w.campaign)).ok).toBe(true);
  });

  it("during sending: deactivate stops it; the claim also checks the sender", async () => {
    const admin = (await makeUser({ email: "admin.fake@barnacle.ai", name: "Admin Fake", role: "admin" })).id;
    await listOnly();
    expect((await deactivate(admin, w.ada)).ok).toBe(true);
    await h.runParts(w.campaign);
    expect(await status()).toBe("Stopped · The sender was deactivated.");
    expect(fake.sentMessages(h.ADA)).toEqual([]);
  });

  it("the claim's own check (a sender made inactive outside deactivate)", async () => {
    await listOnly();
    await sql`update users set status = 'deactivated' where id = ${w.ada}`;
    await h.runParts(w.campaign);
    expect(await status()).toBe("Stopped · The sender was deactivated.");
    expect(fake.sentMessages(h.ADA)).toEqual([]);
  });
});
