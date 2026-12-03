"use client";
// The // SEND section at the top of a draft's left column (SF-157 design A, FR-019): the Segment choice, the count line
// and what is left of the 24 hours, [ SEND ME A TEST ] for the preview person, a UK date and time with [ SCHEDULE ], and
// the orange [ SEND NOW ]. Send now and Schedule first ask the server for the confirmation box (SendConfirm). Without a
// working Gmail only the way to Settings shows; with Gmail off, one line. Every rule is checked again on the server.
import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import type { SendPanel } from "@/server/campaigns/sending";
import { messages, templates } from "@/server/messages";
import {
  cancelScheduleAction, chooseSegmentAction, prepareSendAction, rescheduleAction, sendTestAction,
} from "./actions";
import { SendConfirm } from "./SendConfirm";

function Message({ state }: { state: { ok: boolean; text: string } | null }) {
  if (!state || state.text === "") return null;
  return state.ok ? (
    <p className="notice" role="status">
      {state.text}
    </p>
  ) : (
    <p className="ferr" role="alert">
      {state.text}
    </p>
  );
}

export function SendSection({
  campaignId, panel, person, dirty,
}: {
  campaignId: number;
  panel: SendPanel;
  person: { id: number; name: string } | null;
  dirty: boolean;
}) {
  const [chosen, choose] = useActionState(chooseSegmentAction, null);
  const [tested, test, testing] = useActionState(sendTestAction, null);
  const [confirm, prepare, preparing] = useActionState(prepareSendAction, null);
  const [moved, move] = useActionState(rescheduleAction, null);
  const [cancelled, cancel] = useActionState(cancelScheduleAction, null);
  const [open, setOpen] = useState(false);
  const segmentForm = useRef<HTMLFormElement>(null);
  const seen = useRef(0);
  useEffect(() => {
    if (confirm && confirm.seq !== seen.current) {
      seen.current = confirm.seq;
      setOpen(confirm.kind === "confirm");
    }
  }, [confirm]);

  const head = (
    <div className="label sect first">
      <span className="c">//</span> {messages.send_heading}
    </div>
  );
  if (panel.gmail === "off") {
    return (
      <section className="send-section" aria-label={messages.send_heading}>
        {head}
        <p className="em">{messages.send_off}</p>
      </section>
    );
  }
  if (panel.gmail !== "working") {
    return (
      <section className="send-section" aria-label={messages.send_heading}>
        {head}
        <Link className="btn" href="/settings">
          {panel.gmail === "needs_reconnect" ? messages.send_reconnect : messages.send_connect}
        </Link>
      </section>
    );
  }

  const s = panel.scheduled;
  return (
    <section className="send-section" aria-label={messages.send_heading}>
      {head}
      {s && <p className="scheduled-line">{templates.scheduled_by(s.by, s.when)}</p>}

      <form ref={segmentForm} action={choose} className="segment-pick">
        <input type="hidden" name="id" value={campaignId} />
        <label className="field">
          <span>{messages.send_segment}</span>
          <select
            className="input"
            name="segmentId"
            defaultValue={panel.segmentId ?? ""}
            key={panel.segmentId ?? "none"}
            onChange={() => segmentForm.current?.requestSubmit()}
          >
            <option value="">{messages.send_no_segment}</option>
            {panel.segments.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn link">
          {messages.send_use_segment}
        </button>
      </form>
      <Message state={chosen} />

      {panel.broken ? (
        <p className="ferr">{messages.send_segment_broken}</p>
      ) : (
        <p className="em">
          {panel.reach !== null && `${templates.send_reach(panel.reach)} `}
          {templates.send_left(panel.left)}
        </p>
      )}

      <form action={test} className="acts-row">
        <input type="hidden" name="id" value={campaignId} />
        <input type="hidden" name="personId" value={person?.id ?? ""} />
        <button type="submit" className="btn" disabled={testing}>
          {messages.send_test}
        </button>
        {person && panel.address && <span className="em">{templates.send_test_to(panel.address, person.name)}</span>}
      </form>
      <Message state={tested} />

      {s ? (
        s.isSender && (
          <>
            <form action={move} className="send-row">
              <input type="hidden" name="id" value={campaignId} />
              <label className="field">
                <span>{messages.send_date}</span>
                <input className="input" type="date" name="date" defaultValue={s.date} key={`d${s.date}`} required />
              </label>
              <label className="field">
                <span>{messages.send_time}</span>
                <input className="input" type="time" name="time" defaultValue={s.time} key={`t${s.time}`} required />
              </label>
              <button type="submit" className="btn">
                {messages.send_reschedule}
              </button>
            </form>
            <Message state={moved} />
            <form action={cancel}>
              <input type="hidden" name="id" value={campaignId} />
              <button type="submit" className="btn red">
                {messages.send_cancel_schedule}
              </button>
            </form>
            <Message state={cancelled} />
          </>
        )
      ) : (
        <form action={prepare} className="send-row">
          <input type="hidden" name="id" value={campaignId} />
          <label className="field">
            <span>{messages.send_date}</span>
            <input className="input" type="date" name="date" />
          </label>
          <label className="field">
            <span>{messages.send_time}</span>
            <input className="input" type="time" name="time" />
          </label>
          <button type="submit" name="mode" value="schedule" className="btn" disabled={preparing}>
            {messages.send_schedule}
          </button>
          <button type="submit" name="mode" value="now" className="btn primary" disabled={preparing}>
            {messages.send_now}
          </button>
        </form>
      )}
      {confirm?.kind === "error" && (
        <p className="ferr" role="alert">
          {confirm.text}
        </p>
      )}
      {dirty && <p className="em">{messages.send_saved_only}</p>}
      {open && confirm?.kind === "confirm" && <SendConfirm confirm={confirm} onCancel={() => setOpen(false)} />}
    </section>
  );
}
