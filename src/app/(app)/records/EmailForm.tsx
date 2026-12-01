"use client";
// SF-135: the form of the docked email panel (EmailPanel.tsx), laid out as a mail program: one line per field (From; To with
// Cc / Bcc links; bare Subject), the text filling the free height, the quote, the attachment chips, and a bottom bar
// ([ SEND ], the paperclip menu, the size, [ DISCARD ]). No box, no dimmed page: what follows describes the behaviour
// from SF-129 / SF-130, which is unchanged: sending goes to `onSent`, discarding to `onDiscard`, `onDirty` tells the panel
// whether anything was typed.
// The email box (SF-129 contracts/routes.md § The panel): a tall panel on the right.
// From (the user's Gmail), To / Cc / Bcc as chips (Enter, comma, semicolon, space or paste adds; × removes), Subject,
// the plain Text, the attachments (the record's own files, files from the computer sent straight to Storage with their
// progress, 25 MB in total), then [ CANCEL ] / [ SEND ]. A refusal keeps everything typed; after sending the page
// goes back (the flash says "Email sent to …"). Opened without a working Gmail: the message and [ GO TO SETTINGS ] only;
// Gmail refusing at send time keeps the form and everything in it, with the message above and no [ SEND ] (panelView).
// The size message shows for as long as the attachments are over 25 MB in total; only a single computer file over
// 25 MB is refused when picked.
// Everything typed or read from the database is rendered as text nodes.
// SF-130: the same box for a reply, reply all or forward (box.reply): its heading, To / Cc / Subject prefilled (chips
// show the CRM name of an address, the address in `title`), the quote read-only under the text (never sent back: the
// server rebuilds it), the forwarded attachments as removable chips counted in the 25 MB, the record files only when a
// record is set, its footer, [ SEND ] through sendEmailReply. `missing`: email_not_found and [ CLOSE ] only.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import type { EmailBox as Box, GmailState, Refusal } from "@/server/emails/compose";
import { isDirty } from "@/server/emails/panel-rules";
import { overAttachmentLimit, panelView, refusedOnPick, splitAddresses, totalBytes } from "@/server/emails/compose-rules";
import { validateFile } from "@/server/files/rules";
import { formatFileSize } from "@/server/format";
import { messages, templates } from "@/server/messages";
import { put } from "./AddFiles";
import { sendEmailFromRecord, sendEmailReply, startEmailUpload } from "./email-actions";

type Field = "to" | "cc" | "bcc";
type Upload = { id: number; name: string; size: number };

const GMAIL_TEXT: Record<Exclude<GmailState, "ok">, string> = {
  not_connected: messages.compose_connect_gmail,
  needs_reconnect: messages.compose_reconnect_gmail,
  off: messages.compose_gmail_off,
};

function refusalText(r: Refusal): string {
  return r.code === "compose_address_invalid" ? templates.compose_address_invalid(r.address ?? "") : messages[r.code];
}

function Addresses({ label, list, names, draft, onDraft, onAdd, onRemove, focus = false, extra }: {
  label: string; list: string[]; names: Record<string, string>; draft: string; onDraft: (v: string) => void; onAdd: (text: string) => void; onRemove: (i: number) => void;
  focus?: boolean; extra?: React.ReactNode;
}) {
  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (["Enter", ",", ";", " "].includes(e.key)) {
      e.preventDefault();
      onAdd(draft);
    } else if (e.key === "Backspace" && draft === "" && list.length > 0) onRemove(list.length - 1);
  };
  const paste = (e: ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    onAdd(draft + e.clipboardData.getData("text"));
  };
  return (
    <div className="erow">
      <span className="k">{label}</span>
      <div className="chips">
        {list.map((a, i) => (
          <span key={`${a}-${i}`} className="chip" title={names[a.toLowerCase()] ? a : undefined}>
            {names[a.toLowerCase()] ?? a}
            <button type="button" className="chip-x" aria-label={`Remove ${a}`} onClick={() => onRemove(i)}>
              ×
            </button>
          </span>
        ))}
        <input
          aria-label={`${label} addresses`}
          placeholder={messages.compose_add_address}
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={keyDown}
          onPaste={paste}
          onBlur={() => draft.trim() && onAdd(draft)}
          autoFocus={focus}
        />
      </div>
      {extra && <span className="erow-extra">{extra}</span>}
    </div>
  );
}

export function EmailForm({ box, onSent, onDiscard, onDirty }: { box: Box; onSent: () => void; onDiscard: () => void; onDirty: (dirty: boolean) => void }) {
  const router = useRouter();
  // The Gmail state the box opened with: router.refresh() after a refusal re-renders with the connection now marked,
  // and that must not take the form (and what was typed) away. Only a send answer changes the view.
  const [opened] = useState(box.gmail);
  const input = useRef<HTMLInputElement>(null);
  const [refusedBy, setRefusedBy] = useState<Exclude<GmailState, "ok"> | null>(null);
  const [fields, setFields] = useState<Record<Field, string[]>>({ to: box.to, cc: box.cc, bcc: [] });
  const [drafts, setDrafts] = useState<Record<Field, string>>({ to: "", cc: "", bcc: "" });
  const [subject, setSubject] = useState(box.reply?.subject ?? "");
  const [forwarded, setForwarded] = useState(box.reply?.forwarded ?? []);
  const [text, setText] = useState("");
  const [fileIds, setFileIds] = useState<number[]>([]);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [progress, setProgress] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [shown, setShown] = useState<Record<"cc" | "bcc", boolean>>({ cc: box.cc.length > 0, bcc: false });
  const [pressed, setPressed] = useState<"cc" | "bcc" | null>(null);
  const start = useRef({ to: box.to, cc: box.cc, subject: box.reply?.subject ?? "", forwarded: (box.reply?.forwarded ?? []).map((f) => f.id) });
  const dirty = isDirty(
    { to: fields.to, cc: fields.cc, bcc: fields.bcc, subject, text, drafts: [drafts.to, drafts.cc, drafts.bcc], fileIds, uploads: uploads.map((u) => u.id), forwarded: forwarded.map((f) => f.id) },
    start.current,
  );
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
  useEffect(() => () => onDirty(false), [onDirty]);

  const files = fileIds.map((id) => box.files.find((f) => f.id === id)!).filter(Boolean);
  const used = totalBytes([...forwarded.map((f) => f.size), ...files.map((f) => f.size), ...uploads.map((u) => u.size)]);
  const offered = box.files.filter((f) => !fileIds.includes(f.id));
  const over = overAttachmentLimit(used);
  const view = panelView(opened, refusedBy);
  const gmail = refusedBy ?? opened;

  const add = (field: Field, raw: string) => {
    const more = splitAddresses(raw);
    setDrafts((d) => ({ ...d, [field]: "" }));
    if (more.length) setFields((f) => ({ ...f, [field]: [...f[field], ...more] }));
  };
  const remove = (field: Field, i: number) => setFields((f) => ({ ...f, [field]: f[field].filter((_, j) => j !== i) }));

  async function attachFromComputer(list: File[]) {
    const refused: string[] = [];
    for (const file of list) {
      if (refusedOnPick(file.size)) {
        refused.push(messages.compose_attachments_too_large);
        continue;
      }
      const valid = validateFile({ name: file.name, size: file.size });
      if (!valid.ok) {
        refused.push(valid.code === "file_too_large" ? messages.compose_attachments_too_large : templates[valid.code](file.name));
        continue;
      }
      setProgress(templates.file_uploading(file.name, 0));
      const start = await startEmailUpload({ name: file.name, size: file.size, type: file.type }).catch(() => null);
      if (!start || start.status !== "ok") {
        refused.push(start?.status === "compose_attachments_too_large" ? messages.compose_attachments_too_large : start?.status === "files_unreachable" ? messages.files_unreachable : templates.file_upload_failed(file.name));
        continue;
      }
      const stored = await put(start.url, start.contentType, file, (n) => setProgress(templates.file_uploading(file.name, n)));
      if (!stored) {
        refused.push(templates.file_upload_failed(file.name));
        continue;
      }
      setUploads((u) => [...u, { id: start.id, name: file.name, size: file.size }]);
    }
    setProgress(null);
    setErrors(refused);
    if (input.current) input.current.value = "";
  }

  async function send() {
    // An address still in an input counts, as if added.
    const all = { ...fields };
    for (const f of ["to", "cc", "bcc"] as Field[]) all[f] = [...all[f], ...splitAddresses(drafts[f])];
    setFields(all);
    setDrafts({ to: "", cc: "", bcc: "" });
    setErrors([]);
    // Over 25 MB: the size message is already shown; nothing is sent (the server checks again).
    if (over) return;
    setPending(true);
    const common = { sendKey: box.sendKey, ...all, subject, text, fileIds, uploadIds: uploads.map((u) => u.id), back: location.pathname + location.search };
    const answer = await (box.reply
      ? sendEmailReply({
          mode: box.reply.mode, messageId: box.reply.messageId, record: box.record ? { target: box.record.kind, id: box.record.id } : null,
          forwardIds: forwarded.map((f) => f.id), ...common,
        })
      : box.record
        ? sendEmailFromRecord({ target: box.record.kind, id: box.record.id, ...common })
        : Promise.reject(new Error("no record"))
    ).catch(() => null);
    setPending(false);
    if (!answer) return setErrors([messages.compose_send_failed]);
    if (answer.status === "sent") {
      onSent();
      return;
    }
    if (answer.status === "gmail") {
      setRefusedBy(answer.state);
      router.refresh();
      return;
    }
    setErrors([...new Set(answer.errors.map(refusalText))].filter((t) => t !== messages.compose_attachments_too_large || !over));
  }

  const heading = <div className="hd">{box.reply ? box.reply.heading : messages.compose_heading}</div>;
  const shownLines = (["cc", "bcc"] as const).filter((f) => shown[f]);
  const show = (f: "cc" | "bcc") => {
    setShown((s) => ({ ...s, [f]: true }));
    setPressed(f);
  };
  const linkButtons = (["cc", "bcc"] as const)
    .filter((f) => !shown[f])
    .map((f) => (
      <button key={f} type="button" className="btn link" onClick={() => show(f)}>
        {f === "cc" ? messages.compose_cc : messages.compose_bcc}
      </button>
    ));
  const line = (f: Field, extra?: React.ReactNode) => (
    <Addresses
      key={f}
      label={f === "to" ? "To" : f === "cc" ? messages.compose_cc : messages.compose_bcc}
      list={fields[f]}
      names={box.names}
      draft={drafts[f]}
      onDraft={(v) => setDrafts((d) => ({ ...d, [f]: v }))}
      onAdd={(raw) => add(f, raw)}
      onRemove={(i) => remove(f, i)}
      focus={pressed === f}
      extra={extra}
    />
  );

  return (
    <div className="emailbody" aria-label={box.reply ? "Reply" : "New email"}>
      {heading}
      {box.missing && (
        <>
          <p className="notice warn" role="alert">
            {messages.email_not_found}
          </p>
          <button type="button" className="btn" onClick={onDiscard}>
            {messages.compose_discard}
          </button>
        </>
      )}
      {!box.missing && gmail !== "ok" && (
        <>
          <p className="notice warn" role="alert">
            {GMAIL_TEXT[gmail]}
          </p>
          {gmail !== "off" && (
            <Link className="btn solid" href="/settings">
              {messages.compose_go_to_settings}
            </Link>
          )}
        </>
      )}
      {!box.missing && view !== "message" && (
        <form
          className="emailform"
          onSubmit={(e) => {
            e.preventDefault();
            if (view === "form" && !pending && !progress) void send();
          }}
        >
          <div className="erow">
            <span className="k">From</span>
            <span className="muted">{box.from}</span>
          </div>
          {line("to", linkButtons)}
          {shownLines.map((f) => line(f))}
          <div className="erow">
            <label className="k" htmlFor="email-subject">
              Subject
            </label>
            <input id="email-subject" className="bare" value={subject} onChange={(e) => setSubject(e.target.value.replace(/[\r\n]/g, " "))} />
          </div>
          <textarea id="email-text" className="bigtext" aria-label="Text" placeholder={messages.compose_write_hint} value={text} onChange={(e) => setText(e.target.value)} />
          {box.reply && (
            <pre className="quote" aria-label={messages.reply_quote_label}>
              {box.reply.quote}
            </pre>
          )}
          {(forwarded.length > 0 || files.length > 0 || uploads.length > 0) && (
            <ul className="attachlist">
              {forwarded.map((f) => (
                <li key={`w-${f.id}`} className="chip">
                  <span className="muted">{messages.reply_forwarded_label}</span> {f.name} · {formatFileSize(f.size)}
                  <button type="button" className="chip-x" aria-label={`Remove ${f.name}`} onClick={() => setForwarded((list) => list.filter((x) => x.id !== f.id))}>
                    ×
                  </button>
                </li>
              ))}
              {files.map((f) => (
                <li key={`f-${f.id}`} className="chip">
                  {f.name} · {formatFileSize(f.size)}
                  <button type="button" className="chip-x" aria-label={`Remove ${f.name}`} onClick={() => setFileIds((ids) => ids.filter((x) => x !== f.id))}>
                    ×
                  </button>
                </li>
              ))}
              {uploads.map((u) => (
                <li key={`u-${u.id}`} className="chip">
                  {u.name} · {formatFileSize(u.size)}
                  <button type="button" className="chip-x" aria-label={`Remove ${u.name}`} onClick={() => setUploads((list) => list.filter((x) => x.id !== u.id))}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          {progress && (
            <p className="uploading" role="status">
              {progress}
            </p>
          )}
          {(over || errors.length > 0) && (
            <div role="alert">
              {over && <p className="err">{messages.compose_attachments_too_large}</p>}
              {errors.filter((t) => !over || t !== messages.compose_attachments_too_large).map((t) => (
                <p key={t} className="err">
                  {t}
                </p>
              ))}
            </div>
          )}
          <div className="bar">
            {view === "form" && (
              <button className="btn solid" type="submit" disabled={pending || progress !== null}>
                {pending ? messages.compose_sending : messages.compose_send}
              </button>
            )}
            <details className="attachpick">
              <summary className="btn" aria-label={messages.compose_attach_menu} title={messages.compose_attach_menu}>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8" />
                </svg>
              </summary>
              <ul>
                <li>
                  <button type="button" className="btn link" disabled={pending || progress !== null} onClick={() => input.current?.click()}>
                    {messages.compose_attach_computer_item}
                  </button>
                </li>
                {box.record && offered.length > 0 && (
                  <li className="k">{templates.compose_attach_from(box.record.kind)}</li>
                )}
                {box.record &&
                  offered.map((f) => (
                    <li key={f.id}>
                      <button type="button" className="btn link" onClick={() => setFileIds((ids) => [...ids, f.id])}>
                        {f.name} · {formatFileSize(f.size)}
                      </button>
                    </li>
                  ))}
              </ul>
            </details>
            <input
              ref={input}
              type="file"
              multiple
              hidden
              aria-label="Files to attach"
              onChange={(e) => {
                const list = Array.from(e.currentTarget.files ?? []);
                if (list.length > 0) void attachFromComputer(list);
              }}
            />
            <span className="tot">{templates.compose_room(used === 0 ? "0" : formatFileSize(used))}</span>
            <button type="button" className="btn discard" onClick={onDiscard}>
              {messages.compose_discard}
            </button>
          </div>
          <p className="muted foot">{box.reply ? messages.reply_footer : messages.compose_footer}</p>
        </form>
      )}
    </div>
  );
}
