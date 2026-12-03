// covers SF-157 T026: FR-012, FR-013, FR-014, FR-018, US4 scenarios 1–5, edge cases "Locked campaign", "Delete",
// "Deleted recipient": a started campaign's page shows who sent it, when, the segment as it was then and each
// recipient's result, hiding people the viewer cannot see; it can no longer be saved or deleted, only duplicated.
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
const { getCampaignById, saveCampaign, deleteCampaign, duplicateCampaign } = await import("@/server/campaigns/campaigns");
const { getCampaignReport } = await import("@/server/campaigns/report");
const { deleteSegment, updateSegment, getSegment } = await import("@/server/segments/segments");
const { formToValues } = await import("@/server/segments/rules");
const { deletePerson } = await import("@/server/records/people");
const { formatDateTime } = await import("@/server/format");

describe("US4 scenarios 2–3, 5: the report", () => {
  it("for Ada and for Bob: sender, times, counts, segment as sent, recipients (private hidden from Bob, deleted for all)", async () => {
    await sql`update persons set private = true where id = ${w.three}`;
    fake.refuseRecipient(h.TWO);
    const p = await h.sendAll(w.ada, w.campaign);
    expect(p.reach).toBe(3);
    const before = await getSegment(w.ada, w.segment);
    // The segment is changed, then deleted: the report keeps it as it was.
    await updateSegment(w.ada, w.segment, before!.version, { ...formToValues({ ...before!.definition, dealStatus: "won" }, "Sales won") });
    expect((await getSegment(w.ada, w.segment))!.name).toBe("Sales won");
    const ada = (await getCampaignReport(w.ada, w.campaign))!;
    expect(ada.view.sender).toEqual({ id: w.ada, name: "Ada Fake" });
    expect(ada.status).toBe("Sent · 3 Dec 2026 · 2 sent · 1 failed");
    expect(ada.started).toBe(formatDateTime(h.NOW));
    expect(ada.ended).not.toBeNull();
    expect(ada.counts).toMatchObject({ sent: 2, failed: 1, leftOut: 0, waiting: 0, total: 3 });
    expect(ada.view.snapshot).toEqual({
      name: "Sales open", summary: before!.description.summary, who: before!.description.who, conditions: before!.description.conditions,
    });
    expect(ada.recipients.map((r) => [r.name, r.address, r.result])).toEqual([
      ["Fake Person One", h.ONE, "Sent"], ["Fake Person Two", h.TWO, "Failed"], ["Fake Person Three", h.THREE, "Sent"],
    ]);
    const bob = (await getCampaignReport(w.bob, w.campaign))!;
    expect(bob.recipients.map((r) => [r.name, r.address, r.result])).toEqual([
      ["Fake Person One", h.ONE, "Sent"], ["Fake Person Two", h.TWO, "Failed"], ["A private person", "", "Sent"],
    ]);
    expect(bob.canResume).toBe(false);

    await deleteSegment(w.ada, w.segment);
    await sql`update users set role = 'admin' where id = ${w.ada}`;
    expect((await deletePerson(w.ada, w.one)).status).toBe("deleted");
    const after = (await getCampaignReport(w.bob, w.campaign))!;
    expect(after.view.snapshot!.name).toBe("Sales open");
    expect(after.recipients[0]).toMatchObject({ name: "A deleted person", address: "", result: "Sent" });
    expect(after.counts).toMatchObject({ sent: 2, failed: 1, total: 3 });
    const [stored] = await sql<{ email: string }[]>`select email from campaign_recipients where campaign_id = ${w.campaign} and position = 1`;
    expect(stored.email).toBe("");
  });

  it("a person left out shows Left out with the reason, counted in neither sent nor failed", async () => {
    s.setCampaignPartForTests({ size: 0 });
    const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
    if (!p.ok) throw new Error(p.code);
    await s.sendNow(w.ada, w.campaign, { version: p.version, segmentId: p.segmentId }, h.NOW);
    await afterResponseSettled();
    s.setCampaignPartForTests(null);
    expect((await getCampaignReport(w.ada, w.campaign))!.status).toBe("Sending · 0 of 3");
    await sql`update persons set archived_at = now() where id = ${w.two}`;
    await h.runParts(w.campaign);
    const r = (await getCampaignReport(w.ada, w.campaign))!;
    expect(r.recipients[1].result).toBe("Left out · Archived");
    expect(r.counts).toMatchObject({ sent: 2, failed: 0, leftOut: 1 });
    expect(r.status).toBe("Sent · 3 Dec 2026 · 2 sent · 0 failed");
  });
});

describe("US4 scenario 4: a started campaign is locked", () => {
  it("save refused (locked), delete refused, duplicate makes a Draft with content and segment", async () => {
    await h.sendAll(w.ada, w.campaign);
    const v = (await getCampaignById(w.campaign))!;
    expect(await saveCampaign(w.bob, w.campaign, v.version, h.draftForm({ subject: "Changed" }))).toEqual({
      ok: false, locked: true, errors: { form: "This campaign has started and can no longer be edited. Duplicate it to make changes." },
    });
    expect((await getCampaignById(w.campaign))!.subject).toBe("What's new, {{first name | there}}");
    expect(await deleteCampaign(w.bob, w.campaign)).toEqual({ ok: false, code: "campaign_started" });
    expect(await s.chooseSegment(w.bob, w.campaign, null)).toMatchObject({ ok: false, code: "campaign_locked" });
    const copy = await duplicateCampaign(w.bob, w.campaign);
    if (!copy.ok) throw new Error(copy.code);
    const c = (await getCampaignById(copy.id))!;
    expect(c).toMatchObject({ name: "Copy of December update", state: "draft", segmentId: w.segment, sender: null, subject: v.subject, content: v.content });
  });
});
