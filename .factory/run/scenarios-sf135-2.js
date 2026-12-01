// SF-135 AI review scenario script (panel on a person/deal page; needs sf129-setup.sql and Robin Leftfake id 34 made non-private); run with NODE_PATH=/opt/playwright/node_modules
const L=require("/home/agent/repo/.factory/run/sf129-lib.js");const {chromium}=require("playwright");
const {q,go,norm}=L;
const R=(n,m)=>console.log("## "+n+": "+m);
(async()=>{const b=await chromium.launch();const p=await L.pageAs(b,"ada@barnacle.ai",{width:1440,height:900});
const P="/people/34";
await go(p,P);
// US1.3 send
await p.fill("#email-subject","Fake follow-up"); await p.fill("#email-text","Hello Robin");
// US1.6 add note while typed
await p.fill("textarea[name=text]:not(#email-text), textarea[placeholder^='Write a note']","a note from review").catch(e=>R("note fill",e.message.slice(0,80)));
await p.getByRole("button",{name:"[ ADD NOTE ]"}).click(); await p.waitForLoadState("networkidle"); await p.waitForTimeout(1500);
R("US1.6 after note",JSON.stringify([await p.inputValue("#email-subject"),await p.inputValue("#email-text")]));
const more=p.getByRole("link",{name:/more/i}).or(p.getByRole("button",{name:/more/i}));
R("more count",await more.count());
if(await more.count()){await more.first().click();await p.waitForLoadState("networkidle");await p.waitForTimeout(1000);R("US1.6 after more",JSON.stringify([await p.inputValue("#email-subject"),await p.inputValue("#email-text")]));}
// fold
await p.screenshot({path:"/tmp/cap/typed.jpg",type:"jpeg",quality:70});
await p.getByRole("button",{name:"Fold the email panel"}).click();await p.waitForTimeout(800);
R("fold width",(await p.locator("aside.emailpanel").boundingBox()).width);
await p.screenshot({path:"/tmp/cap/folded.jpg",type:"jpeg",quality:70});
await p.reload();await p.waitForLoadState("networkidle");R("folded after reload",await p.locator("aside.emailpanel.folded").count());
await go(p,"/people/1");R("folded other page",await p.locator("aside.emailpanel.folded").count());
await go(p,P);
await p.getByRole("button",{name:"Unfold the email panel"}).click();await p.waitForTimeout(500);
R("unfolded, text kept",JSON.stringify([await p.inputValue("#email-subject"),await p.inputValue("#email-text")]));
await p.fill("#email-subject","Fake follow-up"); await p.fill("#email-text","Hello Robin");
// leave guard
let dlg=null;p.once("dialog",async d=>{dlg=d.message();await d.dismiss();});
await p.getByRole("link",{name:/^deals$/i}).click();await p.waitForTimeout(800);
R("leave dialog",dlg+" url="+p.url());
// send
await p.getByRole("button",{name:"[ SEND ]"}).dblclick();await p.waitForLoadState("networkidle");await p.waitForTimeout(3000);
R("notice",norm(await p.locator("main").innerText()).match(/Email sent to[^.]*\.?/)?.[0]);
R("after send form",JSON.stringify([await p.inputValue("#email-subject"),await p.inputValue("#email-text"),await p.locator(".emailpanel .chip").allInnerTexts()]));
R("timeline entry",await p.getByRole("region",{name:"Timeline"}).locator(".subj",{hasText:"Fake follow-up"}).count());
R("sent count",L.sent("ada@barnacle.ai").filter(m=>m.subject=="Fake follow-up").length);
await p.screenshot({path:"/tmp/cap/sent.jpg",type:"jpeg",quality:70});
// Cc
await p.getByRole("button",{name:"Cc",exact:true}).click();
R("cc focused",await p.evaluate(()=>document.activeElement?.getAttribute("aria-label")));
R("Cc link gone",await p.locator(".emailpanel button.btn.link",{hasText:/^Cc$/}).count());
await p.getByRole("button",{name:"Bcc",exact:true}).click();
R("bcc focused",await p.evaluate(()=>document.activeElement?.getAttribute("aria-label")));
// chips
const ti=p.locator('input[aria-label="To addresses"]');
for(const [t,k] of [["a1@x.test","Enter"],["a2@x.test",","],["a3@x.test",";"],["a4@x.test"," "]]){await ti.fill(t);await ti.press(k==" "?"Space":k);}
await ti.fill("b1@x.test, b2@x.test;b3@x.test");await ti.press("Enter");
R("chips",JSON.stringify((await p.locator('.chips:has(input[aria-label="To addresses"]) .chip').allInnerTexts()).map(norm)));
// paperclip
await p.locator(".attachpick summary").click();
R("clip menu",norm(await p.locator(".attachpick").innerText()));
// refusals
await p.fill("#email-subject","");await p.getByRole("button",{name:"[ SEND ]"}).click();await p.waitForTimeout(1500);
R("refusal",JSON.stringify(await p.locator(".emailpanel .err, .emailpanel .notice").allInnerTexts()));
R("formatting btns",await p.locator(".emailpanel button",{hasText:/bold|italic/i}).count());
await b.close();})();
