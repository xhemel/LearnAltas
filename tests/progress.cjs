// Exercise only the reviewed runtime in the base checkout. No input package scripts are evaluated.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = (p) => fs.readFileSync(path.resolve(__dirname, '..', p), 'utf8');
const context = vm.createContext({ assert, console });
vm.runInContext(
  `const platform={storageKey:"demo.study",legacyKeys:["v1.study"]};
  const data={aliases:{lesson:{old:"new"},card:{"old-c":"new-c"},question:{"q0":"q1"},term:{former:"word"}}};
  const termIndex=new Map([["word",0]]),wordKey=()=>"stable-key";` +
    read('framework/scheduler/review.js') +
    '\n' +
    read('framework/progress/migrate.js') +
    `
  const now=new Date(2026,2,7,19).getTime();
  const tomorrow=new Date(2026,2,8,19).getTime();
  const day=localDay(now);
  assert.equal(localDay(tomorrow)-day,1);
  const s=createReviewService({terms:[1,2,5],questions:[1,3,7,14]});
  const primary={id:"item",prompt:"Base",concepts:["distance"]};
  const others=new Map([
   ["item",primary],
   ["duplicate",{...primary}],
   ["unrelated",{prompt:"Noise",concepts:["other"]}],
   ["embedded",{prompt:"Dependent",concepts:["distance"],scope:"embedded"}],
   ["near",{prompt:"Related",concepts:["distance"]}],
   ["direct",{prompt:"Transfer",concepts:["distance"],variantOf:"item"}]
  ]);
  assert.equal(s.variant("item",others,{}),"direct");
  assert(s.isVariant(primary,{id:"other",variantOf:"item"}));
  assert(s.isVariant({id:"two",variantOf:"item"},{id:"other",variantOf:"item"}));
  assert(!s.isVariant(primary,{id:"near",concepts:["distance"]}));
  assert.equal(s.variant("unrelated",others,{}),null);
  const wrong=s.answer(null,1,false,now);
  assert.equal(wrong.mastery,"retry");
  assert.deepEqual(s.due({item:wrong},["item","unknown"],day),["item"]);
  const fixed=s.answer(wrong,2,true,now);
  assert.deepEqual([fixed.mastery,fixed.delayedStreak,fixed.misses,fixed.due],["corrected",0,1,day+1]);
  const repeat=s.answer(fixed,2,true,now+1000);
  assert.deepEqual([repeat.step,repeat.due,repeat.delayedStreak],[0,day+1,0]);
  let record=s.answer(repeat,2,true,tomorrow);
  assert.deepEqual([record.step,record.due,record.mastery,record.delayedStreak],[1,day+4,"retaining",1]);
  for(const offset of [4,11]){
    record=s.answer(record,2,true,new Date(2026,2,7+offset,19).getTime(),"review");
  }
  assert.equal(record.mastery,"mastered");
  assert.equal(record.streak,5);
  assert.deepEqual(record.wrongOptions,[1]);
  const missed=s.answer(record,0,false,tomorrow+86400000*20);
  assert.deepEqual([missed.step,missed.delayedStreak,missed.wrongOptions],[0,0,[1,0]]);
  const late=s.answer(wrong,2,true,tomorrow);
  assert.equal(late.delayedStreak,0);
  assert.equal(late.due,day+2);
  assert.deepEqual(s.advance(null,true,s.terms,day),{step:0,due:day+1});
  assert.deepEqual(s.advance({step:0,due:day},true,s.terms,day),{step:1,due:day+2});
  assert.deepEqual(s.advance({step:2,due:day},false,s.terms,day),{step:0,due:day+1});
  const old={
    format:"v1.study",language:"zh",last:"old",notes:{old:"Saved note",archived:"Retired content"},
    schedule:{former:{due:day,step:0}},progress:{former:{passed:["meaning"]}},
    read:{old:84},completed:{old:true},queued:["former"],learned:[],starred:["former"],
    cards:{"old-c":{version:1,value:{pos:0,question:"q0"}}},
    scores:{q0:{n:4,right:2}},errors:[["q0",{count:2,last:1,done:false}]],
    days:{"20000":{n:3,right:1,terms:["former"],ms:300}}
  };
  const migrated=validateImport(old);
  assert.equal(migrated.schema,3);
  assert.equal(migrated.notes.new,"Saved note");
  assert.equal(migrated.notes.archived,"Retired content");
  assert.equal(migrated.cards["new-c"].value.question,"q1");
  assert.equal(migrated.days["20000"].terms[0],"stable-key");
  assert.deepEqual(migrated.progress["stable-key"].passed,["meaning"]);
  assert.equal(migrated.scores.q1.legacy.lastWrong,1);
  assert.deepEqual(migrated.scores.q1.history,[]);
  assert.deepEqual(validateImport(migrated),migrated);
  assert.equal(old.cards["old-c"].value.question,"q0");
  const next=s.answer(migrated.scores.q1,2,true,now);
  const advanced=validateImport({...migrated,scores:{q1:next}});
  assert.deepEqual([next.n,next.right,next.history.length],[5,3,1]);
  for(const patch of [{format:"another"}, {schema:17}, {notes:{new:"A",old:"B"}},
   {scores:{q1:{...next,misses:71}}}, {cards:{card:{version:1,value:{response:{tokenOrder:"bad"}}}}},
   {examSession:{items:["q1"],answers:{},state:{pos:2}}}, {days:{nope:{}}}, {learned:1}]){
    assert.throws(()=>validateImport({...advanced,...patch}));
  }
  `,
  context,
  { timeout: 5000 }
);
console.log('Passed review timing, transfer, migration, aliases, retained history and import checks.');
