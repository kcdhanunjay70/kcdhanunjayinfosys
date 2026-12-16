import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {GATE_DA_FREE_SAMPLE_ID,isGateDa,gateDaPricing,gateExamFee,daStudyFields,daAnalysis} from '../backend/gate-da-study.js';
const da=(type,title='',extra={})=>({type,title,...extra});

test('existing GATE DA previous-year papers receive launch fee ₹19',()=>{
  for(const year of [2024,2025,2026]){
    const exam=da('gate da '+year,'GATE DA '+year+' Mock Exam');
    assert.equal(gateExamFee(exam),19);
    assert.equal(gateDaPricing(exam).regular,49);
  }
});
test('protected sample remains free; other GATE subjects unchanged',()=>{
  assert.equal(gateExamFee(da('gate da 2027','Sample',{id:GATE_DA_FREE_SAMPLE_ID})),0);
  for(const type of ['gate cs 2024 set 1','gate cs 2026 set 2','gate ece','rrb ntpc cbt-1']){
    assert.equal(isGateDa(da(type)),false);assert.equal(gateExamFee(da(type)),100);
  }
});
test('explicit DA mock categories match proposed pricing, unknown remains unchanged',()=>{
  for(const [title,amount] of [['GATE DA Subject-wise Mock Test',29],['GATE DA Full-Length Mock 01',49],['GATE DA Advanced Mock 01',79],['GATE DA 2027 Mock Test',100]]) assert.equal(gateExamFee(da('gate da',title)),amount);
  assert.equal(gateExamFee(da('gate da','Unclassified',{gate_da_kind:'full'})),49);
  assert.equal(gateExamFee(da('gate da','GATE DA Mock 02',{question_count:65,total_marks:100,duration:180})),49);
  assert.equal(gateExamFee(da('gate cs 2026 set 1','GATE DA Mock',{gate_da_kind:'full'})),100);
  assert.equal(isGateDa(da('data science and ai','GATE 2027 Mock')),true);
});
test('structured study fields accept supplied translations without inventing content',()=>{
  assert.deepEqual(daStudyFields({correct_answer:'A'}),{});
  const fields=daStudyFields({topic:'Probability',difficulty:'Medium',explanation:'Bayes rule',explanationTe:'బేయెస్ నియమం',solution:{steps:{en:'Step 1',hi:'पहला चरण',de:'ignore'},formula:'P(A|B)'}});
  assert.deepEqual(fields,{topic:'Probability',difficulty:'Medium',solution:{explanation:{en:'Bayes rule',te:'బేయెస్ నియమం'},steps:{en:'Step 1',hi:'पहला चरण'},formula:{en:'P(A|B)'}}});
  assert.equal(Object.hasOwn(fields,'correct_answer'),false);
});
test('marks to all and skipped questions are excluded from accuracy; negatives and topic analysis are real',()=>{
  const analysis=daAnalysis([
    {selected:'A',status:'correct',marks:1,awarded:1,topic:'DBMS',explanation:'Saved'},
    {selected:'B',status:'wrong',marks:2,awarded:-0.67,topic:'DBMS'},
    {selected:null,status:'skipped',marks:1,awarded:0},
    {selected:null,status:'correct',awardAll:true,marks:2,awarded:2}
  ]);
  assert.equal(analysis.accuracy,50);assert.equal(analysis.negativeMarks,0.67);
  assert.equal(analysis.attempted,2);assert.equal(analysis.marksAwardedAll,1);
  assert.equal(analysis.solutionCount,1);assert.equal(analysis.topics[0].earned,0.33);
  assert.equal(analysis.topics[1].topic,'Unclassified');
  assert.equal(daAnalysis([{status:'skipped',selected:null}]).accuracy,null);
});

test('GATE one-third penalties are aggregated without per-row rounding drift',()=>{
 const result=daAnalysis(Array.from({length:3},()=>({question_type:'MCQ',status:'wrong',selected:'C',marks:1,awarded:-0.33})));
 assert.equal(result.negativeMarks,1);
});
test('active-question response remains allowlisted; review is authenticated and owner-scoped',()=>{
 const server=readFileSync(new URL('../backend/server.js',import.meta.url),'utf8');
 const active=server.slice(server.indexOf("app.get('/api/exam/get-active'"),server.indexOf("app.post('/api/exam/session'"));
 const questionResponse=active.slice(active.indexOf('questions: questions.map'));
 for(const sensitive of ['correct_answer','correctOptions','officialKey','acceptedRange','explanation','solution']) assert.equal(questionResponse.includes(sensitive),false,sensitive);
 assert.ok(server.includes("app.get('/api/results/:id/review',auth,"));
 const review=readFileSync(new URL('../backend/exam-review.js',import.meta.url),'utf8');
 assert.ok(review.includes('results.findOne({ id, user_id: userId }'));
});
