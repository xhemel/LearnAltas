"""Functional tests for the repository's reviewed, original examples only."""

import json
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

SIZES = [(1360, 900), (820, 1080), (390, 844), (320, 675)]
PROFILES = ("reading", "questions", "vocabulary", "full")


def storage_pressure(browser, folder):
    ctx = browser.new_context(offline=True, reduced_motion="reduce", viewport={"width": 390, "height": 844})
    page = ctx.new_page()
    target = (folder / "full.html").resolve().as_uri()

    def visit(page):
        page.set_default_timeout(5000)
        page.goto(target)
        page.wait_for_selector("body[data-ready=true]")

    visit(page)
    ev = page.evaluate
    assert ev("""()=>{profile.notes.measuring="initial";return saveStudy()}""")
    assert ev("""()=>{
     window.oldWrite=Storage.prototype.setItem;
     Storage.prototype.setItem=function(k,v){
       if(k===progressSlot)throw new DOMException('Test storage full','QuotaExceededError');
       return oldWrite.call(this,k,v);
     };
     profile.notes.measuring='recent';
     return !saveStudy()&&writePending&&JSON.parse(localStorage.getItem(progressSlot)).notes.measuring==='initial';
    }""")
    page.locator("#storageIssue button").wait_for()
    with page.expect_download() as dl:
        page.locator("#storageIssue button").click()
    assert json.loads(dl.value.path().read_bytes())["notes"]["measuring"] == "recent"
    page.locator("#dataTools").click()
    page.locator("#localVersions>button").click()
    assert "not saved" in page.locator("#statusText").inner_text()
    assert ev("archiveRecords().length===0")
    page.keyboard.press("Escape")
    assert ev("""()=>{
      Storage.prototype.setItem=oldWrite;
      return saveStudy()&&!writePending&&$('storageIssue').hidden;
    }""")
    second = ctx.new_page()
    visit(second)
    assert second.evaluate("profile.notes.measuring==='recent'")
    assert second.evaluate("""()=>{
      const event=new StorageEvent("storage",{key:progressSlot,newValue:JSON.stringify({rev:0})});
      window.dispatchEvent(event);
      window.dispatchEvent(new StorageEvent("storage",{key:null}));
      return !frozen;
    }""")
    assert ev("()=>{profile.notes.measuring='newer';return saveStudy()}")
    second.wait_for_function("frozen")
    assert second.evaluate("()=>{profile.notes.measuring='stale';return !saveStudy()}")
    assert ev("JSON.parse(localStorage.getItem(progressSlot)).notes.measuring==='newer'")
    # Independent tab races can yield different bytes at the same revision.
    assert ev("""()=>{
      const record=JSON.parse(localStorage.getItem(progressSlot));
      record.notes.measuring='parallel';
      localStorage.setItem(progressSlot,JSON.stringify(record));
      return !saveStudy()&&frozen&&JSON.parse(localStorage.getItem(progressSlot)).notes.measuring==='parallel';
    }""")
    ctx.close()
    print("Quota, export, recovery and stale tab passed", flush=True)


def growing_dictionary(browser, folder):
    """A lone word has no genuine distractors. Only test what can be graded."""
    path = folder / "vocabulary.html"
    source = path.read_text(encoding="utf-8")
    before, rest = source.split('<script type="application/json" id="course-data">', 1)
    content, end = rest.split("</script>", 1)
    model = json.loads(content)
    model["terms"] = model["terms"][:1]
    model["terms"][0]["related"] = []
    value = json.dumps(model).replace("<", "\\u003c")
    with TemporaryDirectory() as tmp:
        sample = Path(tmp) / "one.html"
        sample.write_text(
            before + '<script type="application/json" id="course-data">' + value + "</script>" + end,
            encoding="utf-8",
        )
        page = browser.new_page(offline=True, reduced_motion="reduce")
        page.set_default_timeout(4500)
        page.goto(sample.as_uri())
        page.wait_for_selector("body[data-ready=true]")
        page.click("[data-panel=Vocabulary]")
        page.click("[data-study=learn]")
        page.fill("#typedTerm", page.evaluate("wordName(0)"))
        page.keyboard.press("Enter")
        page.wait_for_selector("#studyHub .entryMeaning")
        assert page.evaluate(
            "deck.answer.correct && statsOf(0).passed.join()==='context' && flags.learned.size===1"
        )
        page.reload()
        page.wait_for_selector("body[data-ready=true]")
        assert page.evaluate("flags.learned.size===1")
        sample.write_text(source, encoding="utf-8")
        page.reload()
        page.wait_for_selector("body[data-ready=true]")
        assert page.evaluate("!flags.learned.size && remaining(statsOf(0)).join()==='meaning,term'")
        page.close()
        print("Single-term and growing dictionary passed", flush=True)


def verify(browser, folder, name, w, h, shots=None):
    page = browser.new_page(
        viewport={"width": w, "height": h}, has_touch=w <= 820, reduced_motion="reduce", offline=True
    )
    page.set_default_timeout(4000)
    problems = []
    page.on("pageerror", lambda exc: problems.append(exc.stack[:300]))
    page.on("console", lambda msg: problems.append(msg.text[:240]) if msg.type == "error" else None)
    page.on(
        "request", lambda req: problems.append("External request") if req.url.startswith("http") else None
    )
    page.add_init_script("let seed=426;Math.random=()=>((seed=seed*16807%2147483647)/2147483647)")
    page.goto((folder / (name + ".html")).resolve().as_uri())
    wait = page.wait_for_selector
    wait("body[data-ready=true]")
    ev = page.evaluate
    find = page.locator
    press = page.keyboard.press

    def click(s):
        find(s).first.click()

    def check(label, shot=False):
        page.wait_for_timeout(50)
        assert not problems, (name, w, label, problems)
        assert ev("document.documentElement.scrollWidth<=innerWidth+1"), (name, w, label, "overflow")
        if shot and shots:
            page.screenshot(path=shots / f"{name}-{w}-{label}.png")

    def go(value):
        ev("v=>location.hash=v", value)
        page.wait_for_timeout(85)

    check("home", True)
    assert not ev("document.querySelectorAll('[data-panel]:not([hidden])').length===0") or name == "reading"
    assert ev("!document.querySelector('[hidden] button:focus')")
    assert ev(
        "enabled.lessons===!$('catalogTab').hidden && enabled.vocabulary===!$('swap').closest('.word').hidden"
    )
    if name == "reading":
        assert ev("!data.terms && !data.questions && !data.exam && !data.libraries")
        for target in ["vocabulary", "practice", "mistakes", "exam"]:
            go(target)
            assert find("#dashboard").is_visible()
        click("#catalogTab")
        wait(".lessonRow")
        click(".unitName button")
        assert find(".unitName button").first.get_attribute("aria-expanded") == "false"
        click(".unitName button")
        click(".lessonRow")
        wait("#courseBody h2")
        assert find("math").count() and find("table").count() and find("figure img").count()
        assert not find("#courseBody .lessonCard,#courseBody .gloss").count()
        assert not find("#moreReading a[href^='#practice']").count()
        check("lesson", True)
        click("#complete")
        click("#myNotes summary")
        find("#myNotes textarea").fill("First draft")
        page.reload()
        wait("#complete")
        assert ev("profile.completed.measuring&&profile.notes.measuring==='First draft'")
        click("#moreReading .primary")
        wait("#courseBody[data-lesson=applying]")
        check("next")
    if name == "questions":
        assert ev("!data.terms && !data.lessons && !data.units && bank.has('standalone')")
        click("#dashboard .lesson .primary")
        wait("#practice .lessonCard")
        check("bank", True)
        go("practice/one/cart-rate")
        click("#practice [data-choice='0']")
        assert ev("!attempts.get('cart-rate').done")
        click("button[data-panel=Mistakes]")
        wait("#mistakeList")
        click(".missRow [data-retry]")
        click(".retryContent [data-answer='1']")
        check("correction", True)
        assert ev("attempts.get('cart-rate').done && profile.scores['cart-rate'].due===localDay()+1")
        assert "Try a variation" in find("#mistakeList .reviewNote .link").first.inner_text()
        click("#mistakeList .reviewNote .link")
        wait("#practice .qtable")
        click("#practice [data-choice='0']")
        assert ev("profile.scores['cart-rate'].delayedStreak===0 && profile.scores['cart-second'].right===1")
        go("practice/one/cart-number")
        find(".shortAnswer input").fill("2.0005")
        press("Enter")
        assert ev("profile.scores['cart-number'].right===1")
        ev("""()=>{const now=Date.now();Date.now=()=>now+86400000}""")
        go("practice/due")
        check("review")
        assert ev("dueQuestions().includes('cart-rate')")
        go("practice/one/cart-rate")
        click("#practice [data-choice='1']")
        assert ev(
            "profile.scores['cart-rate'].delayedStreak===1&&profile.scores['cart-rate'].due===localDay()+3"
        )
        assert not find("#practice a[href^='#lesson/']").count()
    if name == "vocabulary":
        assert ev("!data.lessons && !data.questions && !data.units")
        click("[data-panel=Vocabulary]")
        wait("#wordSearch")
        click(".wordRow [data-detail]")
        wait("#termDetail[open]")
        assert not find("#termDetail .place").count()
        press("Escape")
        click("[data-study=learn]")
        wait(".studyChoice")
        assert not find("#studyHub .entryMeaning").count()
        check("learn", True)
        modes = []
        for _ in range(16):
            if find(".sessionDone").count():
                break
            i, mode, answer = ev("""()=>{const i=deck.queue[0],q=deck.question;
              return [i,q.mode,q.mode==='context'?wordName(i):q.choices.indexOf(i)+1]}""")
            assert (i, mode) not in modes
            modes.append((i, mode))
            if mode == "context":
                find("#typedTerm").fill(answer)
                press("Enter")
            else:
                press(str(answer))
            wait("#studyHub .entryMeaning")
            assert ev("deck.answer.correct")
            press("Space")
        wait(".sessionDone")
        check("session", True)
        assert len(modes) == 12 and ev("flags.learned.size===4")
        click("[data-study=exit]")
        click("[data-study=review]")
        wait("[data-rate=known]")
        press("w")
        wait(".studyChoice")
        assert ev("deck.review && activePlan(deck.queue[0]).plan.length===2")
        press("Escape")
        check("review")
    if name == "full":
        click("#dashboard .lesson .primary")
        wait(".lessonCard")
        click("#courseBody [data-term-id=distance]")
        wait("#termPop")
        click("#moreTerm")
        wait("#termDetail[open] .termReading .notesFigure img")
        page.wait_for_function("document.querySelector('#termDetail .notesFigure img').naturalWidth>0")
        check("linked-figure")
        press("Escape")
        press("Escape")
        click(".frameStepper [aria-label='Next step']")
        click("#courseBody [data-choice='0']")
        check("lesson", True)
        page.reload()
        wait("#courseBody .cardResult")
        assert ev("profile.cards.travel.value.pos===1 && attempts.size===1")
        go("lesson/applying")
        wait("iframe[data-ready=true]")
        iframe = page.frame_locator("iframe")
        iframe.locator("button").click()
        page.wait_for_function("profile.cards.clicker?.value?.custom?.seconds===1")
        assert page.frames[-1].evaluate(
            """()=>{try{parent.document.body;return false}catch{return typeof profile==='undefined'}}"""
        )
        page.select_option("#language", "zh")
        wait("iframe[data-ready=true]")
        assert "1 s" in iframe.locator("button").inner_text()
        check("custom", True)
        go("practice/one/order")
        for i, v in enumerate([1, 2, 0]):
            click(f"#practice [data-token='{v}']")
            click(f"#practice [data-position='{i}']")
        click("#practice .checkPairs")
        assert ev("profile.scores.order.right===1")
        check("sorting")
        go("exam")
        click("#mockBody .primary")
        wait("#examCard")
        for position in range(7):
            q = ev("question(mock.items[mock.state.pos])")
            if q["type"] == "mcq":
                click(f"#examCard [data-answer='{q['answer']}']")
            elif q["type"] == "short":
                find("#examCard input").fill(q["answer"][0])
                press("Enter")
            else:
                for i, v in enumerate(q["answer"]):
                    click(f"#examCard [data-token='{v}']")
                    click(f"#examCard [data-position='{i}']")
                click("#examCard .checkPairs")
            if position == 2:
                before = ev("[mock.items,mock.state.pos,dayRecord().n]")
                page.reload()
                wait("#examCard .cardFoot button")
                assert ev("[mock.items,mock.state.pos,dayRecord().n]") == before
            click("#examCard .cardFoot button")
        assert ev("!profile.examSession && profile.examRuns.at(-1).right===7")
        check("exam")
        go("")
        click("#dataTools")
        click("#localVersions > button")
        assert find("#localVersions details button").count() > 0
        press("Escape")
        check("backup")
    print(f"{name} {w} passed", flush=True)
    page.close()


def run(folder, shots=None, profiles=PROFILES, sizes=SIZES):
    if shots:
        shots.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        try:
            if "full" in profiles:
                storage_pressure(browser, folder)
            if "vocabulary" in profiles:
                growing_dictionary(browser, folder)
            for name in profiles:
                for w, h in sizes:
                    verify(browser, folder, name, w, h, shots)
        finally:
            browser.close()


if __name__ == "__main__":
    run(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
