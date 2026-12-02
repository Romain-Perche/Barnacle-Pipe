// SF-135 (pure and client-safe): when the email panel's form holds something worth keeping, and whether a page shows a panel.
export type PanelValues = {
  to: string[]; cc: string[]; bcc: string[]; subject: string; text: string; drafts: string[];
  fileIds: number[]; uploads: number[]; forwarded: number[];
};
export type PanelStart = { to: string[]; cc: string[]; subject: string; forwarded: number[] };

const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);

// True when anything differs from the form's own start (prefilled To / Cc / Subject / forwarded files are not "typed").
export function isDirty(v: PanelValues, start: PanelStart): boolean {
  return (
    v.text.trim() !== "" || v.subject !== start.subject || !same(v.to, start.to) || !same(v.cc, start.cc) || v.bcc.length > 0 ||
    v.drafts.some((d) => d.trim() !== "") || v.fileIds.length > 0 || v.uploads.length > 0 || !same(v.forwarded, start.forwarded)
  );
}

export type DockMode = "none" | "panel";

// Gmail off → no panel. A record page whose record is hidden or archived (no fresh box) → none. The conversation page
// (recordPage false) always has the panel.
export function dockMode(recordPage: boolean, fresh: unknown | null, gmail: "ok" | "off" | "not_connected" | "needs_reconnect"): DockMode {
  if (gmail === "off") return "none";
  if (recordPage && !fresh) return "none";
  return "panel";
}
