"use client";
// SF-135: the shell of the docked email panel (EmailDock.tsx). It keeps the form's state while the page around it
// re-renders (notes, activities and so on only refresh the server parts), folds to a thin strip (kept per user), takes in
// a new `?email=` ask (an untouched form is replaced; one with something typed asks "Discard the email you are
// writing?"), guards leaving the page while something is typed, and after a send becomes a new empty email.
// Nothing from the address is shown: `ask` is only a key that tells a new ask from a re-render.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { EmailBox as Box, GmailState } from "@/server/emails/compose";
import { messages } from "@/server/messages";
import { setEmailPanelFoldedAction } from "./email-actions";
import { EmailForm } from "./EmailForm";

export function EmailPanel({ box, fresh, ask, gmail, folded: initiallyFolded, back }: {
  box: Box | null; fresh: Box | null; ask: string | null; gmail: GmailState; folded: boolean; back: string;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState<Box | null>(box);
  const [formKey, setFormKey] = useState(0);
  const [folded, setFolded] = useState(initiallyFolded);
  const [pending, setPending] = useState<{ next: Box | null } | null>(null);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  const handled = useRef<string | null>(null);
  const first = useRef(true);
  const freshRef = useRef(fresh);
  freshRef.current = fresh;

  const onDirty = useCallback((d: boolean) => {
    dirtyRef.current = d;
    setDirty(d);
  }, []);

  const fold = (value: boolean) => {
    setFolded(value);
    void setEmailPanelFoldedAction(value).catch(() => {});
  };

  const adopt = (next: Box | null) => {
    setCurrent(next);
    setFormKey((k) => k + 1);
    setPending(null);
    dirtyRef.current = false;
    setDirty(false);
  };

  // A new ask: unfold, take its box (or ask first), then drop `email=` from the address.
  useEffect(() => {
    if (!ask) {
      handled.current = null;
      first.current = false;
      return;
    }
    if (handled.current === ask) return;
    handled.current = ask;
    const initial = first.current;
    first.current = false;
    if (folded) fold(false);
    if (!initial) {
      if (dirtyRef.current) setPending({ next: box });
      else adopt(box);
    }
    router.replace(back, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);

  const discard = () => {
    if (dirtyRef.current) setPending({ next: freshRef.current });
    else adopt(freshRef.current);
  };

  const sent = () => {
    const next = freshRef.current ? { ...freshRef.current, sendKey: crypto.randomUUID() } : null;
    adopt(next);
    router.refresh();
  };

  // Leaving the page with something typed.
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || !a.href || e.defaultPrevented) return;
      let url: URL;
      try {
        url = new URL(a.href, location.href);
      } catch {
        return;
      }
      if (url.origin !== location.origin || url.pathname === location.pathname) return;
      if (!window.confirm(messages.compose_leave_confirm)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty]);

  // One tree whether folded or not (the body only hidden), so that what was typed survives folding.
  return (
    <aside className={folded ? "emailpanel folded" : "emailpanel"} aria-label="Email">
      {folded && (
        <button type="button" className="strip" aria-label={messages.panel_unfold} onClick={() => fold(false)}>
          <span>{messages.panel_heading}</span>
        </button>
      )}
      <div className="panelbody" hidden={folded}>
        <div className="paneltop">
          <button type="button" className="btn" aria-label={messages.panel_fold} title={messages.panel_fold} onClick={() => fold(true)}>
            ⇥
          </button>
        </div>
        {pending && (
          <div className="discardask" role="alertdialog" aria-label={messages.compose_discard_ask}>
            <p>{messages.compose_discard_ask}</p>
            <span className="acts">
              <button type="button" className="btn solid" onClick={() => adopt(pending.next)}>
                {messages.compose_discard}
              </button>
              <button type="button" className="btn" onClick={() => setPending(null)}>
                {messages.compose_keep_writing}
              </button>
            </span>
          </div>
        )}
        {current ? (
          <EmailForm key={formKey} box={current} onSent={sent} onDiscard={discard} onDirty={onDirty} />
        ) : gmail !== "ok" ? (
          <div className="panelmain">
            <div className="hd">{messages.panel_heading}</div>
            <p className="notice warn" role="alert">
              {gmail === "not_connected" ? messages.compose_connect_gmail : gmail === "needs_reconnect" ? messages.compose_reconnect_gmail : messages.compose_gmail_off}
            </p>
            {gmail !== "off" && (
              <Link className="btn solid" href="/settings">
                {messages.compose_go_to_settings}
              </Link>
            )}
          </div>
        ) : (
          <div className="panelmain">
            <div className="hd">{messages.panel_heading}</div>
            <p className="muted">{messages.panel_conversation_empty}</p>
          </div>
        )}
      </div>
    </aside>
  );
}
