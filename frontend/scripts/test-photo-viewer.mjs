// Real browser against isolated Auth/PostgREST/R2 fixtures. No hosted data touched.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export async function testPhotoViewer({
  base,
  cookies,
  projectId,
  photoId,
  originalId,
}) {
  const profile = await mkdtemp(join(tmpdir(), "framedeck-viewer-"));
  const chrome = spawn(
    process.env.CHROME_BIN ||
      (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : "google-chrome"),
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
  let ws;
  let browserError;
  chrome.on("error", (error) => {
    browserError = error;
  });
  try {
    let port;
    for (let i = 0; i < 100; i++) {
      try {
        port = Number(
          (await readFile(join(profile, "DevToolsActivePort"), "utf8")).split(
            "\n",
          )[0],
        );
        break;
      } catch {
        if (browserError) throw browserError;
        await delay(100);
      }
    }
    assert.ok(port, "Chrome unavailable; set CHROME_BIN.");
    const tabs = await (
      await fetch(`http://localhost:${port}/json/list`)
    ).json();
    ws = new WebSocket(
      tabs.find((tab) => tab.type === "page").webSocketDebuggerUrl,
    );
    await once(ws, "open");
    let sequence = 0;
    const pending = new Map(),
      traffic = [],
      exceptions = [],
      held = [];
    let holdPreview = true,
      holdFull = true,
      failOriginal = false;
    const call = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++sequence;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    ws.addEventListener("message", ({ data }) => {
      const message = JSON.parse(data);
      if (message.id) {
        const request = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) request.reject(Error(JSON.stringify(message.error)));
        else request.resolve(message.result);
      } else if (message.method === "Runtime.exceptionThrown")
        exceptions.push(message.params.exceptionDetails.text);
      else if (message.method === "Network.requestWillBeSent")
        traffic.push(message.params.request.url);
      else if (message.method === "Fetch.requestPaused") {
        const { requestId, request } = message.params;
        const path = new URL(request.url).pathname;
        if (path.endsWith("/original.jpg") && failOriginal)
          void call("Fetch.failRequest", { requestId, errorReason: "Failed" });
        else if (
          (path.endsWith("/preview.jpg") && holdPreview) ||
          (/\/(master|original)\.jpg$/.test(path) && holdFull)
        )
          held.push({ requestId, path });
        else void call("Fetch.continueRequest", { requestId });
      }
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
        await delay(50);
      }
      throw Error(`Timeout: ${expression}`);
    };
    const key = async (name, code) => {
      for (const type of ["keyDown", "keyUp"])
        await call("Input.dispatchKeyEvent", {
          type,
          key: name,
          code,
          text: code === "Enter" && type === "keyDown" ? "\r" : undefined,
          windowsVirtualKeyCode: code === "Enter" ? 13 : 27,
        });
    };
    const release = async (suffix) => {
      for (const request of [...held])
        if (request.path.endsWith(suffix)) {
          held.splice(held.indexOf(request), 1);
          await call("Fetch.continueRequest", { requestId: request.requestId });
        }
    };
    // IDs are attached to cards so keyboard and duplicate filenames target the right photo.
    const card = (id) => `[data-photo-id="${id}"] .photo-open`;
    await call("Runtime.enable");
    await call("Network.enable");
    await call("Network.setCookies", {
      cookies: cookies.map(([name, value]) => ({
        name,
        value,
        url: base,
        path: "/",
      })),
    });
    await call("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await call("Fetch.enable", {
      patterns: [
        { urlPattern: "*/framedeck-test/photos/*", requestStage: "Request" },
      ],
    });
    await call("Page.navigate", {
      url: `${base}/dashboard/projects/${projectId}`,
    });
    await wait(
      `document.readyState === 'complete' && document.querySelector('${card(photoId)} img')?.naturalWidth > 0`,
    );
    await delay(800);
    assert.equal(
      traffic.filter((url) => /\/(master|original)\.jpg/.test(url)).length,
      0,
      "Grid must not download full assets",
    );
    await js(`document.querySelector('${card(photoId)}').click()`);
    await wait(
      `document.querySelector('.photo-view-dialog[open] img')?.dataset.quality === 'THUMBNAIL'`,
    );
    assert.equal(
      traffic.filter((url) => /\/(master|original)\.jpg/.test(url)).length,
      0,
      "Full file must wait for preview",
    );
    const stageSize = await js(
      `document.querySelector('.photo-view-stage').getBoundingClientRect().height`,
    );
    holdPreview = false;
    await release("/preview.jpg");
    await wait(
      `document.querySelector('.photo-view-dialog[open] img')?.dataset.quality === 'PREVIEW'`,
    );
    await delay(200);
    assert.equal(
      await js(
        `document.querySelector('.photo-view-dialog[open] img')?.dataset.quality`,
      ),
      "PREVIEW",
      "Preview must remain while full image stalls",
    );
    holdFull = false;
    await release("/master.jpg");
    await wait(
      `document.querySelector('.photo-view-dialog[open] img')?.dataset.quality === 'FULL'`,
    );
    assert.equal(
      await js(
        `document.querySelector('.photo-view-stage').getBoundingClientRect().height`,
      ),
      stageSize,
      "Image upgrades must not shift layout",
    );
    assert.equal(
      traffic.filter((url) => url.includes("/assets?")).length,
      0,
      "Fresh page grants must avoid click-time API requests",
    );
    await key("Escape", "Escape");
    await wait(`!document.querySelector('.photo-view-dialog[open]')`);
    await js(`document.querySelector('${card(photoId)}').focus()`);
    await key("Enter", "Enter");
    await wait(`!!document.querySelector('.photo-view-dialog[open]')`);
    await key("Escape", "Escape");
    await wait(`!document.querySelector('.photo-view-dialog[open]')`);
    assert.equal(
      traffic.filter((url) => url.includes(`/${originalId}/original.jpg`))
        .length,
      0,
      "Nearby preloading must not fetch Original JPEGs",
    );
    failOriginal = true;
    await js(`document.querySelector('${card(originalId)}').click()`);
    await wait(
      `!!document.querySelector('.photo-view-dialog[open] [role=alert]')`,
    );
    assert.equal(
      await js(
        `document.querySelector('.photo-view-dialog[open] img').dataset.quality`,
      ),
      "PREVIEW",
      "Failed full image must preserve the preview",
    );
    failOriginal = false;
    await js(
      `document.querySelector('.photo-view-dialog[open] .button').click()`,
    );
    await wait(
      `document.querySelector('.photo-view-dialog[open] img')?.dataset.quality === 'FULL'`,
    );
    await key("Escape", "Escape");
    // Expired grants renew through the protected endpoint, rather than reusing stale URLs.
    await js(
      `window.realNow = Date.now; Date.now = () => window.realNow() + 190000; document.querySelector('${card(photoId)}').click()`,
    );
    await wait(
      `document.querySelector('.photo-view-dialog[open] img')?.dataset.quality === 'FULL'`,
    );
    assert.ok(
      traffic.some((url) =>
        url.includes(`/photos/${photoId}/assets?type=PREVIEW`),
      ),
    );
    await js(`Date.now = window.realNow`);
    await key("Escape", "Escape");
    // Close while preview is delayed: it must not fetch a full image or reopen later.
    await call("Network.clearBrowserCache");
    holdPreview = true;
    await call("Page.reload");
    await wait(
      `document.readyState === 'complete' && !!document.querySelector('${card(photoId)}')`,
    );
    await delay(500);
    const before = traffic.filter((url) =>
      url.includes(`/${photoId}/master.jpg`),
    ).length;
    await js(`document.querySelector('${card(photoId)}').click()`);
    await wait(
      `document.querySelector('.photo-view-dialog[open] img')?.dataset.quality === 'THUMBNAIL'`,
    );
    await key("Escape", "Escape");
    holdPreview = false;
    await release("/preview.jpg");
    await delay(500);
    assert.equal(
      await js(`!!document.querySelector('.photo-view-dialog[open]')`),
      false,
    );
    assert.equal(
      traffic.filter((url) => url.includes(`/${photoId}/master.jpg`)).length,
      before,
    );
    assert.equal(
      await js("document.documentElement.scrollWidth > innerWidth"),
      false,
    );
    // Lose the second save acknowledgement after the server commits it.
    await js(`document.querySelector('.upload-photo-button').click()`);
    await wait(`!!document.querySelector('.photo-upload-dialog[open]')`);
    await js(`(async () => {
      const form = document.querySelector('.photo-upload-dialog[open] form');
      form.querySelector('[value="ORIGINAL"]').click();
      const transfer = new DataTransfer();
      for (const [filename, width, height] of [
        ['Portrait.jpg',800,1200], ['Landscape.jpg',96,64], ['Panorama.jpg',128,32]
      ]) {
        const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
        canvas.getContext('2d').fillRect(0,0,width,height);
        const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));
        transfer.items.add(new File([blob],filename,{type:'image/jpeg'}));
      }
      const input=form.querySelector('input[type=file]');
      input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));
      const fetchOriginal=window.fetch.bind(window);
      window.batchStarts=[];
      window.fetch=async (...args)=>{
        const [url,options]=args;
        if(url==='/api/uploads' && options?.method==='POST') {
          const {id,manifest}=JSON.parse(options.body);
          window.batchStarts.push({id,name:manifest.filename,quality:manifest.uploadQuality});
        }
        const response=await fetchOriginal(...args);
        if (response.ok && window.batchStarts.length===2 && typeof url==='string' && url.endsWith('/complete')) {
          throw new Error('Lost save acknowledgement');
        }
        return response;
      };
    })()`);
    const uploadForm = ".photo-upload-dialog[open] form";
    await wait(
      `document.querySelector('${uploadForm} [role=status]').textContent.includes('3 photos selected. Press Upload to start.')`,
    );
    assert.deepEqual(
      await js(
        `[...document.querySelectorAll('${uploadForm} .photo-upload-queue li')].map(item => item.innerText.trim())`,
      ),
      ["Portrait.jpg", "Landscape.jpg", "Panorama.jpg"],
    );
    assert.equal(
      await js(
        `document.querySelector('${uploadForm} button[type=submit]').textContent`,
      ),
      "Upload 3 photos",
    );
    await js(
      `document.querySelector('${uploadForm} button[type=submit]').click()`,
    );
    await wait(
      `document.querySelector('.photo-upload-dialog [role=status]').textContent.includes('2 of 3 saved · 1 failed')`,
    );
    await js(
      `document.querySelector('button[aria-label="Retry Landscape.jpg"]').click()`,
    );
    await wait(
      `document.querySelector('.photo-upload-dialog [role=status]').textContent.includes('3 of 3 saved')`,
    );
    const starts = await js("window.batchStarts");
    assert.deepEqual(
      starts.map((row) => row.name),
      ["Portrait.jpg", "Landscape.jpg", "Panorama.jpg", "Landscape.jpg"],
    );
    assert.ok(starts.every((row) => row.quality === "ORIGINAL"));
    assert.equal(starts[1].id, starts[3].id);
    await js(
      `document.querySelector('.photo-upload-dialog[open] .lab-clear').click()`,
    );
    await wait(
      `[...document.querySelectorAll('.photo-open img')].length===5 && [...document.querySelectorAll('.photo-open img')].every(img=>img.naturalWidth)`,
    );
    console.log(
      "PASS batch continues after a lost save acknowledgement and retries only the failed file with the same reservation",
    );
    for (const [width, height] of [
      [1440, 900],
      [1280, 500],
      [390, 844],
      [844, 390],
    ]) {
      await call("Emulation.setDeviceMetricsOverride", {
        width,
        height,
        deviceScaleFactor: width === 1440 ? 3 : 1,
        mobile: width < 900,
      });
      await delay(100);
      if (width === 1440) {
        await wait(
          `document.querySelector('.photo-open[aria-label="View Portrait.jpg"] img').currentSrc.includes('/preview.jpg')`,
        );
      }
      const grid = await js(`(() => {
        const list=document.querySelector('.photo-grid');const bounds=list.getBoundingClientRect();
        return [...list.querySelectorAll('.photo-open img')].map(img=>{
          const r=img.getBoundingClientRect();
          return {ratio:r.width/r.height,natural:img.naturalWidth/img.naturalHeight,left:r.left,right:r.right,top:r.top,height:r.height,containerRight:bounds.right};
        });
      })()`);
      assert.equal(grid.length, 5);
      for (const image of grid) {
        assert.ok(
          Math.abs(image.ratio / image.natural - 1) < 0.01,
          "Grid must retain the actual image ratio",
        );
        assert.ok(
          image.left >= -1 && image.right <= width + 1,
          "Grid image must fit the screen",
        );
      }
      const rows = new Map();
      for (const image of grid) {
        const row = Math.round(image.top);
        if (!rows.has(row)) rows.set(row, []);
        rows.get(row).push(image);
      }
      assert.ok(
        [...rows.values()].some((row) => row.length > 1),
        "Photos should sit side by side",
      );
      assert.equal(
        await js(
          `[...document.querySelectorAll(".photo-open")].every(button => button.innerText.trim() === "")`,
        ),
        true,
      );
      for (const row of rows.values()) {
        assert.ok(
          row === [...rows.values()].at(-1) ||
            Math.abs(row.at(-1).right - row[0].containerRight) <= 1,
          "Complete rows must justify to the container edge",
        );
        assert.ok(
          Math.max(...row.map((i) => i.height)) -
            Math.min(...row.map((i) => i.height)) <=
            1,
          "Row heights must match",
        );
      }
      for (const filename of [
        "Portrait.jpg",
        "Landscape.jpg",
        "Panorama.jpg",
      ]) {
        await js(
          `document.querySelector('.photo-open[aria-label="View ${filename}"]').click()`,
        );
        await wait(`!!document.querySelector('.photo-view-dialog[open] img')`);
        const fit = await js(`(() => {
          const dialog=document.querySelector('.photo-view-dialog[open]');const d=dialog.getBoundingClientRect();
          const stage=dialog.querySelector('.photo-view-stage').getBoundingClientRect();
          const image=dialog.querySelector('img');const footer=dialog.querySelector('.dialog-actions').getBoundingClientRect();
          return {top:d.top,bottom:d.bottom,left:d.left,right:d.right,scrollHeight:dialog.scrollHeight,clientHeight:dialog.clientHeight,
            stageTop:stage.top,stageBottom:stage.bottom,stageHeight:stage.height,footerBottom:footer.bottom,fit:getComputedStyle(image).objectFit};
        })()`);
        assert.ok(
          fit.top >= 0 &&
            fit.bottom <= height + 1 &&
            fit.left >= 0 &&
            fit.right <= width + 1,
          "Viewer must fit the screen",
        );
        assert.ok(
          fit.scrollHeight <= fit.clientHeight + 1,
          "Viewer must not need scrolling",
        );
        assert.ok(
          fit.stageHeight > 0 &&
            fit.stageTop >= fit.top &&
            fit.stageBottom <= fit.bottom &&
            fit.footerBottom <= height,
          "Image and controls must remain visible",
        );
        assert.equal(fit.fit, "contain", "Whole image must be contained");
        await key("Escape", "Escape");
      }
    }
    await call("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    const wheel = async (deltaY, metaKey) =>
      js(`(() => {
      const grid = document.querySelector('.photo-grid');
      return grid.dispatchEvent(new WheelEvent('wheel', {bubbles:true,cancelable:true,deltaY:${deltaY},metaKey:${metaKey}}));
    })()`);
    const slider = "document.querySelector('.grid-density input')";
    assert.equal(await wheel(100, false), true);
    for (let level = 4; level >= 0; level--) {
      assert.equal(await wheel(100, true), false);
      await wait(`${slider}.value === '${level}'`);
    }
    assert.ok(
      await js(
        "document.querySelector('.photo-open img').getBoundingClientRect().height < 40",
      ),
    );
    for (let level = 1; level <= 8; level++) {
      await wheel(-100, true);
      await wait(`${slider}.value === '${level}'`);
    }
    const expected = await js(`(() => {
      const button = document.querySelector('.photo-open');
      button.scrollIntoView({block:'center'});
      return [...document.querySelectorAll('.photo-open')].map(b=>({b,r:b.getBoundingClientRect()}))
        .filter(({r})=>r.bottom>0 && r.top<innerHeight)
        .sort((a,b)=>Math.hypot(a.r.x+a.r.width/2-innerWidth/2,a.r.y+a.r.height/2-innerHeight/2)-Math.hypot(b.r.x+b.r.width/2-innerWidth/2,b.r.y+b.r.height/2-innerHeight/2))[0].b.closest('li').dataset.photoId;
    })()`);
    await wheel(-100, true);
    await wait(
      `document.querySelector('.photo-view-dialog[open]')?.closest('li').dataset.photoId === '${expected}'`,
    );
    assert.equal(
      await js(
        "document.querySelector('.photo-view-dialog[open]').offsetWidth",
      ),
      1280,
    );
    await key("Escape", "Escape");
    console.log(
      "PASS justified mixed-ratio grid and whole-image viewer without scrolling on desktop, short windows, phone and landscape phone",
    );
    const portraitSelector = '.photo-open[aria-label="View Portrait.jpg"]';
    const activate = async (selector, label) =>
      js(
        `[...document.querySelectorAll('${selector} button')].find(b=>b.textContent.trim()==='${label}' && !b.disabled).click()`,
      );
    await js(`document.querySelector('${portraitSelector}').click()`);
    await activate("dialog[open]", "Reject");
    await wait(`!document.querySelector('${portraitSelector}')`);
    await activate(".location-photos > .cull-controls", "Undo last decision");
    await wait(`!!document.querySelector('${portraitSelector}')`);
    await js(`document.querySelector('${portraitSelector}').click()`);
    await activate("dialog[open]", "Reject");
    await wait(`!document.querySelector('${portraitSelector}')`);
    await js(
      `const filter=document.querySelector('.cull-controls select'); filter.value='Rejected';filter.dispatchEvent(new Event('change',{bubbles:true}));`,
    );
    await wait(`!!document.querySelector('${portraitSelector}')`);
    await js(`window.confirm=()=>false`);
    await activate(
      ".location-photos > .cull-controls",
      "Delete all rejected (1)",
    );
    assert.ok(await js(`!!document.querySelector('${portraitSelector}')`));
    await js(`window.confirm=()=>true`);
    await activate(
      ".location-photos > .cull-controls",
      "Delete all rejected (1)",
    );
    await wait(
      `!document.querySelector('${portraitSelector}') && document.querySelector('.location-photos').innerText.includes('Photos permanently deleted.')`,
    );
    console.log(
      "PASS photographer reject, undo, rejected filter, cancellation and confirmed storage cleanup",
    );
    assert.deepEqual(exceptions, []);
    console.log(
      "PASS progressive browser viewer: immediate thumbnail, preview before full quality, stalled/failed full fallback, Enter/Escape, expired grants, close races and mobile layout",
    );
    await call("Fetch.disable");
  } finally {
    ws?.close();
    const exited = once(chrome, "exit");
    chrome.kill("SIGTERM");
    await Promise.race([exited, delay(2000)]);
    await rm(profile, { recursive: true, force: true });
  }
}
