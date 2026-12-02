// // TIMELINE of a deal, person or organisation (SF-102 design B, contracts/routes.md § Pages): the entries newest first under one heading per UK day, each
// with a NOTE, DEAL or CHANGE tag and its time. A person's and an organisation's timeline also hold their deals'
// entries (DEAL: the deal's title links to it; read-only there). `?note=` / `?delete-note=` only pick which of the
// notes shown is in edit / confirm mode; nothing from the address is shown. SF-109: a done activity is an ACTIVITY
// entry (type, subject, note as text, "Done by <name>") with its box to untick it, except on archived records (its own or a linked one) and in the drawer.
// SF-116: FILE entries (a file added or deleted); the name of a file that still exists links to it.
// SF-127: EMAIL entries (EmailEntry.tsx); the note box moved out to TimelineNoteBox.tsx, first in the right column.
// SF-129: [ WRITE EMAIL ] in the heading, never on an archived record. SF-130: `emailBase` (the page's address ending
// with `email=`) gives `${emailBase}new` and each EMAIL entry's reply buttons (replyState read once per timeline).
import Link from "next/link";
import { formatTime } from "@/server/format";
import { messages, templates } from "@/server/messages";
import { parseId } from "@/server/records/list-query";
import { mentionCandidates, noteForEdit, type NoteTarget } from "@/server/records/notes";
import { parseShown } from "@/server/records/notes-rules";
import { readTimeline, type TimelineEntry } from "@/server/records/timeline";
import { entryTag, groupByDay } from "@/server/records/timeline-view";
import { editNote } from "./note-actions";
import { NoteBox } from "./NoteBox";
import { NoteDeleteConfirm } from "./NoteDeleteConfirm";
import { targetId as idOf, targetKind, targetPath } from "./note-target";
import { Line } from "./Timeline";
import { EmailEntry } from "./EmailEntry";
import { replyState } from "@/server/emails/reply";
import { TypeTag } from "../activities/ActivityBits";
import { DoneBox } from "../activities/DoneBox";

type Query = { timeline?: string; note?: string; deleteNote?: string };

type Props = {
  viewerId: number;
  target: NoteTarget;
  archived: boolean;
  // The deal drawer: the newest 50 entries, no note box, no [ EDIT ] / [ DELETE ]; more on the deal page.
  readOnly?: boolean;
  query?: Query;
  // SF-129 / SF-130: the page's address ending with `email=` ([ WRITE EMAIL ] and the reply buttons, the drawer too);
  // no button without it.
  emailBase?: string;
  // SF-135: the heading's [ WRITE EMAIL ] link, only for the board's drawer (the record pages have the docked panel).
  writeEmail?: boolean;
};

export function NoteText({ entry }: { entry: TimelineEntry }) {
  // Text nodes only (FR-016): no link, markup or formatting; mentions highlighted.
  return (
    <div className="notebody">
      {entry.note?.segments.map((s, i) => ("mention" in s ? <mark key={i} className="mention">@{s.mention}</mark> : s.text))}
    </div>
  );
}

export async function RecordTimeline({ viewerId, target, archived, readOnly = false, query = {}, emailBase, writeEmail = false }: Props) {
  const limit = readOnly ? 50 : parseShown(query.timeline);
  const canChange = !readOnly && !archived;
  const page = await readTimeline(viewerId, target, limit);
  const path = targetPath(target);
  const kind = targetKind(target);
  const id = idOf(target);
  const keep = limit > 50 ? `timeline=${limit}` : "";
  const ownNote = (e: TimelineEntry) => e.kind === "note" && e.deal === null;
  const pick = (value: string | undefined) => {
    const n = canChange ? parseId(value) : null;
    return n !== null && page.entries.some((e) => e.id === n && ownNote(e)) ? n : null;
  };
  const editId = pick(query.note);
  const deleteId = editId === null ? pick(query.deleteNote) : null;
  const editing = editId === null ? null : await noteForEdit(viewerId, target, editId);
  const candidates = editing ? await mentionCandidates(viewerId, target) : [];
  const back = (entryId: number) => `${path}${keep ? `?${keep}` : ""}#entry-${entryId}`;
  const withParam = (param: string, entryId: number) => `${path}?${param}=${entryId}${keep ? `&${keep}` : ""}#entry-${entryId}`;
  const onDealPage = kind === "deal";
  const last = page.entries[page.entries.length - 1];
  const reply = emailBase && !archived && page.entries.some((e) => e.email) ? { state: await replyState(viewerId), base: emailBase } : null;

  return (
    <section aria-label="Timeline" className="timeline">
      <div className="label sect sect-row">
        <span>
          <span className="c">//</span> TIMELINE
        </span>
        {emailBase && writeEmail && !archived && (
          <Link className="btn solid" href={`${emailBase}new`} scroll={false}>
            {messages.compose_write}
          </Link>
        )}
      </div>
      {groupByDay(page.entries, new Date()).map((group) => (
        <div key={group.key} className="daygroup">
          <div className="day">
            <span className="c">//</span> {group.heading}
          </div>
          <ul className="tl ents">
            {group.entries.map((e) => {
              const tag = entryTag(e);
              const author = e.actorName ? (e.authorActive ? e.actorName : `${e.actorName} (deactivated)`) : "";
              if (e.email) return <EmailEntry key={`email-${e.id}`} entry={e} from={`${kind}-${id}`} reply={reply} />;
              if (e.activity) {
                const a = e.activity;
                return (
                  <li key={`activity-${a.id}`} id={`activity-${a.id}`} className="ent">
                    <span className={`kd ${tag.toLowerCase()}`}>{tag}</span>
                    <div className="ent-body actentry">
                      <div className="acthead">
                        {canChange && !a.archived && <DoneBox id={a.id} done back={path} />}
                        <TypeTag type={a.type} />
                        <b className="subj">{a.subject}</b>
                      </div>
                      {a.note && <div className="actnote">{a.note}</div>}
                      <div className="edited">{templates.done_by(a.doneByActive ? a.doneByName : `${a.doneByName} (deactivated)`)}</div>
                    </div>
                    <span className="when">{formatTime(e.createdAt)}</span>
                  </li>
                );
              }
              return (
                <li key={e.id} id={`entry-${e.id}`} className="ent">
                  <span className={`kd ${tag.toLowerCase()}`}>{tag}</span>
                  <div className="ent-body">
                    {e.deal && (
                      <div className="on-deal">
                        <Link href={`/deals/${e.deal.id}`}>{e.deal.title}</Link>
                        {e.deal.archived && <span className="badge off tag">Archived</span>}
                      </div>
                    )}
                    {e.note ? (
                      <>
                        <b className="author">{author}</b>
                        {editing && editId === e.id ? (
                          <NoteBox
                            action={editNote}
                            target={kind}
                            targetId={id}
                            candidates={candidates}
                            edit={{ noteId: e.id, version: editing.version, text: editing.text, mentions: editing.mentions, cancelHref: back(e.id), timeline: limit }}
                          />
                        ) : (
                          <NoteText entry={e} />
                        )}
                        {e.note.editedByName && <div className="edited">{templates.edited_by(e.note.editedByName)}</div>}
                        {canChange && ownNote(e) && editId !== e.id && deleteId !== e.id && (
                          <div className="note-acts">
                            <Link className="btn link" href={withParam("note", e.id)} scroll={false} aria-label="Edit note">
                              [ EDIT ]
                            </Link>
                            <Link className="btn link red" href={withParam("delete-note", e.id)} scroll={false} aria-label="Delete note">
                              [ DELETE ]
                            </Link>
                          </div>
                        )}
                        {deleteId === e.id && <NoteDeleteConfirm target={kind} targetId={id} noteId={e.id} cancelHref={back(e.id)} timeline={limit} />}
                      </>
                    ) : (
                      <div>
                        <Line e={e} onDeal={onDealPage || e.deal !== null} filePage={e.deal ? `/deals/${e.deal.id}` : path} />
                      </div>
                    )}
                  </div>
                  <span className="when">{formatTime(e.createdAt)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      {page.more && last && (
        <div className="more">
          <Link className="btn" href={readOnly ? `${path}?timeline=100` : `${path}?timeline=${limit + 50}#${last.kind === "activity" ? "activity" : last.kind === "email" ? "email" : "entry"}-${last.id}`} scroll={false}>
            [ SHOW MORE ]
          </Link>
        </div>
      )}
    </section>
  );
}
