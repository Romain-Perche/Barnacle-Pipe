// covers SF-157 T020: FR-009, SC-004, US1 scenario 10: sending carries on with no page open. After the confirmation, the
// part started after the answer and then the 15-minute check alone finish a 120-person campaign (parts of 50 in
// tests), each person emailed exactly once.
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
const { runGmailCheck } = await import("@/server/gmail/sync");
const { makePerson } = await import("./db-helpers");
const { makeDeal } = await import("./deal-helpers");
const { listCampaigns } = await import("@/server/campaigns/campaigns");

describe("US1 scenario 10: no page open", () => {
  it("the after-response part, then runGmailCheck, finish 120 recipients, once each", async () => {
    for (let i = 4; i <= 120; i++) {
      const id = await makePerson({ firstName: "Fake", lastName: `Bulk ${i}`, createdBy: w.ada, emails: [`bulk${i}@fake.example`] });
      await makeDeal({ title: `Bulk ${i}`, stageId: w.stage, createdBy: w.ada, personId: id });
    }
    s.setCampaignPartForTests({ size: 50 });
    try {
      const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
      if (!p.ok) throw new Error(p.code);
      expect(p.reach).toBe(120);
      expect((await s.sendNow(w.ada, w.campaign, { version: p.version, segmentId: p.segmentId }, h.NOW)).ok).toBe(true);
      await afterResponseSettled();
      // The first part only: 50 sent, the campaign still Sending.
      expect(fake.sentMessages(h.ADA)).toHaveLength(50);
      expect((await listCampaigns(w.ada)).find((c) => c.id === w.campaign)!.status).toBe("Sending · 50 of 120");
      await runGmailCheck(h.NOW);
    } finally {
      s.setCampaignPartForTests(null);
    }
    const to = h.sentTo(fake).filter((a) => a !== h.ADA);
    expect(to).toHaveLength(120);
    expect(new Set(to).size).toBe(120);
    expect((await h.campaignRow(w.campaign)).state).toBe("sent");
    // Another check sends nothing more.
    await runGmailCheck(h.NOW);
    expect(fake.sentMessages(h.ADA)).toHaveLength(120);
  });
});
