// covers SF-157 T023: FR-011, FR-015, US3 scenarios 1–7, US6 scenario 4, edge cases "Segment deleted after it was
// picked", "Teammate edits a scheduled campaign", "Delete": a campaign scheduled for a UK time starts at the first
// 15-minute check at or after it; only its sender cancels or moves it; anyone may still edit or delete it.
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
const { getCampaignById, saveCampaign, listCampaigns, deleteCampaign } = await import("@/server/campaigns/campaigns");
const { runGmailCheck } = await import("@/server/gmail/sync");
const { deleteSegment } = await import("@/server/segments/segments");

const at = (iso: string) => new Date(iso);
const version = async () => (await getCampaignById(w.campaign))!.version;
async function schedule(date = "2026-12-04", time = "09:00", by = w.ada) {
  return s.scheduleCampaign(by, w.campaign, { version: await version(), segmentId: w.segment, date, time }, h.NOW);
}
const status = async () => (await listCampaigns(w.ada)).find((c) => c.id === w.campaign)!.status;

describe("US3 scenarios 1–2: schedule, then the check starts it", () => {
  it("Scheduled · 4 Dec 2026 09:00 with Ada as sender; nothing at 08:45; sent at 09:00", async () => {
    const p = await s.prepareSend(w.ada, w.campaign, "schedule", h.NOW);
    expect(p).toMatchObject({ ok: true, reach: 3, left: 997 });
    expect(await schedule()).toEqual({ ok: true, name: "December update" });
    expect(await h.campaignRow(w.campaign)).toMatchObject({ state: "scheduled", sender_id: w.ada, scheduled_for: at("2026-12-04T09:00:00Z") });
    expect(await status()).toBe("Scheduled · 4 Dec 2026 09:00");
    const view = (await getCampaignById(w.campaign))!;
    expect((await s.sendPanel(w.bob, view, h.NOW)).scheduled).toEqual({ by: "Ada Fake", when: "4 Dec 2026 09:00", date: "2026-12-04", time: "09:00", isSender: false });
    expect((await s.sendPanel(w.ada, view, h.NOW)).scheduled?.isSender).toBe(true);
    await runGmailCheck(at("2026-12-04T08:45:00Z"));
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    await runGmailCheck(at("2026-12-04T09:00:00Z"));
    expect(h.sentTo(fake).sort()).toEqual([h.ONE, h.THREE, h.TWO]);
    expect((await h.campaignRow(w.campaign)).state).toBe("sent");
  });
});

describe("US3 scenarios 3–5: cancel, reschedule, only by the sender", () => {
  it("cancel: a Draft again with the segment kept; the check after the old time sends nothing", async () => {
    await schedule();
    expect(await s.cancelSchedule(w.bob, w.campaign)).toMatchObject({ ok: false, code: "send_not_sender", text: "Only the campaign's sender can do this." });
    expect(await s.cancelSchedule(w.ada, w.campaign)).toEqual({ ok: true, name: "December update" });
    expect(await h.campaignRow(w.campaign)).toMatchObject({ state: "draft", sender_id: null, scheduled_for: null, segment_id: w.segment });
    await runGmailCheck(at("2026-12-04T09:15:00Z"));
    expect(fake.sentMessages(h.ADA)).toEqual([]);
  });

  it("reschedule to 5 Dec 10:30: the 4 Dec check sends nothing; Bob can't move it but can edit its content, which is what goes out", async () => {
    await schedule();
    expect(await s.reschedule(w.bob, w.campaign, { date: "2026-12-06", time: "10:00" }, h.NOW)).toMatchObject({ ok: false, code: "send_not_sender" });
    expect(await s.reschedule(w.ada, w.campaign, { date: "2026-12-05", time: "10:30" }, h.NOW)).toEqual({ ok: true });
    expect(await status()).toBe("Scheduled · 5 Dec 2026 10:30");
    expect((await saveCampaign(w.bob, w.campaign, await version(), h.draftForm({ subject: "Bob's news, {{first name}}" }))).ok).toBe(true);
    await runGmailCheck(at("2026-12-04T09:00:00Z"));
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    await runGmailCheck(at("2026-12-05T10:30:00Z"));
    expect(fake.sentMessages(h.ADA).map((m) => m.subject)).toEqual(["Bob's news, Fake", "Bob's news, Fake", "Bob's news, Fake"]);
    // Ada's Gmail, not Bob's.
    expect(fake.sentMessages(h.BOB)).toEqual([]);
  });
});

describe("US3 scenario 6, US6 scenario 4: refused times and sizes", () => {
  it("a past time and a time the clock change skips", async () => {
    for (const [d, t] of [["2026-12-03", "09:00"], ["2026-03-29", "01:30"], ["2027-03-28", "01:30"]]) {
      expect(await schedule(d, t)).toMatchObject({ ok: false, code: "send_bad_time", text: "Pick a time in the future that exists in UK time." });
    }
    await schedule();
    expect(await s.reschedule(w.ada, w.campaign, { date: "2026-12-01", time: "10:00" }, h.NOW)).toMatchObject({ ok: false, code: "send_bad_time" });
    expect((await h.campaignRow(w.campaign)).scheduled_for).toEqual(at("2026-12-04T09:00:00Z"));
  });

  it("a segment over 1,000 people", async () => {
    const ids = await sql<{ id: number }[]>`
      insert into persons (first_name, last_name, created_by, owner_id)
      select 'Fake', 'Bulk ' || i, ${w.ada}, ${w.ada} from generate_series(1, 1001) i returning id::int as id`;
    await sql`insert into person_emails (person_id, email, position) select x, 'bulk' || x || '@fake.example', 0 from unnest(${ids.map((r) => r.id)}::bigint[]) x`;
    const everyone = await h.makeSegment("Everyone", { who: "everyone", pipelineId: null, stageId: null, dealStatus: null, conditions: [] }, w.ada);
    await s.chooseSegment(w.ada, w.campaign, everyone);
    expect(await s.prepareSend(w.ada, w.campaign, "schedule", h.NOW)).toMatchObject({ ok: false, code: "send_over_1000", text: "A campaign can reach at most 1,000 people in 24 hours." });
    expect(await s.scheduleCampaign(w.ada, w.campaign, { version: await version(), segmentId: everyone, date: "2026-12-04", time: "09:00" }, h.NOW)).toMatchObject({
      ok: false, code: "send_over_1000",
    });
    expect((await h.campaignRow(w.campaign)).state).toBe("draft");
  });
});

describe("US3 scenario 7 and edge cases: worked out when it starts", () => {
  it("Fake Person Three unsubscribed before 09:00: 2 emails, not on the list", async () => {
    await schedule();
    await sql`update persons set consent = 'unsubscribed' where id = ${w.three}`;
    await runGmailCheck(at("2026-12-04T09:00:00Z"));
    expect(h.sentTo(fake).sort()).toEqual([h.ONE, h.TWO]);
    expect((await h.recipients(w.campaign)).map((r) => r.person_id)).toEqual([w.one, w.two]);
  });

  it("the segment deleted before the start: Stopped, The segment was deleted., nothing sent", async () => {
    await schedule();
    await deleteSegment(w.bob, w.segment);
    await runGmailCheck(at("2026-12-04T09:00:00Z"));
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    expect(await status()).toBe("Stopped · The segment was deleted.");
    expect(await s.resumeCampaign(w.ada, w.campaign, h.NOW)).toMatchObject({ ok: false, code: "send_cannot_resume" });
  });

  it("[ DELETE ] by Bob of Ada's scheduled campaign works, and the check sends nothing", async () => {
    await schedule();
    expect(await deleteCampaign(w.bob, w.campaign)).toEqual({ ok: true, name: "December update" });
    await runGmailCheck(at("2026-12-04T09:00:00Z"));
    expect(fake.sentMessages(h.ADA)).toEqual([]);
  });

  it("nobody reached when it starts: Sent with 0 sent", async () => {
    await schedule();
    await sql`update persons set consent = 'unsubscribed'`;
    await runGmailCheck(at("2026-12-04T09:00:00Z"));
    expect(await status()).toBe("Sent · 4 Dec 2026 · 0 sent · 0 failed");
  });
});

// covers SF-157 T038: US3 scenario 8, edge case "Scheduled campaign not ready when it is due": a scheduled campaign is
// checked again when the 15-minute check starts it; not ready → Stopped with a fixed reason, nobody listed or emailed,
// no [ RESUME ].
describe("US3 scenario 8: not ready when it is due", () => {
  async function dueAndChecked(expected: string) {
    await runGmailCheck(at("2026-12-04T09:00:00Z"));
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    expect(await h.recipients(w.campaign)).toEqual([]);
    expect(await h.campaignRow(w.campaign)).toMatchObject({ state: "stopped" });
    expect(await status()).toBe(`Stopped · ${expected}`);
    expect((await listCampaigns(w.ada)).find((c) => c.id === w.campaign)).toMatchObject({ canResume: false });
    expect(await s.resumeCampaign(w.ada, w.campaign, at("2026-12-04T09:05:00Z"))).toMatchObject({ ok: false, code: "send_cannot_resume" });
  }

  it("a teammate saves an unknown merge tag after scheduling", async () => {
    await schedule();
    expect((await saveCampaign(w.bob, w.campaign, await version(), h.draftForm({ subject: "Hello {{Bogus tag}}" }))).ok).toBe(true);
    await dueAndChecked("It had unknown merge tags when it was due.");
  });

  it("a teammate empties the subject after scheduling", async () => {
    await schedule();
    expect((await saveCampaign(w.bob, w.campaign, await version(), h.draftForm({ subject: "" }))).ok).toBe(true);
    await dueAndChecked("Something was Still empty when it was due.");
  });

  it("a person custom field used in a tag is deleted after scheduling", async () => {
    const fields = await import("@/server/custom-fields/fields");
    await sql`update users set role = 'admin' where id = ${w.ada}`;
    const f = await fields.addField(w.ada, "person", { name: "Diet", type: "text", choices: "", inList: false });
    if (!f.ok) throw new Error(f.code);
    expect((await saveCampaign(w.ada, w.campaign, await version(), h.draftForm({ subject: "Your diet: {{Diet | any}}" }))).ok).toBe(true);
    await schedule();
    expect((await fields.deleteField(w.ada, f.id)).ok).toBe(true);
    await dueAndChecked("It had unknown merge tags when it was due.");
  });

  it("the segment is made broken after scheduling", async () => {
    await schedule();
    await sql`update segments set conditions = ${sql.json([{ field: "organisation", ids: [987654] }] as never)} where id = ${w.segment}`;
    await dueAndChecked("Its segment referred to something deleted when it was due.");
  });
});
