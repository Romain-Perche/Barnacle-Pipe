// SF-157 AI review part C: US3 1-7, edge cases 4 (scheduled), 5 (scheduled), 8, 14 with the faketime app on :3001
// (bash .factory/run/start-faketime-app.sh) as the 15-minute check at 4 Dec 2026 08:45 and 09:00.
const T = require("./sf157-lib.js");
const { q, norm, go, R, sleep } = T;
const ADA = "ada@barnacle.ai";
(async () => {
  const b = await T.chromium.launch();
  const p = await T.pageAs(b, ADA, { width: 1280, height: 800 });
  const g = await T.pageAs(b, "grace@barnacle.ai", { width: 1280, height: 800 });
  const A = T.camp("Sched A"), C = T.camp("Sched C"), D = T.camp("Sched D"), G = T.camp("Sched G"), E = T.camp("Sched E"), S = T.camp("Sched S"), N = T.camp("Sched N");
  q("select rv157_seg('Del seg')"); q("select rv157_person('Del seg', 'Del One', array['del.one@example.test'])");
  q("select rv157_seg('Nobody seg')"); const n1 = Number(q("select rv157_person('Nobody seg', 'N One', array['n.one@example.test'])"));
  // US3 6 first (nothing scheduled)
  const bad1 = await T.scheduleUI(p, A, "Sales open", "2026-12-01", "09:00");
  const bad2 = await T.scheduleUI(p, A, null, "2027-03-28", "01:30");
  R("US3 scenario 6", !bad1.box && !bad2.box && bad1.err.includes("Pick a time in the future that exists in UK time.") && bad2.err.includes("Pick a time in the future that exists in UK time.") && q(`select state from campaigns where id=${A}`) === "draft", `past: "${bad1.err}"; 28 Mar 2027 01:30 (clock change; 29 Mar 2026 is already past): "${bad2.err}"; state ${q(`select state from campaigns where id=${A}`)}`);
  // US3 1
  const s1 = await T.scheduleUI(p, A, null, "2026-12-04", "09:00");
  const row1 = await T.statusOf(p, "Sched A");
  await go(p, `/campaigns/${A}`); const pg1 = norm(await p.locator("main").innerText()); await T.shot(p, "us3-1-after.jpg");
  R("US3 scenario 1", /Scheduled · 4 Dec 2026 09:00/i.test(row1) && /Scheduled by Ada Fake for 4 Dec 2026 09:00/.test(pg1), `box "${s1.box}"; row "${row1}"; page has "Scheduled by Ada Fake for 4 Dec 2026 09:00": ${/Scheduled by Ada Fake for 4 Dec 2026 09:00/.test(pg1)}`);
  // US3 5 + edge 8: Grace sees it, no cancel/reschedule, edits and saves the subject
  await go(g, `/campaigns/${A}`); const gp = norm(await T.sendSec(g).innerText());
  await g.fill("#campaign-subject", "Edited by Grace, {{First name | there}}"); await g.getByRole("button", { name: "[ SAVE ]" }).first().click(); await sleep(2000);
  const subj = q(`select subject from campaigns where id=${A}`);
  await go(g, `/campaigns/${A}`); await T.shot(g, "us3-5-after.jpg");
  R("US3 scenario 5", gp.includes("Scheduled by Ada Fake for 4 Dec 2026 09:00") && !/CANCEL SCHEDULE|RESCHEDULE/.test(gp) && subj === "Edited by Grace, {{First name | there}}", `Grace's // SEND: "${gp.slice(0, 160)}"; subject after her save "${subj}"`);
  // US3 3
  await T.scheduleUI(p, C, "Sales open", "2026-12-04", "09:00");
  await go(p, `/campaigns/${C}`); await T.sendSec(p).getByRole("button", { name: "[ CANCEL SCHEDULE ]" }).click(); await sleep(2000);
  await go(p, `/campaigns/${C}`); const selC = await T.sendSec(p).locator('select[name="segmentId"] option:checked').innerText();
  const rowC = await T.statusOf(p, "Sched C");
  // US3 4
  await T.scheduleUI(p, D, "Sales open", "2026-12-04", "09:00");
  await go(p, `/campaigns/${D}`); const sd = T.sendSec(p);
  await sd.locator('input[name="date"]').first().fill("2026-12-05"); await sd.locator('input[name="time"]').first().fill("10:30");
  await sd.getByRole("button", { name: "[ RESCHEDULE ]" }).click(); await sleep(2000);
  const rowD = await T.statusOf(p, "Sched D");
  // edge 14: Grace deletes a scheduled campaign
  await T.scheduleUI(p, E, "Sales open", "2026-12-04", "09:00");
  await go(g, `/campaigns/${E}?delete=1`); await g.locator(".confirmbox").locator("button", { hasText: "DELETE" }).first().click(); await sleep(2000);
  const eGone = q(`select count(*) from campaigns where id=${E}`);
  // edge 4 (scheduled) + edge 5 (scheduled, nobody at start)
  await T.scheduleUI(p, S, "Del seg", "2026-12-04", "09:00");
  const ds = Number(q("select id from segments where name='Del seg'"));
  await go(p, `/segments/${ds}?confirm=delete`); await p.locator(".confirmbox, [role=alertdialog]").locator("button", { hasText: /DELETE/ }).first().click(); await sleep(1500);
  await T.scheduleUI(p, N, "Nobody seg", "2026-12-04", "09:00");
  q(`update persons set archived_at=now() where id=${n1}`);
  // US3 7: Person Three unsubscribes through their link before 09:00
  await T.scheduleUI(p, G, "Sales open", "2026-12-04", "09:00");
  const tok = q("select unsubscribe_token from persons where last_name='Person Three'");
  await p.goto(`${T.BASE}/unsubscribe/${tok}`); await p.getByRole("button", { name: "[ UNSUBSCRIBE ]" }).click(); await sleep(1000);
  // the checks
  const n0 = T.sent157(ADA).length;
  const c845 = T.cron3001("2026-12-04 08:45:00");
  const after845 = T.sent157(ADA).length - n0;
  const st845 = q(`select string_agg(name||'='||state, ',' order by id) from campaigns where name like 'Sched %'`);
  const c900 = T.cron3001("2026-12-04 09:00:30");
  await sleep(1500);
  const st900 = q(`select string_agg(name||'='||state, ',' order by id) from campaigns where name like 'Sched %'`);
  const sent900 = T.sent157(ADA).slice(n0);
  const rowA = await T.statusOf(p, "Sched A");
  R("US3 scenario 2", after845 === 0 && /Sched A=scheduled/.test(st845) && /Sched A=sent/.test(st900) && /Sent · /i.test(rowA), `08:45 check (${c845}): ${after845} emails, ${st845}; 09:00 check (${c900}): ${st900}; row "${rowA}"`);
  const toA = sent900.filter((m) => /^Edited by Grace/.test(m.subject));
  R("Edge case 8", toA.length === 3 && toA.every((m) => m.subject === "Edited by Grace, Fake"), `Sched A emails ${toA.length}: ${[...new Set(toA.map((m) => m.subject))].join(",")}`);
  R("US3 scenario 3", /Draft/i.test(rowC) && selC === "Sales open" && /Sched C=draft/.test(st900), `row "${rowC}"; segment "${selC}"; after 09:00: ${/Sched C=draft/.test(st900) ? "still draft" : st900}`);
  R("US3 scenario 4", /Scheduled · 5 Dec 2026 10:30/i.test(rowD) && /Sched D=scheduled/.test(st900), `row "${rowD}"; after 4 Dec 09:00 check: ${/Sched D=scheduled/.test(st900) ? "still scheduled" : st900}`);
  const recG = q(`select string_agg(p.last_name, ',' order by r.position) from campaign_recipients r join persons p on p.id=r.person_id where r.campaign_id=${G}`);
  R("US3 scenario 7", /Sched G=sent/.test(st900) && recG === "Person One,Person Two" && q(`select count(*) from campaign_recipients where campaign_id=${G} and state='sent'`) === "2", `recipients ${recG}`);
  const rowS = await T.statusOf(p, "Sched S");
  R("Edge case 4", /Stopped · The segment was deleted\./i.test(rowS) && q(`select count(*) from campaign_recipients where campaign_id=${S}`) === "0", `scheduled with deleted segment: "${rowS}" (draft half checked in part D)`);
  const rowN = await T.statusOf(p, "Sched N");
  R("Edge case 5", /Sent · .* 0 sent · 0 failed/i.test(rowN), `scheduled reaching nobody at start: "${rowN}" (send-now half in part D)`);
  R("Edge case 14", eGone === "0", `Grace deleted the scheduled campaign: ${eGone === "0"}; the 09:00 check had nothing of it (rest in part D)`);
  q("update persons set consent='subscribed' where last_name='Person Three'");
  await go(p, "/campaigns"); await T.shot(p, "us3-campaigns-table.jpg");
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
