export const arrowBits={ArrowUp:1,ArrowDown:2,ArrowLeft:4,ArrowRight:8};
export class KeyboardPolicy {
 constructor(){this.enabled=false;this.paused=false;this.held=new Set();this.accepted=new Set();}
 update(enabled){this.enabled=enabled;if(!enabled)this.accepted.clear();}
 keyDown(code,repeat){if(!arrowBits[code])return;this.held.add(code);if(this.enabled&&!this.paused&&!repeat)this.accepted.add(code);}
 keyUp(code){this.held.delete(code);this.accepted.delete(code);}
 resetKeys(){this.held.clear();this.accepted.clear();}
 pause(){this.paused=true;this.accepted.clear();}
 resume(){this.resetKeys();this.paused=false;return true;}
 beginSession(){this.resetKeys();this.enabled=false;this.paused=false;}
 mask(){return this.enabled&&!this.paused?[...this.accepted].reduce((m,key)=>m|arrowBits[key],0):0;}
}
