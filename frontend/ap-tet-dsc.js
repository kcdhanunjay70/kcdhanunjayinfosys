'use strict';

window.ApTetDsc = (() => {
  const label = 'AP TET to DSC';
  const portal = 'https://tet2dsc.apcfss.in/';
  const groups = {
    SA: 'SA – School Assistant',
    TGT: 'TGT – Trained Graduate Teacher',
    PGT: 'PGT – Post Graduate Teacher',
    SGT: 'SGT – Secondary Grade Teacher',
    Principal: 'Principal',
    Proficiency: 'English Language Proficiency Test'
  };
  const entries = [
    ['sa-biological','SA','Biological Sciences',/\b(?:biolog(?:ical|y)|botany|zoology)\b/],
    ['sa-kannada','SA','Kannada',/\bkannada\b/],
    ['sa-mathematics','SA','Mathematics',/\bmath(?:ematics|s)?\b/],
    ['sa-physical','SA','Physical Sciences',/\b(?:physical sciences?|physics|chemistry)\b/],
    ['sa-pe','SA','PE / PD / PET',/\b(?:physical education|physical director|pe|pd|pet)\b/],
    ['sa-social','SA','Social Studies',/\bsocial(?: studies| sciences?)?\b/],
    ['sa-english','SA','English',/\benglish\b/],
    ['sa-hindi','SA','Hindi',/\bhindi\b/],
    ['sa-sanskrit','SA','Sanskrit',/\bsanskrit\b/],
    ['sa-telugu','SA','Telugu',/\btelugu\b/],
    ['tgt-english','TGT','English',/\benglish\b/],
    ['tgt-hindi','TGT','Hindi',/\bhindi\b/],
    ['tgt-sanskrit','TGT','Sanskrit',/\bsanskrit\b/],
    ['tgt-telugu','TGT','Telugu',/\btelugu\b/],
    ['sa-urdu','SA','Urdu',/\burdu\b/],
    ['sgt-telugu','SGT','Telugu',/\btelugu\b/],
    ['tgt-urdu','TGT','Urdu',/\burdu\b/],
    ['principal','Principal','Principal'],
    ['pgt-english','PGT','English',/\benglish\b/],
    ['pgt-mathematics','PGT','Mathematics',/\bmath(?:ematics|s)?\b/],
    ['pgt-physical','PGT','Physical Science',/\b(?:physical sciences?|physics|chemistry)\b/],
    ['pgt-social','PGT','Social',/\bsocial(?: studies| sciences?)?\b/],
    ['tgt-mathematics','TGT','Mathematics',/\bmath(?:ematics|s)?\b/],
    ['tgt-social','TGT','Social',/\bsocial(?: studies| sciences?)?\b/],
    ['english-proficiency','Proficiency','English Language Proficiency Test'],
    ['sa-special','SA','Special Education',/\b(?:special educations?|sp|hh|vh|hi)\b/],
    ['sgt-urdu','SGT','Urdu',/\burdu\b/],
    ['pgt-biological','PGT','Biological Science',/\b(?:biolog(?:ical|y)|botany|zoology)\b/],
    ['sgt-special','SGT','Special Education',/\b(?:special educations?|sp|hh|vh|hi)\b/],
    ['pgt-telugu','PGT','Telugu',/\btelugu\b/],
    ['tgt-science','TGT','Science',/\b(?:sciences?|biology|physics|chemistry)\b/]
  ].map(([id,group,subject,pattern])=>({
    id,group,pattern,name: pattern ? group+' – '+subject : subject
  }));

  // Source: the official AP TET to DSC portal 2026 mock catalog.
  const mockLinks = {
    'sa-biological': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=opqLG5ifjc_gsjjINnzKsA",
    'sa-kannada': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=rxliRP7ai01mpB7vCtwIow",
    'sa-mathematics': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=7v1uMGUd1Nb-iS96c9H2bQ",
    'sa-physical': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=ClY6WduHG9hXac2eDF7YHA",
    'sa-pe': "https://cdn3.digialm.com/OnlineAssessment/index.html?eID=WmW5SQtDE-9cckIyt2Hmhg",
    'sa-social': "https://cdn3.digialm.com/OnlineAssessment/index.html?eID=J4XYS6e98jyiNAik-1WLWg",
    'sa-english': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=833nQsoLC9nphU987ackzA",
    'sa-hindi': "https://cdn3.digialm.com/OnlineAssessment/index.html?eID=wPfzxK_O67W37sBvP9lOOw",
    'sa-sanskrit': "https://cdn3.digialm.com/OnlineAssessment/index.html?eID=hw0SQy5HRKgBEzIo-zngLg",
    'sa-telugu': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=s8tYE6xsAgkyvDYgJ02gTA",
    'tgt-english': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=kMCMMLhuNN-oIKbsyUx1ug",
    'tgt-hindi': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=ufQ_bs3DWjhV028HXWDMtg",
    'tgt-sanskrit': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=027a3Bu7d3iHkeVh9rrkkQ",
    'tgt-telugu': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=nNqE4I_41kpSkxSiRce0WA",
    'sa-urdu': "https://cdn3.digialm.com/OnlineAssessment/index.html?eID=CkkgCw_JryiwcD2daajjDA",
    'sgt-telugu': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=JEmYdWbuBqdRAz1w1fpnnQ",
    'tgt-urdu': "https://cdn3.digialm.com/OnlineAssessment/index.html?eID=g5bUQ3ZTFgzYQWO0O-vzfA",
    'principal': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=-KlDgKarMzTvNZaHyhdczQ",
    'pgt-english': "https://g21.digialm.com/OnlineAssessment/index.html?1950@@M138",
    'pgt-mathematics': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=HhNlnQSQ9kSeIjR3B0_Iag",
    'pgt-physical': "https://g21.digialm.com//OnlineAssessment/index.html?1950@@M140",
    'pgt-social': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=UopxHN4gdtlldoy9sCi8Sg",
    'tgt-mathematics': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=nzszyiUYvdVmZNAMnIkNVg",
    'tgt-social': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=_r4IIPU8sg1tZZxg44LSow",
    'english-proficiency': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=SarJsXHTAhrns9o5M4mbJQ",
    'sa-special': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=FNyhDme6IftNICDxHX5NGA",
    'sgt-urdu': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=ijXCjN9GIbA-4bKHi1XMTQ",
    'pgt-biological': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=aM-WRg4qx0-xyyhO-DzCWw",
    'sgt-special': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=BXeKq1Q9O0kWf72xoKvjvg",
    'pgt-telugu': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=4DZFhIvji7TG4cBjbQBLuQ",
    'tgt-science': "https://cdn3.digialm.com//OnlineAssessment/index.html?eID=8ZlSKrsqqgs8bZezg4SlbQ",
  };

  const related = /\b(?:ap tet|aptet|dsc|ap trt|sgt|pgt|tgt|sc?hool assis(?:tant|atnt|tsant)s?|sa mathematics|english (?:language )?proficiency (?:test|mock)|secondary grade teachers?)\b/;
  const roles = [
    ['SGT',/\b(?:sgt|secondary grade teachers?)\b/],
    ['PGT',/\b(?:pgt|post graduate teachers?)\b/],
    ['TGT',/\b(?:tgt|trained graduate teachers?)\b/],
    ['SA',/\b(?:sa|sc?hool assis(?:tant|atnt|tsant)s?)\b/],
    ['Principal',/\bprincipal\b/]
  ];
  const normalize = value => String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const metadata = exam => [exam.title, exam.subject, exam.type].map(normalize);
  const isRelatedExam = exam => metadata(exam).some(field=>related.test(field));

  function examType(exam) {
    const fields=metadata(exam);
    if(fields.some(field=>/\b(?:english (?:language )?proficiency|proficiency test|elpt)\b/.test(field))){
      return entries.find(entry=>entry.id==='english-proficiency');
    }
    const group=fields.map(field=>roles.find(([,pattern])=>pattern.test(field))?.[0]).find(Boolean);
    if(group==='Principal')return entries.find(entry=>entry.id==='principal');
    if(!group&&fields.some(field=>/\b(?:pe pd pet|physical director|physical education teacher)\b/.test(field))){
      return entries.find(entry=>entry.id==='sa-pe');
    }
    const subjects=entries.filter(entry=>entry.group===group&&entry.pattern);
    for(const field of fields){
      const matches=subjects.filter(entry=>entry.pattern.test(field));
      const match=matches.find(entry=>entry.id.endsWith('-special'))||matches[0];
      if(match)return match;
    }
    return group==='SGT'?entries.find(entry=>entry.id==='sgt-telugu'):null;
  }

  function element(tag,text,className) {
    const node=document.createElement(tag);
    if(text)node.textContent=text;
    if(className)node.className=className;
    return node;
  }
  function link(text,href) {
    const a=element('a',text);
    a.href=href;
    return a;
  }
  function officialMock(type) {
    const a=link('Open official mock',mockLinks[type.id]);
    a.target='_blank';
    a.rel='noopener noreferrer';
    a.setAttribute('aria-label','Open official mock for '+type.name+' (opens in a new tab)');
    return a;
  }
  function button(text,onClick,pressed=false) {
    const node=element('button',text);
    node.type='button';
    node.setAttribute('aria-pressed',String(pressed));
    node.addEventListener('click',onClick);
    return node;
  }
  const dashboardLink = id => '/dashboard.html?'+new URLSearchParams({'ap-dsc':id})+'#available-exams';

  function render(host,{exams,startingType,onSelect}={}) {
    const catalog = Array.isArray(exams);
    const byType = new Map(entries.map(entry=>[entry.id,[]]));
    const other = {id:'other',group:'Other',name:'Other AP TET / DSC exams'};
    for(const exam of exams||[]){
      const id=examType(exam)?.id||other.id;
      if(!byType.has(id))byType.set(id,[]);
      byType.get(id).push(exam);
    }
    const types=byType.has(other.id)?[...entries,other]:entries;
    const region=element('section',null,'dsc-catalog');
    if(!catalog)region.append(element('h3',label));
    region.append(element('p','AP DSC 2026 mock test exam types'));
    const official=link('Official AP TET to DSC portal',portal);
    official.target='_blank';
    official.rel='noopener';
    region.append(official);
    const views=element('div',null,'dsc-filters');
    const counts=element('div',null,'dsc-filters');
    const grid=element('div',null,'dsc-types');
    grid.setAttribute('aria-label','AP TET and DSC exam types');
    const tableWrap=element('div',null,'dsc-mock-table');
    tableWrap.hidden=true;
    const detail=element('section',null,'dsc-type-detail');
    detail.hidden=true;
    detail.setAttribute('aria-live','polite');
    const plan=element('p','Proposed package · 10 mocks with detailed solutions per exam type · 310 planned mocks · ₹99 proposed launch offer per type','dsc-package');
    region.append(views,counts,grid,tableWrap,detail,plan);
    host.replaceChildren(region);

    let selected=null;
    let group=null;
    let view="all";
    const all=button('Total Exams · '+entries.length,()=>{
      view="all";
      group=null;
      drawView();
    },true);
    const summary=button('Category-wise Exam Count',()=>{
      view="counts";
      group=null;
      drawView();
    });
    const mocks=button('Official Mock Tests · '+entries.length,()=>{
      view="mocks";
      drawView();
    });
    views.append(all,summary,mocks);

    function select(type) {
      selected=type.id;
      const matching=byType.get(type.id)||[];
      detail.hidden=false;
      detail.replaceChildren(element('h4',type.name));
      const actions=element('div',null,'dsc-mock-actions');
      const officialPanel=element('div',null,'dsc-mock-source');
      const kcdiPanel=element('div',null,'dsc-mock-source');
      if(mockLinks[type.id])officialPanel.append(officialMock(type));
      kcdiPanel.append(element('h5','Uploaded KCDI Mock Exam'));
      if(catalog){
        if(!matching.length)kcdiPanel.append(element('p','No KCDI exams are available for this exam type yet.'));
        for(const exam of matching){
          const query=new URLSearchParams({exam_id:exam.id,type:exam.type||'',access:exam.access_type==='free'?'free':'paid'});
          if(exam.mock)query.set('mock',exam.mock);
          kcdiPanel.append(link(exam.title,'/exam.html?'+query));
        }
        onSelect?.(matching.length?matching:null);
      }else{
        kcdiPanel.append(link('View KCDI exams and syllabus',dashboardLink(type.id)));
      }
      actions.append(officialPanel,kcdiPanel);
      detail.append(actions);
      for(const tile of grid.children)tile.setAttribute('aria-pressed',String(tile.dataset.type===type.id));
    }

    function renderMockTable() {
      if(tableWrap.childElementCount)return;
      const table=element('table');
      table.append(element('caption','AP DSC 2026 official mock tests'));
      const head=table.createTHead().insertRow();
      for(const title of ['No.','Exam','Official Mock','KCDI Mock']){
        const th=element('th',title);
        th.scope='col';
        head.append(th);
      }
      const body=table.createTBody();
      entries.forEach((type,index)=>{
        const row=body.insertRow();
        row.insertCell().textContent=index+1;
        const heading=element('th',type.name);
        heading.scope='row';
        row.append(heading);
        const actions=row.insertCell();
        actions.append(officialMock(type));
        const kcdi=link('Uploaded KCDI Mock Exam',dashboardLink(type.id));
        kcdi.className='dsc-kcdi-mock';
        kcdi.setAttribute('aria-label','Uploaded KCDI Mock Exam for '+type.name);
        row.insertCell().append(kcdi);
      });
      tableWrap.append(table);
    }

    function drawView() {
      const countView=view==="counts";
      const mockView=view==="mocks";
      tableWrap.hidden=!mockView;
      if(mockView)renderMockTable();
      all.setAttribute('aria-pressed',String(view==='all'));
      mocks.setAttribute('aria-pressed',String(mockView));
      summary.setAttribute('aria-pressed',String(countView));
      counts.replaceChildren();
      counts.hidden=!countView;
      if(countView){
        for(const [key,name] of Object.entries(groups)){
          const count=entries.filter(entry=>entry.group===key).length;
          counts.append(button(name+' · '+count,()=>{
            group=key;
            drawView();
          },group===key));
        }
      }
      grid.replaceChildren();
      const visibleTypes=mockView?[]:countView?(group?types.filter(type=>type.group===group):[]):types;
      for(const type of visibleTypes){
        const tile=button(type.name,()=>select(type),selected===type.id);
        tile.dataset.type=type.id;
        grid.append(tile);
      }
      if(selected&&!visibleTypes.some(type=>type.id===selected)){
        selected=null;
        detail.hidden=true;
        onSelect?.(null);
      }
    }
    drawView();
    const initial=types.find(x=>x.id===startingType);
    if(initial)select(initial);
  }

  return {label,isRelatedExam,examType,render};
})();
