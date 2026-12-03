"use server";
// The fake campaigns page's buttons (SF-157), development and tests only: campaign emails already sent by a user in the
// last 24 hours (the daily limit), many fake people at once, and the campaign part of the 15-minute check now.
import { notFound, redirect } from "next/navigation";
import { addBulkPeople, putEarlierCampaignEmails } from "@/server/campaigns/fake-data";
import { runCampaignSends } from "@/server/campaigns/sending";
import { sql } from "@/server/db";
import { isFakeAllowed } from "@/server/env";
import { toId } from "@/server/records/rules";

const str = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};
const count = (form: FormData, max: number) => {
  const n = Math.floor(Number(str(form, "n")));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : null;
};
const back = (done: string) => redirect(`/dev/fake-campaigns?done=${done}`);

async function userOf(form: FormData): Promise<number | null> {
  const id = toId(str(form, "user"));
  if (id === null) return null;
  const [u] = await sql<{ id: number }[]>`select id::int as id from users where id = ${id}`;
  return u?.id ?? null;
}

export async function putSentCampaignEmails(form: FormData): Promise<void> {
  if (!isFakeAllowed()) notFound();
  const user = await userOf(form);
  const n = count(form, 1000);
  if (user === null || n === null) back("bad");
  await putEarlierCampaignEmails(user!, n!, new Date(Date.now() - 60 * 60 * 1000));
  back("sent_put");
}

export async function addFakeBulkPeople(form: FormData): Promise<void> {
  if (!isFakeAllowed()) notFound();
  const user = await userOf(form);
  const n = count(form, 2000);
  if (user === null || n === null) back("bad");
  await addBulkPeople(user!, n!);
  back("people_added");
}

export async function runCampaignSendingNow(): Promise<void> {
  if (!isFakeAllowed()) notFound();
  await runCampaignSends(new Date(), Date.now() + 50_000);
  back("ran");
}
