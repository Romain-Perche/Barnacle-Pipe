// SF-157 AI review part G (after part C; needs :3001): US3 scenario 8 — a teammate saves an unknown merge tag into a scheduled campaign; at its start it is Stopped, nothing sent, no [ RESUME ], [ DUPLICATE ] gives a fixable Draft.
const T = require("./sf157-lib.js");
const { q, norm, go, R, sleep } = T;
(async () => {
  const b = await T.chromium.launch();
  const ada = await T.pageAs(b, "ada@barnacle.ai", { width: 1280, height: 800 });
  const bob = await T.pageAs(b, "grace@barnacle.ai", { width: 1280, height: 800 });
  q("delete from campaigns where name in ('Sched T', 'Copy of Sched T')"); const id = T.camp("Sched T");
  const sch = await T.scheduleUI(ada, id, "Sales open", "2026-12-04", "09:30");
  const st0 = q(`select state from campaigns where id=${id}`);
  await go(bob, `/campaigns/${id}`);
  await bob.fill("#campaign-subject", "Hello {{Bogus tag}}");
  await bob.getByRole("button", { name: /SAVE/ }).first().click(); await sleep(2500);
  const saved = q(`select state || '|' || subject from campaigns where id=${id}`);
  const n0 = T.sent157("ada@barnacle.ai").length;
  const c = T.cron3001("2026-12-04 09:31:00"); await sleep(4000);
  const sent = T.sent157("ada@barnacle.ai").slice(n0).filter((m) => /Bogus|^Hello/.test(m.subject)); // only Sched T: Sched D (5 Dec 10:30) is not due yet
  const row = await T.statusOf(ada, "Sched T");
  const rowBob = await T.statusOf(bob, "Sched T");
  await go(ada, `/campaigns/${id}`);
  const pageAda = norm(await ada.locator("main").innerText());
  await T.shot(ada, "us3-8-after.jpg");
  const rcp = q(`select count(*) from campaign_recipients where campaign_id=${id}`);
  // [ DUPLICATE ] → a Draft that saves with a fixed subject
  await ada.getByRole("button", { name: /DUPLICATE/ }).first().click(); await ada.waitForURL((u) => !u.pathname.endsWith(`/${id}`), { timeout: 15000 }); await sleep(1500);
  const copyId = Number(ada.url().match(/campaigns\/(\d+)/)[1]);
  await ada.fill("#campaign-subject", "Hello {{First name | there}}");
  await ada.getByRole("button", { name: /SAVE/ }).first().click(); await sleep(2500);
  const copy = q(`select state || '|' || name || '|' || subject from campaigns where id=${copyId}`);
  const copySend = norm(await T.sendSec(ada).innerText()).includes("[ SEND NOW ]");
  R("US3 scenario 8",
    st0 === "scheduled" && /Bogus/.test(saved) && sent.length === 0 && rcp === "0" &&
      /Stopped · It had unknown merge tags when it was due\./i.test(row) && !/RESUME/.test(row) && !/RESUME/.test(rowBob) && !/RESUME/.test(pageAda) &&
      /^draft\|Copy of Sched T\|Hello \{\{First name \| there\}\}$/.test(copy) && copySend,
    `scheduled: ${st0} (${sch.err || "ok"}); after Grace's save: ${saved}; check ${c}: ${sent.length} emails, ${rcp} recipient rows; Ada row "${row}"; Grace row "${rowBob}"; RESUME on page: ${/RESUME/.test(pageAda)}; copy ${copy}, SEND NOW shown ${copySend}`);
  await b.close();
})();
