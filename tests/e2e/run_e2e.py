"""
End-to-end check: build an activity in the editor, export it, then run the
exported package against a recording SCORM 1.2 API.

Usage: python3 tests/e2e/run_e2e.py [--chrome /path/to/chrome] [--shots DIR]
Needs: pip install playwright
"""
import argparse, functools, http.server, io, json, os, shutil, struct, sys, tempfile, threading, wave, zipfile, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]

HEADERS = {
    "Content-Security-Policy": "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; "
                               "font-src 'self'; connect-src 'self'; worker-src 'self'; frame-src 'self'; child-src 'self'; form-action 'none'; "
                               "base-uri 'none'; object-src 'none'; frame-ancestors 'self'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
}

STUB_WORKER = """
self.onmessage = (e) => {
  self.postMessage({ type: 'progress', stage: 'model', percent: 50 });
  self.postMessage({ type: 'result', id: e.data.id, text: 'Drafted ' + e.data.task + ' ' + e.data.language + ' from ' + e.data.audio.length + ' samples' });
};
"""

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        if self.path.startswith("/app/"):
            for k, v in HEADERS.items():
                self.send_header(k, v)
        super().end_headers()
    def log_message(self, *a):
        pass

def make_png(path):
    """A 64x40 two-colour PNG, written without any imaging library."""
    w, h = 64, 40
    row = b"\x00" + b"".join(bytes((0, 72, 83)) if x < 32 else bytes((2, 203, 53)) for x in range(w))
    rows = row * h
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    data = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + \
        chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")
    Path(path).write_bytes(data)

def make_wav(path):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000)
        w.writeframes(b"".join(struct.pack("<h", int(8000 * ((i // 20) % 2 * 2 - 1))) for i in range(8000)))

def serve(directory):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(directory)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--chrome", default=None)
    ap.add_argument("--shots", default=None)
    ap.add_argument("--real-model", action="store_true", help="use the real Whisper model in src/vendor (needs npm run fetch-transcriber)")
    ap.add_argument("--speech", default=None, help="WAV of speech to transcribe with --real-model")
    ap.add_argument("--expect", default="", help="text the real transcript must contain")
    args = ap.parse_args()
    shots = Path(args.shots) if args.shots else None
    if shots: shots.mkdir(parents=True, exist_ok=True)

    work = Path(tempfile.mkdtemp())
    make_png(work / "map.png"); make_wav(work / "say.wav")
    if args.real_model and args.speech:
        shutil.copy(args.speech, work / "say.wav")
    (work / "fake.png").write_text("<svg xmlns='http://www.w3.org/2000/svg' onload='alert(1)'></svg>")
    shutil.copytree(ROOT / "src", work / "app")
    shutil.copytree(ROOT / "tests" / "e2e", work / "lms")
    srv = serve(work)
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    problems = []

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=args.chrome) if args.chrome else p.chromium.launch()
        ctx = browser.new_context(accept_downloads=True, viewport={"width": 1440, "height": 1000})
        page = ctx.new_page()
        console = []
        page.on("console", lambda m: console.append((m.type, m.text)))
        page.on("pageerror", lambda e: console.append(("pageerror", str(e))))
        requests = []
        page.on("request", lambda r: requests.append(r.url))

        page.goto(base + "/app/index.html")
        page.fill("#f-title", "Idaho <b>Geography</b>")
        page.check("#f-mode-graded")
        page.fill("#f-pass", "60")

        page.click("[data-add=flashcard]")
        page.get_by_label("Front (prompt)", exact=True).fill("Capital of Idaho")
        page.get_by_label("Back (answer)", exact=True).fill("Boise")

        # Pictures and sound: an SVG renamed .png is refused; a real PNG and WAV are accepted.
        with page.expect_file_chooser() as fc:
            page.click("button[aria-label='Add picture to the front']")
        fc.value.set_files(str(work / "fake.png"))
        page.wait_for_timeout(300)
        if "PNG, JPEG, GIF or WebP" not in page.inner_text("#status"):
            problems.append("fake PNG not refused: " + page.inner_text("#status"))
        with page.expect_file_chooser() as fc:
            page.click("button[aria-label='Add picture to the front']")
        fc.value.set_files(str(work / "map.png"))
        page.locator("#alt-front").wait_for()
        if "alt text" not in page.inner_text("#item-problems"):
            problems.append("missing alt text not flagged")
        page.fill("#alt-front", "Map of Idaho with Boise marked by a star")
        with page.expect_file_chooser() as fc:
            page.click("button[aria-label='Add sound to the back']")
        fc.value.set_files(str(work / "say.wav"))
        page.locator("#transcript-back").wait_for()
        page.fill("#transcript-back", "Boise.")

        # Draft a transcript with a stand-in worker (the real model is tested separately with --real-model).
        if not args.real_model:
            ctx.route("**/js/transcribe-worker.js", lambda r: r.fulfill(content_type="text/javascript", body=STUB_WORKER))
        page.click("#editor-body .media-card-audio button:has-text('Draft transcript automatically')")
        page.click("#confirm-yes")
        try:
            page.wait_for_selector("#review-back", timeout=180000 if args.real_model else 10000)
        except Exception:
            problems.append("no draft transcript: " + page.inner_text("#status"))
        drafted = page.input_value("#transcript-back")
        print("drafted transcript:", repr(drafted))
        if not args.real_model and not (drafted.startswith("Drafted transcribe en from ") and 15000 <= int(drafted.split()[4]) <= 17000):
            problems.append("audio not decoded to 16 kHz samples: %r" % drafted)
        if args.real_model and args.expect.lower() not in drafted.lower():
            problems.append("real transcript missing %r: %r" % (args.expect, drafted))
        if "Check the automatic transcript" not in page.inner_text("#item-problems"):
            problems.append("unreviewed automatic transcript not flagged")
        page.fill("#transcript-back", "Boise.")
        page.check("#review-back")

        # Another language: transcript is tagged with it, and an English translation can be drafted and must be confirmed.
        page.select_option("#lang-back", "es")
        if page.is_checked("#review-back"):
            problems.append("changing language did not reset the transcript review")
        if page.get_attribute("#transcript-back", "lang") != "es":
            problems.append("transcript field not tagged with its language")
        page.fill("#transcript-back", "Boise.")
        page.check("#review-back")
        page.click("#editor-body button:has-text('Draft English translation automatically')")
        page.wait_for_selector("#review-translation-back", timeout=180000 if args.real_model else 10000)
        tdraft = page.input_value("#translation-back")
        print("drafted translation:", repr(tdraft))
        if not args.real_model and not tdraft.startswith("Drafted translate es from "):
            problems.append("translation not requested with task and language: %r" % tdraft)
        if "English translation" not in page.inner_text("#item-problems"):
            problems.append("unreviewed translation not flagged")
        page.fill("#translation-back", "Boise.")
        page.check("#review-translation-back")
        if page.inner_text("#item-problems").strip():
            problems.append("problems remain after alt and transcript: " + page.inner_text("#item-problems"))

        page.click("[data-add=mc]")
        page.get_by_label("Question", exact=True).fill("Longest river in Idaho? <img src=x onerror=alert(1)>")
        page.get_by_label("Choice 1", exact=True).fill("Snake River")
        page.get_by_label("Choice 2", exact=True).fill("Boise River")
        page.get_by_label("Choice 3", exact=True).fill("Payette River")
        page.click("button[aria-label='Remove choice 4']")

        page.click("[data-add=tf]")
        page.get_by_label("Statement", exact=True).fill("Idaho borders Canada.")

        page.click("[data-add=fill]")
        page.locator("#editor-body textarea").first.fill("Idaho became a state in ____.")
        page.get_by_label("Accepted answer 1", exact=True).fill("1890")

        page.click("[data-add=match]")
        page.get_by_label("Pair 1, left side", exact=True).fill("Boise")
        page.get_by_label("Pair 1, right side", exact=True).fill("Ada County")
        page.get_by_label("Pair 2, left side", exact=True).fill("Caldwell")
        page.get_by_label("Pair 2, right side", exact=True).fill("Canyon County")
        page.click("button[aria-label='Remove pair 3']")

        page.click("[data-add=multi]")
        page.get_by_label("Question", exact=True).fill("Which are Idaho cities?")
        page.get_by_label("Choice 1", exact=True).fill("Nampa")
        page.get_by_label("Choice 2", exact=True).fill("Caldwell")
        page.get_by_label("Choice 3", exact=True).fill("Reno")
        page.click("button[aria-label='Remove choice 4']")

        page.click("#btn-import")
        page.fill("#import-text", "Gem State\tIdaho's nickname\nno separator here\nBogus Basin::Ski area near Boise")
        page.click("#import-go")
        status = page.inner_text("#status")
        if "Added 2" not in status or "Skipped line(s): 2." not in status:
            problems.append("import status unexpected: " + status)

        # Symbol insert into the last focused field
        page.click("#item-list li:nth-child(1) .item-select")
        page.get_by_label("Back (answer)", exact=True).click()
        page.keyboard.press("End")
        page.click("button[aria-label='Insert °']")
        if page.get_by_label("Back (answer)", exact=True).input_value() != "Boise°":
            problems.append("symbol insert failed")
        page.get_by_label("Back (answer)", exact=True).fill("Boise")

        page.click("#btn-preview-all")
        page.wait_for_timeout(500)
        frame = page.frame_locator(".preview-frame")
        if "Idaho <b>Geography</b>" not in frame.locator(".rb-title").inner_text():
            problems.append("preview title not shown as text")
        if shots: page.screenshot(path=str(shots / "editor.png"), full_page=True)

        # Draft persistence (IndexedDB, pictures and sound included)
        page.wait_for_timeout(700)
        page.reload()
        try:
            page.wait_for_function("document.querySelectorAll('#item-list li').length === 8", timeout=5000)
        except Exception:
            problems.append("draft not restored: %d items" % page.locator("#item-list li").count())
        page.click("#item-list li:nth-child(1) .item-select")
        if page.locator("#editor-body .media-thumb").count() != 1 or page.locator("#editor-body .media-audio").count() != 1:
            problems.append("media not restored from draft")

        with page.expect_download() as dl:
            page.click("#btn-export")
        zpath = work / "pkg.zip"
        dl.value.save_as(zpath)
        with page.expect_download() as dl2:
            page.click("#btn-save")
        saved = json.loads(Path(dl2.value.path()).read_text())
        if saved.get("format") != "rememberry-project" or len(saved["items"]) != 8 or len(saved.get("assets", {})) != 2:
            problems.append("saved project wrong")

        # Clear draft
        page.click("#btn-clear-draft")
        page.wait_for_timeout(300)
        left = page.evaluate("""() => new Promise(r => { const q = indexedDB.open('rememberry'); q.onsuccess = () => {
            const g = q.result.transaction('drafts').objectStore('drafts').get('current'); g.onsuccess = () => r(g.result === undefined); }; })""")
        if not left:
            problems.append("draft not cleared from IndexedDB")

        # Export blocked on unfinished work
        page.click("[data-add=mc]")
        page.click("#btn-export")
        if not page.locator("#dlg-problems").is_visible():
            problems.append("problems dialog did not open")
        if shots: page.screenshot(path=str(shots / "problems.png"))
        page.click("#problems-close")

        editor_errors = [c for c in console if c[0] in ("error", "pageerror")]
        if editor_errors:
            problems.append("editor console errors: %r" % editor_errors)
        external = [u for u in requests if not (u.startswith(base) or u.startswith("blob:") or u.startswith("data:"))]
        if external:
            problems.append("editor made external requests: %r" % external)

        # ---- run the exported package against the stub LMS ----
        pkg_dir = work / "lms" / "pkg"
        with zipfile.ZipFile(zpath) as z:
            if z.testzip() is not None:
                problems.append("zip CRC check failed")
            z.extractall(pkg_dir)
        lms = ctx.new_page()
        lconsole = []
        lms.on("console", lambda m: lconsole.append((m.type, m.text)))
        lms.on("pageerror", lambda e: lconsole.append(("pageerror", str(e))))
        lrequests = []
        lms.on("request", lambda r: lrequests.append(r.url))
        missing = []
        lms.on("response", lambda r: missing.append(r.url) if r.status >= 400 and not r.url.endswith("/favicon.ico") else None)
        lms.goto(base + "/lms/scorm_host.html?pkg/index.html")
        sco = lms.frame_locator("#sco")
        sco.locator(".rb-title").wait_for()

        answered_wrong = 0
        seen_picture = seen_sound = False
        for step in range(30):
            body = sco.locator(".rb-body")
            if body.locator(".rb-end-title").count():
                break
            kind = body.locator(".rb-item-type").inner_text().lower()
            if "flashcard" in kind:
                img = body.locator("img.rb-image")
                if img.count():
                    ok = img.evaluate("i => i.complete && i.naturalWidth === 64 && i.alt")
                    if ok != "Map of Idaho with Boise marked by a star":
                        problems.append("package picture not shown with alt: %r" % ok)
                    seen_picture = True
                body.get_by_role("button", name="Show answer").click()
                aud = body.locator("audio.rb-audio")
                if aud.count():
                    dur = aud.evaluate("a => new Promise(r => a.readyState >= 1 ? r(a.duration) : a.addEventListener('loadedmetadata', () => r(a.duration)))")
                    if not (dur > 0.5):
                        problems.append("package sound not loaded: %r" % dur)
                    body.get_by_text("Show transcript (Spanish)").click()
                    body.get_by_text("Show English translation").click()
                    if body.locator("details p[lang=es]").inner_text() != "Boise." or body.locator("details p[lang=en]").count() != 1:
                        problems.append("transcript or translation not shown with language tags")
                    seen_sound = True
                if shots and step == 0:
                    lms.wait_for_timeout(800); lms.screenshot(path=str(shots / "player-card.png"))
                body.get_by_role("button", name="Got it").click()
                continue
            if "multiple choice" in kind:
                body.get_by_label("Snake River", exact=True).check()
            elif "true or false" in kind:
                body.get_by_label("True", exact=True).check()
            elif "fill" in kind:
                body.get_by_role("textbox").fill("  1890 ")
            elif "matching" in kind:
                body.get_by_label("Boise", exact=True).select_option(label="Ada County")
                body.get_by_label("Caldwell", exact=True).select_option(label="Canyon County")
            elif "choose all" in kind:
                body.get_by_label("Nampa", exact=True).check()  # deliberately incomplete -> wrong
                answered_wrong += 1
            if shots and "matching" in kind:
                lms.screenshot(path=str(shots / "player-matching.png"))
            body.get_by_role("button", name="Check answer").click()
            if shots and "choose all" in kind:
                lms.wait_for_timeout(800); lms.screenshot(path=str(shots / "player-feedback.png"))
            body.get_by_role("button", name="Next").or_(body.get_by_role("button", name="See results")).click()
        if shots: lms.wait_for_timeout(900); lms.screenshot(path=str(shots / "player-end.png"))
        end_text = sco.locator(".rb-body").inner_text()

        log = lms.evaluate("LMS_LOG")
        lms.close()  # triggers pagehide -> LMSFinish
        page.wait_for_timeout(300)
        # Re-read the log via a fresh evaluation is not possible after close; inspect the captured copy.
        sets = {e[1]: e[2] for e in log if e[0] == "LMSSetValue"}
        gets = [e[1] for e in log if e[0] == "LMSGetValue"]
        if log[0][0] != "LMSInitialize": problems.append("did not initialize first")
        if any("student" in g for g in gets): problems.append("read learner data: %r" % gets)
        if sets.get("cmi.core.score.raw") != "80": problems.append("score.raw = %r" % sets.get("cmi.core.score.raw"))
        if sets.get("cmi.core.lesson_status") != "passed": problems.append("status = %r" % sets.get("cmi.core.lesson_status"))
        if "4 of 5" not in end_text: problems.append("end text: " + end_text)
        if not (seen_picture and seen_sound): problems.append("picture or sound not seen in package")
        if missing: problems.append("package files missing: %r" % missing)
        pkg_errors = [c for c in lconsole if c[0] == "pageerror" or (c[0] == "error" and "404" not in c[1])]
        if pkg_errors: problems.append("package console errors: %r" % pkg_errors)
        external = [u for u in lrequests if not u.startswith(base)]
        if external: problems.append("package made external requests: %r" % external)
        browser.close()

    srv.shutdown()
    print(json.dumps({"lms_calls": len(log), "sets": sets}, indent=1))
    if problems:
        print("FAILED:\n - " + "\n - ".join(problems))
        sys.exit(1)
    print("E2E PASSED")

if __name__ == "__main__":
    main()
