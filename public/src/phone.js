/* phone held upright: a short welcome on the first visit, then a row of story circles (one per profile), Play all,
   Work & projects and the way into the 3D room. Shown by CSS (pointer:coarse, portrait); the room (main.js) only loads once the phone is turned sideways. */
import { PLAYERS } from './content.js?v=15';
import { openStories, closeStories, storiesOpen, seen } from './stories.js?v=15';

const $ = id => document.getElementById(id);
const home = $('home'), intro = $('hmIntro'), turn = $('hmTurn');
const portrait = matchMedia('(pointer:coarse) and (orientation:portrait)');

function rings(){
  $('hmRings').innerHTML = '';
  PLAYERS.forEach((p, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ring' + (seen.has(i) ? ' seen' : ''); b.dataset.i = i;
    const o = document.createElement('span'); o.className = 'o'; const im = document.createElement('i');
    im.style.backgroundImage = `url("${new URL(p.avatar, document.baseURI).href}")`; if (p.avatarFit) im.classList.add('fit');
    if (p.cardAvatar){ im.className = 'card' + (/[♥♦]/.test(p.suit) ? ' red' : ''); im.textContent = p.rank + p.suit; im.style.backgroundImage = 'none'; }
    o.append(im); const n = document.createElement('span'); n.textContent = p.name; b.append(o, n);
    b.setAttribute('aria-label', `${p.name}: ${p.slides.length} stories`);
    b.addEventListener('click', () => play(i));
    $('hmRings').append(b);
  });
}
function play(i){ hideTurn(); openStories({ start:i, from:'phone', onClose:rings, onRoom:() => { closeStories(); showTurn(); } }); }
function skipIntro(){ if (intro.hidden) return; intro.classList.add('out'); setTimeout(() => { intro.hidden = true; }, 350); }
/* the room needs the phone on its side: Android can go full screen and turn itself; iPhone needs a hand */
function showTurn(){
  turn.hidden = false;
  const el = document.documentElement, fs = el.requestFullscreen || el.webkitRequestFullscreen;
  const lock = () => { try { const r = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (r && r.catch) r.catch(() => {}); } catch (_) {} };
  try { const r = fs && fs.call(el, { navigationUI:'hide' }); if (r && r.then) r.then(lock, () => {}); else lock(); } catch (_) { lock(); }
}
function hideTurn(){ turn.hidden = true; }
$('hmCopy').addEventListener('click', () => {
  const link = location.origin + location.pathname, b = $('hmCopy');
  const done = m => { b.textContent = m; setTimeout(() => { b.textContent = 'Copy the link for your laptop'; }, 1800); };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(() => done('Link copied'), () => done(link)); else done(link);
});
$('hmNot').addEventListener('click', hideTurn);
$('hmPlay').addEventListener('click', () => play(0));
$('hmRoom').addEventListener('click', showTurn);
intro.addEventListener('click', skipIntro);
/* leaving portrait: the room takes over, so the stories close; coming back shows the circles again */
portrait.addEventListener('change', () => { if (!portrait.matches){ if (storiesOpen()) closeStories(); hideTurn(); } });
/* the desktop title screen's "Or watch the stories": its end slide's room button deals you in once the room has loaded */
$('storiesBtn').addEventListener('click', () => openStories({ from:'title', onRoom:() => { closeStories(); const go = $('startBtn'); if (!go.disabled) go.click(); else go.focus(); } }));
rings();
$('hmPlayN').textContent = `${PLAYERS.length} profiles · about 3 minutes`;
/* the welcome plays once, on the first visit upright */
let welcomed = false; try { welcomed = localStorage.getItem('cr_welcomed') === '1'; } catch (_) {}
if (portrait.matches && !welcomed){ try { localStorage.setItem('cr_welcomed', '1'); } catch (_) {} setTimeout(skipIntro, 1500); } else intro.hidden = true;
