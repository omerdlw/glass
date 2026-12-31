import fs from "node:fs";
const variants = JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
const outDir = process.argv[3]; fs.mkdirSync(outDir,{recursive:true});
const pages = await (await fetch("http://localhost:9333/json")).json();
const page = pages.find(p=>p.type==="page");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise(r=>ws.onopen=r);
let id=0; const pend=new Map();
ws.onmessage=e=>{const m=JSON.parse(e.data); if(m.id&&pend.has(m.id)){pend.get(m.id)(m.result);pend.delete(m.id)}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend.set(i,r);ws.send(JSON.stringify({id:i,method,params}))});
await send("Emulation.setDeviceMetricsOverride",{width:402,height:874,deviceScaleFactor:3,mobile:false});
await send("Page.navigate",{url:"http://localhost:8765/probe2.html?v="+encodeURIComponent(JSON.stringify(variants))});
await new Promise(r=>setTimeout(r,2500));
const clips={c:{x:13,y:473,width:134,height:134},p:{x:193,y:493,width:104,height:62}};
for (let i=0;i<variants.length;i++){
  await send("Runtime.evaluate",{expression:`show(${i})`});
  await new Promise(r=>setTimeout(r,450));
  for (const k of ["c","p"]) {
    const s=await send("Page.captureScreenshot",{format:"png",clip:{...clips[k],scale:3}});
    fs.writeFileSync(`${outDir}/${k}${i}.png`,Buffer.from(s.data,"base64"));
  }
}
ws.close(); process.exit(0);
