/* a card's stories, Instagram-style: the bars count its slides, a photo stays IMG_SECS, a clip VID_SECS,
   and the last slide holds. Used by the phone feed (feed.js) and the card at the table (main.js). */
export const IMG_SECS = 4, VID_SECS = 12;
export const slides = c => c.stories || [];
export const secs = s => s && s.video ? (s.video.secs || VID_SECS) : IMG_SECS;
export function drawBars(el, n, j){ el.innerHTML = Array.from({ length:n }, (_, k) => `<i style="--f:${k < j ? 1 : 0}"></i>`).join(''); }
export function fillBar(el, j, f){ const b = el.children[j]; if (b) b.style.setProperty('--f', Math.min(1, f)); }
/* the whole picture, zoomed out, over a blurred copy of itself; screenshots get a rounded frame */
export function paintStill(el, s){
  const img = s && s.img;
  el.classList.toggle('photo', !!img); el.classList.toggle('screen', !!(s && s.screen));
  el.style.setProperty('--img', img ? `url("${new URL(img, document.baseURI).href}")` : 'none');
  let pic = el.querySelector('img.pic');
  if (!img){ if (pic) pic.remove(); return; }
  if (!pic){ pic = document.createElement('img'); pic.className = 'pic'; pic.alt = ''; pic.decoding = 'async'; el.append(pic); }
  if (pic.getAttribute('src') !== img) pic.src = img;
}
/* which way a tap goes: the left third goes back, the rest goes forward */
/* a clip's still: its poster, framed like a photo, so the clip plays exactly over it */
export const stillFor = s => !s ? null : s.video ? (s.video.poster ? { img:s.video.poster } : null) : s;
export const tapDir = (x, rect) => (x - rect.left) < rect.width / 3 ? -1 : 1;
