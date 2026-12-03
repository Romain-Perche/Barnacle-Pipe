// covers SF-157 T003, FR-010, edge cases "Gmail slows sending down", "Gmail briefly unavailable", "Cut off while
// sending": Google's answer keeps its HTTP status (GoogleUnavailable.status), and the error sendGmail throws says what
// kind of failure it was (GmailUnavailable.kind / seconds) so campaign sending can fail, retry or stop one recipient.
import { describe, expect, it } from "vitest";
import { failWith, GmailSlowDown, GoogleUnavailable } from "@/server/gmail/google-api";
import { GmailUnavailable, unavailableFrom } from "@/server/gmail/send";

const gmailError = (status: number, reason: string, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify({ error: { code: status, message: "x", errors: [{ message: "x", domain: "global", reason }], status: "X" } }), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

async function thrown(res: Response): Promise<unknown> {
  try {
    await failWith(res);
  } catch (e) {
    return e;
  }
  throw new Error("failWith did not throw");
}

describe("GoogleUnavailable.status", () => {
  it("keeps the HTTP status of Google's answer, and 'network' for a network error", async () => {
    const e = await thrown(gmailError(400, "invalidArgument"));
    expect(e).toBeInstanceOf(GoogleUnavailable);
    expect((e as GoogleUnavailable).status).toBe(400);
    expect(((await thrown(gmailError(503, "backendError"))) as GoogleUnavailable).status).toBe(503);
    expect(new GoogleUnavailable("network").status).toBe("network");
  });
});

describe("GmailUnavailable.kind", () => {
  it("400 → refused", async () => {
    const g = unavailableFrom((await thrown(gmailError(400, "invalidArgument"))) as GoogleUnavailable);
    expect(g).toBeInstanceOf(GmailUnavailable);
    expect(g.kind).toBe("refused");
  });
  it("503 → unreachable, tried again in 30 s", async () => {
    const g = unavailableFrom((await thrown(gmailError(503, "backendError"))) as GoogleUnavailable);
    expect([g.kind, g.seconds]).toEqual(["unreachable", 30]);
  });
  it("429 → slow_down with Gmail's Retry-After", async () => {
    const e = await thrown(gmailError(429, "rateLimitExceeded", { "retry-after": "120" }));
    expect(e).toBeInstanceOf(GmailSlowDown);
    const g = unavailableFrom(e as GoogleUnavailable);
    expect([g.kind, g.seconds]).toEqual(["slow_down", 120]);
  });
  it("a network error or time-out → unknown (Gmail may have sent it)", () => {
    expect(unavailableFrom(new GoogleUnavailable("network")).kind).toBe("unknown");
  });
});
