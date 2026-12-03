// SF-157 AI review: "before" shots on the base branch (git worktree at /tmp/base on :3002, crm_base): the campaign edit page and the Campaigns table. BASE=http://localhost:3002 WS=… node this.
const L = require("./sf127-lib.js");
const CAP = (process.env.WS || "/tmp") + "/captures";
(async () => {
  const b = await L.chromium.launch();
  const p = await L.pageAs(b, "ada@barnacle.ai", { width: 1280, height: 800 });
  await L.go(p, "/campaigns");
  await p.screenshot({ path: `${CAP}/campaigns-table-before.jpg`, type: "jpeg", quality: 70 });
  const href = await p.locator('table a[href^="/campaigns/"]').first().getAttribute("href");
  await L.go(p, href);
  await p.screenshot({ path: `${CAP}/campaign-edit-before.jpg`, type: "jpeg", quality: 70 });
  console.log("before shots of", href);
  await b.close();
})();
