// SF-157 AI review part A: US1 scenarios 1-4, 6, 9 and US2 scenarios 1-5 on "December update" (Ada, fake Gmail).
const T = require("./sf157-lib.js");
const { q, norm, go, R, sleep } = T;
(async () => {
  const b = await T.chromium.launch();
  const p = await T.pageAs(b, "ada@barnacle.ai", { width: 1280, height: 800 });
  const id = Number(q("select id from campaigns where name='December update'"));
  const ADA = "ada@barnacle.ai";
  // US1 1
  await go(p, `/campaigns/${id}`);
  await T.pickSegment(p, "Sales open");
  await go(p, "/campaigns"); await go(p, `/campaigns/${id}`);
  const sel = await T.sendSec(p).locator('select[name="segmentId"] option:checked').innerText();
  const sec = norm(await T.sendSec(p).innerText());
  R("US1 scenario 1", sel === "Sales open" && sec.includes("Reaches 3 people now. Recipients are worked out when the campaign is sent, so this number can change."), `picked "${sel}"; section: ${sec.slice(0, 300)}`);
  await T.shot(p, "us1-1-after.jpg");
  // US2 3: no preview person
  const before = T.sent157(ADA).length;
  await T.sendSec(p).getByRole("button", { name: "[ SEND ME A TEST ]" }).click(); await sleep(1500);
  const m3 = norm(await T.sendSec(p).innerText());
  R("US2 scenario 3", m3.includes("Choose a person to preview first.") && T.sent157(ADA).length === before, `message present: ${m3.includes("Choose a person to preview first.")}; sent ${before} → ${T.sent157(ADA).length}`);
  // US2 1 + 5: pick Fake Person One, type an unsaved subject, send a test
  const leftBefore = (sec.match(/([\d,]+) campaign emails left/) || [])[1];
  await p.fill('input[aria-label="Type part of a name or email address"]', "Person One");
  await p.locator(".preview-picker button", { hasText: "Fake Person One" }).first().click(); await sleep(1500);
  await p.fill("#campaign-subject", "UNSAVED subject {{First name}}"); await sleep(300);
  const savedOnly = norm(await T.sendSec(p).innerText()).includes("Only saved changes are sent.");
  await T.sendSec(p).getByRole("button", { name: "[ SEND ME A TEST ]" }).click(); await sleep(3000);
  const tn = norm(await T.sendSec(p).locator(".notice").allInnerTexts().then((a) => a.join(" | ")));
  const all = T.sent157(ADA); const t = all[all.length - 1];
  R("US2 scenario 1", all.length === before + 1 && t.subject === "[TEST] What's new, Fake" && !t.to.includes(",") && /ada@barnacle\.ai/.test(JSON.stringify(t.to)) && !(t.cc || "").length && !(t.bcc || []).length && tn.includes("Test sent to ada@barnacle.ai"), `notice "${tn}"; test to ${JSON.stringify(t.to)} subject "${t.subject}"`);
  await T.shot(p, "us2-1-after.jpg");
  R("US2 scenario 5", !t.subject.includes("UNSAVED") && tn.includes("Only saved changes are sent.") && savedOnly, `test subject "${t.subject}" (typed but unsaved "UNSAVED…"); notice "${tn}"; dirty line shown ${savedOnly}`);
  const href = (t.html.match(/href="([^"]*)"[^>]*>[^<]*[Uu]nsubscribe/) || t.html.match(/<a[^>]*href="([^"]*)"[^>]*>/g) || [])[1];
  const p1 = Number(q("select id from persons where last_name='Person One'"));
  R("US2 scenario 4", !t.listUnsubscribe && !t.listUnsubscribePost && !/\/unsubscribe\//.test(t.html) && !/\/unsubscribe\//.test(t.text) && q(`select consent from persons where id=${p1}`) === "subscribed", `List-Unsubscribe ${t.listUnsubscribe ?? "none"}; unsubscribe href "${href}"; text tail "${t.text.slice(-80)}"; consent ${q(`select consent from persons where id=${p1}`)}`);
  // reload (discard unsaved), US2 2
  await go(p, `/campaigns/${id}`);
  const sec2 = norm(await T.sendSec(p).innerText());
  const left2 = (sec2.match(/([\d,]+) campaign emails left/) || [])[1];
  const st2 = await T.statusOf(p, "December update");
  await go(p, `/campaigns/${id}`);
  // US1 2
  const sentBefore = T.sent157(ADA).length;
  await T.pressNow(p);
  const bx = norm(await T.box(p).innerText());
  await T.shot(p, "us1-2-after.jpg");
  R("US2 scenario 2", left2 === leftBefore && /Draft/i.test(st2) && bx.includes("1000 campaign emails will be left") === false && bx.includes("997"), `left before test ${leftBefore}, after ${left2}; table row "${st2}"; box mentions 997: ${bx.includes("997")}`);
  R("US1 scenario 2", bx.includes('Send "December update" to 3 people now?') && bx.includes("Sales open") && bx.includes("people who unsubscribe or are archived before their email goes are left out") && bx.includes("Ada Fake <ada@barnacle.ai>") && bx.includes("997 campaign emails will be left") && T.sent157(ADA).length === sentBefore && q(`select state from campaigns where id=${id}`) === "draft", `box: ${bx}`);
  // US1 3
  await T.box(p).getByRole("button", { name: "[ SEND TO 3 PEOPLE ]" }).click();
  const st = await T.waitState(id, ["sent", "stopped"]);
  await sleep(2500);
  const hdr = norm(await p.locator("main").innerText()).slice(0, 400);
  await T.shot(p, "us1-3-after.jpg");
  const row = await T.statusOf(p, "December update");
  const msgs = T.sent157(ADA).slice(sentBefore);
  const tos = msgs.map((m) => String(m.to));
  R("US1 scenario 3", st === "sent" && /Sent · \d+ \w+ 2026 · 3 sent · 0 failed/i.test(row) && msgs.length === 3 && msgs.every((m) => !String(m.to).includes(",") && !(m.cc || "").length && !(m.bcc || []).length) && new Set(tos).size === 3, `state ${st}; row "${row}"; page "${hdr.slice(0, 200)}"; new sent ${msgs.length} to ${tos.join(" | ")}`);
  await go(p, "/dev/fake-gmail"); await T.shot(p, "us1-4-mailbox.jpg");
  const one = msgs.find((m) => /fake.person.one/.test(JSON.stringify(m.to)));
  R("US1 scenario 4", one && one.subject === "What's new, Fake" && /Ada Fake/.test(one.from) && /ada@barnacle\.ai/.test(one.from) && /^<?http:\/\/localhost:3000\/unsubscribe\/[0-9a-f]{64}\/one-click>?$/.test(one.listUnsubscribe) && one.listUnsubscribePost === "List-Unsubscribe=One-Click", one ? `subject "${one.subject}", from "${one.from}", List-Unsubscribe "${one.listUnsubscribe}", Post "${one.listUnsubscribePost}"` : "no email to One");
  const two = msgs.find((m) => /fake.person.two/.test(JSON.stringify(m.to)));
  const p2 = Number(q("select id from persons where last_name='Person Two'"));
  const link = (two.html.match(/href="(http:\/\/localhost:3000\/unsubscribe\/[0-9a-f]{64})"/) || [])[1];
  const pre = (two.html.match(/<div style="display:none[^>]*>([^<]*)<\/div>/) || [])[1];
  const last = two.html.lastIndexOf("/unsubscribe/") > two.html.length * 0.5;
  await p.goto(link); await p.waitForLoadState("networkidle");
  await p.getByRole("button", { name: "[ UNSUBSCRIBE ]" }).click(); await p.waitForLoadState("networkidle"); await sleep(800);
  await go(p, `/people/${p2}`);
  const pt = norm(await p.locator("main").innerText());
  await T.shot(p, "us1-6-after.jpg");
  R("US1 scenario 6", /Consent\s*Unsubscribed/i.test(pt) && pre === "Hi Fake Person Two, the December news" && last, `link ${link}; consent on page ${(pt.match(/Consent\s*\w+/i) || [])[0]}; preheader "${pre}"; link in last half ${last}`);
  // US1 9: the sync copies the campaign emails
  T.cron(); await sleep(1500);
  await go(p, `/people/${p1}`);
  const tl = norm(await p.getByRole("region", { name: "Timeline" }).innerText());
  const page1 = norm(await p.locator("main").innerText());
  const n = (tl.match(/What's new, Fake/g) || []).length;
  await T.shot(p, "us1-9-after.jpg");
  R("US1 scenario 9", n === 1 && /EMAIL/.test(tl) && /Last contacted\s*\S/i.test(page1), `timeline mentions subject ${n}x; last contacted "${(page1.match(/Last contacted\s*[^A-Z]*\S+ \S+ \S+/i) || [])[0]}"; timeline head "${tl.slice(0, 200)}"`);
  q(`update persons set consent='subscribed' where id=${p2}`);
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
