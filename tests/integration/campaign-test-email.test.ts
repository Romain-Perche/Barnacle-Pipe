// covers SF-157 T021: FR-005, US2 scenarios 1–5, US6 scenario 5, edge case "Test emails and the sync": [ SEND ME A TEST ]
// sends the saved draft, filled for the preview person, to the user's own address only, "[TEST] " first, with an
// unsubscribe link that goes nowhere and no List-Unsubscribe; nothing is listed, counted or changed.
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
const { getCampaignById, saveCampaign } = await import("@/server/campaigns/campaigns");
const { runGmailCheck } = await import("@/server/gmail/sync");
const { emailEntries } = await import("./email-helpers");

describe("US2: a test to yourself", () => {
  it("one email to Ada's own address, [TEST] subject filled for Fake Person One, no working unsubscribe; still a Draft, nothing counted", async () => {
    const before = await s.leftFor(sql, w.ada, h.NOW);
    expect(await s.sendTest(w.ada, w.campaign, w.one)).toEqual({ ok: true, text: "Test sent to ada.fake@barnacle.ai. Only saved changes are sent." });
    const [m] = fake.sentMessages(h.ADA);
    expect(fake.sentMessages(h.ADA)).toHaveLength(1);
    expect([m.to, m.cc, m.bcc, m.subject]).toEqual([h.ADA, "", "", "[TEST] What's new, Fake"]);
    expect(m.listUnsubscribe).toBe("");
    expect(m.listUnsubscribePost).toBe("");
    expect(m.html).toContain("<a>Unsubscribe</a>");
    expect(m.html).not.toContain("/unsubscribe/");
    expect((await h.campaignRow(w.campaign)).state).toBe("draft");
    expect(await h.recipients(w.campaign)).toEqual([]);
    expect(await s.leftFor(sql, w.ada, h.NOW)).toBe(before);
    const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
    expect(p).toMatchObject({ ok: true, left: 997 });
    const [one] = await sql<{ consent: string }[]>`select consent from persons where id = ${w.one}`;
    expect(one.consent).toBe("subscribed");
  });

  it("no person chosen: asks to choose one first, nothing sent", async () => {
    expect(await s.sendTest(w.ada, w.campaign, null)).toMatchObject({ ok: false, code: "test_choose_person", text: "Choose a person to preview first." });
    await sql`update persons set private = true, created_by = ${w.bob}, owner_id = ${w.bob} where id = ${w.one}`;
    expect(await s.sendTest(w.ada, w.campaign, w.one)).toMatchObject({ ok: false, code: "test_choose_person" });
    expect(fake.sentMessages(h.ADA)).toEqual([]);
  });

  it("Still empty and unknown tags are refused", async () => {
    const v = (await getCampaignById(w.campaign))!.version;
    await saveCampaign(w.ada, w.campaign, v, h.draftForm({ senderName: "" }));
    expect(await s.sendTest(w.ada, w.campaign, w.one)).toMatchObject({ ok: false, code: "send_still_empty", text: "Still empty: Sender name" });
    await saveCampaign(w.ada, w.campaign, v + 1, h.draftForm({ subject: "{{nope}}" }));
    expect(await s.sendTest(w.ada, w.campaign, w.one)).toMatchObject({ ok: false, code: "send_unknown_tags" });
    expect(fake.sentMessages(h.ADA)).toEqual([]);
  });

  it("a test needs no segment", async () => {
    await s.chooseSegment(w.ada, w.campaign, null);
    expect((await s.sendTest(w.ada, w.campaign, w.one)).ok).toBe(true);
  });

  it("only the saved version is sent (an unsaved subject never is)", async () => {
    // The editor's unsaved subject lives only in the browser: the test reads the stored row.
    expect((await s.sendTest(w.ada, w.campaign, w.two)).ok).toBe(true);
    expect(fake.sentMessages(h.ADA)[0].subject).toBe("[TEST] What's new, Fake");
    const v = (await getCampaignById(w.campaign))!.version;
    await saveCampaign(w.ada, w.campaign, v, h.draftForm({ subject: "Saved {{last name}}" }));
    await s.sendTest(w.ada, w.campaign, w.two);
    expect(fake.sentMessages(h.ADA)[1].subject).toBe("[TEST] Saved Person Two");
  });

  it("the sync adds the test to no person's timeline", async () => {
    await s.sendTest(w.ada, w.campaign, w.one);
    await runGmailCheck(h.NOW);
    for (const id of [w.one, w.two, w.three]) expect(await emailEntries(w.ada, { personId: id })).toEqual([]);
  });
});
