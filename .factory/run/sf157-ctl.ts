// AI review helper (SF-157): reads and steers the development fake Gmail (.fake-gmail/state.json) shared with the app.
//   APP_ENV=development GMAIL_TOKEN_KEY=$(cat /tmp/gmail-token-key) npx tsx .factory/run/sf157-ctl.ts <op> [args]
// ops: sent <email> (sentMessages without attachment bytes) · refuseRecipient <addr> [on|off] [400|503] ·
//      refuseKeyAfterSends <email> <n> · refuseKey <email> · slowDown <seconds> <calls>
import { fakeGmail } from "@/server/gmail/fake-gmail";
const [op, a, b, c] = process.argv.slice(2);
const f = fakeGmail() as unknown as Record<string, any>;
let out: unknown = true;
if (op === "sent") out = f.sentMessages(a).map((m: any) => ({ ...m, attachments: m.attachments.length }));
else if (op === "refuseRecipient") f.refuseRecipient(a, b !== "off", c ? Number(c) : undefined);
else if (op === "refuseKeyAfterSends") f.refuseKeyAfterSends(a, Number(b));
else if (op === "refuseKey") f.refuseKey(a);
else if (op === "slowDown") f.slowDown(Number(a), Number(b));
else throw new Error("unknown op " + op);
console.log(JSON.stringify(out));
