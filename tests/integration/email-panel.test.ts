// covers SF-135 FR-007, FR-005, FR-013, US3 scenarios 1, 4, 5, 6 and the folded / open choice (FR-005, US1 scenario 7): the
// conversation page's panel (the line without an ask, reply / forward filled), a hidden conversation, the per-user choice
// stored in users.email_panel_folded and the action behind it, and the panel unfolded by an ?email= address.
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined),
    set: (name: string, value: string, o?: { maxAge?: number }) => void (o?.maxAge === 0 ? jar.delete(name) : jar.set(name, value)),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers({ "x-pathname": "/people" }),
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
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));

const { closeDb, sql } = await import("@/server/db");
const { default: PersonPage } = await import("@/app/(app)/people/[id]/page");
const { default: OrganisationPage } = await import("@/app/(app)/organisations/[id]/page");
const { default: DealPage } = await import("@/app/(app)/deals/[id]/page");
const { default: DealsPage } = await import("@/app/(app)/deals/page");
const { default: ConversationPage } = await import("@/app/(app)/emails/[id]/page");
const actions = await import("@/app/(app)/records/email-actions");
const { replyBox } = await import("@/server/emails/reply");
const { afterResponseSettled } = await import("@/server/calendar/soon");
const { installGmailFake } = await import("../fakes/gmail");
const { makePerson, resetDb } = await import("./db-helpers");
const h = await import("./gmail-helpers");
const e = await import("./email-helpers");
const r = await import("./reply-helpers");


let fake: ReturnType<typeof installGmailFake>;
let w: Awaited<ReturnType<typeof e.world>>;
let one: Awaited<ReturnType<typeof r.received>>;

beforeEach(async () => {
  await resetDb();
  jar.clear();
  fake = installGmailFake();
  w = await e.world(fake, jar);
  await h.signInAs(jar, w.ada);
  one = await r.received(fake, e.ADA, w.adaConn, { internalDate: new Date("2026-11-20T10:00:00Z") });
});
afterAll(async () => {
  await afterResponseSettled();
  vi.unstubAllEnvs();
  await closeDb();
});

const props = (id: number, q: Record<string, string> = {}) => ({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve(q) });
const folded = async (id: number) => (await sql<{ f: boolean }[]>`select email_panel_folded as f from users where id = ${id}`)[0].f;

describe("the conversation page's panel", () => {
  it("without an ask: the line and no form; reply: // REPLY with the quote; forward: // FORWARD", async () => {
    const plain = await e.html(await ConversationPage(props(one.conversation_id)));
    expect(plain).toContain('class="withpanel"');
    expect(plain).toContain("Press [ REPLY ], [ REPLY ALL ] or [ FORWARD ] on an email to write here.");
    expect(plain).not.toContain("[ SEND ]");
    const reply = await e.html(await ConversationPage(props(one.conversation_id, { email: `reply-${one.id}` })));
    expect(reply).toContain("// REPLY · Pricing");
    expect(reply).toContain('class="quote"');
    const fwd = await e.html(await ConversationPage(props(one.conversation_id, { email: `forward-${one.id}` })));
    expect(fwd).toContain("// FORWARD · Pricing");
  });
  it("a missing email: email_not_found and [ DISCARD ]; the text of a bad address is never shown", async () => {
    const out = await e.html(await ConversationPage(props(one.conversation_id, { email: "reply-999999" })));
    expect(out).toContain("This conversation doesn&#x27;t exist or you can&#x27;t see it.");
    expect(out).toContain("[ DISCARD ]");
    expect(await e.html(await ConversationPage(props(one.conversation_id, { email: "reply-<i>x</i>" })))).not.toContain("&lt;i&gt;");
  });
  it("Gmail not connected: the message and [ GO TO SETTINGS ], no form", async () => {
    await sql`update gmail_connections set state = 'needs_reconnect' where id = ${w.adaConn}`;
    const out = await e.html(await ConversationPage(props(one.conversation_id)));
    expect(out).toContain("Reconnect your Gmail in Settings to send email from the CRM.");
    expect(out).toContain('href="/settings">[ GO TO SETTINGS ]</a>');
    expect(out).not.toContain("[ SEND ]");
  });
  it("a reply sent from the page: the flash 'Email sent to …' shows", async () => {
    const box = await replyBox(w.ada, { mode: "reply", messageId: one.id }, null);
    const answer = await actions.sendEmailReply({
      mode: "reply", messageId: one.id, record: null, sendKey: box.sendKey, to: box.to, cc: [], bcc: [], subject: box.reply!.subject,
      text: "Thanks.", fileIds: [], uploadIds: [], forwardIds: [], back: `/emails/${one.conversation_id}`,
    });
    expect(answer.status).toBe("sent");
    const out = await e.html(await ConversationPage(props(one.conversation_id)));
    expect(out).toContain('<p class="notice" role="status">Email sent to ana@example.test.</p>');
    expect(out).toContain("Press [ REPLY ]");
  });
});

describe("the folded / open choice", () => {
  it("default open; the action stores it per user; a folded user's page renders the strip", async () => {
    expect(await folded(w.ada)).toBe(false);
    await actions.setEmailPanelFoldedAction(true);
    expect(await folded(w.ada)).toBe(true);
    expect(await folded(w.bob)).toBe(false);
    const out = await e.html(await PersonPage(props(w.ana)));
    expect(out).toContain('class="emailpanel folded"');
    expect(out).toContain("// EMAIL");
    await actions.setEmailPanelFoldedAction(false);
    expect(await e.html(await PersonPage(props(w.ana)))).not.toContain("emailpanel folded");
  });
  it("an ?email= address renders the panel unfolded, even for a folded user", async () => {
    await actions.setEmailPanelFoldedAction(true);
    const out = await e.html(await DealPage(props(w.pilot, { email: "new" })));
    expect(out).not.toContain("emailpanel folded");
    expect(out).toContain("// NEW EMAIL");
  });
  it("the action needs a signed-in user and ignores a non-boolean", async () => {
    await actions.setEmailPanelFoldedAction("yes" as unknown as boolean);
    expect(await folded(w.ada)).toBe(false);
    jar.clear();
    await expect(actions.setEmailPanelFoldedAction(true)).rejects.toThrow();
    expect(await folded(w.ada)).toBe(false);
  });
});

describe("a hidden record", () => {
  it("a private person of another user: the usual not-found page, no panel", async () => {
    const pia = await makePerson({ firstName: "Pia", createdBy: w.bob, private: true, emails: ["pia@example.test"] });
    await expect(PersonPage(props(pia, { email: "new" }))).rejects.toMatchObject({ to: "not-found" });
  });
});
