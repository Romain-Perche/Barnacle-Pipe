// SF-157 AI review part E2: US6 2 (finish Grace's "Bulk now"), then US5 6 + edge 15 (kill :3000 by pid 250 ms after confirming "Bulk restart", restart, 95 s, check) and US6 4.
// case 15 (the app on :3000 killed and restarted while Grace sends to 150), edge case 10 (Ada deactivates Grace).
// Needs the faketime app on :3001. Restarts :3000 with start-app.sh (SKIP_BUILD=1 SKIP_SEED=1).
const T = require("./sf157-lib.js");
const { q, norm, go, R, sleep } = T;
const { execSync } = require("child_process");
const LIN = "linus@barnacle.ai", GR = "grace@barnacle.ai";
(async () => {
  const b = await T.chromium.launch();
  const l = await T.pageAs(b, LIN, { width: 1280, height: 800 });
  const lab = 0; const BN0 = Number(q("select id from campaigns where name='Bulk now'"));
  for (let i = 0; i < 5 && q(`select state from campaigns where id=${BN0}`) !== "sent"; i++) { T.cron(); await sleep(2000); }
  const okBN0 = q(`select state||' '||(select count(*) from campaign_recipients where campaign_id=${BN0} and state='sent') from campaigns where id=${BN0}`);
  R("US6 scenario 2", okBN0 === "sent 150" && q(`select sender_id from campaigns where id=${BN0}`) === q("select id from users where email='grace@barnacle.ai'"), `Grace's "Bulk now" (same 150, while Linus had 100 left): ${okBN0}`);
  const BN = T.camp("Bulk restart"); const bx = "";
  const g = await T.pageAs(b, GR, { width: 1280, height: 800 });
  const gn0 = T.sent157(GR).length;
  await go(g, `/campaigns/${BN}`); await T.pickSegment(g, "Bulk seg"); await T.pressNow(g);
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
  R("US5 scenario 6", s2 === "sent" && twice === 0 && Object.keys(per).length + Number(q(`select count(*) from campaign_recipients where campaign_id=${BN} and state<>'sent'`)) === 150, `at kill ${atKill}; end ${fin}; distinct addresses ${Object.keys(per).length}, emailed twice ${twice}`);
  R("Edge case 15", !!unk && /Failed · Not known whether it was sent/.test(unkRow) && twice === 0, `end ${fin}; row "${unkRow}"`);
  if (unk) { await lp.locator("table tbody tr").nth(Number(unk) - 1).scrollIntoViewIfNeeded(); await T.shot(lp, "edge15-after.jpg"); }
  // US6 4
  await dev("[ ADD PEOPLE ]", "Ada Fake (ada@barnacle.ai)", 1050);
  const B12 = T.camp("Bulk 1200"); const s4 = await T.scheduleUI(l, B12, "Bulk seg", "2026-12-10", "10:00", false);
  R("US6 scenario 4", !s4.box && s4.err.includes("A campaign can reach at most 1,000 people in 24 hours.") && q(`select state from campaigns where id=${B12}`) === "draft", `reach ${(norm(await T.sendSec(l).innerText()).match(/Reaches [\d,]+/) || [])[0]}; message "${s4.err}"`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
