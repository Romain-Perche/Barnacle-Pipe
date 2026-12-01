// covers SF-135 FR-009 (isDirty), FR-010, FR-011 (dockMode)
import { describe, expect, it } from "vitest";
import { dockMode, isDirty } from "@/server/emails/panel-rules";

const start = { to: ["ana@example.test"], cc: [], subject: "Re: Pricing", forwarded: [21] };
const same = { to: ["ana@example.test"], cc: [], bcc: [], subject: "Re: Pricing", text: "", drafts: ["", "", ""], fileIds: [], uploads: [], forwarded: [21] };

describe("isDirty", () => {
  it("not dirty at the box's own start (prefilled To, Subject, forwarded files)", () => expect(isDirty(same, start)).toBe(false));
  it.each([
    ["text", { text: "Hi" }],
    ["a typed subject", { subject: "Other" }],
    ["a changed To", { to: [] }],
    ["a Cc", { cc: ["b@x.test"] }],
    ["a Bcc", { bcc: ["b@x.test"] }],
    ["an address still being typed", { drafts: ["", "b@", ""] }],
    ["a record file", { fileIds: [3] }],
    ["an upload", { uploads: [4] }],
    ["a removed forwarded file", { forwarded: [] }],
  ])("dirty with %s", (_n, change) => expect(isDirty({ ...same, ...change }, start)).toBe(true));
  it("blank text is not typing", () => expect(isDirty({ ...same, text: "  \n" }, start)).toBe(false));
});

describe("dockMode", () => {
  it("none with Gmail off, none on a record page without a box, a panel otherwise", () => {
    expect(dockMode(true, {}, "off")).toBe("none");
    expect(dockMode(true, null, "ok")).toBe("none");
    expect(dockMode(false, null, "ok")).toBe("panel");
    expect(dockMode(false, null, "not_connected")).toBe("panel");
    expect(dockMode(true, {}, "needs_reconnect")).toBe("panel");
  });
});
