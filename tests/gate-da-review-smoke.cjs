// Local isolated frontend smoke test: use fixture API results, no production or MongoDB access.
const { chromium } = require('playwright');
const fs=require('node:fs');
const assert=require('node:assert/strict');
const path=require('node:path');
const root=path.join(__dirname,'../frontend');
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH || undefined,args:['--no-sandbox']});
 try{
  for(const mobile of [false,true]){
   const page=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1280,height:900}});
   const errors=[];page.on('pageerror',error=>errors.push(error.message));
   const row={number:1,question:'What is Bayes rule?',options:['A','B','C','D'],questionTranslations:{en:'What is Bayes rule?'},optionTranslations:{},questionImages:[],optionImages:[[],[],[],[]],selected:'B',correctAnswer:'A',status:'wrong',marks:1,awarded:-0.33,question_type:'MCQ',topic:'Probability',solution:{explanation:{en:'Apply conditional probability.',te:'షరతులతో కూడిన సంభావ్యత.'},steps:{en:'Step 1: calculate probability.'}}};
   const row2={...row,number:2,question:'Missing solution',solution:undefined,questionTranslations:{},status:'skipped',selected:null};
   const result={exam:'GATE DA 2024',score:0,total:2,percentage:0,review:{counts:{correct:0,wrong:1,skipped:1},rows:[row,row2]},gateDaAnalysis:{accuracy:0,platformRank:1,attempts:2,attempted:1,correct:0,wrong:1,negativeMarks:0.33,skipped:1,marksAwardedAll:0,solutionCount:1,topics:[{topic:'Probability',earned:-0.33,maximum:2,questions:2}]}};
   await page.addInitScript(()=>localStorage.setItem('token','test-token'));
   await page.route('http://fixture.local/**',route=>{
    const pathname=new URL(route.request().url()).pathname;
    if(pathname.startsWith('/api/results/'))return route.fulfill({json:{success:true,viewerRole:'student',result}});
    if(pathname==='/student-session.js')return route.fulfill({body:'',contentType:'text/javascript'});
    const filename=path.join(root,pathname.slice(1));
    if(!fs.existsSync(filename))return route.fulfill({status:404});
    return route.fulfill({body:fs.readFileSync(filename),contentType:pathname.endsWith('.js')?'text/javascript':pathname.endsWith('.css')?'text/css':'text/html'});
   });
   await page.goto('http://fixture.local/exam-review.html?id=test');
   await page.getByText('Apply conditional probability.',{exact:true}).waitFor();
   assert.equal(await page.getByText('Detailed explanation not yet available for this question.').count(),1);
   await page.locator('#reviewLanguage').selectOption('te');
   await page.getByText('షరతులతో కూడిన సంభావ్యత.',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Analysis'}).click();
   await page.getByText('Topic performance',{exact:true}).waitFor();
   assert.equal(await page.locator('#reviewSolutions').isVisible(),false);
   await page.getByRole('button',{name:'Result'}).click();
   await page.getByText('Result summary',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Solutions'}).click();
   assert.equal(await page.locator('#reviewSolutions').isVisible(),true);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no horizontal overflow');
   assert.deepEqual(errors,[]);
   console.log((mobile?'Mobile':'Desktop')+' review smoke passed');
   // Reuse the same page with a non-DA response; prior UI remains available.
   delete result.gateDaAnalysis;
   await page.reload();await page.locator('#reviewContent').waitFor();
   assert.equal(await page.locator('#daStudyTabs').isVisible(),false);
   await page.close();
  }
 }finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
