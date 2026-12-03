// covers SF-157 T011, FR-005, FR-006, FR-007, SC-005, US1 scenarios 4, 6, edge case "Merge value empty", US2 scenario
// 4: one campaign email filled for one person: the subject, the hidden preheader (preview text), the content with
// values HTML-escaped, the working unsubscribe line at the end of the HTML and the text part; a test's line goes nowhere.
import { describe, expect, it } from "vitest";
import { campaignEmail } from "@/server/campaigns/email";
import { BUILT_IN_MERGE_FIELDS } from "@/server/campaigns/merge";

const values = { first_name: "Fake <b>", last_name: "Person", full_name: "Fake Person", email: "one@fake.example", phone: null, organisation: null, role: null, lead_source: null, linkedin: null, owner: null, labels: null };
const URL_ = "https://crm.example/unsubscribe/abc&def";
const base = {
  subject: "What's new, {{first name | there}}",
  previewText: "Hello {{first name}}",
  content: { kind: "blocks" as const, blocks: [{ type: "text" as const, text: "Dear {{first name | friend}}, see https://barnacle.ai" }] },
  links: [],
  fields: BUILT_IN_MERGE_FIELDS,
  values,
};

describe("campaignEmail", () => {
  it("fills subject, preheader and content for the person, values escaped", () => {
    const e = campaignEmail({ ...base, unsubscribeUrl: URL_ });
    expect(e.subject).toBe("What's new, Fake <b>");
    expect(e.html).toContain('<div style="display:none;max-height:0;overflow:hidden">Hello Fake &lt;b&gt;</div>');
    expect(e.html).toContain("Dear Fake &lt;b&gt;, see");
    expect(e.html).not.toContain("<b>");
  });

  it("the If-empty text when the value is empty", () => {
    const e = campaignEmail({ ...base, values: { ...values, first_name: null }, unsubscribeUrl: URL_ });
    expect(e.subject).toBe("What's new, there");
    expect(e.html).toContain("Dear friend,");
    expect(e.html).toContain('<div style="display:none;max-height:0;overflow:hidden">Hello</div>');
  });

  it("ends with the working unsubscribe link (escaped), in HTML and text", () => {
    const e = campaignEmail({ ...base, unsubscribeUrl: URL_ });
    expect(e.html.endsWith('<a href="https://crm.example/unsubscribe/abc&amp;def">Unsubscribe</a></p>')).toBe(true);
    expect(e.text.startsWith("Dear Fake <b>, see https://barnacle.ai")).toBe(true);
    expect(e.text.endsWith(`\n\nDon't want these emails? Unsubscribe: ${URL_}`)).toBe(true);
  });

  it("pasted HTML is filled as HTML", () => {
    const e = campaignEmail({ ...base, content: { kind: "html", html: "<p>Hi {{first name}}</p>" }, unsubscribeUrl: URL_ });
    expect(e.html).toContain("<p>Hi Fake &lt;b&gt;</p>");
  });

  it("a test: the stand-in line with no address", () => {
    const e = campaignEmail({ ...base, unsubscribeUrl: null });
    expect(e.html).toContain("<a>Unsubscribe</a>");
    expect(e.html).not.toContain("/unsubscribe/");
    expect(e.text.endsWith("\n\nDon't want these emails? Unsubscribe")).toBe(true);
  });
});
