// covers SF-157 T019, T029: FR-012, FR-013, FR-019, US4 scenarios 1 and 4, edge case "No Gmail": the draft page shows
// // SEND above // DETAILS (design A) with the count line and the buttons, or only the way to Settings, or the Gmail-off
// line; a scheduled campaign names its sender; the Campaigns table shows each state's Status, [ RESUME ] for the sender
// and [ DELETE ] only for drafts and scheduled campaigns; a started campaign's page is a read-only report.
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
  useRouter: () => ({ refresh: () => {}, push: () => {}, replace: () => {} }),
  usePathname: () => "/campaigns",
  useSearchParams: () => new URLSearchParams(),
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
const { default: CampaignPage } = await import("@/app/(app)/campaigns/[id]/page");
const { default: CampaignsPage } = await import("@/app/(app)/campaigns/page");
const { html, escaped } = await import("./email-helpers");
const { signInAs } = await import("./gmail-helpers");
const { templates } = await import("@/server/messages");
const { disconnect } = await import("@/server/gmail/connections");
const actions = await import("@/app/(app)/campaigns/actions");

const props = (id: number, q: Record<string, string> = {}) => ({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve(q) });
const page = async (id = w.campaign) => html(await CampaignPage(props(id)));
const BUTTONS = ["[ SEND NOW ]", "[ SCHEDULE ]", "[ SEND ME A TEST ]"];

describe("the draft page's // SEND (design A)", () => {
  it("above // DETAILS: the segment picked, the count line, the left line and the buttons", async () => {
    await signInAs(jar, w.ada);
    const out = await page();
    const send = out.indexOf("//</span> SEND<");
    expect(send).toBeGreaterThan(-1);
    expect(send).toBeLessThan(out.indexOf("//</span> DETAILS"));
    expect(out).toContain(escaped(`${templates.send_reach(3)} ${templates.send_left(1000)}`));
    expect(out).toContain("Reaches 3 people now. Recipients are worked out when the campaign is sent, so this number can change.");
    expect(out).toMatch(new RegExp(`<option value="${w.segment}" selected="">Sales open</option>`));
    for (const b of BUTTONS) expect(out).toContain(b);
    expect(out).toContain('class="btn primary"');
    expect(out).toContain("Date (UK)");
  });

  it("without Gmail: only [ CONNECT GMAIL TO SEND ] to Settings; needing reconnection: [ RECONNECT GMAIL TO SEND ]", async () => {
    await signInAs(jar, w.ada);
    await sql`update gmail_connections set state = 'needs_reconnect' where id = ${w.adaConn}`;
    let out = await page();
    expect(out).toContain('href="/settings">[ RECONNECT GMAIL TO SEND ]</a>');
    for (const b of BUTTONS) expect(out).not.toContain(b);
    await sql`update gmail_connections set state = 'working' where id = ${w.adaConn}`;
    await disconnect(w.ada);
    out = await page();
    expect(out).toContain('href="/settings">[ CONNECT GMAIL TO SEND ]</a>');
    for (const b of BUTTONS) expect(out).not.toContain(b);
  });

  it("Gmail off in the settings: one line, no button", async () => {
    await signInAs(jar, w.ada);
    vi.stubEnv("GMAIL_TOKEN_KEY", "");
    const out = await page();
    expect(out).toContain(escaped("Sending isn't set up: Gmail is off in the settings."));
    for (const b of [...BUTTONS, "GMAIL TO SEND"]) expect(out).not.toContain(b);
  });

  it("scheduled: Bob sees who scheduled it and when, without cancel or reschedule; Ada has both", async () => {
    const v = (await h.campaignRow(w.campaign)).version;
    expect((await s.scheduleCampaign(w.ada, w.campaign, { version: v, segmentId: w.segment, date: "2026-12-04", time: "09:00" }, h.NOW)).ok).toBe(true);
    await signInAs(jar, w.bob);
    let out = await page();
    expect(out).toContain("Scheduled by Ada Fake for 4 Dec 2026 09:00");
    expect(out).not.toContain("[ CANCEL SCHEDULE ]");
    expect(out).not.toContain("[ RESCHEDULE ]");
    expect(out).toContain("[ SAVE ]");
    await signInAs(jar, w.ada);
    out = await page();
    expect(out).toContain("[ CANCEL SCHEDULE ]");
    expect(out).toContain("[ RESCHEDULE ]");
  });
});

describe("US4 scenarios 1 and 4: the table and a started campaign", () => {
  it("the Campaigns table: each state's Status, [ RESUME ] for its sender only, [ DELETE ] for drafts and scheduled", async () => {
    // Sent, then three more in other states.
    await h.sendAll(w.ada, w.campaign);
    const stopped = await h.makeDraft(w.ada, { name: "Stopped one" });
    await s.chooseSegment(w.ada, stopped, w.segment);
    fake.refuseKeyAfterSends(h.ADA, 1);
    await h.sendAll(w.ada, stopped);
    const sending = await h.makeDraft(w.ada, { name: "Sending one" });
    await s.chooseSegment(w.ada, sending, w.segment);
    await sql`update campaigns set state = 'sending', sender_id = ${w.ada}, started_at = now() where id = ${sending}`;
    await sql`insert into campaign_recipients (campaign_id, sender_id, person_id, position, email, state) values
      (${sending}, ${w.ada}, ${w.one}, 1, ${h.ONE}, 'sent'), (${sending}, ${w.ada}, ${w.two}, 2, ${h.TWO}, 'waiting')`;
    const scheduled = await h.makeDraft(w.ada, { name: "Scheduled one" });
    await sql`update campaigns set state = 'scheduled', sender_id = ${w.ada}, scheduled_for = '2026-12-04T09:00:00Z', segment_id = ${w.segment} where id = ${scheduled}`;
    await h.makeDraft(w.bob, { name: "Draft one" });

    await signInAs(jar, w.ada);
    const out = await html(await CampaignsPage({ searchParams: Promise.resolve({}) }));
    const row = (name: string) => out.slice(out.indexOf(`>${escaped(name)}</a>`)).split("</tr>")[0];
    expect(row("December update")).toContain("Sent · 3 Dec 2026 · 3 sent · 0 failed");
    expect(row("Stopped one")).toContain("Stopped · Gmail needs reconnecting");
    expect(row("Stopped one")).toContain("[ RESUME ]");
    expect(row("Sending one")).toContain("Sending · 1 of 2");
    expect(row("Scheduled one")).toContain("Scheduled · 4 Dec 2026 09:00");
    expect(row("Draft one")).toContain("Draft");
    for (const name of ["December update", "Stopped one", "Sending one"]) expect(row(name)).not.toContain("[ DELETE ]");
    for (const name of ["Scheduled one", "Draft one"]) expect(row(name)).toContain("[ DELETE ]");
    expect(out.match(/\[ RESUME \]/g)).toHaveLength(1);
    await signInAs(jar, w.bob);
    const bobs = await html(await CampaignsPage({ searchParams: Promise.resolve({}) }));
    expect(bobs).not.toContain("[ RESUME ]");
  });

  it("a started campaign's page: no input, no [ SAVE ], no // SEND, no [ DELETE ]; [ DUPLICATE ], sender, segment as sent, recipients", async () => {
    await h.sendAll(w.ada, w.campaign);
    await signInAs(jar, w.bob);
    const out = await page();
    expect(out.match(/<input(?![^>]*type="hidden")[^>]*>/g)).toBeNull();
    expect(out).not.toContain("<textarea");
    expect(out).not.toContain("<select");
    expect(out).not.toContain("[ SAVE ]");
    expect(out).not.toContain("//</span> SEND<");
    expect(out).not.toContain("[ DELETE ]");
    expect(out).toContain("[ DUPLICATE ]");
    expect(out).toContain("Sent by Ada Fake");
    expect(out).toContain("//</span> SEGMENT AS SENT");
    expect(out).toContain("//</span> RECIPIENTS");
    expect(out).toContain("Fake Person One");
    expect(out).not.toContain("<iframe");
    // ?delete=1 opens nothing on a started campaign.
    expect(await html(await CampaignPage(props(w.campaign, { delete: "1" })))).not.toContain("Delete the campaign");
  });
});

describe("the actions (FR-015)", () => {
  const fd = (o: Record<string, string | number>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) f.set(k, String(v));
    return f;
  };

  it("each one asks for a signed-in user first", async () => {
    jar.clear();
    const f = fd({ id: w.campaign, segmentId: w.segment, version: 1, mode: "now", personId: w.one, date: "2026-12-04", time: "09:00" });
    for (const call of [
      () => actions.chooseSegmentAction(null, f), () => actions.sendTestAction(null, f), () => actions.prepareSendAction(null, f),
      () => actions.sendNowAction(null, f), () => actions.scheduleAction(null, f), () => actions.rescheduleAction(null, f),
      () => actions.cancelScheduleAction(null, f), () => actions.resumeCampaignAction(null, f), () => actions.runCampaignPartAction(w.campaign),
    ]) {
      await expect(call()).rejects.toMatchObject({ to: expect.stringMatching(/^\/(sign-in|auth\/end)/) });
    }
    await afterResponseSettled();
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    expect((await h.campaignRow(w.campaign)).state).toBe("draft");
  });

  it("confirm then send through the actions; a delete of the started campaign is refused with a notice", async () => {
    await signInAs(jar, w.ada);
    const c = await actions.prepareSendAction(null, fd({ id: w.campaign, mode: "now" }));
    expect(c).toMatchObject({ kind: "confirm", reach: 3, left: 997, segmentName: "Sales open", from: "Ada Fake <ada.fake@barnacle.ai>" });
    if (c?.kind !== "confirm") throw new Error("no box");
    await expect(actions.sendNowAction(null, fd({ id: w.campaign, version: c.version, segmentId: c.segmentId }))).rejects.toMatchObject({ to: `/campaigns/${w.campaign}` });
    await h.runParts(w.campaign);
    expect(h.sentTo(fake).sort()).toEqual([h.ONE, h.THREE, h.TWO]);
    expect(await html(await CampaignPage(props(w.campaign)))).toContain('Campaign &quot;December update&quot; is sending.');
    await expect(actions.deleteCampaignAction(fd({ id: w.campaign }))).rejects.toMatchObject({ to: `/campaigns/${w.campaign}` });
    expect(await html(await CampaignPage(props(w.campaign)))).toContain(escaped("A campaign that has started can't be deleted."));
    expect((await h.campaignRow(w.campaign)).state).toBe("sent");
  });

  it("the page runner's part runs only for the sender", async () => {
    s.setCampaignPartForTests({ size: 0 });
    await signInAs(jar, w.ada);
    const c = await actions.prepareSendAction(null, fd({ id: w.campaign, mode: "now" }));
    if (c?.kind !== "confirm") throw new Error("no box");
    await expect(actions.sendNowAction(null, fd({ id: w.campaign, version: c.version, segmentId: c.segmentId }))).rejects.toMatchObject({ to: `/campaigns/${w.campaign}` });
    await afterResponseSettled();
    s.setCampaignPartForTests(null);
    await signInAs(jar, w.bob);
    expect(await actions.runCampaignPartAction(w.campaign)).toEqual({ next: "stop" });
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    await signInAs(jar, w.ada);
    expect(await actions.runCampaignPartAction(w.campaign)).toEqual({ next: "stop" });
    expect(fake.sentMessages(h.ADA)).toHaveLength(3);
  });
});
