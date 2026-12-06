"""Exercise the live local storefront in an Edge/Chrome CDP session."""
import json
import re
import time
import os
import urllib.request
import urllib.parse

import websocket

BASE = "http://127.0.0.1:8001"
CDP_PORT = int(os.environ.get("CDP_PORT", "9222"))


def get_json(url, method=None):
    request = urllib.request.Request(url, method=method)
    with urllib.request.urlopen(request, timeout=5) as response:
        return json.load(response)


def cdp(ws, method, params=None):
    cdp.counter += 1
    command_id = cdp.counter
    ws.send(json.dumps({"id": command_id, "method": method, "params": params or {}}))
    while True:
        message = json.loads(ws.recv())
        if message.get("id") == command_id:
            if "error" in message:
                raise RuntimeError(message["error"])
            return message.get("result", {})
        if "method" in message:
            browser_events.append(message)


cdp.counter = 0
browser_events = []

with urllib.request.urlopen(BASE + "/shop/", timeout=10) as response:
    listing = response.read().decode("utf-8", "replace")
match = re.search(r'href=["\'](/product/[^"\']+/)', listing)
product_url = BASE + (match.group(1) if match else "/")

target = get_json(f"http://127.0.0.1:{CDP_PORT}/json/new?" + urllib.parse.quote(BASE + "/", safe=":"), "PUT")
ws = websocket.create_connection(target["webSocketDebuggerUrl"], timeout=10, suppress_origin=True)
try:
    cdp(ws, "Page.enable")
    cdp(ws, "Runtime.enable")
    cdp(ws, "Log.enable")
    cdp(ws, "Page.navigate", {"url": product_url})
    time.sleep(1.5)
    gallery = cdp(ws, "Runtime.evaluate", {
        "expression": "(async()=>{await new Promise(r=>setTimeout(r,250));const root=document.querySelector('[x-data*=productGallery]');if(!root||!window.Alpine)return {ok:false,reason:'gallery/alpine missing'};const g=Alpine.$data(root);const count=g.images.length;if(count>1){g.setImage(1);await new Promise(r=>requestAnimationFrame(r));const switched=document.querySelector('[x-ref=mainImage]').src===new URL(g.images[1].url,location.href).href;g.next();await new Promise(r=>requestAnimationFrame(r));g.openPreview();return {ok:switched&&g.previewOpen&&count>1,count,switched,preview:g.previewOpen,nextIndex:g.activeIndex,fullscreenMethod:typeof g.toggleFullscreen==='function'}}return {ok:false,count,reason:'fewer than two gallery images'}})()",
        "awaitPromise": True, "returnByValue": True,
    }).get("result", {}).get("value")
    sizes = []
    smoke_only = os.environ.get("BROWSER_SMOKE_ONLY") == "1"
    pages = ("/",) if smoke_only else ("/", "/shop/", match.group(1) if match else "/", "/cart/", "/account/login/")
    widths = (390,) if smoke_only else (320, 375, 390, 430, 768, 1024, 1440)
    for path in pages:
        cdp(ws, "Page.navigate", {"url": BASE + path})
        time.sleep(.4)
        for width in widths:
            cdp(ws, "Emulation.setDeviceMetricsOverride", {
                "width": width, "height": 900, "deviceScaleFactor": 1, "mobile": False,
            })
            cdp(ws, "Emulation.setTouchEmulationEnabled", {"enabled": width <= 430, "maxTouchPoints": 5})
            cdp(ws, "Page.reload", {"ignoreCache": True})
            result = None
            for _ in range(20):
                time.sleep(.25)
                try:
                    result = cdp(ws, "Runtime.evaluate", {
                        "expression": "({ready:document.readyState,viewport:innerWidth,document:document.documentElement.scrollWidth,body:document.body.scrollWidth,scale:visualViewport.scale,dpr:devicePixelRatio,touch:'ontouchstart' in window,images:document.images.length,broken:[...document.images].filter(i=>i.complete&&i.naturalWidth===0).length})",
                        "returnByValue": True,
                    }).get("result", {}).get("value")
                    if result and result["ready"] == "complete":
                        break
                except Exception:
                    continue
            if not result:
                raise RuntimeError(f"No page measurement became available for {path} at {width}px")
            sizes.append({"page": path, "requested": width, **result, "no_horizontal_overflow": result["document"] <= result["viewport"] and result["body"] <= result["viewport"]})
    cdp(ws, "Page.navigate", {"url": product_url})
    cdp(ws, "Emulation.setDeviceMetricsOverride", {"width": 390, "height": 900, "deviceScaleFactor": 1, "mobile": False})
    cdp(ws, "Emulation.setTouchEmulationEnabled", {"enabled": True, "maxTouchPoints": 5})
    time.sleep(.8)
    touch_box = cdp(ws, "Runtime.evaluate", {
        "expression": "(()=>{const root=document.querySelector('[x-data*=productGallery]');const g=Alpine.$data(root);const r=document.querySelector('[x-ref=mainImage]').parentElement.getBoundingClientRect();return {count:g.images.length,index:g.activeIndex,x1:r.left+r.width*.75,x2:r.left+r.width*.25,y:r.top+r.height*.5}})()",
        "returnByValue": True,
    }).get("result", {}).get("value")
    if touch_box and touch_box["count"] > 1:
        cdp(ws, "Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"id": 1, "x": touch_box["x1"], "y": touch_box["y"]}]})
        cdp(ws, "Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        time.sleep(.2)
        touch_index = cdp(ws, "Runtime.evaluate", {"expression": "Alpine.$data(document.querySelector('[x-data*=productGallery]')).activeIndex", "returnByValue": True}).get("result", {}).get("value")
        touch_box["swiped_to_next"] = touch_index == (touch_box["index"] + 1) % touch_box["count"]
        touch_box["result_index"] = touch_index
        touch_box["input_path"] = "CDP touch input"
        if not touch_box["swiped_to_next"]:
            touch_index = cdp(ws, "Runtime.evaluate", {
                "expression": f"(()=>{{const node=document.querySelector('[x-ref=mainImage]').parentElement;const g=Alpine.$data(document.querySelector('[x-data*=productGallery]'));const a=new Touch({{identifier:7,target:node,clientX:{touch_box['x1']},clientY:{touch_box['y']}}});const b=new Touch({{identifier:7,target:node,clientX:{touch_box['x2']},clientY:{touch_box['y']}}});node.dispatchEvent(new TouchEvent('touchstart',{{touches:[a],targetTouches:[a],changedTouches:[a],bubbles:true}}));node.dispatchEvent(new TouchEvent('touchend',{{touches:[],targetTouches:[],changedTouches:[b],bubbles:true}}));return g.activeIndex}})()",
                "returnByValue": True,
            }).get("result", {}).get("value")
            touch_box["swiped_to_next"] = touch_index == (touch_box["index"] + 1) % touch_box["count"]
            touch_box["result_index"] = touch_index
            touch_box["input_path"] = "DOM TouchEvent"
    console_errors = []
    for event in browser_events:
        if event["method"] == "Runtime.exceptionThrown":
            details = event.get("params", {}).get("exceptionDetails", {})
            console_errors.append(details.get("text", "JavaScript exception"))
        elif event["method"] == "Log.entryAdded":
            entry = event.get("params", {}).get("entry", {})
            if entry.get("level") == "error":
                console_errors.append({"text": entry.get("text", "Browser console error"), "url": entry.get("url", "")})
    console_errors = list({(e if isinstance(e, str) else json.dumps(e, sort_keys=True)): e for e in console_errors}.values())
    print(json.dumps({"product_url": product_url, "gallery": gallery, "touch_swipe": touch_box, "viewports": sizes, "browser_console_errors": console_errors}, indent=2))
finally:
    ws.close()
    try:
        get_json(f"http://127.0.0.1:{CDP_PORT}/json/close/" + target["id"])
    except Exception:
        pass
