// Real-browser regression test: local canvas/RAW processing and UI, no uploads.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const originalTsconfig = await readFile("tsconfig.json");
const profile = await mkdtemp(join(tmpdir(), "framedeck-image-test-"));
const port = 3113;
const app = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "dev", "--port", String(port)],
  {
    env: {
      ...process.env,
      FRAMEDECK_TEST_DIST_DIR: ".next-image-test",
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:1",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_local_test_only",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let logs = "";
app.stdout.on("data", (b) => (logs += b));
app.stderr.on("data", (b) => (logs += b));
let chrome, ws;
const failures = [];
const uploadRequests = [];
try {
  let ready = false;
  for (let i = 0; i < 150; i++) {
    try {
      if ((await fetch(`http://localhost:${port}/image-lab`)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await delay(150);
  }
  assert.ok(ready, logs);
  const chromePath =
    process.env.CHROME_BIN ||
    (process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "google-chrome");
  chrome = spawn(
    chromePath,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  chrome.on("error", (error) =>
    failures.push(`Chrome could not start: ${error.message}. Set CHROME_BIN.`),
  );
  let debugPort;
  for (let i = 0; i < 100; i++) {
    try {
      debugPort = Number(
        (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split(
          "\n",
        )[0],
      );
      break;
    } catch {}
    await delay(100);
  }
  assert.ok(
    debugPort,
    failures.join("\n") || "Chrome debugging port unavailable; set CHROME_BIN.",
  );
  const tabs = await (
    await fetch(`http://localhost:${debugPort}/json/list`)
  ).json();
  ws = new WebSocket(tabs.find((t) => t.type === "page").webSocketDebuggerUrl);
  await once(ws, "open");
  let sequence = 0;
  const pending = new Map();
  ws.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const item = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) item.reject(Error(JSON.stringify(message.error)));
      else item.resolve(message.result);
    } else if (message.method === "Runtime.exceptionThrown")
      failures.push(message.params.exceptionDetails.text);
    else if (
      message.method === "Network.requestWillBeSent" &&
      ["PUT", "POST"].includes(message.params.request.method)
    )
      uploadRequests.push(message.params.request.url);
  });
  const call = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const js = async (expression) => {
    const result = await call("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails)
      throw Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const wait = async (expression) => {
    for (let i = 0; i < 200; i++) {
      if (await js(expression)) return;
      await delay(80);
    }
    throw Error(`Timeout: ${expression}`);
  };
  await call("Runtime.enable");
  await call("Network.enable");
  await call("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await call("Page.navigate", { url: `http://localhost:${port}/image-lab` });
  await wait(
    "document.readyState === 'complete' && !!document.querySelector('#photo-input')",
  );
  await delay(1200);
  assert.equal(
    await js(
      "document.querySelector('input[name=upload-quality]:checked').value",
    ),
    "OPTIMISED",
  );
  await js(`(async()=>{
    window.fixtures={};
    window.hash=async blob=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))).map(b=>b.toString(16).padStart(2,'0')).join('');
    window.jpeg=async(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const ctx=c.getContext('2d');for(const [color,x,y] of [['red',0,0],['lime',w/2,0],['blue',0,h/2],['yellow',w/2,h/2]]){ctx.fillStyle=color;ctx.fillRect(x,y,w/2,h/2);}return await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',0.95));};
    window.raw=async(blob,orientation=1)=>{const jpeg=new Uint8Array(await blob.arrayBuffer());const offset=50;const bytes=new Uint8Array(offset+jpeg.length);const view=new DataView(bytes.buffer);bytes.set([73,73,42,0,8,0,0,0]);view.setUint16(8,3,true);[[0x112,3,orientation],[0x201,4,offset],[0x202,4,jpeg.length]].forEach(([tag,type,value],i)=>{const p=10+i*12;view.setUint16(p,tag,true);view.setUint16(p+2,type,true);view.setUint32(p+4,1,true);type===3?view.setUint16(p+8,value,true):view.setUint32(p+8,value,true);});bytes.set(jpeg,offset);return new Blob([bytes]);};
    const large=await jpeg(5000,2500),small=await jpeg(800,400);
    fixtures.large=new File([large],'large.jpg',{type:'image/jpeg'});
    fixtures.small=new File([small],'small.jpg',{type:'image/jpeg'});
    fixtures.rawSmall=new File([await raw(small)],'camera.ARW');
    fixtures.rawLarge=new File([await raw(large)],'camera-large.RAF');
    fixtures.embedded=small;
    const exif=new Uint8Array([255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0]);
    const oriented=new Blob([small.slice(0,2),exif,small.slice(2)],{type:'image/jpeg'});
    fixtures.originalRotated=new File([oriented],'rotated-original.JPG',{type:'image/jpeg'});
    fixtures.rawOwnExif=new File([await raw(oriented,3)],'own-exif.ARW');
    fixtures.empty=new File([],'empty.jpg',{type:'image/jpeg'});
    fixtures.oversized=new File([new Uint8Array(40*1024*1024+1)],'oversized.jpg',{type:'image/jpeg'});
    const c=document.createElement('canvas');c.width=600;c.height=300;c.getContext('2d').fillRect(0,0,600,300);
    fixtures.png=new File([await new Promise(r=>c.toBlob(r,'image/png'))],'extra.png',{type:'image/png'});
    fixtures.webp=new File([await new Promise(r=>c.toBlob(r,'image/webp'))],'extra.webp',{type:'image/webp'});
    fixtures.rawPng=new File([await raw(fixtures.png,6)],'embedded-png.ARW');
    for(let i=1;i<=8;i++)fixtures['orientation'+i]=new File([await raw(small,i)],'orientation-'+i+'.ARW');
    fixtures.broken=new File(['broken'],'broken.jpg',{type:'image/jpeg'});
    fixtures.missing=new File([new Uint8Array([73,73,42,0,8,0,0,0,0,0,0,0,0,0])],'no-preview.ARW');
  })()`);
  const choose = async (keys, quality = "OPTIMISED") => {
    await js(
      `{document.querySelector('input[value=${quality}]').click();const transfer=new DataTransfer();${JSON.stringify(keys)}.forEach(key=>transfer.items.add(fixtures[key]));document.querySelector('#photo-input').files=transfer.files;document.querySelector('#photo-input').dispatchEvent(new Event('change',{bubbles:true}));}`,
    );
    await wait(
      "!document.querySelector('#photo-input').disabled && document.querySelector('.lab-status').textContent.includes('photos ready')",
    );
    await wait(
      "[...document.querySelectorAll('.lab-image img')].every(img=>img.complete && img.naturalWidth>0)",
    );
    return await js(
      `(async()=>{const result=[];for(const section of document.querySelectorAll('section[aria-label^="Processing results for"]')){const cards=[];for(const card of section.querySelectorAll('.lab-asset')){const img=card.querySelector('img'), blob=await(await fetch(img.src)).blob();cards.push({title:card.querySelector('h2').textContent,width:Number(img.getAttribute('width')),height:Number(img.getAttribute('height')),hash:await hash(blob),filename:card.querySelector('a')?.download,size:blob.size});}result.push(cards);}return result;})()`,
    );
  };
  let results = await choose(["large"]);
  assert.deepEqual(
    results[0].map((c) => [c.width, c.height]),
    [
      [5000, 2500],
      [4000, 2000],
      [1920, 960],
      [320, 160],
    ],
  );
  assert.equal(results[0][1].title, "Master JPEG");
  assert.equal(results[0][1].filename, "large.jpg");
  console.log(
    "PASS Optimised default generates 4000px MASTER, 1920px PREVIEW and 320px THUMBNAIL",
  );
  results = await choose(["large", "rawSmall", "png", "webp"], "ORIGINAL");
  assert.equal(results.length, 4);
  assert.equal(results[0][1].title, "Original JPEG");
  assert.equal(results[0][1].hash, await js("hash(fixtures.large)"));
  assert.equal(results[0][1].width, 5000);
  for (const row of results.slice(1)) assert.equal(row[1].title, "Master JPEG");
  assert.equal(results[1][1].hash, await js("hash(fixtures.embedded)"));
  assert.equal(results[1][1].filename, "camera.jpg");
  console.log(
    "PASS mixed Original batch: JPEG bytes exact; RAW/PNG/WebP use masters; small embedded JPEG bytes exact",
  );
  const screenshot = await call("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
  });
  await writeFile(
    join(tmpdir(), "framedeck-image-master.png"),
    Buffer.from(screenshot.data, "base64"),
  );
  results = await choose(["originalRotated", "rawOwnExif"], "ORIGINAL");
  assert.equal(results[0][1].hash, await js("hash(fixtures.originalRotated)"));
  assert.equal(results[0][1].filename, "rotated-original.JPG");
  assert.deepEqual([results[0][1].width, results[0][1].height], [400, 800]);
  assert.deepEqual([results[1][1].width, results[1][1].height], [400, 800]);
  assert.equal(results[1][1].hash, await js("hash(fixtures.originalRotated)"));
  console.log(
    "PASS original JPEG EXIF and uppercase filename preserved; embedded EXIF overrides RAW container orientation",
  );
  results = await choose(["rawLarge", "small"]);
  assert.deepEqual([results[0][1].width, results[0][1].height], [4000, 2000]);
  assert.deepEqual([results[1][1].width, results[1][1].height], [800, 400]);
  console.log(
    "PASS large RAW downsizes to 4000px; small JPEG is never enlarged",
  );
  results=await choose(["rawPng"]);
  assert.deepEqual([results[0][1].width,results[0][1].height],[300,600]);
  console.log("PASS non-JPEG RAW preview fallback preserves orientation and generates a JPEG master");
  const expected = [
    ["R", "G", "B", "Y"],
    ["G", "R", "Y", "B"],
    ["Y", "B", "G", "R"],
    ["B", "Y", "R", "G"],
    ["R", "B", "G", "Y"],
    ["B", "R", "Y", "G"],
    ["Y", "G", "B", "R"],
    ["G", "Y", "R", "B"],
  ];
  for (let orientation = 1; orientation <= 8; orientation++) {
    results = await choose(["orientation" + orientation]);
    assert.deepEqual(
      [results[0][1].width, results[0][1].height],
      orientation < 5 ? [800, 400] : [400, 800],
    );
    const pixels = await js(
      `(async()=>{const image=await createImageBitmap(await(await fetch(document.querySelectorAll('.lab-asset img')[1].src)).blob());const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d');ctx.drawImage(image,0,0);const colors=[[.25,.25],[.75,.25],[.25,.75],[.75,.75]].map(([x,y])=>{const [r,g,b]=ctx.getImageData(Math.floor(x*c.width),Math.floor(y*c.height),1,1).data;return r>180&&g>180?'Y':r>g&&r>b?'R':g>b?'G':'B';});image.close();return colors;})()`,
    );
    assert.deepEqual(pixels, expected[orientation - 1]);
    if (orientation > 1)
      assert.equal(
        await js(
          `(async()=>{const bytes=new Uint8Array(await(await fetch(document.querySelectorAll('.lab-asset img')[1].src)).arrayBuffer());return hash(new Blob([bytes.slice(0,2),bytes.slice(38)]));})()`,
        ),
        await js("hash(fixtures.embedded)"),
      );
  }
  console.log(
    "PASS all eight inherited RAW orientations; metadata transfer preserves compressed JPEG pixels",
  );
  results = await choose(["broken", "missing", "empty", "oversized", "small"]);
  assert.equal(results.length, 1);
  assert.match(
    await js("document.querySelector('.lab-error').textContent"),
    /broken.jpg/,
  );
  assert.match(
    await js("document.querySelector('.lab-error').textContent"),
    /no-preview.ARW/,
  );
  assert.match(
    await js("document.querySelector('.lab-error').textContent"),
    /oversized.jpg/,
  );
  assert.match(
    await js("document.querySelector('.lab-error').textContent"),
    /empty.jpg/,
  );
  assert.equal(
    await js("document.documentElement.scrollWidth > innerWidth"),
    false,
  );
  await js("document.querySelector('.lab-clear').click()");
  assert.equal(await js("document.querySelectorAll('.lab-asset').length"), 0);
  assert.equal(uploadRequests.length, 0, JSON.stringify(uploadRequests));
  assert.deepEqual(failures, []);
  console.log(
    "PASS per-file errors/recovery, clearing, mobile layout and zero uploads",
  );
} catch (error) {
  console.error(logs.slice(-4000));
  throw error;
} finally {
  ws?.close();
  if (chrome && chrome.exitCode === null) {
    chrome.kill("SIGTERM");
    await once(chrome, "exit");
  }
  if (app.exitCode === null) {
    app.kill("SIGTERM");
    await once(app, "exit");
  }
  await writeFile("tsconfig.json", originalTsconfig);
  await rm(profile, { recursive: true, force: true });
}
