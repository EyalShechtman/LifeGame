/* phone held upright: a full-screen feed of the seven player cards instead of the 3D room.
   Shown by CSS (pointer:coarse, portrait). The 3D room (main.js) is only loaded once the phone is turned sideways. */
import { PLAYERS, CHAPTERS } from './content.js?v=12';
import { hand, keep } from './hand.js?v=12';
import { slides, secs, drawBars, fillBar, paintStill, stillFor, tapDir } from './story.js?v=12';

const $ = id => document.getElementById(id);
const feed = $('feed'), media = $('fdMedia'), vid = $('fdVid'), clip = $('fdClip'), still = $('fdStill');
const RED = s => s === '♥' || s === '♦';
const N = PLAYERS.length;
let i = 0, j = 0, t = 0, sound = false, paused = false;

function show(k){
  i = (k + N) % N;
  const p = PLAYERS[i], c = p.card;
  $('fdBars').setAttribute('aria-label', `Player ${i + 1} of ${N}`);
  $('fdIdx').innerHTML = `${c.rank}<span>${c.suit}</span>`; $('fdIdx').classList.toggle('red', RED(c.suit));
  $('fdLabel').textContent = c.label; $('fdBig').textContent = c.big; $('fdUnit').textContent = c.unit; $('fdLine').textContent = c.line;
  $('fdStillSuit').textContent = c.suit; $('fdStillName').textContent = p.name; still.classList.toggle('red', RED(c.suit));
  $('fdCall').classList.toggle('kept', hand.includes(i)); $('fdCall').setAttribute('aria-pressed', hand.includes(i));
  $('fdRcpt').hidden = !(p.receipts || []).length; $('fdRcptL').hidden = $('fdRcpt').hidden;
  slide(0);
  closeSheet();
  handPill();
  media.classList.remove('in'); void media.offsetWidth; media.classList.add('in');
}
/* one slide of the current card: a photo or screenshot, or a clip; past the last slide goes to the next player */
function slide(k){
  const st = slides(PLAYERS[i].card);
  if (k >= st.length && st.length) return show(i + 1);
  j = Math.max(0, Math.min(k, st.length - 1)); t = 0;
  drawBars($('fdBars'), st.length, j);
  $('fdBars').dataset.story = st.length ? `${j + 1}/${st.length}` : '0/0';
  const s = st[j]; paintStill(still, stillFor(s)); play(s && s.video);
}
/* the bar fills while the slide is up; the last one fills and holds */
let last = performance.now();
(function tick(now){
  const dt = Math.min(.1, (now - last) / 1000); last = now;
  const st = slides(PLAYERS[i].card);
  if (st.length && !paused && $('fdCash').hidden && $('fdSheet').hidden && getComputedStyle(feed).display !== 'none'){
    t += dt; fillBar($('fdBars'), j, t / secs(st[j]));
    if (t >= secs(st[j]) && j < st.length - 1) slide(j + 1);
  }
  requestAnimationFrame(tick);
})(last);
/* Keep watching sits just under the picture (the poster is framed exactly where the clip plays) */
function placeMore(){ const pic = still.querySelector('img.pic'), more = $('fdMore'); if (more.hidden || !pic) return; const go = () => { more.style.top = (pic.offsetTop + pic.offsetHeight + 12) + 'px'; }; if (pic.complete && pic.naturalWidth) go(); else pic.addEventListener('load', go, { once:true }); }
addEventListener('resize', placeMore);
/* one clip at a time: a local clip or the YouTube player, muted and looping */
function play(v){
  paused = false; sound = false; feed.classList.remove('paused');
  $('fdSound').hidden = $('fdSoundL').hidden = !v; $('fdSound').setAttribute('aria-pressed', 'false'); $('fdSound').setAttribute('aria-label', 'Unmute');
  if (!vid.hidden){ vid.hidden = true; vid.src = 'about:blank'; }
  if (!clip.hidden){ clip.pause(); clip.hidden = true; clip.removeAttribute('src'); clip.load(); }
  const more = $('fdMore'); more.hidden = !(v && v.more); if (v && v.more){ more.href = v.more; more.textContent = '▶ ' + (v.moreLabel || 'Keep watching'); placeMore(); }
  if (!v) return;
  if (v.src){ clip.poster = v.poster || ''; clip.src = v.src; clip.muted = true; clip.hidden = false; clip.classList.add('on'); clip.play().catch(() => {}); return; }
  vid.src = `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&mute=1&controls=0&loop=1&playlist=${v.id}&playsinline=1&rel=0&modestbranding=1&enablejsapi=1${v.start ? '&start=' + v.start : ''}`;
  vid.hidden = false;
}
const yt = (func) => { try { vid.contentWindow.postMessage(JSON.stringify({ event:'command', func, args:[] }), '*'); } catch (_) {} };
function toggleSound(){ sound = !sound; if (!clip.hidden) clip.muted = !sound; else yt(sound ? 'unMute' : 'mute'); $('fdSound').setAttribute('aria-pressed', sound); $('fdSound').setAttribute('aria-label', sound ? 'Mute' : 'Unmute'); }
function hold(on){ if (paused === on) return; paused = on; if (!clip.hidden){ if (paused) clip.pause(); else clip.play().catch(() => {}); } else yt(paused ? 'pauseVideo' : 'playVideo'); feed.classList.toggle('paused', paused); }
function call(){ keep(i); handPill(); show(i + 1); }
function handPill(){ const n = hand.length; $('fdHandN').textContent = n; $('fdHand').hidden = !n; }
function receipts(){
  const r = PLAYERS[i].receipts || []; if (!r.length) return;
  const list = $('fdRList'); list.innerHTML = '';
  r.slice(0, 3).forEach(x => { const a = document.createElement('a'); a.href = x.url; a.target = '_blank'; a.rel = 'noopener'; const b = document.createElement('b'); b.textContent = x.big; const s = document.createElement('span'); s.textContent = x.label; if (x.img){ const im = document.createElement('img'); im.src = x.img; im.alt = ''; a.append(im); } const ar = document.createElement('i'); ar.textContent = '↗'; ar.setAttribute('aria-hidden', 'true'); a.append(b, s, ar); list.append(a); });
  $('fdSheet').hidden = false; $('fdRClose').focus();
}
function closeSheet(){ $('fdSheet').hidden = true; }
/* cash out: the called cards, and how to reach me (same content as at the table) */
function cashOut(){
  const idx = hand.length ? hand : PLAYERS.map((_, j) => j), fan = $('fdFan'); fan.innerHTML = '';
  idx.forEach(j => { const c = PLAYERS[j].card, d = document.createElement('div'); d.className = 'fc';
    const ix = document.createElement('b'); ix.className = 'ix' + (RED(c.suit) ? ' red' : ''); ix.textContent = c.rank + c.suit;
    const big = document.createElement('b'); big.className = 'big'; big.textContent = c.big;
    const nm = document.createElement('span'); nm.textContent = PLAYERS[j].name; d.append(ix, big, nm); fan.append(d); });
  $('fdCash').hidden = false; feed.classList.add('cashing'); play(null); $('fdMail').focus();
}
function closeCash(){ $('fdCash').hidden = true; feed.classList.remove('cashing'); slide(j); }
for (const k of ['LinkedIn', 'GitHub', 'X']){ const a = document.createElement('a'); a.href = new Map(CHAPTERS.contact.grid).get(k); a.target = '_blank'; a.rel = 'noopener'; a.textContent = k; $('fdLinks').insertBefore(a, $('fdBack')); }
$('fdCopy').addEventListener('click', () => {
  const addr = $('fdMail').getAttribute('href').replace('mailto:', ''), t = $('fdToast');
  const done = m => { t.textContent = m; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => { t.hidden = true; }, 1800); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(addr).then(() => done('Email copied'), () => done(addr)); else done(addr);
});
/* swipe up for the next player, down for the previous; tap the right side for the next slide, the left to go back; press and hold to pause */
let y0 = null, x0 = 0, t0 = 0, holdT = 0, held = false;
/* the whole card listens (the words sit over the clip), but not its buttons, links or open panels */
const stage = feed, skip = e => !!e.target.closest('button, a, #fdSheet, #fdCash');
stage.addEventListener('touchstart', e => { if (e.touches.length !== 1 || skip(e)) { y0 = null; return; } y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; t0 = performance.now(); held = false; clearTimeout(holdT); holdT = setTimeout(() => { held = true; hold(true); }, 320); }, { passive:true });
stage.addEventListener('touchmove', e => { if (y0 === null) return; e.preventDefault(); const m = e.touches[0]; if (Math.abs(m.clientY - y0) > 10 || Math.abs(m.clientX - x0) > 10) clearTimeout(holdT); }, { passive:false });
stage.addEventListener('touchend', e => {
  clearTimeout(holdT); if (held){ held = false; hold(false); y0 = null; return; }
  if (y0 === null) return; const p = e.changedTouches[0], dy = p.clientY - y0, dx = p.clientX - x0; y0 = null;
  if (Math.abs(dy) > 50 && Math.abs(dy) > Math.abs(dx)) show(i + (dy < 0 ? 1 : -1));
  else if (Math.abs(dy) < 10 && Math.abs(dx) < 10 && performance.now() - t0 < 320) slide(j + tapDir(p.clientX, feed.getBoundingClientRect()));
});
stage.addEventListener('touchcancel', () => { clearTimeout(holdT); y0 = null; if (held){ held = false; hold(false); } });
stage.addEventListener('click', e => { if (!skip(e) && (e.pointerType === 'mouse' || e.detail === 0)) slide(j + tapDir(e.clientX, feed.getBoundingClientRect())); });
addEventListener('keydown', e => {
  if (getComputedStyle(feed).display === 'none') return;
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && $('fdCash').hidden){ show(i + (e.key === 'ArrowDown' ? 1 : -1)); e.preventDefault(); }
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && $('fdCash').hidden && $('fdSheet').hidden){ slide(j + (e.key === 'ArrowRight' ? 1 : -1)); e.preventDefault(); }
  if (e.key === 'Escape'){ if (!$('fdCash').hidden) closeCash(); else closeSheet(); }
});
$('fdCall').addEventListener('click', call);
$('fdRcpt').addEventListener('click', receipts);
$('fdSound').addEventListener('click', toggleSound);
$('fdRClose').addEventListener('click', closeSheet);
$('fdHand').addEventListener('click', cashOut);
$('fdBack').addEventListener('click', closeCash);
/* Android: the chip can go full screen and turn the page sideways itself (iPhone Safari ignores both) */
$('fdTurn').addEventListener('click', () => {
  const el = document.documentElement, fs = el.requestFullscreen || el.webkitRequestFullscreen;
  const lock = () => { try { const r = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (r && r.catch) r.catch(() => {}); } catch (_) {} };
  try { const r = fs && fs.call(el, { navigationUI:'hide' }); if (r && r.then) r.then(lock, () => {}); else lock(); } catch (_) { lock(); }
});
/* leaving portrait stops the clip; coming back starts it again */
const portrait = matchMedia('(pointer:coarse) and (orientation:portrait)');
/* while the feed is up, the room behind it is out of reach (no Tab into hidden buttons) */
const behind = () => [...document.body.children].filter(el => el !== feed && el.tagName !== 'SCRIPT');
const cover = on => { for (const el of behind()) el.inert = on; };
portrait.addEventListener('change', () => { cover(portrait.matches); if (!portrait.matches) play(null); else if ($('fdCash').hidden) show(i); });
if (portrait.matches){ cover(true); show(0); }
