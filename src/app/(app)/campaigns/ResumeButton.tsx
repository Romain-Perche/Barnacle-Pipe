"use client";
// [ RESUME ] of a stopped campaign (SF-157 FR-010, FR-015): shown to its sender only; the server checks again and
// answers why when it can't (reconnect Gmail first, the daily limit).
import { useActionState } from "react";
import { messages } from "@/server/messages";
import { resumeCampaignAction } from "./actions";

export function ResumeButton({ id, name, small = false }: { id: number; name: string; small?: boolean }) {
  const [state, act, pending] = useActionState(resumeCampaignAction, null);
  return (
    <form action={act} className="resume-form">
      <input type="hidden" name="id" value={id} />
      <button type="submit" className={small ? "btn link" : "btn solid"} disabled={pending} aria-label={`Resume ${name}`}>
        {messages.campaign_resume}
      </button>
      {state && !state.ok && (
        <p className="ferr" role="alert">
          {state.text}
        </p>
      )}
    </form>
  );
}
