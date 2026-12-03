// covers SF-157 T010, T024: FR-002, FR-008, FR-010, FR-011, FR-013, FR-014, US3 scenario 6, US4 scenarios 1, 3, 5,
// US5 scenarios 1–2, US6 scenarios 1, 4: the pure rules of campaign sending (refusal order, the 24-hour limit, the
// schedule's UK time, the Campaigns table's Status texts, stop texts, what a send error does to a recipient, the CRM's
// own Message-ID, the recipient lines of the report).
import { describe, expect, it } from "vitest";
import {
  campaignMessageId, canResume, classifyFailure, limitCheck, notReadyProblem, parseSchedule, recipientLine, scheduleCheck, sendProblems,
  statusLine, stopText, testSubject,
} from "@/server/campaigns/send-rules";

const named = (name: string, extra: Record<string, unknown> = {}) => Object.assign(new Error(name), { name, ...extra });

describe("sendProblems: the first refusal, in order", () => {
  const ok = { stillEmpty: [], unknownTags: [], segmentId: 4, segmentBroken: false };
  it("Still empty, then unknown tags, then no segment, then a broken segment", () => {
    expect(sendProblems(ok)).toBeNull();
    expect(sendProblems({ ...ok, stillEmpty: ["Subject", "Content"], unknownTags: ["{{x}}"], segmentId: null })).toEqual({
      code: "send_still_empty", text: "Still empty: Subject, Content",
    });
    expect(sendProblems({ ...ok, unknownTags: ["{{x}}", "{{y}}"], segmentId: null })).toEqual({ code: "send_unknown_tags", text: "Unknown merge tags: {{x}}, {{y}}" });
    expect(sendProblems({ ...ok, segmentId: null, segmentBroken: true })).toEqual({ code: "send_pick_segment", text: "Pick a segment to send to." });
    expect(sendProblems({ ...ok, segmentBroken: true })?.code).toBe("send_segment_broken");
  });
  it("a test skips the segment rules", () => {
    expect(sendProblems({ ...ok, segmentId: null }, { segment: false })).toBeNull();
  });
});

describe("limitCheck / scheduleCheck (FR-008)", () => {
  it("nobody, over what is left, or fine", () => {
    expect(limitCheck(0, 1000)).toEqual({ ok: false, code: "send_nobody", text: "This segment reaches nobody now." });
    expect(limitCheck(150, 100)).toEqual({
      ok: false, code: "send_over_limit", text: "This campaign reaches 150 people but you have 100 campaign emails left in the last 24 hours.",
    });
    expect(limitCheck(100, 100)).toEqual({ ok: true });
  });
  it("a scheduled campaign may reach at most 1,000", () => {
    expect(scheduleCheck(1000)).toEqual({ ok: true });
    expect(scheduleCheck(1200)).toEqual({ ok: false, code: "send_over_1000", text: "A campaign can reach at most 1,000 people in 24 hours." });
    expect(scheduleCheck(0).ok).toBe(false);
  });
});

describe("parseSchedule (UK time, US3 scenario 6)", () => {
  const now = new Date("2026-12-03T12:00:00Z");
  it("a future UK date and time", () => {
    expect(parseSchedule("2026-12-04", "09:00", now)).toEqual({ ok: true, at: new Date("2026-12-04T09:00:00Z") });
    // British Summer Time: 09:00 UK is 08:00 UTC.
    expect(parseSchedule("2027-06-01", "09:00", now)).toEqual({ ok: true, at: new Date("2027-06-01T08:00:00Z") });
  });
  it("refuses the past, now, a skipped hour and nonsense", () => {
    for (const [d, t] of [["2026-12-03", "11:59"], ["2026-12-03", "12:00"], ["2027-03-28", "01:30"], ["2026-12-04", "25:00"], ["04/12/2026", "09:00"], ["", ""], ["2026-02-30", "09:00"]]) {
      expect(parseSchedule(d, t, now)).toEqual({ ok: false, text: "Pick a time in the future that exists in UK time." });
    }
  });
  it("accepts the repeated hour of the autumn clock change", () => {
    const r = parseSchedule("2027-10-31", "01:30", now);
    expect(r.ok).toBe(true);
  });
});

describe("statusLine (US4 scenario 1)", () => {
  const counts = { sent: 0, failed: 0, done: 0, total: 0 };
  it("each state", () => {
    expect(statusLine({ state: "draft", scheduledFor: null, endedAt: null, stopReason: null, stopArgs: null, counts })).toBe("Draft");
    expect(statusLine({ state: "scheduled", scheduledFor: new Date("2026-12-04T09:00:00Z"), endedAt: null, stopReason: null, stopArgs: null, counts })).toBe("Scheduled · 4 Dec 2026 09:00");
    expect(statusLine({ state: "sending", scheduledFor: null, endedAt: null, stopReason: null, stopArgs: null, counts: { sent: 100, failed: 10, done: 120, total: 214 } })).toBe("Sending · 120 of 214");
    expect(statusLine({ state: "sent", scheduledFor: null, endedAt: new Date("2026-12-03T15:00:00Z"), stopReason: null, stopArgs: null, counts: { sent: 212, failed: 2, done: 214, total: 214 } })).toBe("Sent · 3 Dec 2026 · 212 sent · 2 failed");
    expect(statusLine({ state: "stopped", scheduledFor: null, endedAt: null, stopReason: "gmail_reconnect", stopArgs: null, counts })).toBe("Stopped · Gmail needs reconnecting");
  });
});

describe("stopText", () => {
  it("every reason", () => {
    expect(stopText("gmail_reconnect", null)).toBe("Gmail needs reconnecting");
    expect(stopText("gmail_disconnected", null)).toBe("Gmail is disconnected");
    expect(stopText("daily_limit", { toSend: 150, left: 100 })).toBe("Daily limit: 150 to send, 100 left");
    expect(stopText("segment_deleted", null)).toBe("The segment was deleted.");
    expect(stopText("sender_deactivated", null)).toBe("The sender was deactivated.");
  });
});

describe("canResume (FR-015)", () => {
  it("only the sender, only a stop they can undo", () => {
    expect(canResume({ state: "stopped", senderId: 1, stopReason: "gmail_reconnect" }, 1)).toBe(true);
    expect(canResume({ state: "stopped", senderId: 1, stopReason: "daily_limit" }, 1)).toBe(true);
    expect(canResume({ state: "stopped", senderId: 1, stopReason: "gmail_reconnect" }, 2)).toBe(false);
    expect(canResume({ state: "stopped", senderId: 1, stopReason: "sender_deactivated" }, 1)).toBe(false);
    expect(canResume({ state: "stopped", senderId: 1, stopReason: "segment_deleted" }, 1)).toBe(false);
    expect(canResume({ state: "sent", senderId: 1, stopReason: null }, 1)).toBe(false);
  });
});

describe("classifyFailure (FR-010, edge cases)", () => {
  it("what each send error does to the recipient", () => {
    expect(classifyFailure(named("GmailUnavailable", { kind: "refused", seconds: 0 }))).toEqual({ kind: "failed", reason: "refused" });
    expect(classifyFailure(named("GmailUnavailable", { kind: "unknown", seconds: 0 }))).toEqual({ kind: "failed", reason: "unknown" });
    expect(classifyFailure(named("GmailUnavailable", { kind: "slow_down", seconds: 120 }))).toEqual({ kind: "retry", seconds: 120 });
    expect(classifyFailure(named("GmailUnavailable", { kind: "unreachable", seconds: 30 }))).toEqual({ kind: "retry", seconds: 30 });
    expect(classifyFailure(named("GmailNeedsReconnect"))).toEqual({ kind: "stop", reason: "gmail_reconnect" });
    expect(classifyFailure(named("GmailNotConnected"))).toEqual({ kind: "stop", reason: "gmail_disconnected" });
    expect(classifyFailure(named("BadHeader"))).toEqual({ kind: "failed", reason: "refused" });
    expect(classifyFailure(named("GmailTooLarge"))).toEqual({ kind: "failed", reason: "refused" });
    expect(classifyFailure(new Error("anything else"))).toEqual({ kind: "failed", reason: "unknown" });
  });
});

describe("campaignMessageId / testSubject", () => {
  it("the CRM's own Message-ID", () => {
    expect(campaignMessageId(12, 345, "a1b2")).toBe("<campaign-12-345-a1b2@crm.barnacle.ai>");
    expect(testSubject("What's new, Fake")).toBe("[TEST] What's new, Fake");
  });
});

describe("recipientLine (US4 scenarios 2, 3, 5)", () => {
  const row = { name: "Fake Person One", email: "one@fake.example", state: "sent" as const, reason: null, exists: true };
  it("name, address and result", () => {
    expect(recipientLine(row, true)).toEqual({ name: "Fake Person One", address: "one@fake.example", result: "Sent" });
    expect(recipientLine({ ...row, state: "failed", reason: "refused" }, true).result).toBe("Failed");
    expect(recipientLine({ ...row, state: "failed", reason: "unknown" }, true).result).toBe("Failed · Not known whether it was sent");
    expect(recipientLine({ ...row, state: "waiting" }, true).result).toBe("Waiting");
    expect(recipientLine({ ...row, state: "sending" }, true).result).toBe("Waiting");
    const left = { unsubscribed: "Unsubscribed", archived: "Archived", deleted: "Deleted", no_email: "No email address", hidden: "No longer visible to the sender" } as const;
    for (const [reason, text] of Object.entries(left)) {
      expect(recipientLine({ ...row, state: "left_out", reason: reason as keyof typeof left }, true).result).toBe(`Left out · ${text}`);
    }
  });
  it("a hidden person and a deleted one show no name or address", () => {
    expect(recipientLine(row, false)).toEqual({ name: "A private person", address: "", result: "Sent" });
    expect(recipientLine({ ...row, exists: false, name: null, email: "" }, false)).toEqual({ name: "A deleted person", address: "", result: "Sent" });
  });
});

// covers SF-157 T039: US3 scenario 8, edge case "Scheduled campaign not ready when it is due".
describe("not_ready: a scheduled campaign not ready when it is due", () => {
  const counts = { sent: 0, failed: 0, done: 0, total: 0 };
  it("three fixed texts, never resumable, shown in the Status", () => {
    expect(stopText("not_ready", { problem: "still_empty" })).toBe("Something was Still empty when it was due.");
    expect(stopText("not_ready", { problem: "unknown_tags" })).toBe("It had unknown merge tags when it was due.");
    expect(stopText("not_ready", { problem: "segment_broken" })).toBe("Its segment referred to something deleted when it was due.");
    expect(canResume({ state: "stopped", senderId: 1, stopReason: "not_ready" }, 1)).toBe(false);
    expect(statusLine({ state: "stopped", scheduledFor: null, endedAt: null, stopReason: "not_ready", stopArgs: { problem: "unknown_tags" }, counts }))
      .toBe("Stopped · It had unknown merge tags when it was due.");
  });
  it("notReadyProblem maps the refusal codes", () => {
    expect(notReadyProblem("send_still_empty")).toBe("still_empty");
    expect(notReadyProblem("send_unknown_tags")).toBe("unknown_tags");
    expect(notReadyProblem("send_segment_broken")).toBe("segment_broken");
    expect(notReadyProblem("send_pick_segment")).toBeNull();
  });
});
