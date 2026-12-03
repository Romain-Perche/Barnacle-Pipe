// SF-157 AI review part B: US1 5, 7, 8, 10; US5 1-5; US4 2-4 (Grace = "Bob", connects her fake Gmail first).
const T = require("./sf157-lib.js");
const { q, norm, go, R, sleep } = T;
const ADA = "ada@barnacle.ai";
(async () => {
  const b = await T.chromium.launch();
  const p = await T.pageAs(b, ADA, { width: 1280, height: 800 });
  const g = await T.pageAs(b, "grace@barnacle.ai", { width: 1280, height: 800 });
  if (q("select count(*) from gmail_connections c join users u on u.id=c.user_id where u.email='grace@barnacle.ai' and c.state='working'") === "0") await T.reconnect(g);
  // US1 5
  const c5 = T.camp("Reply update"); q(`update campaigns set reply_to='replies@barnacle.ai' where id=${c5}`);
  const c5b = T.camp("No reply update");
  let n0 = T.sent157(ADA).length;
  await T.sendUI(p, c5, "Sales open"); await T.waitState(c5, ["sent"]);
  const m5 = T.sent157(ADA).slice(n0); n0 += m5.length;
  await T.sendUI(p, c5b, "Sales open"); await T.waitState(c5b, ["sent"]);
  const m5b = T.sent157(ADA).slice(n0); n0 += m5b.length;
  R("US1 scenario 5", m5.length === 3 && m5.every((m) => m.replyTo === "replies@barnacle.ai") && m5b.length === 3 && m5b.every((m) => !m.replyTo), `with reply-to: ${m5.map((m) => m.replyTo).join(",")}; empty: ${m5b.map((m) => m.replyTo || "none").join(",")}`);
  // US1 7 + 8
  q("select rv157_seg('Sales seven')");
  for (const [ln, em, cons, arch, cr, pv] of [["S7 Ok", ["s7.ok@example.test"], "subscribed", false, 1, false], ["S7 Archived", ["s7.arch@example.test"], "subscribed", true, 1, false], ["S7 Unsub", ["s7.unsub@example.test"], "unsubscribed", false, 1, false], ["S7 NoMail", [], "subscribed", false, 1, false], ["S7 Private", ["s7.priv@example.test"], "subscribed", false, 2, true]])
    q(`select rv157_person('Sales seven', '${ln}', array[${em.map((e) => `'${e}'`).join(",")}]::text[], '${cons}', ${arch}, ${cr}, ${pv})`);
  q(`select rv157_person('Sales seven', 'S8 Dup', array['s8.first@example.test','s8.second@example.test'], 'subscribed', false, 1, false, 2)`);
  const segPage = Number(q("select id from segments where name='Sales seven'"));
  await go(p, `/segments/${segPage}`); const segTxt = norm(await p.locator("main").innerText());
  const c7 = T.camp("Seven update");
  const bx7 = await T.sendUI(p, c7, "Sales seven"); await T.waitState(c7, ["sent"]);
  const m7 = T.sent157(ADA).slice(n0); n0 += m7.length;
  const to7 = m7.map((m) => String(m.to));
  R("US1 scenario 7", /to 2 people now/.test(bx7) && m7.length === 2 && !to7.some((t) => /arch|unsub|priv/.test(t)), `box "${bx7.slice(0, 60)}"; segment page count "${(segTxt.match(/Reaches[^.]*\.|\d+ people/i) || [])[0]}"; sent to ${to7.join(" | ")}`);
  R("US1 scenario 8", to7.filter((t) => /s8\./.test(t)).length === 1 && to7.some((t) => /s8\.first@/.test(t)), `S8 Dup (2 addresses, 2 deals) emails: ${to7.filter((t) => /s8\./.test(t)).join(",")}`);
  // US1 10: close the browser right after confirming
  const c10 = T.camp("Closed update");
  const ctx2 = await b.newContext(); const p2 = await ctx2.newPage();
  await p2.goto(T.BASE + "/dev/fake-google"); await p2.fill('input[name="email"]:visible', ADA); await p2.fill('input[name="name"]:visible', "Ada Fake"); await Promise.all([p2.waitForLoadState("networkidle"), p2.click("text=[ CONTINUE ]")]);
  await go(p2, `/campaigns/${c10}`); await T.pickSegment(p2, "Sales open"); await T.pressNow(p2);
  await T.box(p2).getByRole("button", { name: /SEND TO/ }).click(); await sleep(300); await ctx2.close();
  await sleep(8000); T.cron();
  const row10 = await T.statusOf(p, "Closed update");
  const m10 = T.sent157(ADA).slice(n0); n0 += m10.length;
  R("US1 scenario 10", /Sent · .* 3 sent · 0 failed/i.test(row10) && m10.length === 3 && new Set(m10.map((m) => String(m.to))).size === 3, `row "${row10}"; emails ${m10.map((m) => String(m.to)).join(" | ")}`);
  // US5 1
  T.ctl157("refuseRecipient", "fake.person.two@example.test", "on", "400");
  const c51 = T.camp("Refused update");
  await T.sendUI(p, c51, "Sales open"); await T.waitState(c51, ["sent", "stopped"]);
  T.ctl157("refuseRecipient", "fake.person.two@example.test", "off");
  const m51 = T.sent157(ADA).slice(n0); n0 += m51.length;
  await go(p, `/campaigns/${c51}`); const rep51 = norm(await p.locator("main").innerText());
  const tworow = norm(await p.locator("tr", { hasText: "Fake Person Two" }).first().innerText());
  const row51 = await T.statusOf(p, "Refused update");
  await go(p, `/campaigns/${c51}`); await T.shot(p, "us5-1-after.jpg");
  R("US5 scenario 1", /Sent · .* 2 sent · 1 failed/i.test(row51) && /Failed/.test(tworow) && m51.length === 2, `row "${row51}"; Person Two row "${tworow}"; emails ${m51.length}`);
  // US4 2 + 3: Grace opens Ada's campaign; Ada's private person and a deleted one
  q("select rv157_seg('Report seg')");
  q(`select rv157_person('Report seg', 'R Public', array['r.public@example.test'])`);
  const priv = Number(q(`select rv157_person('Report seg', 'R Private', array['r.private@example.test'], 'subscribed', false, 1, true)`));
  const gone = Number(q(`select rv157_person('Report seg', 'R Gone', array['r.gone@example.test'])`));
  const c42 = T.camp("Report update");
  await T.sendUI(p, c42, "Report seg"); await T.waitState(c42, ["sent"]); n0 = T.sent157(ADA).length;
  const rseg = Number(q("select id from segments where name='Report seg'"));
  await go(p, `/segments/${rseg}/edit`); await p.fill('input[name="name"]', "Report seg renamed"); await p.getByRole("button", { name: /SAVE/ }).first().click(); await sleep(1500);
  q(`delete from segments where id=${rseg}`);
  await go(p, `/people/${gone}?confirm=delete`);
  await p.locator(".confirmbox, [role=alertdialog]").locator("button", { hasText: /DELETE/ }).first().click(); await sleep(2000);
  const goneNow = q(`select count(*) from persons where id=${gone}`);
  await go(g, `/campaigns/${c42}`); const r42 = norm(await g.locator("main").innerText());
  await T.shot(g, "us4-2-after.jpg");
  const rows42 = await g.locator("table tbody tr").allInnerTexts();
  R("US4 scenario 2", /Sent by Ada Fake/.test(r42) && /STARTED\s*\d\d \w+ 2026, \d\d:\d\d/i.test(r42) && /ENDED\s*\d\d \w+ 2026, \d\d:\d\d/i.test(r42) && /Report seg\b/.test(r42) && !/Report seg renamed/.test(r42) && /\/\/ WHO/.test(r42) && /\/\/ CONDITIONS/.test(r42) && /SENT\s*3/i.test(r42) && /FAILED\s*0/i.test(r42) && rows42.some((t) => /Fake R Public/.test(t) && /r\.public@example\.test/.test(t) && /Sent/.test(t)), `page: ${r42.slice(0, 700)}`);
  R("US4 scenario 3", goneNow === "0" && rows42.some((t) => /A private person/.test(t) && !/r\.private/.test(t)) && rows42.some((t) => /A deleted person/.test(t) && !/r\.gone/.test(t)), `person deleted: ${goneNow === "0"}; rows: ${rows42.map(norm).join(" | ")}`);
  // US4 4: started campaign page and row
  const dec = Number(q("select id from campaigns where name='December update'"));
  await go(g, `/campaigns/${dec}`);
  const inputs = await g.locator("main input:not([type=hidden]), main textarea, main select").count();
  const t44 = norm(await g.locator("main").innerText());
  const row44 = await T.statusOf(g, "December update");
  await go(g, `/campaigns/${dec}`);
  await g.getByRole("button", { name: "[ DUPLICATE ]" }).first().click(); await sleep(2500);
  const cp = q("select state||'|'||coalesce(segment_id,0)||'|'||subject||'|'||(blocks::text = (select blocks::text from campaigns where name='December update')) from campaigns where name='Copy of December update'");
  R("US4 scenario 4", inputs === 0 && !/\[ SAVE \]|\/\/ SEND\b|\[ DELETE \]/.test(t44) && !/DELETE/.test(row44) && cp === `draft|${T.segId()}|What's new, {{First name | there}}|true`, `editable fields ${inputs}; SAVE/SEND/DELETE on page: ${/\[ SAVE \]|\/\/ SEND\b|\[ DELETE \]/.test(t44)}; row "${row44}"; copy ${cp} (segment ${T.segId()}); now at ${g.url()}`);
  // US5 2-5
  const c52 = T.camp("Key update");
  T.ctl157("refuseKeyAfterSends", ADA, "1");
  await T.sendUI(p, c52, "Sales open"); const s52 = await T.waitState(c52, ["stopped", "sent"]); await sleep(1500);
  const m52 = T.sent157(ADA).slice(n0); n0 += m52.length;
  const row52 = await T.statusOf(p, "Key update");
  const nav = norm(await p.locator("nav, aside").first().innerText());
  await T.shot(p, "us5-2-after.jpg");
  R("US5 scenario 2", s52 === "stopped" && /Stopped · Gmail needs reconnecting/i.test(row52) && m52.length === 1 && /Settings\s*!|!\s*Settings/i.test(nav), `state ${s52}; row "${row52}"; emails ${m52.length}; sidebar "${nav.slice(-80)}"`);
  await go(p, `/campaigns/${c52}`); await p.locator("button", { hasText: "[ RESUME ]" }).first().click(); await sleep(2000);
  const t54 = norm(await p.locator("main").innerText());
  R("US5 scenario 4", /Reconnect Gmail in Settings first\./.test(t54) && q(`select state from campaigns where id=${c52}`) === "stopped", `message: ${/Reconnect Gmail in Settings first\./.test(t54)}; state ${q(`select state from campaigns where id=${c52}`)}`);
  await go(g, `/campaigns/${c52}`); const t55 = norm(await g.locator("main").innerText());
  const rowg = await T.statusOf(g, "Key update");
  await go(g, `/campaigns/${c52}`); await T.shot(g, "us5-5-after.jpg");
  R("US5 scenario 5", /Gmail needs reconnecting/i.test(t55) && !/RESUME/.test(t55) && !/RESUME/.test(rowg), `page has reason ${/Gmail needs reconnecting/i.test(t55)}, RESUME on page ${/RESUME/.test(t55)}, row "${rowg}"`);
  await T.reconnect(p);
  await go(p, `/campaigns/${c52}`); await p.locator("button", { hasText: "[ RESUME ]" }).first().click();
  const s53 = await T.waitState(c52, ["sent"], 60000); await sleep(1500);
  const m53 = T.sent157(ADA).filter((m) => /Key update|What's new/.test(m.subject)).slice(-10);
  const all52 = T.sent157(ADA).slice(n0 - m52.length);
  const per = ["one", "two", "three"].map((k) => all52.filter((m) => new RegExp("person\\." + k + "@").test(String(m.to))).length);
  await go(p, `/campaigns/${c52}`); await T.shot(p, "us5-3-after.jpg");
  R("US5 scenario 3", s53 === "sent" && per.every((x) => x === 1), `state ${s53}; emails per person since the send ${per.join(",")}`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
