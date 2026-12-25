// The two lines said once on this device: that a place with a map of its own opens on a double press, and
// that a point lands on another region's point unless Alt is held. That each was said is all this file
// keeps, in localStorage; where the browser keeps nothing, it is kept for the life of the page, and so it is
// on a page an app holds, which leaves nothing behind.
let device = true;
export const keepOnPageAlone = (): void => void (device = false);

class Once {
  private said = false;
  constructor(private readonly key: string) {}

  get done(): boolean {
    if (this.said || !device) return this.said;
    try {
      this.said = localStorage.getItem(this.key) !== null;
    } catch {
      /* no storage here */
    }
    return this.said;
  }

  keep(): void {
    this.said = true;
    if (!device) return;
    try {
      localStorage.setItem(this.key, '1');
    } catch {
      /* no storage here */
    }
  }
}

const goIn = new Once('mapper:go-in-said');
export const goInSaid = (): boolean => goIn.done;
export const keepGoInSaid = (): void => goIn.keep();
export const snapSaid = new Once('mapper:snap-said');
