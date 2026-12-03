// covers SF-157 T008: FR-001, FR-002, US1 scenario 1, edge cases "Draft not ready", "Broken segment", "Segment deleted
// after it was picked", "Nobody reached", "No Gmail", "Two presses", "Draft changed while confirming": the segment
// choice is kept (without a new version), and Send now refuses everything not ready, sending nothing.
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
const { deleteSegment } = await import("@/server/segments/segments");
const { disconnect } = await import("@/server/gmail/connections");

const version = async () => (await getCampaignById(w.campaign))!.version;
const send = (o: Partial<{ version: number; segmentId: number }> = {}) =>
  (async () => s.sendNow(w.ada, w.campaign, { version: o.version ?? (await version()), segmentId: o.segmentId ?? w.segment }, h.NOW))();
async function nothingSent() {
  await afterResponseSettled();
  expect(fake.sentMessages(h.ADA)).toEqual([]);
  expect(await h.recipients(w.campaign)).toEqual([]);
  expect((await h.campaignRow(w.campaign)).state).toBe("draft");
}

describe("US1 scenario 1: the segment choice", () => {
  it("is kept without a new version, so an editor open elsewhere still saves", async () => {
    const before = await version();
    expect(await s.chooseSegment(w.bob, w.campaign, null)).toEqual({ ok: true });
    expect((await h.campaignRow(w.campaign)).segment_id).toBeNull();
    expect(await s.chooseSegment(w.bob, w.campaign, w.segment)).toEqual({ ok: true });
    expect(await version()).toBe(before);
    const view = (await getCampaignById(w.campaign))!;
    expect(view.segmentId).toBe(w.segment);
    expect((await saveCampaign(w.ada, w.campaign, before, h.draftForm())).ok).toBe(true);
    expect((await h.campaignRow(w.campaign)).segment_id).toBe(w.segment);
    const panel = await s.sendPanel(w.ada, view, h.NOW);
    expect(panel).toMatchObject({ gmail: "working", address: h.ADA, segmentId: w.segment, reach: 3, broken: false, left: 1000, scheduled: null });
    expect(panel.segments).toEqual([{ id: w.segment, name: "Sales open" }]);
  });
  it("a segment that no longer exists is refused; a deleted segment leaves the draft with none", async () => {
    expect(await s.chooseSegment(w.ada, w.campaign, 999_999)).toMatchObject({ ok: false, code: "send_segment_gone" });
    await deleteSegment(w.ada, w.segment);
    expect((await h.campaignRow(w.campaign)).segment_id).toBeNull();
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({ ok: false, code: "send_pick_segment", text: "Pick a segment to send to." });
  });
});

describe("Send now refuses", () => {
  it("no segment", async () => {
    await s.chooseSegment(w.ada, w.campaign, null);
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({ ok: false, code: "send_pick_segment" });
    expect(await send()).toMatchObject({ ok: false, code: "send_changed" });
    await nothingSent();
  });
  it("Still empty items and unknown tags, naming them", async () => {
    const v = await version();
    await saveCampaign(w.ada, w.campaign, v, h.draftForm({ subject: "", contentKind: "none", blocks: "" }));
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({ ok: false, code: "send_still_empty", text: "Still empty: Subject, Content" });
    expect(await send()).toMatchObject({ ok: false, code: "send_still_empty" });
    await saveCampaign(w.ada, w.campaign, await version(), h.draftForm({ subject: "Hi {{shoe size}}" }));
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({ ok: false, code: "send_unknown_tags", text: "Unknown merge tags: {{shoe size}}" });
    expect(await send()).toMatchObject({ ok: false, code: "send_unknown_tags" });
    await nothingSent();
  });
  it("a broken segment", async () => {
    await sql`update segments set conditions = ${sql.json([{ field: "organisation", ids: [987654] }] as never)} where id = ${w.segment}`;
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({
      ok: false, code: "send_segment_broken", text: "This segment refers to something that was deleted. Edit it before using it.",
    });
    expect(await send()).toMatchObject({ ok: false, code: "send_segment_broken" });
    await nothingSent();
  });
  it("a segment reaching nobody now", async () => {
    await sql`update persons set consent = 'unsubscribed'`;
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({ ok: false, code: "send_nobody", text: "This segment reaches nobody now." });
    expect(await send()).toMatchObject({ ok: false, code: "send_nobody" });
    await nothingSent();
  });
  it("Gmail not connected or needing reconnection", async () => {
    await sql`update gmail_connections set state = 'needs_reconnect' where id = ${w.adaConn}`;
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({ ok: false, code: "send_reconnect_first" });
    expect(await send()).toMatchObject({ ok: false, code: "send_reconnect_first" });
    await sql`update gmail_connections set state = 'working' where id = ${w.adaConn}`;
    await disconnect(w.ada);
    expect(await s.prepareSend(w.ada, w.campaign, "now", h.NOW)).toMatchObject({ ok: false, code: "send_connect_first" });
    expect(await send()).toMatchObject({ ok: false, code: "send_connect_first" });
    await nothingSent();
  });
  it("a draft saved or given another segment since the confirmation opened", async () => {
    const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
    if (!p.ok) throw new Error(p.code);
    await saveCampaign(w.bob, w.campaign, p.version, h.draftForm({ subject: "Changed {{first name}}" }));
    expect(await s.sendNow(w.ada, w.campaign, { version: p.version, segmentId: p.segmentId }, h.NOW)).toMatchObject({
      ok: false, code: "send_changed", text: "This campaign changed since you opened the confirmation. Check it again.",
    });
    const other = await h.makeSegment("Everyone", { who: "everyone", pipelineId: null, stageId: null, dealStatus: null, conditions: [] }, w.ada);
    await s.chooseSegment(w.bob, w.campaign, other);
    expect(await s.sendNow(w.ada, w.campaign, { version: await version(), segmentId: w.segment }, h.NOW)).toMatchObject({ ok: false, code: "send_changed" });
    await nothingSent();
  });
});

describe("Two presses", () => {
  it("a second confirm: already sending, one list, one set of emails", async () => {
    const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
    if (!p.ok) throw new Error(p.code);
    expect(await s.sendNow(w.ada, w.campaign, { version: p.version, segmentId: p.segmentId }, h.NOW)).toEqual({ ok: true, name: "December update" });
    expect(await s.sendNow(w.ada, w.campaign, { version: p.version, segmentId: p.segmentId }, h.NOW)).toMatchObject({
      ok: false, code: "send_already_started", text: "This campaign is already sending.",
    });
    expect(await s.prepareSend(w.bob, w.campaign, "now", h.NOW)).toMatchObject({ ok: false, code: "send_already_started" });
    await h.runParts(w.campaign);
    expect((await h.recipients(w.campaign)).length).toBe(3);
    expect(h.sentTo(fake).sort()).toEqual([h.ONE, h.THREE, h.TWO]);
  });
  it("two users at once (Promise.all): one starts, the other is told it is already sending", async () => {
    const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
    const q = await s.prepareSend(w.bob, w.campaign, "now", h.NOW);
    if (!p.ok || !q.ok) throw new Error("refused");
    const results = await Promise.all([
      s.sendNow(w.ada, w.campaign, { version: p.version, segmentId: p.segmentId }, h.NOW),
      s.sendNow(w.bob, w.campaign, { version: q.version, segmentId: q.segmentId }, h.NOW),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([expect.objectContaining({ code: "send_already_started" })]);
    await h.runParts(w.campaign);
    expect((await h.recipients(w.campaign)).length).toBe(3);
    const all = [...h.sentTo(fake, h.ADA), ...h.sentTo(fake, h.BOB)].sort();
    expect(all).toEqual([h.ONE, h.THREE, h.TWO]);
  });
});
