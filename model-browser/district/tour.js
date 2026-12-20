import {baseViews} from "./base-layout.js";

// Coordinates are in the original survey frame. Cut between zones, then move
// within the clear camera corridor local to that shot.
const ends={
  westLights:{pos:[-1610,192,66],at:[-1124,26,-678],fov:15.2},
  towerForest:{pos:[788,105,-1002],at:[-285,23,-1267],fov:12.9},
  steelStreet:{pos:[-1165,8.8,-300.2],at:[-1324,45.1,-376],fov:34},
  worksAerial:{pos:[-1545,374,399],at:[-1005,8,-717],fov:27},
  tankSky:{pos:[-2066,49,-1721],at:[-751,40,-1350],fov:8.15},
  litTowers:{pos:[67,54,23],at:[-79,22,-112],fov:37.5}
};
export const openingViews=Object.keys(ends);

export function applyTourFrame({camera,controls},key,time){
  const from=baseViews[key],to=ends[key];
  const u=time*(.82+.18*time*(3-2*time));
  camera.position.fromArray(from.pos).lerp({x:to.pos[0],y:to.pos[1],z:to.pos[2]},u);
  controls.target.fromArray(from.at).lerp({x:to.at[0],y:to.at[1],z:to.at[2]},u);
  camera.fov=from.fov+(to.fov-from.fov)*u;
  camera.updateProjectionMatrix();
  controls.update();
}
