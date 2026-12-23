import { PLAYERS, CHAPTERS } from './content.js?v=23';

// Both routes share the same photos and captions. Keep the room's player indices.
const all = PLAYERS.flatMap((player,p) => player.slides.map((slide,j) => ({player,p,slide,j})));
const highlights = ['arkero','hackathons','panenka'].map(id => all.find(item => item.player.id === id));
export const seen = new Set();
const viewer = document.getElementById('stories');
const get = selector => viewer.querySelector(selector);
const contacts = new Map(CHAPTERS.contact.grid);
viewer.innerHTML = `
  <header>
    <span class="chapter"></span><span class="count"></span>
      <button class="expand">Enlarge</button>
      <button class="sound" hidden>Unmute</button>
    <button class="exit" aria-label="Close stories">×</button>
  </header>
  <div class="spread">
    <div class="media">
      <img alt="">
      <video hidden playsinline muted preload="metadata"></video>
    </div>
    <section class="caption" aria-live="polite">
      <small></small><h2></h2><p></p>
      <details><summary>More details</summary><p></p></details>
      <a class="source" target="_blank" rel="noopener"></a>
    </section>
    <section class="finish" hidden>
      <small>Eyal Shechtman</small><h2>Thanks for visiting.</h2>
      <button class="roomAction"></button>
      <button class="again">View all seven stories</button>
      <a class="email"></a>
      <div class="networks"><button class="copyEmail">Copy email</button></div>
    </section>
  </div>
  <footer>
    <button class="previous">← Back</button>
    <button class="playback">Pause</button>
    <button class="next">Next →</button>
  </footer>
  <progress max="1" value="0" aria-label="Slide timer"></progress>`;
const img = get('img'), video = get('video'), caption = get('.caption'), progress = get('progress');
const mail = contacts.get('Email');
get('.email').href = mail;
get('.email').textContent = mail.slice(7);
for (const key of ['LinkedIn','GitHub']){
  const link = document.createElement('a');
  link.textContent = key;
  link.href = contacts.get(key);
  link.target = '_blank';
  link.rel = 'noopener';
  get('.networks').append(link);
}

let opts, sequence, index, paused, muted, elapsed, last, raf, returnFocus, copyTimer;
export const storiesOpen = () => !viewer.hidden;
function sound(on){
  muted = !on;
  video.muted = muted;
  get('.sound').textContent = muted ? 'Unmute' : 'Mute';
  opts.onSound?.(on);
}
function pause(value){
  paused = value;
  get('.playback').textContent = value ? 'Play' : 'Pause';
  if (video.hidden) return;
  if (value) video.pause();
  else video.play().catch(() => {
    if (!video.hidden && video.paused && storiesOpen()) pause(true);
  });
}
function stopVideo(){
  video.pause();
  video.hidden = true;
  video.removeAttribute('src');
  video.load();
}
function show(i){
  index = Math.min(sequence.length,Math.max(0,i));
  const item = sequence[index];
  const end = !item;
  viewer.classList.remove('enlarged');
  viewer.dataset.profile = end ? 'end' : item.player.id;
  viewer.dataset.slide = end ? '' : item.j;
  get('.finish').hidden = !end;
  get('footer').hidden = progress.hidden = caption.hidden = end;
  caption.scrollTop = 0;
  stopVideo();
  if ((end || !item.slide.video) && !muted) sound(false);
  elapsed = progress.value = 0;
  const slide = item?.slide;
  get('.chapter').textContent = end ? 'Contact' : item.player.name;
  get('.count').textContent = end ? '' : (index+1)+' of '+sequence.length;
  get('.expand').hidden = end;
  get('.expand').textContent = 'Enlarge';
  get('.sound').hidden = !slide?.video;
  img.hidden = !!slide?.video;
  img.alt = end ? 'A dog seated at the card table' : slide.alt;
  if (end){
    img.src = 'assets/after-hours.webp';
    opts.onEnd?.();
    get('.roomAction').focus({preventScroll:true});
    return;
  }
  if (slide.video){
    video.poster = slide.video.poster;
    video.src = slide.video.src;
    video.setAttribute('aria-label',slide.alt);
    video.hidden = false;
  } else img.src = slide.img;
  get('.caption small').textContent = slide.kick;
  get('.caption h2').textContent = slide.title;
  get('.caption p').textContent = slide.body;
  const more = get('details');
  more.open = false;
  more.hidden = !slide.details;
  get('details p').textContent = slide.details || '';
  const link = get('.source');
  link.hidden = !slide.link;
  if (slide.link){ link.href = slide.link[0]; link.textContent = slide.link[1]+' ↗'; }
  get('.previous').disabled = !index;
  get('.next').textContent = index < sequence.length-1 ? 'Next →' : singleProfile() ? 'Back to table' : 'Finish →';
  seen.add(item.p);
  opts.onProfile?.(item.p);
  pause(false);
}
function singleProfile(){ return opts.returnAfterProfile && !opts.guided && sequence.at(-1).p !== PLAYERS.length-1; }
function next(){
  if (index === sequence.length-1 && singleProfile()) closeStories();
  else if (index < sequence.length) show(index+1);
}
function skipProfile(direction){
  let target = index + direction;
  while (sequence[target] && sequence[target].p === sequence[index]?.p) target += direction;
  if (target >= sequence.length) return singleProfile() ? closeStories() : show(sequence.length);
  while (target > 0 && sequence[target-1].p === sequence[target].p) target--;
  show(target);
}
function tick(now){
  const item = sequence[index];
  if (item && !paused && !document.hidden){
    elapsed += Math.min(100,now-last);
    if (!video.hidden) progress.value = video.duration ? video.currentTime/video.duration : 0;
    else {
      const words = (item.slide.title+' '+item.slide.body).split(/\s+/).length;
      progress.value = elapsed / Math.max(8000,1500+words*310);
      if (progress.value >= 1) next();
    }
  }
  last = now;
  if (storiesOpen()) raf = requestAnimationFrame(tick);
}
export function openStories(options = {}){
  if (storiesOpen()) return;
  opts = options;
  const start = options.start || 0;
  sequence = opts.guided ? highlights : opts.returnAfterProfile ? all.filter(item => item.p === start) : all;
  returnFocus = document.activeElement;
  viewer.hidden = false;
  viewer.showModal();
  get('.roomAction').textContent = opts.from === 'room' ? 'Explore the room' : 'Enter the 3D room';
  get('.copyEmail').textContent = 'Copy email';
  sound(false);
  show(opts.guided ? 0 : sequence.findIndex(item => item.p === start));
  last = performance.now();
  raf = requestAnimationFrame(tick);
}
export function closeStories(){
  if (!storiesOpen()) return;
  cancelAnimationFrame(raf);
  clearTimeout(copyTimer);
  stopVideo();
  if (!muted) sound(false);
  viewer.close();
  viewer.hidden = true;
  opts.onClose?.();
  returnFocus?.focus?.({preventScroll:true});
}
function expand(){
  const enlarged = viewer.classList.toggle('enlarged');
  get('.expand').textContent = enlarged ? 'Restore' : 'Enlarge';
  if (enlarged && video.hidden) pause(true);
}
function back(){ if (viewer.classList.contains('enlarged')) expand(); else closeStories(); }
get('details').ontoggle = e => { if (e.target.open) pause(true); };
get('.exit').onclick = closeStories;
get('.expand').onclick = expand;
get('.sound').onclick = () => sound(muted);
get('.playback').onclick = () => pause(!paused);
get('.previous').onclick = () => show(index-1);
get('.next').onclick = next;
get('.again').onclick = () => {
  opts.guided = opts.returnAfterProfile = false;
  sequence = all;
  show(0);
  get('.next').focus();
};
get('.roomAction').onclick = () => opts.onRoom ? opts.onRoom() : closeStories();
get('.copyEmail').onclick = async e => {
  const button = e.currentTarget;
  try { await navigator.clipboard.writeText(mail.slice(7)); button.textContent = 'Copied'; }
  catch { button.textContent = mail.slice(7); }
  clearTimeout(copyTimer);
  copyTimer = setTimeout(() => button.textContent = 'Copy email',2200);
};
video.onended = () => { if (!video.hidden) next(); };
video.onerror = () => {
  if (video.hidden || !video.hasAttribute('src')) return;
  img.src = video.poster;
  img.hidden = false;
  get('.sound').hidden = video.hidden = true;
  sound(false);
  pause(true);
};
img.onerror = () => {
  if (img.getAttribute('src') === 'assets/after-hours.webp') return;
  img.alt = 'The Card Room';
  img.src = 'assets/after-hours.webp';
};
viewer.oncancel = e => { e.preventDefault(); back(); };
viewer.addEventListener('keydown',e => {
  e.stopPropagation();
  if (e.key === 'Escape'){ e.preventDefault(); back(); }
  else if (e.key === 'ArrowLeft') show(index-1);
  else if (e.key === 'ArrowRight') next();
  else if (e.target.closest('details')) return;
  else if (e.key === 'ArrowDown') skipProfile(1);
  else if (e.key === 'ArrowUp') skipProfile(-1);
  else if (e.key === ' ' && !e.target.closest('a,button')){ e.preventDefault(); pause(!paused); }
});
let drag;
viewer.onpointerdown = e => {
  drag = null;
  if (!e.target.closest('button,a,summary')) drag = {x:e.clientX,y:e.clientY};
};
viewer.onpointercancel = () => drag = null;
viewer.onpointerup = e => {
  if (!drag) return;
  const dx = e.clientX-drag.x, dy = e.clientY-drag.y;
  drag = null;
  if (Math.abs(dx)>55 && Math.abs(dx)>Math.abs(dy)) dx<0 ? next() : show(index-1);
  else if (dy>90 && e.target.closest('.media')) back();
};
