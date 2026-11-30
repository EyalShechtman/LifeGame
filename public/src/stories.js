/* the stories: one viewer for the whole site. On a phone it fills the screen; on a wider screen it is a 9:16 frame with
   arrows and the neighbouring profiles at the sides. Opened from the phone's home (phone.js), the desktop title screen
   (index.html) and the poker table (main.js). Controls are Instagram's: tap the right side for the next slide, the left
   for the one before, hold to pause, swipe sideways for the next or previous profile, swipe down (or ×, Esc) to close.
   A photo stays IMG_SECS, a plain slide TEXT_SECS, a clip plays to its end. After the last profile comes the end slide:
   the 3D room and how to reach me. */
import { PLAYERS, CHAPTERS } from './content.js?v=15';

const IMG_SECS = 5, TEXT_SECS = 7, HOLD_MS = 220;
const N = PLAYERS.length, END = N;
const EMAIL = 'eyal.shechtman@gmail.com';
export const seen = new Set();

const el = document.getElementById('stories');
const $ = s => el.querySelector(s);
el.innerHTML = `
  <div class="svBack" aria-hidden="true"></div>
  <button type="button" class="svSide l" aria-label="Previous profile"></button>
  <button type="button" class="svSide r" aria-label="Next profile"></button>
  <div class="svFrame" role="group" aria-roledescription="story">
    <div class="svMedia"><div class="svBlur"></div><img class="svImg" alt=""><video class="svVid" playsinline muted preload="auto"></video></div>
    <div class="svShade"></div>
    <div class="svBars" aria-hidden="true"></div>
    <div class="svHead"><span class="svAv"></span><b class="svName"></b><span class="svWhen"></span>
      <button type="button" class="svSound" hidden aria-label="Unmute" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path class="off" d="m22 9-6 6M16 9l6 6"/><path class="on" d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg></button>
      <button type="button" class="svX" aria-label="Close stories">×</button></div>
    <div class="svTxt" aria-live="polite"><b class="svBig"></b><span class="svKick"></span><h2 class="svTitle"></h2><p class="svBody"></p></div>
    <a class="svLink" target="_blank" rel="noopener"></a>
    <div class="svEnd" hidden>
      <h2>That’s the highlights.</h2><p class="sub">There’s a whole room to walk around.</p>
      <button type="button" class="svRoom"><span class="im" aria-hidden="true"></span><span class="in"><b><span class="svRoomT">Enter the 3D room</span><em class="svRoomB">Best on desktop</em></b><small class="svRoomS">Sit at the poker table, play chess against EyalBot, play the piano.</small></span></button>
      <div class="svCt">
        <a class="gold" href="mailto:${EMAIL}"><span>Email me</span><small>${EMAIL}</small></a>
        <button type="button" class="svCopy">Copy my email</button>
        <div class="svLinks"></div>
        <button type="button" class="svAgain">↺ Watch again</button>
      </div>
      <p class="svToast" hidden role="status"></p>
    </div>
    <div class="svPaused" aria-hidden="true">❚❚</div>
  </div>
  <b class="svBrand" aria-hidden="true">Eyal’s world</b><button type="button" class="svXc" aria-label="Close stories">×</button>
  <button type="button" class="svArrow l" aria-label="Previous slide">‹</button>
  <button type="button" class="svArrow r" aria-label="Next slide">›</button>`;
for (const k of ['LinkedIn', 'GitHub', 'X']){ const a = document.createElement('a'); a.href = new Map(CHAPTERS.contact.grid).get(k); a.target = '_blank'; a.rel = 'noopener'; a.textContent = k + ' ↗'; $('.svLinks').append(a); }

const frame = $('.svFrame'), img = $('.svImg'), vid = $('.svVid'), blur = $('.svBlur'), bars = $('.svBars'), sound = $('.svSound');
let open = false, opts = {}, p = 0, j = 0, t = 0, paused = false, held = false, muted = true, last = 0;
const slidesOf = k => k === END ? [{ end:true }] : PLAYERS[k].slides;
const cur = () => slidesOf(p)[j];
const dur = s => s.end ? Infinity : s.video ? null : s.img ? IMG_SECS : TEXT_SECS;
const url = u => new URL(u, document.baseURI).href;

/* an app whose screenshot is unreadable this small (cardAvatar) shows its playing card, as on the phone's circles */
const cardText = q => q.cardAvatar ? q.rank + q.suit : '';
function avatar(span, k){
  const q = PLAYERS[k]; span.style.backgroundImage = q.cardAvatar ? 'none' : `url("${url(q.avatar)}")`; span.classList.toggle('fit', !!q.avatarFit);
  span.textContent = cardText(q); span.classList.toggle('card', !!q.cardAvatar); span.classList.toggle('red', /[♥♦]/.test(cardText(q)));
}
/* a big number stays on one line: it steps down until it fits the frame */
function fitBig(b){ b.style.fontSize = ''; if (b.hidden) return; let f = parseFloat(getComputedStyle(b).fontSize); while (b.scrollWidth > b.clientWidth + 1 && f > 18){ f -= 2; b.style.fontSize = f + 'px'; } }
function show(k, s = 0){
  p = Math.max(0, Math.min(END, k)); j = Math.max(0, Math.min(s, slidesOf(p).length - 1)); t = 0;
  el.dataset.profile = p === END ? 'end' : PLAYERS[p].id; el.dataset.slide = j;
  if (p !== END){ seen.add(p); opts.onProfile && opts.onProfile(p); } else opts.onEnd && opts.onEnd();
  const st = slidesOf(p), s0 = st[j];
  bars.innerHTML = st.map((_, q) => `<i style="--f:${q < j || s0.end ? 1 : 0}"></i>`).join('');
  const endSlide = !!s0.end;
  frame.classList.toggle('end', endSlide);
  $('.svEnd').hidden = !endSlide; $('.svHead').hidden = false;
  if (endSlide){ $('.svName').textContent = 'Eyal Shechtman'; $('.svWhen').textContent = ''; const a = $('.svAv'); a.style.backgroundImage = `url("${url('assets/dog.webp')}")`; a.classList.remove('fit', 'card', 'red'); a.textContent = ''; }
  else { $('.svName').textContent = PLAYERS[p].name; $('.svWhen').textContent = PLAYERS[p].when; avatar($('.svAv'), p); }
  frame.style.setProperty('--tint', endSlide ? '#2a1c10' : PLAYERS[p].tint || '#222');
  /* media */
  vid.pause(); vid.removeAttribute('src'); vid.load(); vid.hidden = true; img.hidden = true;
  frame.classList.remove('photo', 'screen', 'clip', 'full', 'text');
  if (s0.video){
    frame.classList.add('clip'); if (s0.video.full) frame.classList.add('full');
    blur.style.backgroundImage = s0.video.poster ? `url("${url(s0.video.poster)}")` : 'none';
    vid.poster = s0.video.poster || ''; vid.src = s0.video.src; vid.muted = muted; vid.hidden = false; vid.play().catch(() => { vid.muted = muted = true; syncSound(); vid.play().catch(() => {}); });
  } else if (s0.img){
    frame.classList.add('photo'); if (s0.screen) frame.classList.add('screen');
    img.src = s0.img; img.style.objectPosition = s0.pos || 'center'; img.hidden = false; blur.style.backgroundImage = `url("${url(s0.img)}")`;
  } else if (!endSlide){ frame.classList.add('text'); blur.style.backgroundImage = 'none'; }
  sound.hidden = !s0.video; syncSound();
  /* words */
  const txt = $('.svTxt'); txt.hidden = endSlide || !(s0.title || s0.kick);
  $('.svBig').textContent = s0.big || ''; $('.svBig').hidden = !s0.big;
  $('.svKick').textContent = s0.kick || ''; $('.svTitle').textContent = s0.title || ''; $('.svBody').innerHTML = s0.body || '';
  if (!txt.hidden) fitBig($('.svBig'));
  const a = $('.svLink'); a.hidden = !s0.link; if (s0.link){ a.href = s0.link[0]; a.textContent = s0.link[1] + ' ↗'; }
  /* the profiles either side (wide screens) */
  sideFor($('.svSide.l'), p - 1); sideFor($('.svSide.r'), p + 1);
  $('.svArrow.l').hidden = p === 0 && j === 0;
  $('.svArrow.r').hidden = endSlide;
  /* warm the next photo */
  const nx = st[j + 1] || (p < END ? slidesOf(p + 1)[0] : null); if (nx && nx.img){ const im = new Image(); im.src = nx.img; }
  setPaused(false);
}
function sideFor(b, k){
  b.hidden = k < 0 || k > END; if (b.hidden) return;
  const s0 = k === END ? null : PLAYERS[k].slides.find(s => s.img || (s.video && s.video.poster));
  b.style.backgroundImage = s0 ? `url("${url(s0.img || s0.video.poster)}")` : 'none';
  const q = k < END ? PLAYERS[k] : null;
  b.innerHTML = q && q.cardAvatar ? `<span class="av card${/[♥♦]/.test(q.suit) ? ' red' : ''}">${cardText(q)}</span><b>${q.name}</b>`
    : `<span class="av" style="background-image:url('${url(k === END ? 'assets/dog.webp' : q.avatar)}')${q && q.avatarFit ? ';background-size:70%;background-repeat:no-repeat' : ''}"></span><b>${k === END ? 'Contact' : q.name}</b>`;
}
function next(){ const st = slidesOf(p); if (j < st.length - 1) show(p, j + 1); else if (p < END) show(p + 1); }
function prev(){ if (j > 0) show(p, j - 1); else if (p > 0) show(p - 1); else show(0); }
function nextProfile(){ if (p < END) show(p + 1); }
function prevProfile(){ show(p > 0 ? p - 1 : 0); }
function setPaused(on){ paused = on; frame.classList.toggle('paused', on); if (!vid.hidden){ if (on) vid.pause(); else vid.play().catch(() => {}); } }
function syncSound(){ sound.setAttribute('aria-pressed', String(!muted)); sound.setAttribute('aria-label', muted ? 'Unmute' : 'Mute'); sound.classList.toggle('on', !muted); }
sound.addEventListener('click', () => { muted = !muted; vid.muted = muted; syncSound(); opts.onSound && opts.onSound(!muted); });
vid.addEventListener('ended', () => { if (open && cur() && cur().video) next(); });

function tick(now){
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  if (!open) return;
  const s0 = cur(), b = bars.children[j];
  if (s0 && !s0.end && !paused && !held){
    let f;
    if (s0.video){ f = vid.duration ? vid.currentTime / vid.duration : 0; }
    else { t += dt; f = t / dur(s0); if (f >= 1){ next(); requestAnimationFrame(tick); return; } }
    if (b) b.style.setProperty('--f', Math.min(1, f));
  }
  requestAnimationFrame(tick);
}

addEventListener('resize', () => { if (open) fitBig($('.svBig')); });
export function openStories(o = {}){
  opts = o; open = true; el.hidden = false; muted = true; syncSound();
  if (document.activeElement && !el.contains(document.activeElement) && document.activeElement.blur) document.activeElement.blur();
  el.dataset.from = o.from || 'phone';
  $('.svRoomT').textContent = o.from === 'room' ? 'Back to the table' : 'Enter the 3D room';
  $('.svRoomB').hidden = o.from === 'room';
  $('.svRoomS').textContent = o.from === 'room' ? 'The players, the bar, the chess table and the piano are all still there.' : 'Sit at the poker table, play chess against EyalBot, play the piano.';
  document.body.classList.add('stories');
  show(o.start || 0);
  last = performance.now(); requestAnimationFrame(tick);
}
export function closeStories(){
  if (!open) return;
  open = false; el.hidden = true; vid.pause(); vid.removeAttribute('src'); vid.load();
  document.body.classList.remove('stories');
  const cb = opts.onClose; opts = {}; cb && cb();
}
export const storiesOpen = () => open;

/* touch and mouse: tap = next/back, hold = pause, sideways swipe = profile, swipe down = close */
let x0 = null, y0 = 0, t0 = 0, holdT = 0, id = null, onEnd = false;
const skip = e => !!e.target.closest('a, button');
frame.addEventListener('pointerdown', e => {
  if (skip(e) || (e.pointerType === 'mouse' && e.button !== 0)) return;
  x0 = e.clientX; y0 = e.clientY; t0 = performance.now(); id = e.pointerId; held = false; onEnd = !!e.target.closest('.svEnd');
  clearTimeout(holdT); if (!onEnd) holdT = setTimeout(() => { held = true; setPaused(true); }, HOLD_MS);
});
frame.addEventListener('pointermove', e => { if (x0 === null || e.pointerId !== id) return; if (Math.hypot(e.clientX - x0, e.clientY - y0) > 12) clearTimeout(holdT); });
const up = e => {
  if (x0 === null || e.pointerId !== id) return;
  clearTimeout(holdT); const dx = e.clientX - x0, dy = e.clientY - y0, quick = performance.now() - t0 < HOLD_MS; x0 = null;
  if (held){ held = false; setPaused(false); return; }
  if (e.type !== 'pointerup') return;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) return dx < 0 ? nextProfile() : prevProfile();
  if (dy > 80 && dy > Math.abs(dx)) return closeStories();
  if (!onEnd && quick && Math.abs(dx) < 12 && Math.abs(dy) < 12){ const r = frame.getBoundingClientRect(); (e.clientX - r.left) < r.width / 3 ? prev() : next(); }
};
frame.addEventListener('pointerup', up); frame.addEventListener('pointercancel', up);
frame.addEventListener('contextmenu', e => e.preventDefault());
el.addEventListener('touchmove', e => { if (open && !(e.target.closest('.svEnd') && $('.svEnd').scrollHeight > $('.svEnd').clientHeight)) e.preventDefault(); }, { passive:false });
$('.svArrow.l').addEventListener('click', prev); $('.svArrow.r').addEventListener('click', next);
$('.svSide.l').addEventListener('click', prevProfile); $('.svSide.r').addEventListener('click', nextProfile);
$('.svX').addEventListener('click', closeStories); $('.svXc').addEventListener('click', closeStories);
$('.svBack').addEventListener('click', closeStories);
$('.svAgain').addEventListener('click', () => show(0));
$('.svRoom').addEventListener('click', () => { const cb = opts.onRoom; if (opts.from === 'room' || !cb) return closeStories(); cb(); });
$('.svCopy').addEventListener('click', () => {
  const tt = $('.svToast'), done = m => { tt.textContent = m; tt.hidden = false; clearTimeout(tt._h); tt._h = setTimeout(() => { tt.hidden = true; }, 1800); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(EMAIL).then(() => done('Email copied'), () => done(EMAIL)); else done(EMAIL);
});
addEventListener('keydown', e => {
  if (!open) return;
  const k = e.key;
  if (k === 'Escape'){ closeStories(); }
  else if (k === 'ArrowRight'){ next(); }
  else if (k === 'ArrowLeft'){ prev(); }
  else if (k === 'ArrowDown'){ nextProfile(); }
  else if (k === 'ArrowUp'){ prevProfile(); }
  else if (k === ' ' && !e.target.closest('a, button')){ setPaused(!paused); }
  else if (k === 'Tab' || k === 'Enter' || k === ' '){ return; }
  else { e.stopImmediatePropagation(); return; }
  e.preventDefault(); e.stopImmediatePropagation();
}, true);
addEventListener('keyup', e => { if (open) e.stopImmediatePropagation(); }, true);
