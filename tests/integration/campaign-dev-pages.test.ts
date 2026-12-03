// covers SF-157 T035, FR-016: /dev/fake-campaigns is there only while fakes are allowed (404 otherwise, page and
// actions); its buttons put sent campaign emails in a user's last 24 hours, add "Fake Bulk Person" people with the label
// "Fake bulk", and run campaign sending. /dev/fake-gmail shows the new switches and a campaign email's headers.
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
  vi.unstubAllEnvs();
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
const { default: FakeCampaignsPage } = await import("@/app/dev/fake-campaigns/page");
const dev = await import("@/app/dev/fake-campaigns/actions");
const { default: FakeGmailPage } = await import("@/app/dev/fake-gmail/page");
const gmailDev = await import("@/app/dev/fake-gmail/actions");
const { html, connect } = await import("./email-helpers");
const { fakeGmail } = await import("@/server/gmail/fake-gmail");
const { useGmailFetchForTests } = await import("@/server/gmail/google-api");

const fd = (o: Record<string, string | number>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, String(v));
  return f;
};
const to = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { to?: string }).to;
  }
  return undefined;
};

describe("/dev/fake-campaigns", () => {
  it("404 when fakes are not allowed (production or preview)", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await to(FakeCampaignsPage({ searchParams: Promise.resolve({}) }))).toBe("not-found");
    expect(await to(dev.putSentCampaignEmails(fd({ user: w.ada, n: 900 })))).toBe("not-found");
    expect(await to(dev.addFakeBulkPeople(fd({ user: w.ada, n: 5 })))).toBe("not-found");
    expect(await to(dev.runCampaignSendingNow())).toBe("not-found");
    expect(await s.usedInWindow(sql, w.ada, new Date())).toBe(0);
  });

  it("puts 900 sent emails in Ada's last 24 hours, adds 150 fake people, runs sending", async () => {
    expect(await html(await FakeCampaignsPage({ searchParams: Promise.resolve({}) }))).toContain("[ PUT SENT EMAILS ]");
    expect(await to(dev.putSentCampaignEmails(fd({ user: w.ada, n: 900 })))).toBe("/dev/fake-campaigns?done=sent_put");
    expect(await s.leftFor(sql, w.ada, new Date())).toBe(100);
    expect(await to(dev.addFakeBulkPeople(fd({ user: w.ada, n: 150 })))).toBe("/dev/fake-campaigns?done=people_added");
    const [p] = await sql<{ n: number; first: string }[]>`
      select count(*)::int as n, min(btrim(first_name || ' ' || last_name)) as first from persons p
      join person_labels pl on pl.person_id = p.id join labels l on l.id = pl.label_id where l.name = 'Fake bulk'`;
    expect(p).toEqual({ n: 150, first: "Fake Bulk Person 0001" });
    expect(await to(dev.runCampaignSendingNow())).toBe("/dev/fake-campaigns?done=ran");
  });
});

describe("/dev/fake-gmail (T034)", () => {
  it("refuse an address, refuse the key after n sends; a campaign email shows Reply-To, List-Unsubscribe and its text", async () => {
    // The page shows the development fake (fakeGmail()): Ada sends through it.
    useGmailFetchForTests(null);
    const dev = fakeGmail();
    await connect(dev as unknown as typeof fake, jar, w.ada);
    expect(await to(gmailDev.refuseFakeRecipient(fd({ user: h.ADA, address: h.TWO, how: "400" })))).toContain("done=recipient_refused");
    expect(await to(gmailDev.refuseFakeKeyAfter(fd({ user: h.ADA, n: 5 })))).toContain("done=key_after");
    const v = (await h.campaignRow(w.campaign)).version;
    const { saveCampaign } = await import("@/server/campaigns/campaigns");
    await saveCampaign(w.ada, w.campaign, v, h.draftForm({ replyTo: "replies@barnacle.ai" }));
    await h.sendAll(w.ada, w.campaign);
    const out = await html(await FakeGmailPage({ searchParams: Promise.resolve({ user: h.ADA }) }));
    expect(dev.sentMessages(h.ADA).map((m) => m.to).sort()).toEqual([h.ONE, h.THREE]);
    expect(out).toContain(`two@fake.example (400)`);
    expect(out).toContain(`${h.ADA} in 3 sends`);
    dev.refuseRecipient(h.TWO, false);
    dev.refuseKeyAfterSends(h.ADA, 1_000_000);
    expect(out).toContain("Reply-To replies@barnacle.ai");
    expect(out).toContain("List-Unsubscribe &lt;http");
    expect(out).toContain("List-Unsubscribe-Post List-Unsubscribe=One-Click");
    expect(out).toContain("Don&#x27;t want these emails? Unsubscribe: http");
  });
});
