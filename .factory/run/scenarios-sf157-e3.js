// SF-157 AI review part E3: edge case 15 (kill :3000 by pid at a few delays after Grace confirms a 150-person send, until
// one email is in flight at the kill; restart; after 95 s the check marks it "Not known whether it was sent") and US6 4.
const T = require("./sf157-lib.js");
const { q, norm, go, R, sleep } = T;
const { execSync } = require("child_process");
const GR = "grace@barnacle.ai", LIN = "linus@barnacle.ai";
(async () => {
  const b = await T.chromium.launch();
  let done = false;
  for (const delay of [600, 900, 1500]) {
    if (done) break;
    const g = await T.pageAs(b, GR, { width: 1280, height: 800 });
    const BN = T.camp("Bulk cut " + delay); const gn0 = T.sent157(GR).length;
    await go(g, `/campaigns/${BN}`); await T.pickSegment(g, "Bulk seg"); await T.pressNow(g);
    await T.box(g).getByRole("button", { name: /SEND TO/ }).click(); await sleep(delay);
    execSync("kill -9 $(ss -ltnp | grep ':3000 ' | grep -o 'pid=[0-9]*' | cut -d= -f2)");
    const atKill = q(`select string_agg(state||'='||n, ',') from (select state, count(*) n from campaign_recipients where campaign_id=${BN} group by state) x`);
    execSync("PORT=3000 SKIP_BUILD=1 SKIP_SEED=1 bash .factory/run/start-app.sh", { cwd: T.ROOT, stdio: "ignore" });
    await g.close();
    if (!/sending=/.test(atKill)) { console.log(`delay ${delay}: nothing in flight (${atKill})`); for (let i = 0; i < 5 && q(`select state from campaigns where id=${BN}`) !== "sent"; i++) { T.cron(); await sleep(2000); } continue; }
    await sleep(95000); T.cron(); for (let i = 0; i < 5 && q(`select state from campaigns where id=${BN}`) !== "sent"; i++) { T.cron(); await sleep(2000); }
    const mine = T.sent157(GR).slice(gn0).filter((x) => /fake\.example/.test(String(x.to)));
    const per = {}; for (const x of mine) per[String(x.to)] = (per[String(x.to)] || 0) + 1;
    const twice = Object.values(per).filter((v) => v > 1).length;
    const fin = q(`select string_agg(state||coalesce('/'||reason,'')||'='||n, ',') from (select state, reason, count(*) n from campaign_recipients where campaign_id=${BN} group by state, reason) x`);
    const unk = Number(q(`select position from campaign_recipients where campaign_id=${BN} and reason='unknown' limit 1`) || 0);
    const lp = await T.pageAs(b, LIN, { width: 1280, height: 800 }); await go(lp, `/campaigns/${BN}`);
    const row = unk ? norm(await lp.locator("table tbody tr").nth(unk - 1).innerText()) : "none";
    if (unk) { await lp.locator("table tbody tr").nth(unk - 1).scrollIntoViewIfNeeded(); await T.shot(lp, "edge15-after.jpg"); }
    const rerun = Number(q(`select count(*) from campaign_recipients r where r.campaign_id=${BN} and r.reason='unknown'`));
    R("Edge case 15", unk > 0 && /Failed · Not known whether it was sent/.test(row) && twice === 0 && q(`select state from campaigns where id=${BN}`) === "sent", `kill ${delay} ms after confirming: ${atKill}; end ${fin}; unknown row "${row}"; emailed twice ${twice} (unknown rows ${rerun}, the others carried on)`);
    done = true;
  }
  if (!done) R("Edge case 15", false, "no email was in flight at any kill");
  const l = await T.pageAs(b, LIN, { width: 1280, height: 800 });
  await go(l, "/dev/fake-campaigns"); const f = l.locator("form").filter({ has: l.locator('button:has-text("[ ADD PEOPLE ]")') });
  await f.locator('select[name="user"]').selectOption({ label: "Ada Fake (ada@barnacle.ai)" }); await f.locator('input[name="n"]').fill("1050"); await f.locator("button").click(); await sleep(5000);
  const B12 = T.camp("Bulk 1200"); const s4 = await T.scheduleUI(l, B12, "Bulk seg", "2026-12-10", "10:00", false);
  const reach = (norm(await T.sendSec(l).innerText()).match(/Reaches [\d,]+/) || [])[0];
  R("US6 scenario 4", !s4.box && s4.err.includes("A campaign can reach at most 1,000 people in 24 hours.") && q(`select state from campaigns where id=${B12}`) === "draft", `${reach}; message "${s4.err}"`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
