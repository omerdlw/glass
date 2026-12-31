import fs from "node:fs";
const [,, url, out, w="760", h="420", wait="2500"] = process.argv;
const pages = await (await fetch("http://localhost:9333/json")).json();
const page = pages.find(p=>p.type==="page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r=>ws.onopen=r);
let id=0; const pend=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m.result);pend.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
await send("Emulation.setDeviceMetricsOverride",{width:+w,height:+h,deviceScaleFactor:+(process.env.DSF||2),mobile:false});
await send("Page.navigate",{url});
await new Promise(r=>setTimeout(r,+wait));
if (process.env.EVAL) { const r=await send("Runtime.evaluate",{expression:process.env.EVAL,awaitPromise:true,returnByValue:true}); console.log(JSON.stringify(r.result?.value)); await new Promise(r=>setTimeout(r,800)); }
const shot=await send("Page.captureScreenshot",{format:"png"});
fs.writeFileSync(out,Buffer.from(shot.data,"base64"));
ws.close(); process.exit(0);
