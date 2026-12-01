// @vitest-environment happy-dom
// covers SF-135 FR-003, FR-004, US2 scenarios 1–5: the real EmailForm laid out as a mail program.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailBox as Box } from "@/server/emails/compose";
import { messages } from "@/server/messages";

const up = vi.hoisted(() => ({ start: vi.fn(), put: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, replace: () => {} }) }));
vi.mock("next/link", () => ({
  default: ({ href, children, scroll: _s, ...rest }: { href: string; children: React.ReactNode; scroll?: boolean }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/app/(app)/records/email-actions", () => ({ sendEmailFromRecord: vi.fn(), sendEmailReply: vi.fn(), startEmailUpload: up.start }));
vi.mock("@/app/(app)/records/AddFiles", () => ({ put: up.put }));

const { EmailForm } = await import("@/app/(app)/records/EmailForm");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const MB = 1024 * 1024;
const box: Box = {
  gmail: "ok", from: "ada@barnacle.ai", to: ["ana@example.test"], cc: [], names: { "ana@example.test": "Ana Fake" }, reply: null,
  files: [{ id: 7, name: "proposal.pdf", size: 1000 }], sendKey: "11111111-1111-4111-8111-111111111111", record: { kind: "deal", id: 1, name: "Fake deal" },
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
const show = (b: Box = box) => act(() => root.render(<EmailForm box={b} onSent={() => {}} onDiscard={() => {}} onDirty={() => {}} />));
const button = (t: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === t);
function type(el: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const key = (el: HTMLElement, k: string) => act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
const chips = () => [...host.querySelectorAll(".chips .chip")].map((c) => c.firstChild?.textContent);

describe("the mail-program layout", () => {
  it("heading alone, From, To with Cc and Bcc buttons, bare Subject, the hint, the bottom bar with [ SEND ] first, no formatting buttons", () => {
    show();
    expect(host.querySelector(".hd")?.textContent).toBe("// NEW EMAIL");
    expect(host.textContent).toContain("ada@barnacle.ai");
    expect(button("Cc")).toBeDefined();
    expect(button("Bcc")).toBeDefined();
    expect(host.querySelector('input[aria-label="Cc addresses"]')).toBeNull();
    expect(host.querySelector("#email-subject")).not.toBeNull();
    expect(host.querySelector("textarea")!.placeholder).toBe(messages.compose_write_hint);
    const bar = host.querySelector(".bar")!;
    expect(bar.firstElementChild?.textContent).toBe(messages.compose_send);
    expect(bar.querySelector("details.attachpick summary")?.getAttribute("aria-label")).toBe(messages.compose_attach_menu);
    expect(bar.textContent).toContain("0 of 25 MB");
    for (const t of ["B", "I", "Bold", "Italic", "List", "Link"]) expect(button(t)).toBeUndefined();
  });
  it("pressing Cc shows the Cc line (focused) and removes the Cc button; Bcc likewise; a reply with Cc shows it at once", () => {
    show();
    act(() => button("Cc")!.click());
    expect(host.querySelector('input[aria-label="Cc addresses"]')).not.toBeNull();
    expect(button("Cc")).toBeUndefined();
    expect(button("Bcc")).toBeDefined();
    act(() => button("Bcc")!.click());
    expect(host.querySelector('input[aria-label="Bcc addresses"]')).not.toBeNull();
    expect(button("Bcc")).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(host);
    show({ ...box, cc: ["ben@example.test"] });
    expect(host.querySelector('input[aria-label="Cc addresses"]')).not.toBeNull();
    expect(button("Cc")).toBeUndefined();
  });
});

describe("addresses and attachments", () => {
  it("chips on Enter, comma, semicolon, space and paste; the CRM name on a chip", () => {
    show();
    expect(chips()).toEqual(["Ana Fake"]);
    const to = host.querySelector<HTMLInputElement>('input[aria-label="To addresses"]')!;
    for (const [k, a] of [["Enter", "a@x.test"], [",", "b@x.test"], [";", "c@x.test"], [" ", "d@x.test"]]) {
      type(to, a);
      key(to, k);
    }
    const paste = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    paste.clipboardData = { getData: () => "e@x.test f@x.test" };
    act(() => void to.dispatchEvent(paste));
    expect(chips()).toEqual(["Ana Fake", "a@x.test", "b@x.test", "c@x.test", "d@x.test", "e@x.test", "f@x.test"]);
  });
  it("the paperclip menu: From your computer, From this deal with the record's files; a chosen file becomes a chip with its size", () => {
    show();
    const menu = host.querySelector(".attachpick")!;
    expect(menu.textContent).toContain(messages.compose_attach_computer_item);
    expect(menu.textContent).toContain("From this deal");
    act(() => [...menu.querySelectorAll("button")].find((b) => b.textContent?.includes("proposal.pdf"))!.click());
    expect(host.querySelector(".attachlist")?.textContent).toContain("proposal.pdf · 1000 B");
    expect(menu.textContent).not.toContain("From this deal");
    act(() => root.unmount());
    root = createRoot(host);
    show({ ...box, files: [] });
    expect(host.querySelector(".attachpick")!.textContent).not.toContain("From this");
  });
  it("a computer file: progress, then a chip; over 25 MB is refused with the message", async () => {
    up.start.mockResolvedValue({ status: "ok", id: 9, url: "u", contentType: "text/plain" });
    up.put.mockImplementation(async (_u: string, _t: string, _f: File, progress: (n: number) => void) => {
      progress(50);
      return true;
    });
    show();
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    const pick = async (f: File) => {
      Object.defineProperty(input, "files", { value: [f], configurable: true });
      await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
    };
    await pick(new File(["hello"], "notes.txt", { type: "text/plain" }));
    expect(up.start).toHaveBeenCalledWith({ name: "notes.txt", size: 5, type: "text/plain" });
    expect(host.querySelector(".attachlist")?.textContent).toContain("notes.txt");
    const big = new File(["x"], "big.bin");
    Object.defineProperty(big, "size", { value: 26 * MB });
    await pick(big);
    expect(host.textContent).toContain(messages.compose_attachments_too_large);
    expect(up.start).toHaveBeenCalledTimes(1);
  });
});
