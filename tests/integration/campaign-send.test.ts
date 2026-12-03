// covers SF-157 T005: FR-003, FR-006, FR-007, SC-005, US1 scenarios 2–5, edge case "Merge value empty": the
// confirmation's numbers, then one email per person from the sender's own Gmail with their own values, Reply-To only
// when the draft has one, and the person's working unsubscribe link and one-click headers.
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
const { unsubscribeLinksFor } = await import("@/server/records/unsubscribe");
const { saveCampaign, getCampaignById, listCampaigns } = await import("@/server/campaigns/campaigns");

describe("US1 scenario 2: the confirmation", () => {
  it("shows the name, the segment, 3 people now, the From line and 997 left; nothing is sent", async () => {
    const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
    expect(p).toEqual({
      ok: true, name: "December update", segmentName: "Sales open", segmentId: w.segment, reach: 3, from: "Ada Fake <ada.fake@barnacle.ai>",
      left: 997, version: expect.any(Number),
    });
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    expect(await h.recipients(w.campaign)).toEqual([]);
    expect((await h.campaignRow(w.campaign)).state).toBe("draft");
  });
});

describe("US1 scenarios 3–5: sending", () => {
  it("3 emails, one address each in To, none in Cc or Bcc; Sent, 3 sent, 0 failed", async () => {
    await h.sendAll(w.ada, w.campaign);
    const sent = fake.sentMessages(h.ADA);
    expect(sent.map((m) => m.to).sort()).toEqual([h.ONE, h.THREE, h.TWO]);
    expect(sent.every((m) => m.cc === "" && m.bcc === "")).toBe(true);
    expect((await h.campaignRow(w.campaign)).state).toBe("sent");
    const rows = await h.recipients(w.campaign);
    expect(rows.map((r) => [r.person_id, r.email, r.state])).toEqual([
      [w.one, h.ONE, "sent"], [w.two, h.TWO, "sent"], [w.three, h.THREE, "sent"],
    ]);
    // The CRM's own Message-ID on each, kept on its row.
    expect(sent.map((m) => m.messageId).sort()).toEqual(rows.map((r) => r.message_id).sort());
    const row = (await listCampaigns(w.ada)).find((c) => c.id === w.campaign)!;
    expect(row.status).toBe("Sent · 3 Dec 2026 · 3 sent · 0 failed");
  });

  it("Fake Person One's email: her subject, From Ada Fake, List-Unsubscribe with her one-click address, the preview text and her page link", async () => {
    await h.sendAll(w.ada, w.campaign);
    const m = fake.sentMessages(h.ADA).find((x) => x.to === h.ONE)!;
    const links = (await unsubscribeLinksFor(w.one))!;
    expect(m.subject).toBe("What's new, Fake");
    expect(m.from).toBe("Ada Fake <ada.fake@barnacle.ai>");
    expect(m.listUnsubscribe).toBe(links.listUnsubscribe);
    expect(m.listUnsubscribePost).toBe("List-Unsubscribe=One-Click");
    expect(m.replyTo).toBe("");
    expect(m.html).toContain(">News for Fake</div>");
    expect(m.html.endsWith(`<a href="${links.pageUrl}">Unsubscribe</a></p>`)).toBe(true);
    expect(m.text).toContain("Hello Fake, here is what's new.");
    expect(m.text.endsWith(`Unsubscribe: ${links.pageUrl}`)).toBe(true);
    // Each person gets their own link (SC-005).
    const two = fake.sentMessages(h.ADA).find((x) => x.to === h.TWO)!;
    expect(two.listUnsubscribe).toBe((await unsubscribeLinksFor(w.two))!.listUnsubscribe);
  });

  it("Reply-To when the draft has one", async () => {
    const v = (await getCampaignById(w.campaign))!;
    expect((await saveCampaign(w.ada, w.campaign, v.version, h.draftForm({ replyTo: "replies@barnacle.ai" }))).ok).toBe(true);
    await h.sendAll(w.ada, w.campaign);
    expect(fake.sentMessages(h.ADA).map((m) => m.replyTo)).toEqual(["replies@barnacle.ai", "replies@barnacle.ai", "replies@barnacle.ai"]);
  });

  it("a person with no first name gets the If-empty text", async () => {
    await sql`update persons set first_name = '' where id = ${w.three}`;
    await h.sendAll(w.ada, w.campaign);
    expect(fake.sentMessages(h.ADA).find((x) => x.to === h.THREE)!.subject).toBe("What's new, there");
  });
});
