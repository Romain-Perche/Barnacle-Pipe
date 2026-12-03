// covers SF-157 T007: FR-007, FR-017, US1 scenarios 6 and 9: a sent campaign email's unsubscribe link works through
// SF-121's route handlers, and the next Gmail check copies each campaign email like any sent email (one EMAIL entry on
// the person's timeline, Last contacted raised to the day it was sent).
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
const confirm = await import("@/app/unsubscribe/[token]/confirm/route");
const { runGmailCheck } = await import("@/server/gmail/sync");
const { emailEntries, lastContacted } = await import("./email-helpers");
const { formatDate } = await import("@/server/format");

describe("US1 scenario 6: the unsubscribe link in the email", () => {
  it("opening it and pressing [ UNSUBSCRIBE ] makes the person Unsubscribed", async () => {
    await h.sendAll(w.ada, w.campaign);
    const m = fake.sentMessages(h.ADA).find((x) => x.to === h.TWO)!;
    const href = /<a href="([^"]+)">Unsubscribe<\/a><\/p>$/.exec(m.html)![1];
    const token = /\/unsubscribe\/([0-9a-f]{64})$/.exec(href)![1];
    expect(m.html).toContain(">News for Fake</div>");
    const res = await confirm.POST(new Request(`${href}/confirm`, { method: "POST" }), { params: Promise.resolve({ token }) });
    expect(res.status).toBe(303);
    const [p] = await sql<{ consent: string }[]>`select consent from persons where id = ${w.two}`;
    expect(p.consent).toBe("unsubscribed");
  });
});

describe("US1 scenario 9: the Gmail sync copies campaign emails", () => {
  it("one EMAIL entry on Fake Person One's timeline, Last contacted the day it was sent", async () => {
    await h.sendAll(w.ada, w.campaign);
    await runGmailCheck(h.NOW);
    const entries = await emailEntries(w.ada, { personId: w.one });
    expect(entries.map((e) => e.email!.subject)).toEqual(["What's new, Fake"]);
    const at = await lastContacted(w.one);
    expect(at && formatDate(at)).toBe(formatDate(new Date()));
    expect((await emailEntries(w.ada, { personId: w.two })).map((e) => e.email!.subject)).toEqual(["What's new, Fake"]);
  });
});
