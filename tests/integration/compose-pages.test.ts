// covers SF-129 FR-001, FR-002, FR-008, FR-022, US1 scenario 1, US4 scenarios 1–2, Edge Case "Archived records": the
// pages show [ WRITE EMAIL ] in the // TIMELINE heading (the drawer too, never on an archived record); ?email=new opens
// the panel (design B) with From, the To filled, the footer and [ SEND ]; without Gmail only the message and
// [ GO TO SETTINGS ]; after sending, the page shows "Email sent to …" once.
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
const actions = await import("@/app/(app)/records/email-actions");
const { afterResponseSettled } = await import("@/server/calendar/soon");
const { installGmailFake } = await import("../fakes/gmail");
const { resetDb } = await import("./db-helpers");
const h = await import("./gmail-helpers");
const e = await import("./email-helpers");
const c = await import("./compose-helpers");

let w: Awaited<ReturnType<typeof e.world>>;

beforeEach(async () => {
  await resetDb();
  jar.clear();
  w = await e.world(installGmailFake(), jar);
  await h.signInAs(jar, w.ada);
});
afterAll(async () => {
  await afterResponseSettled();
  vi.unstubAllEnvs();
  await closeDb();
});

const props = (id: number, q: Record<string, string> = {}) => ({ params: Promise.resolve({ id: String(id) }), searchParams: Promise.resolve(q) });
const amp = (s: string) => s.replaceAll("&", "&amp;");

describe("the panel (SF-135 replaced the box)", () => {
  // covers SF-129 FR-001, FR-002 through SF-135 FR-001, FR-002: the form is on the page itself, no [ WRITE EMAIL ] in the heading
  it("deal, person and organisation pages dock the panel; no [ WRITE EMAIL ] in the // TIMELINE heading", async () => {
    for (const out of [
      await e.html(await DealPage(props(w.pilot))),
      await e.html(await PersonPage(props(w.ana))),
      await e.html(await OrganisationPage(props(w.exampleLtd))),
    ]) {
      expect(out).toContain('class="withpanel"');
      expect(out).toContain("// NEW EMAIL");
      expect(out).not.toContain("[ WRITE EMAIL ]");
      expect(out).not.toContain('class="overlay');
    }
  });
  it("From, To filled (empty for an organisation), the hint, the footer, [ SEND ], the paperclip menu, 0 of 25 MB", async () => {
    const out = await e.html(await DealPage(props(w.pilot)));
    expect(out).toContain('aria-label="New email"');
    expect(out).toContain("// NEW EMAIL<");
    expect(out).not.toContain("EXAMPLE LTD");
    expect(out).toContain(`<span class="muted">${e.ADA}</span>`);
    expect(out).toMatch(/<span class="chip">ana@example\.test<button/);
    expect(out).toContain('placeholder="Write your email…"');
    expect(out).toContain("Sent from your Gmail. It shows on this record and on the CRM people it goes to.");
    expect(out).toContain("From your computer");
    expect(out).toContain("0 of 25 MB");
    expect(out).toContain("[ SEND ]</button>");
    expect(await e.html(await OrganisationPage(props(w.exampleLtd)))).not.toMatch(/<span class="chip">/);
  });
  it("not on an archived record: no panel, no frame", async () => {
    await sql`update deals set archived_at = now() where id = ${w.pilot}`;
    const out = await e.html(await DealPage(props(w.pilot, { email: "new" })));
    expect(out).not.toContain("[ WRITE EMAIL ]");
    expect(out).not.toContain("NEW EMAIL");
    expect(out).not.toContain("withpanel");
  });
  it("another ?email= value shows nothing of it; Gmail off shows no panel", async () => {
    const out = await e.html(await DealPage(props(w.pilot, { email: "<b>x</b>" })));
    expect(out).toContain("// NEW EMAIL");
    expect(out).not.toContain("&lt;b&gt;x");
  });
  // covers SF-135 FR-010, US4 scenario 3
  it("Gmail off: no panel and no frame", async () => {
    vi.stubEnv("GMAIL_TOKEN_KEY", "");
    const out = await e.html(await DealPage(props(w.pilot)));
    expect(out).not.toContain("withpanel");
    expect(out).not.toContain("emailpanel");
  });
  it("without a working Gmail: the message and [ GO TO SETTINGS ], no fields", async () => {
    await sql`update gmail_connections set state = 'needs_reconnect' where id = ${w.adaConn}`;
    const out = await e.html(await PersonPage(props(w.ana)));
    expect(out).toContain("Reconnect your Gmail in Settings to send email from the CRM.");
    expect(out).toContain('href="/settings">[ GO TO SETTINGS ]</a>');
    expect(out).not.toContain("[ SEND ]");
  });
});

describe("the board's drawer", () => {
  // covers SF-135 FR-012, US1 scenario 8
  it("[ WRITE EMAIL ] links to the deal page; no form on the board; none for an archived deal", async () => {
    const [p] = await sql<{ id: number }[]>`select id::int as id from pipelines`;
    const q = { pipeline: String(p.id), open: String(w.pilot) };
    const out = await e.html(await DealsPage({ searchParams: Promise.resolve(q) }));
    expect(out).toContain(`href="/deals/${w.pilot}?email=new">[ WRITE EMAIL ]</a>`);
    expect(out).not.toContain("emailpanel");
    expect(await e.html(await DealsPage({ searchParams: Promise.resolve({ ...q, email: "new" }) }))).not.toContain("// NEW EMAIL");
    await sql`update deals set archived_at = now() where id = ${w.pilot}`;
    expect(await e.html(await DealsPage({ searchParams: Promise.resolve(q) }))).not.toContain("[ WRITE EMAIL ]");
  });
});

describe("after sending", () => {
  it("the page shows 'Email sent to …' once, and the EMAIL entry", async () => {
    const r = await actions.sendEmailFromRecord({ ...c.input({ kind: "person", id: w.ana }), target: "person", id: w.ana, back: `/people/${w.ana}` });
    expect(r.status).toBe("sent");
    const out = await e.html(await PersonPage(props(w.ana)));
    expect(out).toContain('<p class="notice" role="status">Email sent to ana@example.test.</p>');
    expect(out).toContain("Next steps");
  });
});
