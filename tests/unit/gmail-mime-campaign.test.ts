// covers SF-157 T009, FR-006, FR-007, US1 scenarios 4–5: buildMime writes Reply-To, List-Unsubscribe and
// List-Unsubscribe-Post only when given, and refuses a line break in any of them.
import { describe, expect, it } from "vitest";
import { BadHeader, buildMime } from "@/server/gmail/rules";

const base = { from: "ada.fake@barnacle.ai", to: ["one@fake.example"], subject: "Hi", text: "Hello", date: new Date("2026-12-03T10:00:00Z") };
const head = (mime: string) => mime.split("\r\n\r\n")[0].split("\r\n");

describe("campaign headers", () => {
  it("none of them when not given (SF-118/129/130 messages unchanged)", () => {
    const lines = head(buildMime(base));
    expect(lines.some((l) => /^(Reply-To|List-Unsubscribe)/i.test(l))).toBe(false);
  });

  it("Reply-To, List-Unsubscribe and List-Unsubscribe-Post after Date, before Message-ID", () => {
    const lines = head(
      buildMime({
        ...base,
        messageId: "<campaign-1-2-ab@crm.barnacle.ai>",
        replyTo: "replies@barnacle.ai",
        listUnsubscribe: { url: "<https://crm.example/unsubscribe/abc/one-click>", post: "List-Unsubscribe=One-Click" },
      }),
    );
    const at = (p: string) => lines.findIndex((l) => l.startsWith(p));
    expect(lines).toContain("Reply-To: replies@barnacle.ai");
    expect(lines).toContain("List-Unsubscribe: <https://crm.example/unsubscribe/abc/one-click>");
    expect(lines).toContain("List-Unsubscribe-Post: List-Unsubscribe=One-Click");
    expect(at("Date:")).toBeLessThan(at("Reply-To:"));
    expect(at("List-Unsubscribe-Post:")).toBeLessThan(at("Message-ID:"));
  });

  it("an address without angle brackets is written inside them", () => {
    const lines = head(buildMime({ ...base, listUnsubscribe: { url: "https://crm.example/u/x/one-click", post: "List-Unsubscribe=One-Click" } }));
    expect(lines).toContain("List-Unsubscribe: <https://crm.example/u/x/one-click>");
  });

  it("refuses CR/LF and a bad Reply-To address", () => {
    expect(() => buildMime({ ...base, replyTo: "a@b.example\r\nBcc: x@y.example" })).toThrow(BadHeader);
    expect(() => buildMime({ ...base, replyTo: "not an address" })).toThrow(BadHeader);
    expect(() => buildMime({ ...base, listUnsubscribe: { url: "<https://x.example/\r\nBcc: a@b.example>", post: "List-Unsubscribe=One-Click" } })).toThrow(BadHeader);
    expect(() => buildMime({ ...base, listUnsubscribe: { url: "<https://x.example/>", post: "List-Unsubscribe=One-Click\nX: y" } })).toThrow(BadHeader);
  });
});
