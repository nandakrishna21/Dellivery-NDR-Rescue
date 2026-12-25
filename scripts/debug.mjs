import {parseDateChoice, parseSlot, detectLang} from '../src/util.js';
const t = 'Main ghar pe nahi tha, parso subah theek hai';
console.log(JSON.stringify(parseDateChoice(t)));
console.log(parseSlot(t));
console.log(detectLang(t,null));
console.log(/\bparso\b/i.test(t));
console.log("chars:", [..."parso"].map(c=>c.charCodeAt(0)));

