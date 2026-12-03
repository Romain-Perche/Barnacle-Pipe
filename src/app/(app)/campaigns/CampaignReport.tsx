// A started campaign's page (SF-157 design A, FR-012, FR-014, US4): read-only. // CAMPAIGN · <state>, the name,
// [ DUPLICATE ] and, for its sender after a stop they can undo, [ RESUME ]; the summary strip; // SEGMENT AS SENT (the
// segment's lines as they were when sending started); // RECIPIENTS with each person's result. The email itself is
// never shown here. While sending, its sender's open page moves it on (CampaignSendRunner); others refresh every 5 s.
import type { CampaignReport as Report } from "@/server/campaigns/report";
import { messages, templates } from "@/server/messages";
import { CampaignSendRunner } from "./CampaignSendRunner";
import { RefreshEvery } from "./RefreshEvery";
import { ResumeButton } from "./ResumeButton";
import { duplicateCampaignAction } from "./actions";

const STATE_WORD = {
  draft: messages.campaign_status_draft,
  scheduled: messages.campaign_status_scheduled,
  sending: messages.campaign_status_sending,
  sent: messages.campaign_status_sent,
  stopped: messages.campaign_status_stopped,
} as const;

export function CampaignReport({ report, notice }: { report: Report; notice?: string }) {
  const { view, counts } = report;
  const n = (x: number) => x.toLocaleString("en-GB");
  return (
    <div className="campaign-report">
      <div className="label">
        <span className="c">//</span> {messages.campaign_kind} · <span className="status">{STATE_WORD[view.state]}</span>
      </div>
      <div className="page-head">
        <div>
          <h1>{view.name}</h1>
          <div className="sub">{report.status}</div>
        </div>
        <div className="head-acts">
          {report.canResume && <ResumeButton id={view.id} name={view.name} />}
          <form action={duplicateCampaignAction}>
            <input type="hidden" name="id" value={view.id} />
            <button type="submit" className="btn">
              {messages.campaign_duplicate}
            </button>
          </form>
        </div>
      </div>

      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {report.stopLine && (
        <p className="err" role="status">
          {messages.campaign_status_stopped} · {report.stopLine}
        </p>
      )}

      <dl className="strip report-strip" aria-label="Summary">
        <div>
          <dt>{messages.report_sender}</dt>
          <dd>{view.sender ? templates.report_sent_by(view.sender.name) : "—"}</dd>
        </div>
        <div>
          <dt>{messages.report_started}</dt>
          <dd>{report.started ?? "—"}</dd>
        </div>
        <div>
          <dt>{messages.report_ended}</dt>
          <dd>{report.ended ?? "—"}</dd>
        </div>
        {view.state === "sending" ? (
          <div>
            <dt>{messages.campaign_status_sending}</dt>
            <dd>{templates.report_progress(counts.done, counts.total)}</dd>
          </div>
        ) : null}
        <div>
          <dt>{messages.report_sent}</dt>
          <dd>{n(counts.sent)}</dd>
        </div>
        <div>
          <dt>{messages.report_failed}</dt>
          <dd>{n(counts.failed)}</dd>
        </div>
        <div>
          <dt>{messages.report_left_out}</dt>
          <dd>{n(counts.leftOut)}</dd>
        </div>
        {counts.waiting > 0 && (
          <div>
            <dt>{messages.report_waiting}</dt>
            <dd>{n(counts.waiting)}</dd>
          </div>
        )}
      </dl>

      {view.snapshot && (
        <section aria-label={messages.report_segment_heading}>
          <div className="label sect">
            <span className="c">//</span> {messages.report_segment_heading}
          </div>
          <p className="report-segment">
            <b>{view.snapshot.name}</b> · {view.snapshot.summary}
          </p>
          <div className="label sect">
            <span className="c">//</span> WHO
          </div>
          <dl className="details">
            {view.snapshot.who.map((l) => (
              <div key={l.label}>
                <dt>{l.label}</dt>
                <dd>{l.value}</dd>
              </div>
            ))}
          </dl>
          <div className="label sect">
            <span className="c">//</span> CONDITIONS
          </div>
          {view.snapshot.conditions.length === 0 ? (
            <p className="hint">{messages.segment_no_conditions}</p>
          ) : (
            <dl className="details">
              {view.snapshot.conditions.map((l, i) => (
                <div key={i}>
                  <dt>{l.label}</dt>
                  <dd>{l.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )}

      <div className="label sect">
        <span className="c">//</span> {messages.report_recipients_heading}
      </div>
      {report.recipients.length === 0 ? (
        <p className="hint">{messages.report_no_recipients}</p>
      ) : (
        <table className="users list recipients">
          <thead>
            <tr>
              <th>{messages.report_col_person}</th>
              <th>{messages.report_col_address}</th>
              <th>{messages.report_col_result}</th>
            </tr>
          </thead>
          <tbody>
            {report.recipients.map((r) => (
              <tr key={r.position}>
                <td>{r.name}</td>
                <td>{r.address}</td>
                <td className={r.result.startsWith(messages.recipient_failed) ? "result failed" : "result"}>{r.result}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {view.state === "sending" && (report.isSender ? <CampaignSendRunner id={view.id} /> : <RefreshEvery seconds={5} />)}
    </div>
  );
}
