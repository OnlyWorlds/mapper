// The one line said once on this device: that a place with a map of its own opens on a double press. That
// it was said is all this file keeps, in localStorage; where the browser keeps nothing, it is kept for
// the life of the page.
const KEY = 'mapper:go-in-said';
let said = false;

export function goInSaid(): boolean {
  if (said) return true;
  try {
    said = localStorage.getItem(KEY) !== null;
  } catch {
    /* no storage here */
  }
  return said;
}

export function keepGoInSaid(): void {
  said = true;
  try {
    localStorage.setItem(KEY, '1');
  } catch {
    /* no storage here */
  }
}
