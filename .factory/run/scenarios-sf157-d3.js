// SF-157 AI review part D3: edge cases 11, 17, 18 alone (the tail of part D2).
// 16, 17, 18. Gmail off: a second app on :3002 (PORT=3002 SKIP_BUILD=1 SKIP_SEED=1 GMAIL_TOKEN_KEY= bash start-app.sh).
const T = require("./sf157-lib.js");
const { q, norm, go, R, sleep } = T;
const ADA = "ada@barnacle.ai", GR = "grace@barnacle.ai";
const nb = (s) => s.replace(/\s+/g, " ");
(async () => {
  const b = await T.chromium.launch();
  const p = await T.pageAs(b, ADA, { width: 1280, height: 800 });
  const g = await T.pageAs(b, GR, { width: 1280, height: 800 });
  const m = await T.pageAs(b, "margaret@barnacle.ai", { width: 1280, height: 800 });
  const sec = async (pg) => norm(await T.sendSec(pg).innerText());
  const btns = async (pg) => T.sendSec(pg).locator("button").count();
  // Edge 1
  const E1 = T.camp("Edge one");
  let n0 = T.sent157(ADA).length;
  // Edge 11: disconnect during sending (held by a slow-down), then reconnect and resume
  T.ctl157("slowDown", "20", "1");
  const E11 = T.camp("Disconnect " + Date.now() % 100000, T.segId()); await T.sendUI(p, E11, null); await sleep(500);
  await go(p, "/settings?disconnect=1"); await p.locator("button", { hasText: "[ DISCONNECT ]" }).first().click(); await sleep(2000);
  await sleep(21000); T.cron(); await sleep(1000);
  const row11 = await T.statusOf(p, q(`select name from campaigns where id=${E11}`));
  await T.reconnect(p); await go(p, `/campaigns/${E11}`); await p.locator("button", { hasText: "[ RESUME ]" }).first().click();
  const s11 = await T.waitState(E11, ["sent"], 60000);
  R("Edge case 11", /Stopped · Gmail is disconnected/i.test(row11) && s11 === "sent" && q(`select count(*) from campaign_recipients where campaign_id=${E11} and state='sent'`) === "3", `after disconnect: "${row11}"; after reconnect + RESUME: ${s11}`);
  // Edge 17 + 18
  await go(g, `/campaigns/${q("select id from campaigns where name='Report update'")}`); const e17 = norm(await g.locator("main").innerText()); const dr = norm(await g.locator("tr", { hasText: "A deleted person" }).first().innerText());
  R("Edge case 17", /SENT\s*3\s*FAILED\s*0/i.test(e17) && dr === "A deleted person Sent", `counts ${(e17.match(/SENT\s*\d+\s*FAILED\s*\d+/i) || [])[0]}; row "${dr}"`);
  T.cron(); await sleep(1500);
  const p1 = q("select id from persons where last_name='Person One'"); await go(p, `/people/${p1}`);
  const tl = norm(await p.getByRole("region", { name: "Timeline" }).innerText());
  const tests = T.sent157(ADA).filter((x) => /^\[TEST\]/.test(x.subject));
  R("Edge case 18", tests.length > 0 && tests.every((x) => /^ada@barnacle\.ai$|<ada@barnacle\.ai>/.test(String(x.to))) && !/\[TEST\]/.test(tl), `${tests.length} test emails all to Ada; [TEST] on Person One's timeline: ${/\[TEST\]/.test(tl)}`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
