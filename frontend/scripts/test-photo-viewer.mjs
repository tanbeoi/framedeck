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
        if (await js(`Boolean((${expression}))`)) return;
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
    const touchPoint = await js(`(() => {
      const button = document.querySelector('${card(photoId)}');
      button.scrollIntoView({block: 'center'});
      const rect = button.getBoundingClientRect();
      return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2};
    })()`);
    await call("Emulation.setTouchEmulationEnabled", { enabled: true });
    await call("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [touchPoint],
    });
    await call("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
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
          const image=dialog.querySelector('img');const footer=dialog.querySelector('.photo-view-toolbar').getBoundingClientRect();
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
    await wheel(-100, true);
    assert.equal(await js("!!document.querySelector('.photo-view-dialog[open]')"), false);
    assert.equal(await js("document.querySelector('.photo-card').offsetWidth"), await js("document.querySelector('.photo-grid').clientWidth"));
    console.log(
      "PASS justified mixed-ratio grid and whole-image viewer without scrolling on desktop, short windows, phone and landscape phone",
    );
    const portraitSelector = '.photo-open[aria-label="View Portrait.jpg"]';
    const activate = async (selector, label) =>
      js(
        `[...document.querySelectorAll('${selector} button')].find(b=>b.innerText.trim().replace(/[←→]/g,'').trim()==='${label}' && !b.disabled).click()`,
      );
    await js(`document.querySelector('${portraitSelector}').click()`);
    assert.ok(
      await js(
        `document.querySelector('dialog[open] .photo-view-heading .photo-view-undo').disabled`,
      ),
    );
    assert.deepEqual(
      await js(
        `[...document.querySelectorAll('dialog[open] .photo-review-decisions button')].map(button => button.innerText.replace(/[←→]/g, '').trim())`,
      ),
      ["Hide", "Pick"],
    );
    assert.equal(
      await js(`!!document.querySelector('dialog[open] .photo-view-guide')`),
      false,
    );
    assert.match(
      await js(
        `document.querySelector('dialog[open] .photo-review-select').innerText.trim()`,
      ),
      /^→\s*Pick$/,
    );
    assert.equal(
      await js(`(() => {
        const button = document.querySelector('dialog[open] .photo-review-select');
        const arrow = button.querySelector('.photo-view-arrow');
        const buttonStyle = getComputedStyle(button);
        const arrowStyle = getComputedStyle(arrow);
        return arrowStyle.color !== buttonStyle.color &&
          arrowStyle.backgroundColor !== buttonStyle.backgroundColor;
      })()`),
      true,
    );
    assert.equal(
      await js("document.querySelector('.cull-controls select').value"),
      "All",
    );
    const nextPhoto = await js(
      `document.querySelector('${portraitSelector}').closest('li').nextElementSibling.dataset.photoId`,
    );
    const beforeNavigation = await js("window.cullStarts");
    await key("ArrowDown", "ArrowDown");
    await wait(`document.querySelector('dialog[open]')?.closest('li').dataset.photoId === '${nextPhoto}'`);
    const stageCenter = await js(`(() => {
      const rect = document.querySelector('dialog[open] .photo-view-stage').getBoundingClientRect();
      return {x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2)};
    })()`);
    await call("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [stageCenter]});
    await call("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{...stageCenter, y: stageCenter.y + 80}]});
    await call("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
    await wait(`document.querySelector('dialog[open] h2')?.textContent === 'Portrait.jpg'`);
    assert.equal(await js("window.cullStarts"), beforeNavigation);
    const swipe = async (direction, distance = 120) => {
      const point = await js(`(() => {
        const rect = document.querySelector('dialog[open] .photo-view-stage').getBoundingClientRect();
        return {x:Math.round(rect.x + rect.width/2), y:Math.round(rect.y + rect.height/2)};
      })()`);
      await call("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [point],
      });
      await call("Input.dispatchTouchEvent", {
        type: "touchMove",
        touchPoints: [{ ...point, x: point.x + direction * distance }],
      });
      assert.ok(
        await js(`(() => {
        const frame = document.querySelector('dialog[open] .photo-view-stage');
        const photo = frame.querySelector('img.photo-view-front');
        return !!photo && getComputedStyle(frame).transform === 'none' &&
          Math.abs(photo.offsetWidth / photo.offsetHeight / (photo.naturalWidth / photo.naturalHeight) - 1) < 0.03;
      })()`),
        "The stationary frame must contain a photo-sized swipe layer",
      );
      const startCount = await js("window.cullStarts");
      await wait(
        `document.querySelector('dialog[open] .photo-view-image').style.transform.includes('translateX(${direction * distance}px)')`,
      );
      assert.ok(
        await js(
          "Number(getComputedStyle(document.querySelector('dialog[open] .photo-view-underlay')).opacity) > 0",
        ),
      );
      assert.equal(
        await js("window.cullStarts"),
        startCount,
        "Dragging must not save a decision",
      );
      await call("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
    };
    await call("Emulation.setTouchEmulationEnabled", { enabled: true });
    await js(`(() => {
      const realFetch = window.fetch;
      window.cullStarts = 0;
      window.fetch = (...args) => {
        if (typeof args[0] === 'string' && args[0].endsWith('/photos/cull')) {
          window.cullStarts++;
          if (window.cullStarts > 1) return realFetch(...args);
          return Promise.resolve(Response.json({error:'Test save failed'}, {status:503}));
        }
        return realFetch(...args);
      };
      window.swipeAnimations = [];
      window.swipePeeks = [];
      window.undoAnimations = [];
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, options) {
        if (this.classList.contains('photo-view-image')) {
          if (frames[0].opacity === 0) window.undoAnimations.push(frames[0].transform);
          else {
            window.swipeAnimations.push(frames[1].transform);
            const underlay = this.parentElement.querySelector('.photo-view-underlay');
            window.swipePeeks.push(underlay ? getComputedStyle(underlay).opacity : null);
          }
        }
        return animate.call(this, frames, options);
      };
    })()`);
    await swipe(1, 35);
    await wait(
      `!document.querySelector('dialog[open] .photo-view-image').style.transform`,
    );
    assert.equal(
      await js("window.cullStarts"),
      0,
      "A short swipe must not save",
    );
    await swipe(1);
    await wait(
      `document.querySelector('dialog[open] .photo-review-message')?.textContent.includes('Test save failed')`,
    );
    assert.equal(
      await js(`document.querySelector('dialog[open] h2').textContent`),
      "Portrait.jpg",
    );
    assert.deepEqual(await js("window.swipeAnimations"), []);
    await swipe(1);
    await wait(
      `document.querySelector('dialog[open]')?.closest('li').dataset.photoId === '${nextPhoto}'`,
    );
    assert.match(
      (await js("window.swipeAnimations"))[0],
      /translateX\(100vw\)/,
    );
    await wait(
      `document.querySelector('${portraitSelector} [data-decision=SELECTED]')?.textContent.trim()==='★'`,
    );
    assert.equal(
      await js(
        `document.querySelector('dialog[open] .photo-review-message')?.textContent.trim()`,
      ),
      "",
    );
    await js(
      `{const filter=document.querySelector('.cull-controls select'); filter.value="Photographer's picks";filter.dispatchEvent(new Event('change',{bubbles:true}));}`,
    );
    await wait(`!!document.querySelector('${portraitSelector}')`);
    await js(
      `{const filter=document.querySelector('.cull-controls select'); filter.value='All';filter.dispatchEvent(new Event('change',{bubbles:true}));}`,
    );
    await key("Escape", "Escape");
    await js(`document.querySelector('${portraitSelector}').click()`);
    await wait(
      `document.querySelector('dialog[open] .photo-review-select')?.textContent.includes('Unpick')`,
    );
    assert.deepEqual(
      await js(
        `[...document.querySelectorAll('dialog[open] .photo-review-decisions button')].map(button => button.innerText.replace(/[←→]/g, '').trim())`,
      ),
      ["Hide", "Unpick"],
    );
    assert.equal(
      await js(
        `document.querySelector('dialog[open] .photo-view-status-mark')?.getAttribute('aria-label')`,
      ),
      "The photographer picked this photo as a favourite",
    );
    assert.equal(
      await js(
        `document.querySelector('dialog[open] .photo-view-status-mark')?.getAttribute('data-tooltip')`,
      ),
      "The photographer picked this photo as a favourite",
    );
    assert.equal(
      await js(
        `document.querySelector('dialog[open] .photo-view-status-mark svg path') !== null`,
      ),
      true,
    );
    assert.equal(
      await js(`(() => {
        const image = document.querySelector('dialog[open] .photo-view-front').getBoundingClientRect();
        const mark = document.querySelector('dialog[open] .photo-view-status-mark').getBoundingClientRect();
        return mark.right <= image.right && mark.left >= image.left &&
          mark.top >= image.top && mark.bottom <= image.bottom;
      })()`),
      true,
    );
    const starPoint = await js(`(() => {
      const rect = document.querySelector('dialog[open] .photo-view-status-mark').getBoundingClientRect();
      return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
    })()`);
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", ...starPoint });
    await wait(
      `getComputedStyle(document.querySelector('dialog[open] .photo-view-status-mark'), '::after').visibility === 'visible'`,
    );
    const savedSelectionRequests = await js("window.cullStarts");
    await swipe(1);
    await wait(
      `document.querySelector('dialog[open]')?.closest('li').dataset.photoId === '${nextPhoto}'`,
    );
    assert.equal(
      await js("window.cullStarts"),
      savedSelectionRequests,
      "Revisiting a selected photo must not save again",
    );
    assert.match(
      (await js("window.swipeAnimations")).at(-1),
      /translateX\(100vw\)/,
    );
    const undoInViewer = async (direction) => {
      await js(
        `document.querySelector('dialog[open]').dispatchEvent(new KeyboardEvent('keydown', {bubbles:true,cancelable:true,key:'z',metaKey:${direction > 0},ctrlKey:${direction < 0}}))`,
      );
      await wait(
        `document.querySelector('dialog[open] h2')?.textContent === 'Portrait.jpg'`,
      );
      await wait(
        `window.undoAnimations.at(-1)?.includes('translateX(${direction * 100}vw)')`,
      );
      assert.match(
        (await js("window.undoAnimations")).at(-1),
        direction > 0 ? /translateX\(100vw\)/ : /translateX\(-100vw\)/,
      );
    };
    await undoInViewer(1);
    await wait(
      `!document.querySelector('${portraitSelector} [data-decision]') && !document.querySelector('dialog[open] .photo-review-select').disabled`,
    );
    await activate("dialog[open]", "Pick");
    await wait(
      `document.querySelector('${portraitSelector} [data-decision=SELECTED]') && document.querySelector('dialog[open]')?.closest('li').dataset.photoId === '${nextPhoto}'`,
    );
    await key("Escape", "Escape");
    await js(`document.querySelector('${portraitSelector}').click()`);
    await activate("dialog[open]", "Unpick");
    await wait(
      `!document.querySelector('${portraitSelector} [data-decision]') && !document.querySelector('dialog[open] .photo-review-select').disabled`,
    );
    await activate("dialog[open]", "Pick");
    await wait(
      `document.querySelector('${portraitSelector} [data-decision=SELECTED]') && document.querySelector('dialog[open]')?.closest('li').dataset.photoId === '${nextPhoto}'`,
    );
    await key("Escape", "Escape");
    await js(`document.querySelector('${portraitSelector}').click()`);
    await js(
      `document.querySelector('dialog[open]').dispatchEvent(new KeyboardEvent('keydown', {bubbles:true,key:'ArrowLeft'}))`,
    );
    await wait(
      `document.querySelector('${portraitSelector} [data-decision=REJECTED]') && document.querySelector('dialog[open]')?.closest('li').dataset.photoId === '${nextPhoto}'`,
    );
    assert.match(
      (await js("window.swipeAnimations")).at(-1),
      /translateX\(-100vw\)/,
    );
    await key("Escape", "Escape");
    assert.equal(
      (await js("window.swipePeeks")).at(-1),
      "1",
      "Keyboard swipe reveals the next photo",
    );
    const savedRejectionRequests = await js("window.cullStarts");
    await js(`document.querySelector('${portraitSelector}').click()`);
    await swipe(-1);
    await wait(
      `document.querySelector('dialog[open]')?.closest('li').dataset.photoId === '${nextPhoto}'`,
    );
    assert.equal(
      await js("window.cullStarts"),
      savedRejectionRequests,
      "Revisiting a rejected photo must not save again",
    );
    assert.match(
      (await js("window.swipeAnimations")).at(-1),
      /translateX\(-100vw\)/,
    );
    await undoInViewer(-1);
    await wait(
      `document.querySelector('${portraitSelector} [data-decision=SELECTED]') && !document.querySelector('dialog[open] [aria-keyshortcuts=ArrowLeft]').disabled`,
    );
    await key("Escape", "Escape");
    await activate(".location-photos > .cull-controls", "Undo last decision");
    await wait(`!document.querySelector('${portraitSelector} [data-decision]') && !document.querySelector('.cull-controls [aria-keyshortcuts]').disabled`);
    await activate(".location-photos > .cull-controls", "Undo last decision");
    await wait(`document.querySelector('${portraitSelector} [data-decision=SELECTED]') && !document.querySelector('.cull-controls [aria-keyshortcuts]').disabled`);
    await js(`document.querySelector('${portraitSelector}').click()`);
    await activate("dialog[open]", "Hide");
    await wait(
      `document.querySelector('${portraitSelector} [data-decision=REJECTED]')?.textContent.trim()==='×'`,
    );
    await key("Escape", "Escape");
    await js(`document.querySelector('${portraitSelector}').click()`);
    assert.equal(
      await js(
        `document.querySelector('dialog[open] .photo-view-status-mark')?.getAttribute('data-decision')`,
      ),
      "REJECTED",
    );
    assert.equal(
      await js(
        `document.querySelector('dialog[open] .photo-view-status-mark')?.getAttribute('data-tooltip')`,
      ),
      "This photo is hidden from clients",
    );
    assert.equal(
      await js(
        `document.querySelector('dialog[open] .photo-view-status-mark svg path')?.getAttribute('d')`,
      ),
      "m6 6 12 12M18 6 6 18",
    );
    assert.equal(
      await js(`getComputedStyle(document.querySelector('dialog[open] .photo-view-status-mark')).backgroundColor`),
      "rgb(180, 35, 45)",
    );
    assert.equal(
      await js(`(() => {
        const image = document.querySelector('dialog[open] .photo-view-front').getBoundingClientRect();
        const mark = document.querySelector('dialog[open] .photo-view-status-mark').getBoundingClientRect();
        return mark.right <= image.right && mark.left >= image.left &&
          mark.top >= image.top && mark.bottom <= image.bottom;
      })()`),
      true,
    );
    const hiddenMarkPoint = await js(`(() => {
      const rect = document.querySelector('dialog[open] .photo-view-status-mark').getBoundingClientRect();
      return {x: rect.x + rect.width / 2, y: rect.y + rect.height / 2};
    })()`);
    await call("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      ...hiddenMarkPoint,
    });
    await wait(
      `getComputedStyle(document.querySelector('dialog[open] .photo-view-status-mark'), '::after').visibility === 'visible'`,
    );
    await activate("dialog[open]", "Unhide");
    await wait(
      `!document.querySelector('${portraitSelector} [data-decision]') && !document.querySelector('dialog[open] [aria-keyshortcuts=ArrowLeft]')?.disabled`,
    );
    await activate("dialog[open]", "Hide");
    await wait(
      `document.querySelector('${portraitSelector} [data-decision=REJECTED]')`,
    );
    await key("Escape", "Escape");
    await js(
      `{const filter=document.querySelector('.cull-controls select'); filter.value='Undecided';filter.dispatchEvent(new Event('change',{bubbles:true}));}`,
    );
    await wait(
      `!document.querySelector('${portraitSelector}') && !!document.querySelector('.photo-open')`,
    );
    await js(
      `const filter=document.querySelector('.cull-controls select'); filter.value='Hidden';filter.dispatchEvent(new Event('change',{bubbles:true}));`,
    );
    await wait(`!!document.querySelector('${portraitSelector}')`);
    await js(`window.confirm=()=>false`);
    await activate(
      ".location-photos > .cull-controls",
      "Delete all hidden (1)",
    );
    assert.ok(await js(`!!document.querySelector('${portraitSelector}')`));
    await js(`window.confirm=()=>true`);
    await activate(
      ".location-photos > .cull-controls",
      "Delete all hidden (1)",
    );
    await wait(
      `!document.querySelector('${portraitSelector}') && document.querySelector('.location-photos').innerText.includes('Photos permanently deleted.')`,
    );
    console.log(
      "PASS live swipe tracking, next-photo peek, release-only save, failed-save fallback, undo, hidden filter, cancellation and confirmed storage cleanup",
    );
    await js(
      `{const filter=document.querySelector('.cull-controls select'); filter.value='All';filter.dispatchEvent(new Event('change',{bubbles:true}));}`,
    );
    await wait(`document.querySelectorAll('.photo-open').length >= 2`);
    await call("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await call("Emulation.setTouchEmulationEnabled", { enabled: true });
    const gridPoint = await js(`(() => {
      document.querySelector('.photo-open').scrollIntoView({block:'center'});
      const grid=document.querySelector('.photo-grid').getBoundingClientRect();
      return {x:Math.round(grid.x+grid.width/2), y:Math.round(Math.min(innerHeight-80,Math.max(100,grid.top+75)))};
    })()`);
    const pinchPoints = (distance) =>
      [-1, 1].map((dir, id) => ({
        ...gridPoint,
        x: gridPoint.x + dir * distance,
        id,
      }));
    const originalScale = await js("visualViewport.scale");
    const originalDensity = Number(await js(`${slider}.value`));
    await call("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: pinchPoints(70),
    });
    await call("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: pinchPoints(30),
    });
    await wait(`Number(${slider}.value) < ${originalDensity}`);
    await call("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    assert.equal(await js("visualViewport.scale"), originalScale);
    await activate(".location-photos > .cull-controls", "Manage photos");
    await wait(`!!document.querySelector('.photo-open[aria-pressed=false]')`);
    const markCount = () =>
      js(`document.querySelectorAll('.photo-open[aria-pressed=true]').length`);
    const points = () =>
      js(`(() => {
      document.querySelector('.photo-open').scrollIntoView({block:'center'});
      return [...document.querySelectorAll('.photo-open')].slice(0,2).map(button=>{
        const rect=button.getBoundingClientRect();
        return {x:Math.round(rect.x+rect.width/2), y:Math.round(rect.y+rect.height/2)};
      });
    })()`);
    let [start, end] = await points();
    await call("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [start],
    });
    await call("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [end],
    });
    await wait(
      `document.querySelectorAll('.photo-open[aria-pressed=true]').length >= 2`,
    );
    await call("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    assert.ok((await markCount()) >= 2);
    assert.equal(
      await js(`Boolean(document.querySelector('.photo-view-dialog[open]'))`),
      false,
    );
    await activate(".location-photos > .cull-controls", "Done managing");
    // Give the four remaining photos two predictable rows to exercise uneven drag paths.
    await js(`(() => {
      const grid = document.querySelector('.photo-grid');
      grid.style.display = 'grid';
      grid.style.gridTemplateColumns = 'repeat(2, minmax(0, 1fr))';
      grid.scrollIntoView({block: 'center'});
    })()`);
    const markedIndices = `[...document.querySelectorAll('.photo-open[aria-pressed]')]
      .flatMap((tile, index) => tile.getAttribute('aria-pressed') === 'true' ? [index] : [])`;
    for (const [from, path] of [
      [0, [[1, [0, 1]]]],
      [
        1,
        [
          [3, [1, 2, 3]],
          [2, [1, 2]],
          [1, [1]],
          [0, [0, 1]],
        ],
      ],
      [2, [[1, [1, 2]]]],
    ]) {
      await activate(".location-photos > .cull-controls", "Manage photos");
      await wait(
        `document.querySelectorAll('.photo-open[aria-pressed=false]').length === 4`,
      );
      const tilePoints = await js(`[0, 1, 2, 3].map(index => {
        const rect = document.querySelectorAll('.photo-open')[index].getBoundingClientRect();
        return {x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2)};
      })`);
      await call("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [tilePoints[from]],
      });
      for (const [to, expected] of path) {
        await call("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [tilePoints[to]],
        });
        await wait(
          `JSON.stringify(${markedIndices}) === '${JSON.stringify(expected)}'`,
        );
      }
      await call("Input.dispatchTouchEvent", {
        type: "touchEnd",
        touchPoints: [],
      });
      assert.deepEqual(await js(markedIndices), path.at(-1)[1]);
      await activate(".location-photos > .cull-controls", "Done managing");
    }
    await js(`(() => {
      const grid = document.querySelector('.photo-grid');
      grid.style.removeProperty('display');
      grid.style.removeProperty('grid-template-columns');
    })()`);
    console.log(
      "PASS bulk marking stays in its row horizontally and fills down and up to the target tile",
    );
    await call("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await call("Emulation.setTouchEmulationEnabled", { enabled: false });
    await activate(".location-photos > .cull-controls", "Manage photos");
    await wait(`!!document.querySelector('.photo-open[aria-pressed=false]')`);
    [start, end] = await points();
    await call("Input.dispatchMouseEvent", { type: "mouseMoved", ...start });
    await call("Input.dispatchMouseEvent", {
      type: "mousePressed",
      button: "left",
      buttons: 1,
      clickCount: 1,
      ...start,
    });
    await call("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      button: "left",
      buttons: 1,
      ...end,
    });
    await wait(
      `document.querySelectorAll('.photo-open[aria-pressed=true]').length >= 2`,
    );
    await call("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      button: "left",
      clickCount: 1,
      ...end,
    });
    const marked = await markCount();
    await js(
      `document.querySelector('.photo-open[aria-pressed=true]').click()`,
    );
    await wait(
      `document.querySelectorAll('.photo-open[aria-pressed=true]').length === ${marked - 1}`,
    );
    await activate(".location-photos > .cull-controls", "Done managing");
    console.log(
      "PASS pinch changes density at constant page scale and touch/mouse bulk marking",
    );
    await call("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await call("Emulation.setTouchEmulationEnabled", { enabled: true });
    await wait("matchMedia('(max-width: 600px)').matches");
    const zoomCenter = await js(`(() => {
      document.querySelector('.photo-open').scrollIntoView({block:'center'});
      const rect = document.querySelector('.photo-grid').getBoundingClientRect();
      return {x: Math.round(rect.x + rect.width / 2), y: Math.round(Math.max(32, rect.top) + 25)};
    })()`);
    const zoomPoints = (spread) =>
      [-1, 1].map((sign, id) => ({
        ...zoomCenter,
        x: zoomCenter.x + sign * spread,
        id,
      }));
    const beforePinch = await js("window.cullStarts");
    await call("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: zoomPoints(20),
    });
    await call("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: zoomPoints(145),
    });
    await wait(`${slider}.value === ${slider}.max`);
    assert.equal(await js("!!document.querySelector('.photo-view-dialog[open]')"), false);
    await call("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    assert.equal(await js("!!document.querySelector('.photo-view-dialog[open]')"), false);
    assert.equal(await js("window.cullStarts"), beforePinch);
    const centerFirstTile = () => js(`(() => {
      const button = document.querySelector('.photo-open');
      button.scrollIntoView({block:'center'});
      const rect = button.getBoundingClientRect();
      return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2,
        id: button.closest('[data-photo-id]').dataset.photoId};
    })()`);
    let tile = await centerFirstTile();
    // An inward pinch with a small outward wobble must stay in the grid,
    // including when the fingers relax and spread again before lifting.
    for (const [index, radius] of [60, 65, 54, 76, 30].entries()) {
      await call("Input.dispatchTouchEvent", {
        type: index === 0 ? "touchStart" : "touchMove",
        touchPoints: [-1, 1].map((sign, id) => ({x: tile.x + sign * radius, y: tile.y, id})),
      });
    }
    await call("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
    await wait(`Number(${slider}.value) < Number(${slider}.max)`);
    assert.equal(await js("!!document.querySelector('.photo-view-dialog[open]')"), false);
    await js(`${slider}.focus()`);
    await key("End", "End");
    await wait(`${slider}.value === ${slider}.max`);
    tile = await centerFirstTile();
    for (const [type, radius] of [
      ["touchStart", 20],
      ["touchMove", 40],
      ["touchMove", 22],
    ]) {
      await call("Input.dispatchTouchEvent", {
        type,
        touchPoints: [-1, 1].map((sign, id) => ({
          x: tile.x + sign * radius,
          y: tile.y,
          id,
        })),
      });
    }
    await call("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    assert.equal(await js("!!document.querySelector('.photo-view-dialog[open]')"), false);
    assert.equal(await js("window.cullStarts"), beforePinch);
    await call("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    console.log(
      "PASS spreading past maximum grid density stays in the single-column grid",
    );
    for (const name of ["Contact sheets", "Final edits"]) {
      assert.equal(
        await js(`fetch('/api/projects/${projectId}/folders', {
        method: 'POST', headers: {'Content-Type':'application/json'},
        body: JSON.stringify({name:${JSON.stringify(name)}})
      }).then(response => response.status)`),
        201,
      );
    }
    await call("Page.reload");
    await wait(`document.querySelectorAll('.folder-tile').length === 2`);
    const folderBounds = () =>
      js(
        `[...document.querySelectorAll('.folder-tile')].map(tile=>tile.getBoundingClientRect().top)`,
      );
    assert.equal(
      new Set(await folderBounds()).size,
      1,
      "Desktop folder tiles sit side by side",
    );
    await call("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await wait(
      "innerWidth === 390 && matchMedia('(max-width: 600px)').matches",
    );
    await wait(
      `new Set([...document.querySelectorAll('.folder-tile')].map(tile => tile.getBoundingClientRect().top)).size === 2`,
    );
    assert.equal(
      new Set(await folderBounds()).size,
      2,
      "Phone folders are displayed as a list",
    );
    const more =
      '.folder-actions-trigger[aria-label="Options for Contact sheets"]';
    assert.equal(
      await js(`document.querySelector('${more}').textContent.trim()`),
      "⋮",
    );
    assert.ok(
      await js(
        `[...document.querySelectorAll('.folder-tile')].every(tile => getComputedStyle(tile).borderTopWidth === '1px' && getComputedStyle(tile).borderRightWidth === '1px')`,
      ),
    );
    const menu = ".folder-menu-panel:not([hidden])";
    assert.equal(await js(`!!document.querySelector('${menu}')`), false);
    for (const [label, title] of [
      ["Rename", "Rename folder"],
      ["Move", "Move folder"],
      ["Delete folder", "Delete folder?"],
    ]) {
      await js(`document.querySelector('${more}').click()`);
      await wait(`!!document.querySelector('${menu}')`);
      await activate(menu, label);
      await wait(
        `document.querySelector('${menu} dialog[open] h2')?.textContent === '${title}'`,
      );
      await key("Escape", "Escape");
      await wait(`!document.querySelector('${menu}')`);
    }
    await js(
      `[...document.querySelectorAll('.folder-link')].find(link=>link.textContent.trim()==='Contact sheets').click()`,
    );
    await wait(
      `document.querySelector('main h1')?.textContent==='Contact sheets'`,
    );
    console.log(
      "PASS desktop and phone folder layouts, overflow actions and folder navigation",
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
