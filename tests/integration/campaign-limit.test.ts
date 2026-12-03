// covers SF-157 T032: FR-008, SC-003, US6 scenarios 1–3: at most 1,000 campaign emails per sender in any 24 hours; a
// campaign larger than what is left is refused before anything is listed or sent, checked again when a scheduled or
// stopped campaign starts, for two campaigns started at once, and before every email.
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
const { putEarlierCampaignEmails, addBulkPeople } = await import("@/server/campaigns/fake-data");
const { listCampaigns } = await import("@/server/campaigns/campaigns");

const later = (seconds: number) => new Date(h.NOW.getTime() + seconds * 1000);
// `n` more people in "Sales open" (each the main person of an open deal).
async function moreInSegment(n: number) {
  const ids = await addBulkPeople(w.ada, n);
  await sql`
    insert into deals (title, stage_id, stage_entered_at, person_id, owner_id, created_by)
    select 'Bulk deal', ${w.stage}, now(), x, ${w.ada}, ${w.ada} from unnest(${ids}::bigint[]) x`;
}
const status = async (id = w.campaign) => (await listCampaigns(w.ada)).find((c) => c.id === id)!.status;

describe("US6 scenarios 1–2: Send now over the limit", () => {
  it("900 sent in 24 hours, a segment of 150: refused with both numbers, nothing listed or sent; Bob may send it", async () => {
    await moreInSegment(147);
    await putEarlierCampaignEmails(w.ada, 900, later(-3600));
    const text = "This campaign reaches 150 people but you have 100 campaign emails left in the last 24 hours.";
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({ ok: false, code: "send_over_limit", text });
    const v = (await h.campaignRow(w.campaign)).version;
    expect(await s.sendNow(w.ada, w.campaign, { version: v, segmentId: w.segment }, h.NOW)).toMatchObject({ ok: false, code: "send_over_limit", text });
    expect(await h.recipients(w.campaign)).toEqual([]);
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    expect(await s.prepareSend(w.bob, w.campaign, "now", h.NOW)).toMatchObject({ ok: true, reach: 150, left: 850 });
    await h.sendAll(w.bob, w.campaign);
    expect(fake.sentMessages(h.BOB)).toHaveLength(150);
  });

  it("emails older than 24 hours no longer count", async () => {
    await moreInSegment(147);
    await putEarlierCampaignEmails(w.ada, 900, later(-25 * 3600));
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({ ok: true, reach: 150, left: 850 });
  });
});

describe("US6 scenario 3: a scheduled campaign that no longer fits", () => {
  it("Stopped · Daily limit: 150 to send, 100 left; nothing sent; resume checks again", async () => {
    await moreInSegment(147);
    const v = (await h.campaignRow(w.campaign)).version;
    expect((await s.scheduleCampaign(w.ada, w.campaign, { version: v, segmentId: w.segment, date: "2026-12-03", time: "12:00" }, h.NOW)).ok).toBe(true);
    const earlier = await putEarlierCampaignEmails(w.ada, 900, later(3600));
    await s.runCampaignSends(new Date("2026-12-03T12:00:00Z"), Date.now() + 60_000);
    expect(await status()).toBe("Stopped · Daily limit: 150 to send, 100 left");
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    expect((await listCampaigns(w.ada)).find((c) => c.id === w.campaign)!.canResume).toBe(true);
    const r = await s.resumeCampaign(w.ada, w.campaign, new Date("2026-12-03T12:30:00Z"));
    expect(r).toMatchObject({ ok: false, text: "Daily limit: 150 to send, 100 left" });
    expect((await h.campaignRow(w.campaign)).state).toBe("stopped");
    // A day later the 900 no longer count.
    await sql`delete from campaigns where id = ${earlier}`;
    const tomorrow = new Date("2026-12-04T13:00:00Z");
    expect((await s.resumeCampaign(w.ada, w.campaign, tomorrow)).ok).toBe(true);
    await h.runParts(w.campaign, tomorrow);
    expect(fake.sentMessages(h.ADA)).toHaveLength(150);
  });
});

describe("SC-003: never over 1,000 together", () => {
  it("two campaigns of one sender started at once", async () => {
    await moreInSegment(597);
    const second = await h.makeDraft(w.ada, { name: "Second update" });
    await s.chooseSegment(w.ada, second, w.segment);
    s.setCampaignPartForTests({ size: 0 });
    try {
      const results = await Promise.all(
        [w.campaign, second].map(async (id) => s.sendNow(w.ada, id, { version: (await h.campaignRow(id)).version, segmentId: w.segment }, h.NOW)),
      );
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.find((r) => !r.ok)).toMatchObject({ code: "send_over_limit", text: "This campaign reaches 600 people but you have 400 campaign emails left in the last 24 hours." });
      await afterResponseSettled();
    } finally {
      s.setCampaignPartForTests(null);
    }
    const [n] = await sql<{ n: number }[]>`select count(*)::int as n from campaign_recipients where sender_id = ${w.ada}`;
    expect(n.n).toBe(600);
  });

  it("the claim stops at 1,000 even when the list was made before", async () => {
    s.setCampaignPartForTests({ size: 0 });
    const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
    if (!p.ok) throw new Error(p.code);
    await s.sendNow(w.ada, w.campaign, { version: p.version, segmentId: p.segmentId }, h.NOW);
    await afterResponseSettled();
    s.setCampaignPartForTests(null);
    await putEarlierCampaignEmails(w.ada, 999, later(-60));
    await h.runParts(w.campaign);
    expect(fake.sentMessages(h.ADA)).toHaveLength(1);
    expect(await s.usedInWindow(sql, w.ada, h.NOW)).toBe(1000);
    expect(await status()).toBe("Stopped · Daily limit: 2 to send, 0 left");
  });
});
