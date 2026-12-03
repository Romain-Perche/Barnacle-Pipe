"use client";
// The confirmation box over the page (SF-157 design A, FR-003): // SEND NOW or // SCHEDULE, the count at that moment,
// the segment, the From line and what will be left of the 24 hours. Its form posts the version and segment it showed,
// so a draft changed since is refused (edge case "Draft changed while confirming"). A refusal shows in the box.
import { useActionState } from "react";
import { messages, templates } from "@/server/messages";
import { scheduleAction, sendNowAction, type ConfirmState } from "./actions";

export function SendConfirm({ confirm, onCancel }: { confirm: Extract<ConfirmState, { kind: "confirm" }>; onCancel: () => void }) {
  const [state, act, pending] = useActionState(confirm.mode === "now" ? sendNowAction : scheduleAction, null);
  const title =
    confirm.mode === "now" ? templates.send_confirm_now_title(confirm.name, confirm.reach) : templates.send_confirm_schedule_title(confirm.name, confirm.when);
  return (
    <div className="overlay">
      <div className="lostbox confirmbox send-confirm" role="alertdialog" aria-modal="true" aria-label={title}>
        <div className="label">
          <span className="c">//</span> {confirm.mode === "now" ? messages.send_now_heading : messages.send_schedule_heading}
        </div>
        <h2>{title}</h2>
        <p className="em">{templates.send_confirm_text(confirm.segmentName, confirm.from, confirm.left)}</p>
        {state && !state.ok && (
          <p className="ferr" role="alert">
            {state.text}
          </p>
        )}
        <form action={act}>
          <input type="hidden" name="id" value={confirm.id} />
          <input type="hidden" name="version" value={confirm.version} />
          <input type="hidden" name="segmentId" value={confirm.segmentId} />
          {confirm.mode === "schedule" && (
            <>
              <input type="hidden" name="date" value={confirm.date} />
              <input type="hidden" name="time" value={confirm.time} />
            </>
          )}
          <div className="form-acts">
            <button type="submit" className={confirm.mode === "now" ? "btn primary" : "btn solid"} disabled={pending} autoFocus>
              {confirm.mode === "now" ? templates.send_confirm_button(confirm.reach) : messages.send_confirm_schedule}
            </button>
            <button type="button" className="btn" onClick={onCancel}>
              {messages.send_cancel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
