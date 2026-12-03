// SF-157 AI review part D2: the second half of part D (edge 12 on), to run after a stop there.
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
  // Edge 12
  q("select rv157_seg('Nofirst seg')"); const nf = Number(q("select rv157_person('Nofirst seg', 'Nofirst', array['nofirst@example.test'])")); q(`update persons set first_name='' where id=${nf}`);
  const E12 = T.camp("No first"); await T.sendUI(p, E12, "Nofirst seg"); await T.waitState(E12, ["sent"]);
  const e12 = T.sent157(ADA).slice(n0); n0 = T.sent157(ADA).length;
  R("Edge case 12", e12.length === 1 && e12[0].subject === "What's new, there", `subject "${e12.map((x) => x.subject)}"`);
  // Edge 13 + 14 (old pages)
  const E13 = T.camp("Locked", T.segId());
  const old = await T.pageAs(b, ADA, { width: 1280, height: 800 }); await go(old, `/campaigns/${E13}?delete=1`);
  await go(p, `/campaigns/${E13}`); await p.fill("#campaign-subject", "Late edit {{First name | there}}");
  await T.sendUI(g, E13, null); await T.waitState(E13, ["sent"]); n0 = T.sent157(ADA).length;
  await p.getByRole("button", { name: "[ SAVE ]" }).first().click(); await sleep(2000);
  const e13 = norm(await p.locator("main").innerText()); const hasDup = await p.locator("button, a", { hasText: "[ DUPLICATE ]" }).count();
  await T.shot(p, "edge13-after.jpg");
  R("Edge case 13", /This campaign has started and can no longer be edited\. Duplicate it to make changes\./.test(e13) && hasDup > 0 && q(`select subject from campaigns where id=${E13}`) === "What's new, {{First name | there}}", `message ${/can no longer be edited/.test(e13)}; DUPLICATE ${hasDup}; subject kept`);
  await old.locator(".confirmbox").locator("button", { hasText: "DELETE" }).first().click(); await sleep(2000);
  const e14 = norm(await old.locator("main").innerText());
  R("Edge case 14", /A campaign that has started can't be deleted\./.test(e14) && q(`select count(*) from campaigns where id=${E13}`) === "1", `old delete page: ${/can't be deleted/.test(e14)}; still there; (scheduled delete by Grace passed in part C)`);
  // Edge 9: slow down
  T.ctl157("slowDown", "4", "1");
  const E9 = T.camp("Slow", T.segId()); await T.sendUI(p, E9, null); await sleep(500);
  const e9a = q(`select c.state||' failed='||(select count(*) from campaign_recipients r where r.campaign_id=c.id and r.state='failed')||' sent='||(select count(*) from campaign_recipients r where r.campaign_id=c.id and r.state='sent') from campaigns c where id=${E9}`);
  const s9 = await T.waitState(E9, ["sent"], 40000);
  R("Edge case 9", /^sending failed=0/.test(e9a) && s9 === "sent" && q(`select count(*) from campaign_recipients where campaign_id=${E9} and state='sent'`) === "3", `right after: ${e9a}; later ${s9}, 3 sent`);
  // Edge 16: 503 for Person Two
  T.ctl157("refuseRecipient", "fake.person.two@example.test", "on", "503");
  const E16 = T.camp("Unavailable", T.segId()); await T.sendUI(p, E16, null); await sleep(2500);
  await go(g, `/campaigns/${E16}`); const r16 = norm(await g.locator("tr", { hasText: "Fake Person Two" }).first().innerText()); const st16 = q(`select state from campaigns where id=${E16}`);
  T.ctl157("refuseRecipient", "fake.person.two@example.test", "off");
  const s16 = await T.waitState(E16, ["sent"], 60000);
  R("Edge case 16", /Waiting/.test(r16) && st16 === "sending" && s16 === "sent" && q(`select count(*) from campaign_recipients where campaign_id=${E16} and state='failed'`) === "0", `while unavailable: row "${r16}", campaign ${st16}; then ${s16}, 0 failed`);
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
