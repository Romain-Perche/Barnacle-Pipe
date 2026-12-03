// SF-157 AI review part F (last): US4 1 (every state on the Campaigns table; "Sending · 120 of 214" made by SQL and held
// by wait_until), US4 5 (people left out while a slow-down holds the campaign), edge case 10 (Ada deactivates Grace).
const T = require("./sf157-lib.js");
const { q, norm, go, R, sleep } = T;
const ADA = "ada@barnacle.ai";
(async () => {
  const b = await T.chromium.launch();
  const p = await T.pageAs(b, ADA, { width: 1280, height: 800 });
  const l = await T.pageAs(b, "linus@barnacle.ai", { width: 1280, height: 800 });
  // US4 5
  T.ctl157("slowDown", "8", "1");
  const LO = T.camp("Left out update", T.segId()); await T.sendUI(p, LO, null); await go(p, "/campaigns");
  const p1 = q("select id from persons where last_name='Person One'"), p3 = q("select id from persons where last_name='Person Three'");
  await go(p, `/people/${p3}`); await p.locator("button", { hasText: "[ ARCHIVE ]" }).first().click(); await sleep(1500);
  const tok = q(`select unsubscribe_token from persons where id=${p1}`); await p.goto(`${T.BASE}/unsubscribe/${tok}`); await p.getByRole("button", { name: "[ UNSUBSCRIBE ]" }).click(); await sleep(800);
  await sleep(8000); T.cron(); await T.waitState(LO, ["sent"], 30000);
  await go(p, `/campaigns/${LO}`); const t5 = norm(await p.locator("main").innerText()); const rows = (await p.locator("table tbody tr").allInnerTexts()).map(norm);
  const row5 = await T.statusOf(p, "Left out update"); await go(p, `/campaigns/${LO}`); await T.shot(p, "us4-5-after.jpg");
  R("US4 scenario 5", rows.some((r) => /Fake Person One .* Left out · Unsubscribed/.test(r)) && rows.some((r) => /Fake Person Three .* Left out · Archived/.test(r)) && /SENT\s*1\s*FAILED\s*0\s*LEFT OUT\s*2/i.test(t5) && /1 sent · 0 failed/i.test(row5), `rows ${rows.join(" | ")}; strip ${(t5.match(/SENT\s*\d+\s*FAILED\s*\d+\s*LEFT OUT\s*\d+/i) || [])[0]}; table "${row5}"`);
  q(`update persons set consent='subscribed' where id=${p1}`); q(`update persons set archived_at=null where id=${p3}`);
  // US4 1
  const SN = Number(q(`insert into campaigns (name, sender_name, reply_to, subject, preview_text, content_kind, blocks, merge_links, created_by, updated_by, state, sender_id, started_at, wait_until, segment_snapshot) select 'Sending big', sender_name, reply_to, subject, preview_text, content_kind, blocks, merge_links, 1, 1, 'sending', 1, now(), now() + interval '1 day', '{"name":"x","summary":"x","who":[],"conditions":[]}' from campaigns where name='December update' returning id`).split("\n")[0]);
  q(`insert into campaign_recipients (campaign_id, sender_id, position, email, state, claimed_at, done_at) select ${SN}, 1, i, 'fake-big-'||i||'@fake.example', case when i <= 120 then 'sent' else 'waiting' end, case when i <= 120 then now() - interval '30 days' end, case when i <= 120 then now() - interval '30 days' end from generate_series(1, 214) i`);
  await go(p, "/campaigns"); await T.shot(p, "us4-1-after.jpg");
  const st = async (pg, n) => norm(await pg.locator("tr", { hasText: n }).first().innerText());
  const a = { draft: await st(p, "Sched C"), sched: await st(p, "Sched D"), sending: await st(p, "Sending big"), sent: await st(p, "Refused update"), stopped: await st(p, "Bulk sched") };
  await go(l, "/campaigns"); const linStopped = await st(l, "Bulk sched");
  R("US4 scenario 1", /DRAFT/i.test(a.draft) && /Scheduled · 5 Dec 2026 10:30/i.test(a.sched) && /Sending · 120 of 214/i.test(a.sending) && /Sent · 3 Dec 2026 · 2 sent · 1 failed/i.test(a.sent) && /Stopped · Daily limit: 150 to send, 100 left/i.test(a.stopped) && !/RESUME/.test(a.stopped) && /RESUME/.test(linStopped), `Ada sees: ${Object.values(a).join(" || ")}; Linus (sender) sees: ${linStopped}`);
  q(`delete from campaigns where id=${SN}`);
  // Edge 10
  const g = await T.pageAs(b, "grace@barnacle.ai", { width: 1280, height: 800 });
  const GS = T.camp("Grace sched"); await T.scheduleUI(g, GS, "Sales open", "2026-12-04", "09:00");
  await go(p, "/admin/users"); await p.locator("tr", { hasText: "grace@barnacle.ai" }).locator("button", { hasText: "[ DEACTIVATE ]" }).click(); await sleep(2000);
  if (await p.locator(".confirmbox").count()) { await p.locator(".confirmbox button", { hasText: /DEACTIVATE/ }).first().click(); await sleep(2000); }
  const r10 = await T.statusOf(p, "Grace sched"); const r10l = await T.statusOf(l, "Grace sched");
  await go(p, `/campaigns/${GS}`); const t10 = norm(await p.locator("main").innerText()); await T.shot(p, "edge10-after.jpg");
  await p.locator("button", { hasText: "[ DUPLICATE ]" }).first().click(); await sleep(2500);
  const cp = q("select state||'|'||coalesce(segment_id,0) from campaigns where name='Copy of Grace sched'");
  R("Edge case 10", /Stopped · The sender was deactivated\./i.test(r10) && !/RESUME/.test(r10 + r10l + t10) && cp === `draft|${T.segId()}`, `Ada's row "${r10}"; Linus's row has RESUME: ${/RESUME/.test(r10l)}; page RESUME: ${/RESUME/.test(t10)}; copy ${cp}`);
  await go(p, "/admin/users"); await p.locator("tr", { hasText: "grace@barnacle.ai" }).locator("button", { hasText: /REACTIVATE/ }).click().catch(() => {}); await sleep(1500);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
