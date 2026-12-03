// SF-157 AI review check (after part C): a teammate saves an unknown merge tag into the scheduled "Sched D", then the 5 Dec 10:31 check on :3001 sends it.
const T = require("./sf157-lib.js");
(async () => {
  const b = await T.chromium.launch();
  const p = await T.pageAs(b, "grace@barnacle.ai", { width: 1280, height: 800 });
  const id = Number(T.q("select id from campaigns where name='Sched D'"));
  await T.go(p, `/campaigns/${id}`);
  await p.fill("#campaign-subject", "Hello {{Bogus tag}}");
  await p.getByRole("button", { name: /SAVE/ }).first().click(); await T.sleep(2500);
  console.log("after save:", T.q(`select state, subject from campaigns where id=${id}`));
  console.log("cron:", T.cron3001("2026-12-05 10:31:00"));
  await T.sleep(8000);
  console.log("state:", T.q(`select state from campaigns where id=${id}`));
  const s = T.sent157("ada@barnacle.ai"); console.log(JSON.stringify(s.slice(-3).map(m => [m.to, m.subject])));
  await T.go(p, `/campaigns/${id}`); await T.shot(p, "review-sched-unknown-tag.jpg");
  await b.close();
})();
