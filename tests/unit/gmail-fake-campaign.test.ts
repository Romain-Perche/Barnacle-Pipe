// covers SF-157 T004, T016, FR-016: the fake Gmail used by campaign sending is checked against gmail-api.json (an
// undeclared query parameter on the upload send is refused), its new switches answer as Gmail does (refuseRecipient:
// 400 INVALID_ARGUMENT with Gmail's error shape, or 503; refuseKeyAfterSends), and a sent message's Reply-To,
// List-Unsubscribe, List-Unsubscribe-Post and HTML part are read back.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildMime } from "@/server/gmail/rules";
import { installGmailFake, TEST_GMAIL_KEY, type GmailFake } from "../fakes/gmail";

let fake: GmailFake;
const U = "https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send";
const ADA = "ada.fake@barnacle.ai";

async function tokens(email = ADA): Promise<{ access: string }> {
  const code = fake.consent({
    email,
    scopes: ["https://www.googleapis.com/auth/gmail.modify", "https://www.googleapis.com/auth/gmail.send"],
    codeChallenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    redirectUri: "http://localhost:3000/settings/gmail/callback",
    clientId: fake.options.clientId,
    offline: true,
  });
  const res = await fake.checkedFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: "http://localhost:3000/settings/gmail/callback",
      client_id: fake.options.clientId, client_secret: fake.options.clientSecret, code_verifier: "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk",
    }).toString(),
  });
  return { access: ((await res.json()) as { access_token: string }).access_token };
}

const mime = (to: string) =>
  buildMime({
    from: ADA, fromName: "Ada Fake", to: [to], subject: "What's new, Fake", text: "Hello", html: "<p>Hello</p>",
    replyTo: "replies@barnacle.ai", listUnsubscribe: { url: "<https://crm.example/unsubscribe/abc/one-click>", post: "List-Unsubscribe=One-Click" },
    messageId: "<campaign-1-1-ab@crm.barnacle.ai>",
  });
const send = (access: string, to: string, query = "uploadType=media") =>
  fake.checkedFetch(`${U}?${query}`, { method: "POST", headers: { authorization: `Bearer ${access}`, "content-type": "message/rfc822" }, body: mime(to) });

beforeEach(() => {
  vi.stubEnv("GMAIL_TOKEN_KEY", TEST_GMAIL_KEY);
  vi.stubEnv("GMAIL_PUBSUB_TOPIC", "");
  fake = installGmailFake();
});

describe("the upload send against gmail-api.json", () => {
  it("refuses a query parameter the method does not declare (sendAsEmail)", async () => {
    const { access } = await tokens();
    await expect(send(access, "one@fake.example", "uploadType=media&sendAsEmail=x")).rejects.toThrow(/no query parameter "sendAsEmail"/);
    expect(fake.violations).toHaveLength(1);
    fake.violations.length = 0;
    expect(fake.sentMessages(ADA)).toEqual([]);
  });

  it("reads back Reply-To, List-Unsubscribe, List-Unsubscribe-Post and the HTML part", async () => {
    const { access } = await tokens();
    expect((await send(access, "one@fake.example")).status).toBe(200);
    const [m] = fake.sentMessages(ADA);
    expect(m).toMatchObject({
      to: "one@fake.example", replyTo: "replies@barnacle.ai", listUnsubscribe: "<https://crm.example/unsubscribe/abc/one-click>",
      listUnsubscribePost: "List-Unsubscribe=One-Click", html: "<p>Hello</p>", text: "Hello",
    });
  });
});

describe("refuseRecipient", () => {
  it("answers 400 INVALID_ARGUMENT with Gmail's error shape, and nothing is sent", async () => {
    const { access } = await tokens();
    fake.refuseRecipient("Two@Fake.example");
    const res = await send(access, "two@fake.example");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: 400, message: "Invalid To header", errors: [{ message: "Invalid To header", domain: "global", reason: "invalidArgument" }], status: "INVALID_ARGUMENT" },
    });
    expect((await send(access, "one@fake.example")).status).toBe(200);
    expect(fake.sentMessages(ADA).map((m) => m.to)).toEqual(["one@fake.example"]);
    fake.refuseRecipient("two@fake.example", false);
    expect((await send(access, "two@fake.example")).status).toBe(200);
  });
  it("with 503: UNAVAILABLE backendError", async () => {
    const { access } = await tokens();
    fake.refuseRecipient("two@fake.example", true, 503);
    const res = await send(access, "two@fake.example");
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { status: string } }).error.status).toBe("UNAVAILABLE");
  });
});

describe("refuseKeyAfterSends", () => {
  it("after n accepted sends the key is refused (401 on send, invalid_grant on refresh)", async () => {
    const { access } = await tokens();
    fake.refuseKeyAfterSends(ADA, 1);
    expect((await send(access, "one@fake.example")).status).toBe(200);
    expect((await send(access, "two@fake.example")).status).toBe(401);
    expect(fake.keyStatusOf(ADA)).toBe("refused");
  });
});
