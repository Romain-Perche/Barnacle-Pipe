// SF-157 AI review part D (after A-C): edge cases 1, 2, 3, 4 (draft), 5 (send now), 6, 7, 9, 11, 12, 13, 14 (started),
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
  await go(m, `/campaigns/${E1}`); const m1 = await sec(m); const mHref = await T.sendSec(m).locator("a").first().getAttribute("href"); const mB = await btns(m);
  T.ctl157("refuseKey", GR);
  await go(g, `/campaigns/${E1}`); await g.fill('input[aria-label="Type part of a name or email address"]', "Person One"); await g.locator(".preview-picker button", { hasText: "Fake Person One" }).first().click(); await sleep(1500); await T.sendSec(g).getByRole("button", { name: "[ SEND ME A TEST ]" }).click(); await sleep(2500);
  await go(g, `/campaigns/${E1}`); const g1 = await sec(g); const gB = await btns(g);
  const off = await T.pageAs(b, ADA, { width: 1280, height: 800 }); await off.goto(`http://localhost:3002/dev/fake-google`).catch(() => {});
  await off.fill('input[name="email"]:visible', ADA); await off.fill('input[name="name"]:visible', "Ada Fake"); await Promise.all([off.waitForLoadState("networkidle"), off.click("text=[ CONTINUE ]")]);
  await off.goto(`http://localhost:3002/campaigns/${E1}`); await off.waitForLoadState("networkidle"); const o1 = await sec(off); const oB = await btns(off);
  R("Edge case 1", m1.includes("[ CONNECT GMAIL TO SEND ]") && mHref === "/settings" && mB === 0 && g1.includes("[ RECONNECT GMAIL TO SEND ]") && gB === 0 && o1.includes("Sending isn't set up") && oB === 0, `no Gmail: "${m1}" → ${mHref}, buttons ${mB}; needs reconnecting: "${g1}", buttons ${gB}; Gmail off: "${o1}", buttons ${oB}`);
  await T.reconnect(g);
  // Edge 2
  const E2 = T.camp("Not ready"); q(`update campaigns set sender_name='', blocks='[{"type":"text","text":"Hi {{Shoe size}}"}]' where id=${E2}`);
  await go(p, `/campaigns/${E2}`); await T.pickSegment(p, "Sales open");
  await T.pressNow(p); const e2a = await sec(p);
  const e2b = await T.scheduleUI(p, E2, null, "2026-12-10", "10:00", false);
  await T.sendSec(p).getByRole("button", { name: "[ SEND ME A TEST ]" }).click(); await sleep(1500); const e2c = await sec(p);
  q(`update campaigns set sender_name='Ada Fake' where id=${E2}`);
  await go(p, `/campaigns/${E2}`); await T.pressNow(p); const e2d = await sec(p);
  const E2b = T.camp("No segment"); await go(p, `/campaigns/${E2b}`); await T.pressNow(p); const e2e = await sec(p);
  R("Edge case 2", /Still empty: Sender name/i.test(e2a) && /Still empty/i.test(e2b.err) && /Still empty/i.test(e2c) && /Shoe size/.test(e2d) && /Pick a segment to send to\./.test(e2e) && q(`select state from campaigns where id=${E2}`) === "draft", `now: "${e2a.slice(e2a.indexOf("Still"), e2a.indexOf("Still") + 60)}"; schedule: "${e2b.err}"; test: ${/Still empty/i.test(e2c)}; unknown tag: "${(e2d.match(/[^.]*Shoe size[^.]*/) || [])[0]}"; no segment: ${/Pick a segment to send to\./.test(e2e)}; box opened: ${!!e2b.box}`);
  await T.shot(p, "edge2-after.jpg");
  // Edge 3
  q("insert into segments (name, who, pipeline_id, stage_id, deal_status, conditions, created_by, updated_by) values ('Broken seg', 'stage', 999999, 999999, 'open', '[]', 1, 1)");
  const E3 = T.camp("Broken"); await go(p, `/campaigns/${E3}`); await T.pickSegment(p, "Broken seg");
  const e3 = await sec(p); await T.pressNow(p); const e3b = await sec(p); const e3s = await T.scheduleUI(p, E3, null, "2026-12-10", "10:00", false);
  R("Edge case 3", e3.includes("This segment refers to something that was deleted. Edit it before using it.") && !(await T.box(p).count()) && !e3s.box && /refers to something that was deleted/.test(e3s.err) && q(`select state from campaigns where id=${E3}`) === "draft", `section: ${e3.includes("This segment refers")}; send now refused: ${/refers/.test(e3b)}; schedule: "${e3s.err}"`);
  // Edge 4 draft half
  q("select rv157_seg('Del seg two')"); q("select rv157_person('Del seg two', 'D2 One', array['d2.one@example.test'])");
  const E4 = T.camp("Draft S", Number(q("select id from segments where name='Del seg two'")));
  const ds = Number(q("select id from segments where name='Del seg two'"));
  await go(p, `/segments/${ds}?confirm=delete`); await p.locator(".confirmbox, [role=alertdialog]").locator("button", { hasText: /DELETE/ }).first().click(); await sleep(1500);
  await go(p, `/campaigns/${E4}`); const sel4 = await T.sendSec(p).locator('select[name="segmentId"] option:checked').innerText(); await T.pressNow(p); const e4 = await sec(p);
  R("Edge case 4", sel4 === "— Pick a segment —" && /Pick a segment to send to\./.test(e4), `draft after its segment was deleted: picked "${sel4}"; message ${/Pick a segment to send to\./.test(e4)} (scheduled half passed in part C)`);
  // Edge 5 send now
  const E5 = T.camp("Nobody now"); await go(p, `/campaigns/${E5}`); await T.pickSegment(p, "Nobody seg"); await T.pressNow(p); const e5 = await sec(p);
  R("Edge case 5", /This segment reaches nobody now\./.test(e5) && !(await T.box(p).count()), `send now: ${/This segment reaches nobody now\./.test(e5)} (scheduled half passed in part C)`);
  // Edge 6: Ada and Grace confirm the same draft
  const E6 = T.camp("Twice", T.segId()); let n0 = T.sent157(ADA).length; const gn0 = T.sent157(GR).length;
  await go(p, `/campaigns/${E6}`); await T.pressNow(p); await go(g, `/campaigns/${E6}`); await T.pressNow(g);
  await T.box(p).getByRole("button", { name: /SEND TO/ }).click(); await sleep(800);
  await T.box(g).getByRole("button", { name: /SEND TO/ }).click(); await sleep(1500);
  const e6 = norm(await T.box(g).innerText().catch(() => "")); await T.waitState(E6, ["sent"]);
  const e6n = T.sent157(ADA).length - n0 + T.sent157(GR).length - gn0; n0 = T.sent157(ADA).length;
  R("Edge case 6", /This campaign is already sending\./.test(e6) && e6n === 3, `Grace's box: "${e6.slice(-60)}"; emails ${e6n}`);
  // Edge 7
  const E7 = T.camp("Changed", T.segId()); await go(p, `/campaigns/${E7}`); await T.pressNow(p);
  await go(g, `/campaigns/${E7}`); await g.fill("#campaign-subject", "Changed by Grace {{First name | there}}"); await g.getByRole("button", { name: "[ SAVE ]" }).first().click(); await sleep(2000);
  await T.box(p).getByRole("button", { name: /SEND TO/ }).click(); await sleep(1500); const e7 = norm(await T.box(p).innerText());
  await T.shot(p, "edge7-after.jpg");
  R("Edge case 7", /This campaign changed since you opened the confirmation\. Check it again\./.test(e7) && q(`select state from campaigns where id=${E7}`) === "draft" && T.sent157(ADA).length === n0, `box "${e7.slice(-90)}"; state ${q(`select state from campaigns where id=${E7}`)}`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
