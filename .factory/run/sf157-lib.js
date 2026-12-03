// SF-157 AI review helpers (campaign sending). Data: `psql crm_dev -f .factory/run/sf157-setup.sql` after reset-db.sh.
// Run scripts with NODE_PATH=/opt/playwright/node_modules from the repo root; screenshots go to $WS/captures.
const L = require("./sf129-lib.js");
const { execFileSync } = require("child_process");
const CAP = (process.env.WS || "/tmp") + "/captures";
const ctl157 = (...a) => JSON.parse(execFileSync("npx", ["tsx", ".factory/run/sf157-ctl.ts", ...a], { cwd: L.ROOT, env: L.ENV, encoding: "utf8" }).trim().split("\n").pop());
const sent157 = (email) => ctl157("sent", email);
const cron = () => execFileSync("curl", ["-s", "-H", "authorization: Bearer fake-cron-secret-0123456789", L.BASE + "/cron/gmail"], { encoding: "utf8" });
// A copy of "December update" under a new name (segment id optional); returns its id.
const camp = (name, seg = null) => Number(L.q(`insert into campaigns (name, sender_name, reply_to, subject, preview_text, content_kind, blocks, merge_links, created_by, updated_by, segment_id) select '${name}', sender_name, reply_to, subject, preview_text, content_kind, blocks, merge_links, 1, 1, ${seg ?? "null"} from campaigns where name='December update' returning id`).split("\n")[0]);
const segId = (n = "Sales open") => Number(L.q(`select id from segments where name='${n}'`));
const shot = (p, f) => p.screenshot({ path: `${CAP}/${f}`, type: "jpeg", quality: 70 });
const sendSec = (p) => p.locator('section.send-section');
const box = (p) => p.locator('.send-confirm');
async function pickSegment(p, name) { await sendSec(p).locator('select[name="segmentId"]').selectOption({ label: name }); await p.waitForTimeout(1500); await p.waitForLoadState("networkidle"); }
async function pressNow(p) { await sendSec(p).getByRole("button", { name: "[ SEND NOW ]" }).click(); await p.waitForTimeout(1500); }
async function waitState(id, states, ms = 60000) { const t = Date.now(); while (Date.now() - t < ms) { const s = L.q(`select state from campaigns where id=${id}`); if (states.includes(s)) return s; await L.sleep(500); } return L.q(`select state from campaigns where id=${id}`); }
async function statusOf(p, name) { await L.go(p, "/campaigns"); const r = p.locator("tr", { hasText: name }).first(); return (await r.count()) ? L.norm(await r.innerText()) : null; }
module.exports = { ...L, CAP, ctl157, sent157, cron, camp, segId, shot, sendSec, box, pickSegment, pressNow, waitState, statusOf };
// Opens the campaign, picks the segment, [ SEND NOW ] and confirms; returns the box text.
module.exports.sendUI = async function sendUI(p, id, seg) {
  await L.go(p, `/campaigns/${id}`);
  if (seg) await module.exports.pickSegment(p, seg);
  await module.exports.pressNow(p);
  const t = L.norm(await module.exports.box(p).innerText());
  await module.exports.box(p).getByRole("button", { name: /SEND TO/ }).click();
  await L.sleep(1500);
  return t;
};
module.exports.reconnect = async function reconnect(p) {
  await L.go(p, "/settings");
  await Promise.all([p.waitForURL(/fake-google\/gmail/), p.locator('section[aria-label="Gmail"] button', { hasText: /CONNECT GMAIL/ }).first().click()]);
  await Promise.all([p.waitForURL(/\/settings(\?|$)/), p.click("text=[ ALLOW ]")]); await p.waitForLoadState("networkidle");
};
module.exports.toOf = (msgs, re) => msgs.filter((m) => re.test(String(m.to)));
// Fills Date (UK) / Time of the // SEND section, [ SCHEDULE ], then confirms in the box (when one opens). Returns
// { box, err } texts. cron3001() runs the 15-minute check on the faketime app (start-faketime-app.sh, clock /tmp/ft-time).
module.exports.scheduleUI = async function scheduleUI(p, id, seg, date, time, confirm = true) {
  await L.go(p, `/campaigns/${id}`);
  if (seg) await module.exports.pickSegment(p, seg);
  const s = module.exports.sendSec(p);
  await s.locator('form.send-row input[name="date"]').fill(date); await s.locator('form.send-row input[name="time"]').fill(time);
  await s.getByRole("button", { name: "[ SCHEDULE ]" }).click(); await L.sleep(1500);
  const has = await module.exports.box(p).count();
  const out = { box: has ? L.norm(await module.exports.box(p).innerText()) : null, err: L.norm((await s.locator(".ferr").allInnerTexts()).join(" | ")) };
  if (has && confirm) { await module.exports.box(p).locator("button", { hasText: "[ SCHEDULE ]" }).click(); await L.sleep(1500); await p.waitForLoadState("networkidle"); }
  return out;
};
module.exports.cron3001 = (at) => { require("fs").writeFileSync("/tmp/ft-time", "@" + at + "\n"); return execFileSync("curl", ["-s", "-w", "%{http_code}", "-H", "authorization: Bearer fake-cron-secret-0123456789", "http://localhost:3001/cron/gmail"], { encoding: "utf8" }); };
