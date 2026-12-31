"""Compile and open every valid combination of the seven module switches."""

import json
import shutil
from itertools import product
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import sync_playwright

from learnatlas.build import build
from learnatlas.compiler import Compiler

ROOT = Path(__file__).resolve().parents[1]
MODULES = ("lessons", "vocabulary", "questions", "mistakes", "exams", "statistics", "cards")
TOPIC = {
    "id": "motion",
    "main": ["measuring"],
    "title": "Change and time",
    "objective": "Relate a change in position to elapsed time.",
    "questions": ["cart-rate"],
}


def combinations():
    for bits in product((False, True), repeat=len(MODULES)):
        read, words, bank, errors, exams, _, cards = bits
        if not (read or words or bank) or (cards and not read) or (errors and not bank):
            continue
        if exams and not (read or bank):
            continue
        yield dict(zip(MODULES, bits, strict=True))


CHECK = r"""()=>{
 const issues=[];
 const assert=(condition, message)=>{if(!condition)issues.push([location.hash,message])};
 const visible=(sel)=>!!document.querySelector(sel)?.getClientRects().length;
 const active=enabled;
 const conditions=[
   ['#catalogTab',active.lessons],
   ['[data-panel=Vocabulary]',active.vocabulary],
   ['[data-panel=Mistakes]',active.mistakes],
   ['.card.review',active.questions||active.lessons],
   ['#stats',active.statistics],
   ['.card.word',active.vocabulary],
   ['#dataTools',true],
   ['.languageChoice',platform.languages.length>1],
   ['#practiceTab',active.questions&&!active.lessons]
 ];
 for (const [sel,wanted] of conditions)assert(visible(sel)===wanted,sel);
 const go=(path)=>{
   history.replaceState(null,'','#'+path);
   route();
   const text=document.body.innerText;
   assert(!/\b(?:undefined|NaN|null)\b/.test(text),'invalid text');
   assert(document.documentElement.scrollWidth<=innerWidth+1,'overflow');
   for(const link of document.querySelectorAll('a[href^="#"]')){
     if(!link.getClientRects().length)continue;
     const part=link.getAttribute('href').slice(1).split('/')[0];
     const feature={lesson:'lessons',catalog:'lessons',vocabulary:'vocabulary',practice:'questions',
        mistakes:'mistakes',stats:'statistics',ap:'exams',exam:'exams'}[part];
     if(feature)assert(active[feature],'visible link to '+feature);
   }
 };
 assert(!active.questions || bank.has('cart-rate'),'bank');
 assert(active.questions || bank.size===0,'disabled question data');
 assert(active.vocabulary || terms.length===0,'disabled dictionary');
 assert(active.lessons || topicIds.length===0,'disabled reader');
 assert(active.exams || examEntries.size===0,'disabled exam');
 go('');
 go('catalog');
 assert(visible('#catalogView')===active.lessons,'catalog');
 go('lesson/measuring');
 assert(!!currentLesson===active.lessons,'lesson');
 if(active.lessons){
    assert(active.cards || !Object.keys(lessons.measuring.cards).length,'disabled cards');
    assert(visible('#catalogView'),'reader');
    assert(active.vocabulary || !document.querySelector('#catalogView .gloss'),'dead glossary');
 }
 go('practice');
 assert(visible('#practice')===active.questions,'bank route');
 if(active.questions){
   const result=scoreQuestion('cart-rate',0);
   assert(!result.correct && profile.scores['cart-rate'].n===1,'attempt');
 }
 go('mistakes');
 assert(!hubEl.hidden===active.mistakes,'mistakes route');
 go('vocabulary');
 assert(!hubEl.hidden===active.vocabulary,'word route');
 go('ap/motion');
 assert(visible('#practice')===active.exams,'exam route');
 if(active.exams){
   assert(visible('#exam-motion'),'exam map');
   assert(visible('#exam-motion a.primary')===active.questions,'coverage practice');
 }
 go('exam');
 assert(visible('#mockBody')===(active.exams&&active.questions),'exam scoring');
 go('');
 assert(visible('#dashboard') && visible('#dataTools'),'home');
 assert(validateImport(snapshot()),'valid snapshot');
 return issues;
}"""


def matrix():
    with TemporaryDirectory() as tmp, sync_playwright() as pw:
        workspace = Path(tmp)
        target = workspace / "content"
        shutil.copytree(ROOT / "examples/content", target)
        (target / "exam-map.json").write_text(json.dumps({"topics": [TOPIC]}), encoding="utf-8")
        browser = pw.chromium.launch()
        context = browser.new_context(
            offline=True, viewport={"width": 320, "height": 700}, reduced_motion="reduce"
        )
        page = context.new_page()
        page.set_default_timeout(5000)
        bad = []
        page.on("pageerror", lambda err: bad.append(str(err)[:200]))
        page.on(
            "request",
            lambda request: bad.append("Unexpected network") if request.url.startswith("http") else None,
        )
        total = 0
        for index, switches in enumerate(combinations()):
            name = f"switches-{index}"
            profile = workspace / "platform.yaml"
            profile.write_text(
                json.dumps(
                    {
                        "version": 1,
                        "id": name,
                        "name": "Atlas",
                        "modules": switches,
                        "languages": ["en", "zh"] if index % 2 else ["en"],
                    }
                ),
                encoding="utf-8",
            )
            compiler = Compiler(profile, deterministic=True)
            output = build(compiler, workspace / (name + ".html"))
            page.goto(output.as_uri())
            page.wait_for_selector("body[data-ready=true]")
            errors = page.evaluate(CHECK)
            assert not errors and not bad, (name, switches, errors, bad)
            total += 1
        context.close()
        browser.close()
        assert total == 66
        print(f"Passed all {total} module combinations", flush=True)
