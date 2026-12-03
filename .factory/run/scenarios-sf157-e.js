// SF-157 AI review part E (after A-D): US6 1-5 (Linus with 900 earlier emails, 150 "Fake bulk" people), US5 6 and edge
// case 15 (the app on :3000 killed and restarted while Grace sends to 150), edge case 10 (Ada deactivates Grace).
// Needs the faketime app on :3001. Restarts :3000 with start-app.sh (SKIP_BUILD=1 SKIP_SEED=1).
const T = require("./sf157-lib.js");
const { q, norm, go, R, sleep } = T;
const { execSync } = require("child_process");
const LIN = "linus@barnacle.ai", GR = "grace@barnacle.ai";
(async () => {
  const b = await T.chromium.launch();
  const l = await T.pageAs(b, LIN, { width: 1280, height: 800 });
  if (q("select count(*) from gmail_connections c join users u on u.id=c.user_id where u.email='linus@barnacle.ai' and c.state='working'") === "0") await T.reconnect(l);
  const dev = async (form, user, n) => { await go(l, "/dev/fake-campaigns"); const f = l.locator("form").filter({ has: l.locator(`button:has-text("${form}")`) }); await f.locator('select[name="user"]').selectOption({ label: user }); await f.locator('input[name="n"]').fill(String(n)); await f.locator("button").click(); await sleep(3000); };
  await dev("[ ADD PEOPLE ]", "Ada Fake (ada@barnacle.ai)", 150);
  const lab = q("select id from labels where name='Fake bulk'");
  q(`insert into segments (name, who, conditions, created_by, updated_by) values ('Bulk seg', 'everyone', '[{"field":"label","ids":[${lab}]}]', 1, 1)`);
  const BS = T.camp("Bulk sched"), BN = T.camp("Bulk now");
  const s3 = await T.scheduleUI(l, BS, "Bulk seg", "2026-12-04", "09:00");
  await dev("[ PUT SENT EMAILS ]", "Linus Fake (linus@barnacle.ai)", 900);
  // US6 1
  const ln0 = T.sent157(LIN).length;
  await go(l, `/campaigns/${BN}`); await T.pickSegment(l, "Bulk seg"); await T.pressNow(l);
  const e1 = norm(await T.sendSec(l).innerText()); await T.shot(l, "us6-1-after.jpg");
  R("US6 scenario 1", e1.includes("This campaign reaches 150 people but you have 100 campaign emails left in the last 24 hours.") && !(await T.box(l).count()) && T.sent157(LIN).length === ln0 && q(`select state from campaigns where id=${BN}`) === "draft", `scheduled first: ${s3.box ? "yes" : s3.err}; message ${e1.includes("reaches 150 people but you have 100")}; nothing sent`);
  // US6 5
  await l.fill('input[aria-label="Type part of a name or email address"]', "Person One"); await l.locator(".preview-picker button", { hasText: "Fake Person One" }).first().click(); await sleep(1500);
  await T.sendSec(l).getByRole("button", { name: "[ SEND ME A TEST ]" }).click(); await sleep(2500);
  await go(l, `/campaigns/${BN}`); const e5 = norm(await T.sendSec(l).innerText());
  R("US6 scenario 5", T.sent157(LIN).length === ln0 + 1 && /\b100 campaign emails left in the last 24 hours/.test(e5), `test sent (${T.sent157(LIN).length - ln0}); left after it: "${(e5.match(/[\d,]+ campaign emails left[^.]*/) || [])[0]}"`);
  // US6 3
  const c = T.cron3001("2026-12-04 09:15:00"); await sleep(1000);
  const row3 = await T.statusOf(l, "Bulk sched");
  await go(l, `/campaigns/${BS}`); await l.locator("button", { hasText: "[ RESUME ]" }).first().click(); await sleep(2000);
  const r3 = norm(await l.locator("main").innerText()); await T.shot(l, "us6-3-after.jpg");
  R("US6 scenario 3", /Stopped · Daily limit: 150 to send, 100 left/i.test(row3) && q(`select count(*) from campaign_recipients where campaign_id=${BS} and state in ('sent','sending')`) === "0" && T.sent157(LIN).length === ln0 + 1 && q(`select state from campaigns where id=${BS}`) === "stopped" && /Daily limit: 150 to send, 100 left/.test(r3), `cron ${c}; row "${row3}"; after RESUME still stopped: ${q(`select state||' '||stop_args from campaigns where id=${BS}`)}`);
  // US6 2 + US5 6 + edge 15: Grace sends the same campaign; the app is killed part-way and restarted
  const g = await T.pageAs(b, GR, { width: 1280, height: 800 });
  const gn0 = T.sent157(GR).length;
  await go(g, `/campaigns/${BN}`); await T.pressNow(g); const bx = norm(await T.box(g).innerText());
  await T.box(g).getByRole("button", { name: /SEND TO/ }).click(); await sleep(250);
  execSync("kill -9 $(ss -ltnp | grep ':3000 ' | grep -o 'pid=[0-9]*' | cut -d= -f2)");
  const atKill = q(`select string_agg(state||'='||n, ',') from (select state, count(*) n from campaign_recipients where campaign_id=${BN} group by state) x`);
  execSync("PORT=3000 SKIP_BUILD=1 SKIP_SEED=1 bash .factory/run/start-app.sh", { cwd: T.ROOT, stdio: "ignore" });
  await g.close(); await sleep(95000); T.cron();
  const s2 = await T.waitState(BN, ["sent", "stopped"], 120000); for (let i = 0; i < 6 && s2 !== "sent"; i++) { T.cron(); await sleep(3000); }
  const mine = T.sent157(GR).slice(gn0).filter((x) => /fake\.example/.test(String(x.to)));
  const per = {}; for (const x of mine) per[String(x.to)] = (per[String(x.to)] || 0) + 1;
  const twice = Object.values(per).filter((v) => v > 1).length;
  const fin = q(`select string_agg(state||coalesce('/'||reason,'')||'='||n, ',') from (select state, reason, count(*) n from campaign_recipients where campaign_id=${BN} group by state, reason) x`);
  const unk = q(`select position from campaign_recipients where campaign_id=${BN} and reason='unknown' limit 1`);
  const lp = await T.pageAs(b, LIN, { width: 1280, height: 800 }); await go(lp, `/campaigns/${BN}`);
  const unkRow = unk ? norm(await lp.locator("table tbody tr").nth(Number(unk) - 1).innerText()) : "(none in flight at the kill)";
  R("US6 scenario 2", /Send "Bulk now" to 150 people now\?/.test(bx) && q(`select sender_id from campaigns where id=${BN}`) === q("select id from users where email='grace@barnacle.ai'"), `Grace's box "${bx.slice(0, 120)}"`);
  R("US5 scenario 6", s2 === "sent" && twice === 0 && Object.keys(per).length + Number(q(`select count(*) from campaign_recipients where campaign_id=${BN} and state<>'sent'`)) === 150, `at kill ${atKill}; end ${fin}; distinct addresses ${Object.keys(per).length}, emailed twice ${twice}`);
  R("Edge case 15", !!unk && /Failed · Not known whether it was sent/.test(unkRow) && twice === 0, `end ${fin}; row "${unkRow}"`);
  if (unk) { await lp.locator("table tbody tr").nth(Number(unk) - 1).scrollIntoViewIfNeeded(); await T.shot(lp, "edge15-after.jpg"); }
  // US6 4
  await dev("[ ADD PEOPLE ]", "Ada Fake (ada@barnacle.ai)", 1050);
  const B12 = T.camp("Bulk 1200"); const s4 = await T.scheduleUI(l, B12, "Bulk seg", "2026-12-10", "10:00", false);
  R("US6 scenario 4", !s4.box && s4.err.includes("A campaign can reach at most 1,000 people in 24 hours.") && q(`select state from campaigns where id=${B12}`) === "draft", `reach ${(norm(await T.sendSec(l).innerText()).match(/Reaches [\d,]+/) || [])[0]}; message "${s4.err}"`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
