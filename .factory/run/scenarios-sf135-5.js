// SF-135 AI review scenario script (panel on a person/deal page; needs sf129-setup.sql and Robin Leftfake id 34 made non-private); run with NODE_PATH=/opt/playwright/node_modules
const L=require("/home/agent/repo/.factory/run/sf129-lib.js");const {chromium}=require("playwright");
const {q,go,norm}=L;const R=(n,m)=>console.log("## "+n+": "+m);
(async()=>{const b=await chromium.launch();
let p=await L.pageAs(b,"ada@barnacle.ai",{width:1440,height:900});
for(const id of [1,3,5,6]){await go(p,"/people/1?email=reply-all-"+id);R("replyall "+id,await p.locator('input[aria-label="Cc addresses"]').count()+" "+norm(await p.locator(".emailpanel .hd").first().innerText()));}
// drawer
await go(p,"/deals");await p.waitForTimeout(500);
const card=p.locator("[data-page]").first();await card.dblclick().catch(async()=>{});await p.waitForTimeout(1500);
R("drawer url",p.url());
const w=p.getByRole("link",{name:"[ WRITE EMAIL ]"});R("write email links",await w.count());
if(await w.count()){await w.first().click();await p.waitForTimeout(2500);R("after write",p.url()+" "+norm(await p.locator(".emailpanel .hd").first().innerText())+" folded="+await p.locator(".emailpanel.folded").count());await p.screenshot({path:"/tmp/cap/drawer.jpg",type:"jpeg",quality:70});}
// archived deal drawer
await go(p,"/deals/65");R("arch deal page write email",await p.getByRole("link",{name:"[ WRITE EMAIL ]"}).count());
await go(p,"/deals?deal=65");R("arch drawer",await p.getByRole("link",{name:"[ WRITE EMAIL ]"}).count());
// hidden record
await go(p,"/people/"+q("select id from persons where first_name='Gia'")+"?email=new");R("hidden",norm(await p.locator("body").innerText()).slice(0,60)+" panel="+await p.locator("aside.emailpanel").count());
// 25MB
await go(p,"/people/1");await p.locator(".attachpick summary").click();
require("fs").writeFileSync("/tmp/big.bin",Buffer.alloc(26*1024*1024-1000));
await p.setInputFiles('input[aria-label="Files to attach"]',"/tmp/big.bin");await p.waitForTimeout(6000);
R("25MB",JSON.stringify(await p.locator(".emailpanel .err,.emailpanel .tot,.emailpanel .attachlist").allInnerTexts()));
await p.fill("#email-subject","big");await p.getByRole("button",{name:"[ SEND ]"}).click();await p.waitForTimeout(1500);R("sent after big?",L.sent("ada@barnacle.ai").filter(m=>m.subject=="big").length);
// no gmail
const g=await L.pageAs(b,"grace@barnacle.ai");await go(g,"/people/1");R("grace",norm(await g.locator("aside.emailpanel").innerText())+" form="+await g.locator("#email-subject").count());
await g.screenshot({path:"/tmp/cap/nogmail.jpg",type:"jpeg",quality:70});
await b.close();})();
