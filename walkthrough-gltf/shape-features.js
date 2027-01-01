// ArchView360 — shape review: the parts that can be left out one by one.
//
// To take one out for everybody, write false here. To compare on one machine without changing
// anything, open the page with ?off=doors (several: ?off=doors,shutters). A part that is out
// adds no rows to the panel and changes nothing in the model.

const USED = {
  doors: true,                       // automatic doors that open for someone who walks (shape-doors.js)
  shutters: true,                    // shutters up, down or away by hand (shape-shutters.js)
  quality: true,                     // gloss, shades and reflections for someone who walks (shape-quality.js)
  compare: true,                     // design options, chosen one item at a time (shape-compare.js)
  colours: true,                     // the button that shows every colour as the file has it (shape-review.js)
  background: true,                  // what is seen outside the model: dark, a day sky, grey, white (app.js)
};

const off = new Set((new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('off') || '').split(','));
export const uses = (name) => USED[name] === true && !off.has(name);
