window.renderKcdDbms = function(target) {
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const root=el('section',null,'kcdi-dbms'); target.replaceChildren(root);
  root.append(el('h3','Database Management Systems — R23'),el('p','23CST06 | II B.Tech. CSE (AI) – II Semester'));
  const syllabus=el('details'); syllabus.append(el('summary','Complete R23 Syllabus'),el('pre',window.KCD_DBMS_SYLLABUS?.text || 'Syllabus unavailable','dbms-syllabus')); root.append(syllabus);
  const units=window.KCD_DBMS_MATERIALS || [];
  if(!units.length){root.append(el('p','Study materials unavailable. Please refresh.'));return;}
  const nav=el('div',null,'dbms-nav'), article=el('article');root.append(nav,article);
  const buttons=[];
  function show(topic,button){
    buttons.forEach(b=>b.setAttribute('aria-pressed',String(b===button)));
    article.replaceChildren(el('h3',topic.title));
    for(const b of topic.blocks || []){
      if(b.type==='heading')article.append(el('h4',b.text));
      else if(b.type==='paragraph')article.append(el('p',b.text));
      else if(b.type==='code'){const pre=el('pre');pre.append(el('code',b.text));article.append(pre);}
      else if(b.type==='image' && /^\/assets\/dbms\/unit-0[1-5]\/[a-z0-9-]+\.webp$/.test(b.src)){const img=el('img');img.src=b.src;img.alt=b.alt||topic.title;img.loading='lazy';article.append(img);}
      else if(b.type==='table'){const wrap=el('div',null,'dbms-table');const table=el('table');(b.rows||[]).forEach((row,i)=>{const tr=el('tr');row.forEach(value=>tr.append(el(i===0?'th':'td',String(value))));table.append(tr);});wrap.append(table);article.append(wrap);}
    }
  }
  for(const unit of units){nav.append(el('h4',unit.title));(unit.topics||[]).forEach((topic,i)=>{const button=el('button',`${i+1}. ${topic.title}`);button.type='button';button.setAttribute('aria-pressed','false');button.addEventListener('click',()=>show(topic,button));buttons.push(button);nav.append(button);});}
  root.append(el('p','Partial release: remaining Unit I lessons and Units II–V coming soon. Academic review pending.'));
  buttons[0]?.click();
};
