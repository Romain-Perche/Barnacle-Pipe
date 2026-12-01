// @vitest-environment happy-dom
// covers SF-135 FR-005, FR-006, FR-008, FR-009, US1 scenarios 3, 6, 7, US3 scenarios 2–4: the real EmailPanel (state kept across
// props changes, sent → new empty email, fold, a new ask, the discard question, the leave guard).
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailBox as Box } from "@/server/emails/compose";
import { messages } from "@/server/messages";

const nav = vi.hoisted(() => ({ refresh: vi.fn(), replace: vi.fn() }));
const acts = vi.hoisted(() => ({ fold: vi.fn(async () => {}), send: vi.fn(async () => ({ status: "sent", back: "/deals/1" })) }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("next/link", () => ({
  default: ({ href, children, scroll: _s, ...rest }: { href: string; children: React.ReactNode; scroll?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/app/(app)/records/email-actions", () => ({
  sendEmailFromRecord: acts.send,
  sendEmailReply: acts.send,
  startEmailUpload: vi.fn(),
  setEmailPanelFoldedAction: acts.fold,
}));
vi.mock("@/app/(app)/records/file-actions", () => ({ finishFileUpload: vi.fn(), startFileUpload: vi.fn() }));

const { EmailPanel } = await import("@/app/(app)/records/EmailPanel");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fresh: Box = {
  gmail: "ok", from: "ada@barnacle.ai", to: ["ana@example.test"], cc: [], names: {}, reply: null, files: [],
  sendKey: "11111111-1111-4111-8111-111111111111", record: { kind: "deal", id: 1, name: "Fake deal" },
};
const reply: Box = {
  ...fresh, sendKey: "22222222-2222-4222-8222-222222222222",
  reply: { mode: "reply", messageId: 5, heading: "// REPLY · Pricing", subject: "Re: Pricing", quote: "quoted", forwarded: [] },
};

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

type P = Partial<Parameters<typeof EmailPanel>[0]>;
const show = (p: P = {}) =>
  act(() => root.render(<EmailPanel box={fresh} fresh={fresh} ask={null} gmail="ok" folded={false} back="/deals/1" {...p} />));
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const text = () => host.querySelector<HTMLTextAreaElement>("#email-text")!;
const subject = () => host.querySelector<HTMLInputElement>("#email-subject")!;
const button = (t: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(t));

describe("the panel keeps its form", () => {
  it("subject and text survive new props after router.refresh() (a new sendKey with them)", () => {
    show();
    type(subject(), "Next steps");
    type(text(), "Hi Ana");
    show({ box: { ...fresh, sendKey: "33333333-3333-4333-8333-333333333333" }, fresh: { ...fresh, sendKey: "33333333-3333-4333-8333-333333333333" } });
    expect(subject().value).toBe("Next steps");
    expect(text().value).toBe("Hi Ana");
  });

  it("after a sent answer: a new empty email, To back to the first address, a new send key, the page refreshed", async () => {
    show();
    type(text(), "Hi Ana");
    type(subject(), "S");
    const chipX = host.querySelector<HTMLButtonElement>('button[aria-label="Remove ana@example.test"]')!;
    act(() => chipX.click());
    expect(host.querySelector(".chips .chip")).toBeNull();
    // To is empty now: put one back so the send is real, then send.
    const to = host.querySelector<HTMLInputElement>('input[aria-label="To addresses"]')!;
    type(to, "ben@example.test");
    await act(async () => {
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(acts.send).toHaveBeenCalledTimes(1);
    const firstKey = (acts.send.mock.calls[0] as unknown as [{ sendKey: string }])[0].sendKey;
    expect(firstKey).toBe(fresh.sendKey);
    expect(nav.refresh).toHaveBeenCalled();
    expect(text().value).toBe("");
    expect(subject().value).toBe("");
    expect(host.querySelector(".chips .chip")?.textContent).toContain("ana@example.test");
    expect(host.querySelector(".attachlist")).toBeNull();
    type(text(), "Again");
    await act(async () => {
      host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    const secondKey = (acts.send.mock.calls[1] as unknown as [{ sendKey: string }])[0].sendKey;
    expect(secondKey).not.toBe(firstKey);
  });
});

describe("folding", () => {
  it("⇥ folds to a strip showing // EMAIL, remembered; the strip unfolds with the text kept", () => {
    show();
    type(text(), "Keep me");
    act(() => button("⇥")!.click());
    expect(acts.fold).toHaveBeenLastCalledWith(true);
    const strip = host.querySelector(".emailpanel.folded")!;
    expect(strip.textContent).toContain(messages.panel_heading);
    act(() => host.querySelector<HTMLButtonElement>(`button[aria-label="${messages.panel_unfold}"]`)!.click());
    expect(acts.fold).toHaveBeenLastCalledWith(false);
    expect(host.querySelector(".emailpanel.folded")).toBeNull();
    expect(text().value).toBe("Keep me");
  });
  it("starts folded from its prop", () => {
    show({ folded: true });
    expect(host.querySelector(".emailpanel.folded")).not.toBeNull();
  });
});

describe("a new ask (?email=)", () => {
  it("on first render: drops email= from the address, nothing asked", () => {
    show({ box: reply, ask: "reply-5" });
    expect(nav.replace).toHaveBeenCalledWith("/deals/1", { scroll: false });
    expect(host.querySelector(".hd")?.textContent).toBe("// REPLY · Pricing");
  });
  it("an untouched form is replaced at once; a folded panel unfolds and stores open", () => {
    show({ folded: true });
    show({ box: reply, ask: "reply-5", folded: false });
    expect(host.querySelector(".emailpanel.folded")).toBeNull();
    expect(acts.fold).toHaveBeenCalledWith(false);
    expect(host.querySelector(".hd")?.textContent).toBe("// REPLY · Pricing");
    expect(nav.replace).toHaveBeenCalledWith("/deals/1", { scroll: false });
  });
  it("with text typed: asks first; [ KEEP WRITING ] leaves the form, [ DISCARD ] fills the reply", () => {
    show();
    type(text(), "Draft");
    show({ box: reply, ask: "reply-5" });
    expect(host.textContent).toContain(messages.compose_discard_ask);
    act(() => button(messages.compose_keep_writing)!.click());
    expect(host.textContent).not.toContain(messages.compose_discard_ask);
    expect(text().value).toBe("Draft");
    // the same link again (ask went away, then came back) asks again
    show({ ask: null });
    show({ box: reply, ask: "reply-5" });
    const confirm = host.querySelector('[role="alertdialog"]')!;
    act(() => [...confirm.querySelectorAll("button")].find((b) => b.textContent === messages.compose_discard)!.click());
    expect(host.querySelector(".hd")?.textContent).toBe("// REPLY · Pricing");
    expect(text().value).toBe("");
  });
  it("the form's [ DISCARD ]: untouched goes back to the new email; with text it asks; the conversation page goes to the line", () => {
    show({ box: reply, fresh });
    act(() => button(messages.compose_discard)!.click());
    expect(host.querySelector(".hd")?.textContent).toBe(messages.compose_heading);
    show({ box: reply, fresh: null, ask: null });
    act(() => root.unmount());
    root = createRoot(host);
    show({ box: reply, fresh: null });
    type(text(), "x");
    act(() => button(messages.compose_discard)!.click());
    expect(host.textContent).toContain(messages.compose_discard_ask);
    act(() => [...host.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent === messages.compose_discard)!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(host.textContent).toContain(messages.panel_conversation_empty);
  });
});

describe("the Gmail state without a box (conversation page)", () => {
  it("the message and [ GO TO SETTINGS ]", () => {
    show({ box: null, fresh: null, gmail: "not_connected" });
    expect(host.textContent).toContain(messages.compose_connect_gmail);
    expect(host.querySelector('a[href="/settings"]')).not.toBeNull();
  });
});

describe("the leave guard", () => {
  const link = (href: string) => {
    const a = document.createElement("a");
    a.href = href;
    document.body.appendChild(a);
    const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => void a.dispatchEvent(ev));
    a.remove();
    return ev;
  };
  it("with text typed: beforeunload is prevented; a click to another path asks and is cancelled when refused", () => {
    const confirm = vi.fn(() => false);
    window.confirm = confirm;
    show();
    type(text(), "Draft");
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
    expect(link("/people/3").defaultPrevented).toBe(true);
    expect(confirm).toHaveBeenCalledWith(messages.compose_leave_confirm);
    confirm.mockImplementation(() => true);
    expect(link("/people/3").defaultPrevented).toBe(false);
    confirm.mockClear();
    expect(link(`${location.pathname}?x=1`).defaultPrevented).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    delete (window as { confirm?: unknown }).confirm;
  });
  it("nothing when the form is empty", () => {
    const confirm = vi.fn(() => false);
    window.confirm = confirm;
    show();
    const unload = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(false);
    expect(link("/people/3").defaultPrevented).toBe(false);
    expect(confirm).not.toHaveBeenCalled();
    delete (window as { confirm?: unknown }).confirm;
  });
});
