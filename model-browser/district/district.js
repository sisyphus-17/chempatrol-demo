import {addDrainage,treeSite,channel} from './land.js';
import {addFrontage} from './frontage.js';
import {addFactoryRoofs,addOffsiteFreight} from './freight.js';
import {finishLandscape,encloseYard} from './landscape.js';
export {treeSite};
export async function buildDistrict(api,checkpoint){
  await checkpoint();
  api.zone('parkRoad','Drainage and culvert',()=>addDrainage(api));
  await checkpoint();
  api.zone('parkBuildings','Gate and bus stop',()=>addFrontage(api));
  await checkpoint();
  api.zone('parkBuildings','Loading yards',()=>{addOffsiteFreight(api);encloseYard(api)});
  await checkpoint();
  addFactoryRoofs(api);
  await checkpoint();
  api.zone('parkPlanting','Waterfront planting',()=>finishLandscape(api,channel));
}
