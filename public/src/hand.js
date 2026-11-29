/* the cards a visitor called, kept for the visit and shared by the table (main.js) and the phone feed (feed.js) */
export const hand = [];
export const keep = i => { if (!hand.includes(i)) hand.push(i); };
