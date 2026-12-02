// SF-135 AI review scenario script (panel on a person/deal page; needs sf129-setup.sql and Robin Leftfake id 34 made non-private); run with NODE_PATH=/opt/playwright/node_modules
const L=require("/home/agent/repo/.factory/run/sf129-lib.js");const {chromium}=require("playwright");
const {q,go,norm}=L;const R=(n,m)=>console.log("## "+n+": "+m);
(async()=>{const b=await chromium.launch();
let p=await L.pageAs(b,"ada@barnacle.ai",{width:1440,height:900});
await go(p,"/deals?open=1");
const w=p.getByRole("link",{name:"[ WRITE EMAIL ]"});R("write email links",await w.count());
await p.screenshot({path:"/tmp/cap/drawer0.jpg",type:"jpeg",quality:70});
await w.first().click();await p.waitForTimeout(3000);R("after write",p.url()+" "+norm(await p.locator(".emailpanel .hd").first().innerText()));
await go(p,"/deals?open=65");R("arch drawer",await p.getByRole("link",{name:"[ WRITE EMAIL ]"}).count()+" "+p.url());
await b.close();})();
