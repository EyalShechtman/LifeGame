document.body.insertAdjacentHTML('beforeend', `<dialog id="flagStory" aria-labelledby="flagHeading">
  <header><span>♦ &nbsp; The Card Room</span><button class="dismiss" type="button" aria-label="Close">✕</button></header>
  <h2 id="flagHeading">Projects for the Mossad</h2>
  <form hidden autocomplete="off">
    <div class="puzzle">
      <svg viewBox="0 0 70 92" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true">
        <path d="M3 88H45 M12 88V5H49V16 M12 24L31 5"/>
        <circle cx="49" cy="25" r="9"/><path class="torso" d="M49 34V60M34 48L49 38L64 48"/><path class="legs" d="M36 78L49 60L62 78"/>
      </svg>
      <div><div class="slots" aria-live="polite"></div><small class="misses"></small></div>
    </div>
    <p>Guess a letter or enter the password. Three misses lock the game for one minute. A wrong password counts as a miss.</p>
    <div class="letters" role="group" aria-label="Guess a letter"></div>
    <div class="entry"><input type="password" placeholder="Password" aria-label="Password" maxlength="40" autocapitalize="off" spellcheck="false" autocomplete="off"><button type="submit">Unlock</button></div>
  </form>
  <p role="status"></p>
  <article hidden></article>
</dialog>`);
// The guesses are part of a client-side puzzle. The encrypted story is
// decrypted only on a complete answer, then removed when the dialog closes.
const dialog = document.getElementById('flagStory');
const find = selector => dialog.querySelector(selector);
const form = find('form'), input = find('input'), message = find('[role=status]');
const alphabet = find('.letters'), slots = find('.slots'), article = find('article');
const encoder = new TextEncoder();
const bytes = encoded => Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
const attempts = 3, lockKey = 'flag-round-2';
let data, timer, session=0, busy=false, onWin;
let state = {misses:0, guesses:[], retry:0};
try {
  const saved = JSON.parse(localStorage.getItem(lockKey));
  if (saved && Array.isArray(saved.guesses)) state=saved;
} catch {}
function save(){
  try { localStorage.setItem(lockKey,JSON.stringify(state)); } catch {}
}
function node(tag,text){
  const el=document.createElement(tag);
  el.textContent=text;
  return el;
}
for(const row of ['QWERTYUIOP','ASDFGHJKL','ZXCVBNM']){
  const line=node('div','');
  for(const letter of row){
    const button=node('button',letter);
    button.type='button';
    button.onclick=()=>guess(letter.toLowerCase());
    line.append(button);
  }
  alphabet.append(line);
}
async function match(letter){
  return Promise.all(data.slots.map(async (mark,index)=>{
    if(!mark) return false;
    const digest=await crypto.subtle.digest('SHA-256',encoder.encode(data.salt+'/'+index+'/'+letter));
    return btoa(String.fromCharCode(...new Uint8Array(digest)))===mark;
  }));
}
let board=[];
function reveal(letter,hits){
  hits.forEach((yes,i)=>{if(yes) board[i]=letter;});
}
function paint(){
  slots.replaceChildren(...board.join('').split(' ').map(word=>node('span',word.toUpperCase())));
  find('.misses').textContent=state.misses+' / '+attempts+' misses';
  find('svg').dataset.misses=state.misses;
  for(const b of alphabet.querySelectorAll('button')){
    const letter=b.textContent.toLowerCase();
    const used=state.guesses.includes(letter);
    b.disabled=used || !!state.retry || busy;
    b.className=used ? (board.includes(letter)?'hit':'miss') : '';
  }
  input.disabled=find('button[type=submit]').disabled=!!state.retry || busy;
}
function reset(){
  state={misses:0,guesses:[],retry:0};
  board=data.slots.map(x=>x?'_':' ');
  save();
}
function countdown(){
  const seconds=Math.ceil((state.retry-Date.now())/1000);
  if(seconds>0){
    message.textContent='Round over. Try again in '+seconds+'s.';
    return;
  }
  clearInterval(timer);
  reset();paint();
  message.textContent='New round. You have three misses.';
}
function miss(){
  state.misses++;
  if(state.misses>=attempts){
    state.retry=Date.now()+60000;
    countdown();
    timer=setInterval(countdown,500);
  } else message.textContent=state.misses===2?'One miss left.':'Two misses left.';
  save();
}
async function unlock(answer,run){
  const keyMaterial=await crypto.subtle.importKey('raw',encoder.encode(answer),'PBKDF2',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'PBKDF2',salt:bytes(data.salt),iterations:data.iterations,hash:'SHA-256'},keyMaterial,{name:'AES-GCM',length:256},false,['decrypt']);
  let plain;
  try{
    plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes(data.iv)},key,bytes(data.content));
  }catch(error){
    if(error.name!=='OperationError') throw error;
    if(session===run) miss();
    return;
  }
  if(session!==run) return;
  for(const [heading,copy,url,results] of JSON.parse(new TextDecoder().decode(plain))){
    const section=node('section','');
    section.append(node('h3',heading),node('p',copy));
    if(results){
      const launch=node('button','Explore the votes  →');
      launch.style.cssText='display:block;width:100%;background:#e6c786;color:#101d2b;margin:14px 0 6px';
      launch.onclick=async()=>{
        launch.disabled=true;
        launch.textContent='Opening records…';
        try{
          const {explore}=await import('./evaluator.js?v=2');
          await explore(key,()=>session===run,copy);
          launch.textContent='Explore the votes  →';
        }catch{
          launch.textContent='Couldn’t open records. Retry';
        }finally{launch.disabled=false;}
      };
      section.append(node('p','154 representatives voted against the November funding bill and for the April bill. See who changed votes and compare the two proposals.'),launch);
      if(document.body.hasAttribute('data-research')) launch.click();
    }
    if(url){
      const link=node('a','View the project on GitHub ↗');
      link.href=url;link.target='_blank';link.rel='noopener';
      section.append(link);
    }
    article.append(section);
  }
  reset();
  form.hidden=true;article.hidden=false;message.textContent='';
  dialog.scrollTop=0;
  find('.dismiss').focus({preventScroll:true});
  onWin?.();
}
async function guess(value){
  if(!data || busy || state.retry || form.hidden || !dialog.open) return;
  const run=session;
  if(value.length===1 && state.guesses.includes(value)) return;
  busy=true;paint();
  try{
    if(value.length>1) return await unlock(value,run);
    const hits=await match(value);
    if(run!==session) return;
    state.guesses.push(value);
    reveal(value,hits);
    if(!hits.some(Boolean)) miss();
    else message.textContent=value.toUpperCase()+' appears '+hits.filter(Boolean).length+' time'+(hits.filter(Boolean).length===1?'':'s')+'.';
    if(!board.includes('_')) await unlock(board.join(''),run);
    else save();
  }catch{
    if(run===session) message.textContent='Couldn’t check your answer. Please reopen the puzzle.';
  }finally{
    if(run===session){ busy=false;paint(); }
  }
}
form.onsubmit=e=>{
  e.preventDefault();
  const answer=input.value.trim().toLowerCase().replace(/\s+/g,' ');
  if(!/^[a-z]{4} [a-z]{8}$/.test(answer)){message.textContent='Enter two words of four and eight letters.';return;}
  input.value='';
  guess(answer);
};
dialog.addEventListener('keydown',e=>{
  e.stopPropagation();
  if(e.target!==input && !e.ctrlKey && !e.metaKey && !e.altKey && /^[a-z]$/i.test(e.key) && !e.repeat) guess(e.key.toLowerCase());
});
find('.dismiss').onclick=()=>dialog.close();
dialog.addEventListener('close',()=>{
  session++;clearInterval(timer);busy=false;onWin=null;
  article.replaceChildren();article.hidden=true;form.hidden=true;input.value='';slots.replaceChildren();
  board=[];message.textContent='';
});
export async function openFlag(done){
  if(dialog.open) return;
  const run=++session;
  onWin=done;
  dialog.showModal();
  message.textContent='Loading…';
  try{
    if(!crypto.subtle) throw Error();
    data ??= await fetch('assets/flag.json?v=4').then(r=>r.json());
    if(session!==run) return;
    board=data.slots.map(x=>x?'_':' ');
    for(const letter of state.guesses){
      const hits=await match(letter);
      if(session!==run) return;
      reveal(letter,hits);
    }
    form.hidden=false;message.textContent='';
    if(state.retry){countdown();if(state.retry) timer=setInterval(countdown,500);}
    paint();
  }catch{
    if(session===run) message.textContent='Couldn’t load the puzzle. Check your connection and reopen it over HTTPS.';
  }
}
const trigger=document.getElementById('hmFlag');
trigger.onclick=()=>openFlag();
if(document.body.hasAttribute('data-research')) openFlag();

if(location.hash==='#flag' && matchMedia('(pointer:coarse) and (orientation:portrait)').matches) openFlag();
