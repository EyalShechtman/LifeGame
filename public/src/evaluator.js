const names={Y:'Yea',N:'Nay',A:'Absent',P:'NV', '-':'No record'};
const parties={D:'Democrats',R:'Republicans',I:'Independents'};
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
const date=r=>new Date(r.date+'T12:00').toLocaleDateString('en-US',{month:'short',year:'numeric',day:'numeric'});
const pct=(n,total)=>total?Math.round(n*100/total)+'%':'—';
const vote=v=>`<span class="vote ${v}">${names[v]}</span>`;
const link=(url,text)=>`<a href="${escape(url)}" target="_blank" rel="noopener">${text} ↗</a>`;

export async function explore(key,active,context){
  const response=await fetch('assets/rolls.bin?v=1');
  if(!response.ok) throw Error();
  const data=new Uint8Array(await response.arrayBuffer());
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12)},key,data.slice(12));
  const stream=new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'));
  const report=await new Response(stream).json();
  if(!active()) return;
  const el=document.createElement('dialog');
  el.id='congress';
  el.setAttribute('aria-label','Congress Evaluator');
  el.onkeydown=e=>e.stopPropagation();
  el.onclose=()=>el.remove();
  el.innerHTML='<link rel="stylesheet" href="src/evaluator.css?v=1"><header><b>Congress Evaluator</b><span>118th Congress &nbsp; / &nbsp; 2023–24</span><button aria-label="Close evaluator">Close ×</button></header><main></main>';
  el.querySelector('button').onclick=()=>el.close();
  document.body.append(el);
  render(el,report,context);
  el.showModal();
}

function render(el,{members,rolls},context){
  const $=s=>el.querySelector(s);
  const main=$('main');
  rolls.forEach((r,i)=>r.id=i);
  members.forEach((p,i)=>p.id=i);
  const funding=['H.R. 6126','H.R. 7217','H.R. 8034'].map(b=>rolls.find(r=>r.bill===b&&r.chamber==='House').id);
  const [nov,,apr]=funding;
  let index=apr, selected=[], change='', query='', party='',state='',side='',full=false;
  const current=()=>rolls[index];
  const roster=()=>members.filter(p=>p.chamber===current().chamber);
  const history=()=>rolls.filter(r=>r.chamber===current().chamber&&(full||r.kind==='Measure'));
  const shift=p=>p.votes[nov]+p.votes[apr];
  function pick(i){
    if(rolls[i].chamber!==current().chamber) selected=[];
    index=i;
    change=query=party=state=side='';
    full=current().kind!=='Measure';
    draw();
    el.scrollTop=0;
  }
  function partyRow(k,group){
    const count=v=>group.filter(p=>p.votes[index]===v).length;
    const y=count('Y'),n=count('N');
    return `<div class="party"><b>${parties[k]}</b><span>${y} yea · ${n} nay</span><strong>${pct(y,y+n)}</strong>
      <div><i style="width:${pct(y,y+n)}"></i></div></div>`;
  }
  function chart(group){
    const seats=group.filter(p=>p.votes[index]!=='-').sort((a,b)=>'YNAP'.indexOf(a.votes[index])-'YNAP'.indexOf(b.votes[index]));
    const rows=seats.length>120?10:5;
    const points=[];
    for(let row=0,offset=0;row<rows;row++){
      const radius=85+row*145/(rows-1);
      const end=Math.round(seats.length*(row+1)*(85+radius)/(rows*315));
      for(let j=0;j<end-offset;j++){
        const angle=Math.PI*(j+.5)/(end-offset);
        points.push({angle,x:240-radius*Math.cos(angle),y:240-radius*Math.sin(angle)});
      }
      offset=end;
    }
    points.sort((a,b)=>a.angle-b.angle);
    const [y,n,a,p]=current().counts;
    return `<svg viewBox="0 0 480 250" aria-label="One dot per record, grouped by vote">
      ${seats.map((m,i)=>`<circle class="${m.votes[index]}" data-person="${m.id}" cx="${points[i].x.toFixed(1)}" cy="${points[i].y.toFixed(1)}" r="${rows===10?4.65:10}"><title>${escape(m.name)} · ${m.party} · ${names[m.votes[index]]}</title></circle>`).join('')}
      <text x="240" y="212">${pct(y,y+n)}</text><text x="240" y="235">YEA SHARE</text></svg>
      <div class="legend"><b class="Y">${y} yea</b><b class="N">${n} nay</b><b>${a+p} other</b></div>`;
  }
  function fundingCard(i,group){
    const r=rolls[i];
    const [yes,no]=r.counts;
    const outcome=i===funding[1]?'Failed':'Passed';
    const bars=['D','R'].map(k=>{
      const n=group.filter(p=>p.party===k&&p.votes[i]==='Y').length;
      return `<span>${k}<i><em style="width:${100*n/225}%"></em></i>${n}</span>`;
    });
    return `<button data-roll="${i}" aria-pressed="${index===i}">${date(r)}<b>${r.bill}</b>${bars.join('')}${outcome} · ${yes}–${no}</button>`;
  }
  function story(group){
    if(current().chamber==='Senate') return `<h3>What did “yea” mean?</h3><p>All 97 senators who cast a yes or no vote backed S.Res. 417. The other two votes concerned motions to table. A yes set aside the pending question. My original model gave each vote the weight of its underlying bill, which obscured that distinction.</p>
      ${rolls.filter(r=>r.chamber==='Senate').map(r=>`<button data-roll="${r.id}">${r.bill} · ${r.kind} · ${r.counts[0]}–${r.counts[1]}</button>`).join(' ')}`;
    return `<h3>Three funding bills, three coalitions</h3>
      <p>Democratic yeas rose from 12 to 173. Republican yeas fell from 214 to 193. February’s bill needed a two-thirds majority under suspension of the rules.</p>
      <div class="fund">${funding.map(i=>fundingCard(i,group)).join('')}</div>
      <p>410 members voted yea or nay in both November and April. The proposals differed, so a switch alone can’t tell us why someone voted differently.</p>
      ${['NY','YN'].map(k=>`<button data-change="${k}" aria-pressed="${change===k}">${group.filter(p=>shift(p)===k).length} · ${names[k[0]]} → ${names[k[1]]}</button>`).join(' ')}`;
  }
  function draw(){
    const r=current(), group=roster();
    const options=arr=>arr.map(x=>`<option>${escape(x)}</option>`).join('');
    main.innerHTML=`<nav>${['House','Senate'].map(c=>`<button data-roll="${c==='House'?apr:rolls.find(x=>x.chamber==='Senate').id}" aria-pressed="${r.chamber===c}">${c}</button>`).join('')}
      <select aria-label="Roll call" id="roll">${rolls.filter(x=>x.chamber===r.chamber).map(x=>`<option value="${x.id}" ${x===r?'selected':''}>${x.date} · #${x.number} · ${x.bill} · ${x.kind} · ${escape(x.title)}</option>`).join('')}</select></nav>
      <div class="hero"><div>
      <small>${date(r)} &nbsp; / &nbsp; ${r.bill} &nbsp; / &nbsp; ${r.chamber} #${r.number}</small>
      <h1>${escape(r.title.split(' · ')[0])}</h1><p>${escape(r.question)} · ${funding.includes(index)?(index===funding[1]?'Failed · ⅔ required':'Passed'):r.kind}</p>
      ${Object.keys(parties).map(k=>{const g=group.filter(p=>p.party===k&&p.votes[index]!=='-');return g.length?partyRow(k,g):'';}).join('')}
      <details><summary>Bill description and sources</summary><p>${escape(r.detail)}</p>${link(r.link,'Congress.gov')} &nbsp; ${link(r.url,'Official vote')}</details></div>
      <div class="chart">${chart(group)}</div></div>
      <aside>${story(group)}</aside>
      <section id="profiles"></section>
      <section id="records"><h2>Find a member</h2>
      <div class="filters"><input id="search" type="search" placeholder="Search by name" aria-label="Member name">
      <select id="region" aria-label="State"><option value="">All states</option>${options([...new Set(group.map(p=>p.district.split('-')[0]))].sort())}</select>
      <select id="party" aria-label="Party"><option value="">All parties</option>${Object.entries(parties).filter(([k])=>group.some(p=>p.party===k)).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
      <select id="side" aria-label="Vote"><option value="">All votes</option>${Object.entries(names).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></div>
      <div id="total" aria-live="polite"></div><div id="people"></div></section>
      <details class="method"><summary>How I calculated the results</summary>
      <p>${escape(context)}</p>
      <p>I searched titles and descriptions for Israel, Palestine, Palestinian and Netanyahu. The search found 160 measures. Of those, 24 had recorded votes, with 13,251 member records on 33 roll calls from April 2023 to May 2024. This historical sample misses measures without those keywords.</p>
      <p>I separated 16 votes on measures from 17 votes on floor rules or motions. A vote on a measure includes suspension votes and resolutions. Percentages use yeas divided by yeas plus nays. Other covers absent and NV records. A missing row is a separate category. Party agreement counts votes matching a strict majority of the member’s party among yeas and nays, skipping ties and missing votes.</p>
      <p>My 2024 notebook used AI to assign bill weights. A weight of 5 gave 1 point for yea and 0.2 for nay. At 4 it gave 0.8 and 0.4. At 1 it gave 0.2 and 1. Other votes added zero. These raw sums included procedural votes, rewarded participation and gave the House 30 opportunities versus three in the Senate. They cannot establish a member’s views.</p>
      <p>I reproduced all 536 plotted totals, included three independents and used the roll call chamber to correct three roster entries. Names, parties and districts reflect the source snapshot. Dots group records by vote, not seat location.</p>
      <p>Adapted from ${link('https://legiscan.com/','LegiScan')} · ${link('https://creativecommons.org/licenses/by/4.0/','CC BY 4.0')} · ${link('https://github.com/EyalShechtman/Congress_Israel_Bills/tree/909ad47bd440b5914e43b3642e87280d7dfca6d1','Original notebook and data')}</p></details>`;
    $('#roll').onchange=e=>pick(+e.target.value);
    $('#search').oninput=e=>{query=e.target.value;list();};
    $('#region').onchange=e=>{state=e.target.value;list();};
    $('#party').onchange=e=>{party=e.target.value;list();};
    $('#side').onchange=e=>{side=e.target.value;list();};
    list();profiles();
  }
  function list(){
    const filtered=roster().filter(p=>(!change||shift(p)===change)&&(!state||p.district.split('-')[0]===state)&&
      (!party||party===p.party)&&(!side||side===p.votes[index])&&p.name.toLowerCase().includes(query.trim().toLowerCase()))
      .sort((a,b)=>a.name.localeCompare(b.name));
    $('#total').innerHTML=`${filtered.length} members · ${current().bill} #${current().number} ${change?' · Nov → Apr · '+names[change[0]]+' → '+names[change[1]]:''} <button data-clear>Clear filters</button>`;
    $('#people').innerHTML=filtered.map(p=>`<button data-person="${p.id}"><b>${escape(p.name)}</b><span>${p.party} · ${p.district}</span>${vote(p.votes[index])}</button>`).join('')||'<p>No matching members. Try another name or clear filters.</p>';
  }
  function profiles(){
    const panel=$('#profiles');
    panel.hidden=!selected.length;
    if(panel.hidden) return;
    const rows=history();
    function summary(p){
      let same=0,total=0;
      const group=roster().filter(m=>m.party===p.party);
      for(const {id} of rows){
        if(!'YN'.includes(p.votes[id])) continue;
        const diff=group.reduce((n,m)=>n+(m.votes[id]==='Y')-(m.votes[id]==='N'),0);
        if(!diff) continue;
        total++;
        if(p.votes[id]===(diff>0?'Y':'N')) same++;
      }
      return `<div><button data-remove="${p.id}" aria-label="Remove ${escape(p.name)}">×</button><b>${escape(p.name)}</b> · ${p.party} · ${p.district}<p>With party majority · ${same} of ${total} comparable votes<br>Original formula · ${p.points.toFixed(1)} pts across all rolls</p></div>`;
    }
    const both=rows.filter(({id})=>selected.every(p=>'YN'.includes(p.votes[id])));
    const agree=both.filter(({id})=>selected[0].votes[id]===selected[1]?.votes[id]);
    panel.innerHTML=`<h2>Voting records</h2><div class="pair">${selected.map(summary).join('')}</div>
      <button data-compare>${selected.length===1?'Compare another member ↓':'Replace second member ↓'}</button>
      <button data-mode aria-pressed="${full}">${full?'Hide':'Include'} rules and motions</button>
      <p>${selected.length===2?'Voted alike on '+agree.length+' of '+both.length+' shared decisions. ':''}${rows.length} roll calls · Select a row to inspect the vote.</p>
      <div class="grid"><b>Measure</b>${selected.map(p=>`<b>${escape(p.name.split(' ').pop())}</b>`).join('')}</div>
      ${rows.map(r=>`<button class="grid" data-roll="${r.id}"><span>${r.bill} · #${r.number} · ${r.kind}<br>${escape(r.title)}</span>${selected.map(p=>vote(p.votes[r.id])).join('')}</button>`).join('')}`;
  }
  const visit=s=>$(s).scrollIntoView({block:'start'});
  main.onclick=e=>{
    const b=e.target.closest('button,circle');
    if(!b)return;
    const d=b.dataset;
    if('roll' in d) pick(+d.roll);
    if('change' in d || 'clear' in d){
      if('change' in d){index=apr;full=false;}
      query=party=state=side='';
      change=d.change||'';
      draw();visit('#records');
    }
    if('person' in d){
      const p=members[+d.person];
      if(!selected.includes(p)) selected.splice(1,1,p);
      profiles();visit('#profiles');
    }
    if('compare' in d){
      change=query=party=state=side='';draw();visit('#records');$('#search').focus({preventScroll:true});
    }
    if('remove' in d){selected=selected.filter(p=>p.id!==+d.remove);profiles();}
    if('mode' in d){full=!full;profiles();visit('#profiles');}
  };
  draw();
}
