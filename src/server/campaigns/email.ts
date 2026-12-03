// One campaign email filled for one person (SF-157 plan.md §4, FR-006, FR-007): the subject, a hidden preheader with
// the preview text, the content (layout blocks or pasted HTML) with every value HTML-escaped, and the unsubscribe line
// at the end, as HTML and as plain text. `unsubscribeUrl` null: a test email, whose line goes nowhere (FR-005). Pure.
import { blocksToHtml, frameDocument, UNSUBSCRIBE_LINE, unsubscribeLine, type Content } from "@/server/campaigns/content";
import { blockFill, escapeHtml, fillHtml, fillText, resolver, type Link, type MergeField, type PreviewValues } from "@/server/campaigns/merge";
import { messages } from "@/server/messages";
import { htmlToText } from "@/server/pipedrive/html";

export type CampaignEmailInput = {
  subject: string; previewText: string; content: Content; links: readonly Link[]; fields: readonly MergeField[];
  values: PreviewValues; unsubscribeUrl: string | null;
};

export function campaignEmail(i: CampaignEmailInput): { subject: string; html: string; text: string } {
  const ctx = { resolve: resolver(i.links, i.fields), values: i.values, tint: false };
  const subject = fillText(i.subject, ctx);
  const preview = fillText(i.previewText, ctx).trim();
  const preheader = preview === "" ? "" : `<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(preview)}</div>`;
  const body = i.content?.kind === "blocks" ? blocksToHtml(i.content.blocks, blockFill(ctx)) : i.content?.kind === "html" ? fillHtml(i.content.html, ctx) : "";
  const line = i.unsubscribeUrl === null ? UNSUBSCRIBE_LINE : unsubscribeLine(i.unsubscribeUrl);
  const tail = i.unsubscribeUrl === null ? messages.campaign_email_unsubscribe_text.replace(/:$/, "") : `${messages.campaign_email_unsubscribe_text} ${i.unsubscribeUrl}`;
  return { subject, html: frameDocument(preheader + body, line), text: `${htmlToText(body)}\n\n${tail}` };
}
