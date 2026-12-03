// covers SF-157 T006: FR-004, US1 scenarios 7–8, US4 scenario 5: the recipients are the people the sender can see,
// each once at their first address, without archived, unsubscribed and address-less people (as the confirmation
// count); each one is checked again just before their email, and someone unsubscribed, archived, deleted, hidden or
// without an address by then is left out with the reason and never emailed.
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
const { makePerson } = await import("./db-helpers");
const { makeDeal } = await import("./deal-helpers");
const { deletePerson } = await import("@/server/records/people");

describe("US1 scenarios 7–8: who is on the list", () => {
  it("leaves out archived, unsubscribed, address-less and Bob's private person; emails a two-deal, two-address person once at the first", async () => {
    await h.salesPerson(w, { firstName: "Fake", lastName: "Archived", createdBy: w.ada, emails: ["archived@fake.example"], archived: true });
    await h.salesPerson(w, { firstName: "Fake", lastName: "Unsubscribed", createdBy: w.ada, emails: ["unsub@fake.example"], consent: "unsubscribed" });
    await h.salesPerson(w, { firstName: "Fake", lastName: "Noaddress", createdBy: w.ada });
    await h.salesPerson(w, { firstName: "Fake", lastName: "Private", createdBy: w.bob, private: true, emails: ["private@fake.example"] });
    const twice = await h.salesPerson(w, { firstName: "Fake", lastName: "Twice", createdBy: w.ada, emails: ["first@fake.example", "second@fake.example"] }, "Twice A");
    await makeDeal({ title: "Twice B", stageId: w.stage, createdBy: w.ada, personId: twice });
    const p = await h.sendAll(w.ada, w.campaign);
    expect(p.reach).toBe(4);
    expect((await h.recipients(w.campaign)).map((r) => [r.person_id, r.email])).toEqual([
      [w.one, h.ONE], [w.two, h.TWO], [w.three, h.THREE], [twice, "first@fake.example"],
    ]);
    expect(h.sentTo(fake).sort()).toEqual(["first@fake.example", h.ONE, h.THREE, h.TWO]);
  });
});

describe("checked again just before each email", () => {
  // The list is made (sendNow), then each person changes before their part runs.
  async function listThen(change: () => Promise<unknown>) {
    s.setCampaignPartForTests({ size: 0 });
    try {
      const p = await s.prepareSend(w.ada, w.campaign, "now", h.NOW);
      if (!p.ok) throw new Error(p.code);
      expect((await s.sendNow(w.ada, w.campaign, { version: p.version, segmentId: p.segmentId }, h.NOW)).ok).toBe(true);
      await afterResponseSettled();
      expect((await h.recipients(w.campaign)).map((r) => r.state)).toEqual(["waiting", "waiting", "waiting"]);
    } finally {
      s.setCampaignPartForTests(null);
    }
    await change();
    await h.runParts(w.campaign);
  }

  it("unsubscribed, archived, made private by someone else: left out with the reason, never emailed", async () => {
    await listThen(async () => {
      await sql`update persons set consent = 'unsubscribed' where id = ${w.one}`;
      await sql`update persons set archived_at = now() where id = ${w.two}`;
      await sql`update persons set private = true, created_by = ${w.bob}, owner_id = ${w.bob} where id = ${w.three}`;
    });
    expect((await h.recipients(w.campaign)).map((r) => [r.state, r.reason])).toEqual([
      ["left_out", "unsubscribed"], ["left_out", "archived"], ["left_out", "hidden"],
    ]);
    expect(fake.sentMessages(h.ADA)).toEqual([]);
    expect((await h.campaignRow(w.campaign)).state).toBe("sent");
  });

  it("deleted, or without an address any more: left out; the others are sent at their current first address", async () => {
    await listThen(async () => {
      await sql`update users set role = 'admin' where id = ${w.ada}`;
      expect((await deletePerson(w.ada, w.one)).status).toBe("deleted");
      await sql`delete from person_emails where person_id = ${w.two}`;
      await sql`update person_emails set position = 1 where person_id = ${w.three}`;
      await sql`insert into person_emails (person_id, email, position) values (${w.three}, 'three.new@fake.example', 0)`;
    });
    expect((await h.recipients(w.campaign)).map((r) => [r.person_id, r.email, r.state, r.reason])).toEqual([
      [null, "", "left_out", "deleted"], [w.two, h.TWO, "left_out", "no_email"], [w.three, "three.new@fake.example", "sent", null],
    ]);
    expect(h.sentTo(fake)).toEqual(["three.new@fake.example"]);
  });

  it("a person on the list is not emailed by a different sender's view: the sender's visibility counts", async () => {
    const bobs = await makePerson({ firstName: "Fake", lastName: "Bobs", createdBy: w.bob, private: true, emails: ["bobs@fake.example"] });
    await makeDeal({ title: "Bob's", stageId: w.stage, createdBy: w.bob, personId: bobs });
    expect((await s.prepareSend(w.ada, w.campaign, "now", h.NOW)) as { reach: number }).toMatchObject({ reach: 3 });
    expect((await s.prepareSend(w.bob, w.campaign, "now", h.NOW)) as { reach: number }).toMatchObject({ reach: 4 });
  });
});
