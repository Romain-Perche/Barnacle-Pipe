// SF-135 AI review scenario script (panel on a person/deal page; needs sf129-setup.sql and Robin Leftfake id 34 made non-private); run with NODE_PATH=/opt/playwright/node_modules
const L=require("/home/agent/repo/.factory/run/sf129-lib.js");const {chromium}=require("playwright");
const {q,go,norm}=L;
const R=(n,m)=>console.log("## "+n+": "+m);
const st=async p=>({h:norm(await p.locator(".emailpanel .hd").first().innerText().catch(()=>"-")),to:(await p.locator('.chips:has(input[aria-label="To addresses"]) .chip').allInnerTexts()).map(norm),cc:await p.locator('input[aria-label="Cc addresses"]').count(),subj:await p.inputValue("#email-subject").catch(()=>null),text:await p.inputValue("#email-text").catch(()=>null),quote:await p.locator("pre.quote").count(),atts:(await p.locator(".attachlist li").allInnerTexts()).map(norm)});
(async()=>{const b=await chromium.launch();const p=await L.pageAs(b,"ada@barnacle.ai",{width:1440,height:900});
for(const [n,u] of [["deal","/deals/1"],["org","/organisations/1"],["archperson","/people/54"],["archdeal","/deals/65"],["archorg-ok","/organisations/12"]]){await go(p,u);R(n,JSON.stringify({panel:await p.locator("aside.emailpanel").count(),...(await st(p)),wc:await p.locator(".withpanel").count()}));if(n=="deal")await p.screenshot({path:"/tmp/cap/deal.jpg",type:"jpeg",quality:70});}
await go(p,"/people/1");
const mp=L.q("select id from email_messages where subject='Fake proposal' order by id limit 1");
await go(p,"/people/1?email=reply-all-"+mp);R("replyall",JSON.stringify(await st(p)));
await p.locator(".emailpanel .discard").click();
await p.getByRole("button",{name:"Fold the email panel"}).click();await p.waitForTimeout(500);
await go(p,"/people/1");R("folded?",await p.locator("aside.emailpanel.folded").count());
await go(p,"/people/1?email=forward-"+mp);R("forward folded->",JSON.stringify(await st(p))+" folded="+await p.locator("aside.emailpanel.folded").count());
await p.screenshot({path:"/tmp/cap/fwd.jpg",type:"jpeg",quality:70});
// edge8 old address
await go(p,"/deals/1?email=new");R("?email=new",JSON.stringify(await st(p))+" url="+p.url());
await go(p,"/people/1?email=reply-"+L.q("select id from email_messages where subject='Fake proposal' order by id limit 1"));R("?email=reply",JSON.stringify(await st(p)));
await go(p,"/people/1?email=reply-99999");R("?email=reply bad",await p.locator(".emailpanel").innerText().then(norm).then(t=>t.slice(0,200)));
await p.locator(".emailpanel .discard,.emailpanel button:has-text('DISCARD')").first().click();await p.waitForTimeout(500);R("after discard missing",JSON.stringify(await st(p)));
// conversation
await go(p,"/emails/1");R("conv",norm(await p.locator("aside.emailpanel").innerText()));await p.screenshot({path:"/tmp/cap/conv.jpg",type:"jpeg",quality:70});
await p.getByRole("link",{name:"[ REPLY ]"}).first().click();await p.waitForTimeout(2000);
R("conv reply",JSON.stringify(await st(p)));
await p.fill("#email-text","conv reply text");await p.getByRole("button",{name:"[ SEND ]"}).click();await p.waitForTimeout(3500);await p.waitForLoadState("networkidle");
R("conv sent",norm(await p.locator("main").innerText()).match(/Email sent to[^.]*/)?.[0]+" | "+norm(await p.locator("aside.emailpanel").innerText()).slice(0,120));
// narrow
await p.setViewportSize({width:1100,height:800});await go(p,"/people/1");
R("narrow",JSON.stringify(await p.evaluate(()=>{const c=document.querySelector(".recordcols");const e=document.querySelector("aside.emailpanel").getBoundingClientRect();return{cols:getComputedStyle(c).gridTemplateColumns,panelLeft:e.left,panelW:e.width,docW:document.documentElement.scrollWidth}})));
await p.screenshot({path:"/tmp/cap/narrow.jpg",type:"jpeg",quality:70});
await b.close();})();
