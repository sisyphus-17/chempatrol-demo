"use strict";
import {inspectionContext} from "./mani-link.js";
import { twinFrame } from "./mani-twin-sync.js";
import {courseServiceUrl, courseStatusText, createCourseMirror} from "./mani-course-state.js";
import {patrolConsole} from "./mani-console.js";
import {patrolCamera,stationPlanner} from "./mani-stations.js";
import {bindPatrolConversation} from "./mani-patrol-chat.js";

const view=document.querySelector("[data-patrol-view]");
const panel=view.closest("[data-mani-view]");
const el=id=>view.querySelector(`[data-patrol-ref="${id}"]`);
const stationUI=stationPlanner(el,selection=>{
  if(twin){twin.setSelection(selection);updateTwin();}
});
const consoleUI=patrolConsole(view);
let liveTracking=null;
const syncPatrolCamera=patrolCamera(el,frame=>{liveTracking=frame;consoleUI.frame(frame);});
const replayLink=document.querySelector('[data-console-mode="replay"]');
replayLink.addEventListener('click',event=>{
  if(replayLink.getAttribute('aria-disabled')==='true')event.preventDefault();
});
const isCurrentView=()=>!document.hidden && !document.documentElement.classList.contains("platform-workspace-covered") && (!panel || (!panel.hidden && ["#/patrol","#/live"].includes(location.hash.split("?")[0])));
const service = courseServiceUrl();
const statusNames = {
  idle:"等待连接小车", connecting:"正在连接小车", connected:"已连接小车", checking:"正在检查巡检路线",
  checked:"正在核对整圈路线", localizing:"正在确认起点", running:"正在巡检", ready:"起点与路线检查通过",
  blocked:"整圈路线尚未通过检查", completed:"已回到起点", stopped:"任务已中止", interrupted:"任务中断", cancelled:"任务已取消",
  surveying:"正在下侧直道补测", surveyed:"补测点已到达并停稳"
};
const explanations = {
  idle:"可从沙盘外圈任一段可通行车道起步。一键巡检会先定位，再行驶两圈并停车。",
  connecting:"正在同一局域网内连接已配对的 MANI 小车。", connected:"正在校验车端程序与保存的巡检地图。",
  checking:"正在读取车上雷达、里程计和底盘状态。",checked:"正在核对地图占用和实车反馈。",
  localizing:"正在用现场雷达匹配沙盘地图，确认车位和朝向。",running:"正在按计划巡检。可随时点击停止任务。",
  ready:"小车已就位。本次仅执行检查。",blocked:"本次未起步，请核对保存地图中的巡检车道和转角净空。",
  completed:"已走完外圈，实车已确认回到起点并停稳。"
};
const reasons = {
  manual_navigation_busy:"车上另有导航或雷达任务正在运行，请先在其操作页结束任务。",
  surveyed_map_changed:"现场地图或车身配置已变更，请重新核对双圈巡检路线。",
  surveyed_pose_ambiguous:"雷达扫描与地图上的多处位置相似，暂时无法确认起点。",
  surveyed_start_off_road:"已定位到沙盘内，车体中心在登记车道外。请将小车放到一段可通行的车道。",
  paint_lost:"当前画面无法可靠识别外圈白线。",paint_camera_stale:"未收到足够新的车载相机画面。",
  paint_start_unstable:"起步位置连续两帧不一致。",paint_camera_mount:"相机的高度或俯仰与巡检路线的标定值不同。",
  paint_obstacle:"车载激光在车身前进或转弯扫过的位置检测到障碍。",paint_nearfield:"车身紧邻处的地面尚未确认。",
  paint_scan_unavailable:"当前激光未能看清下一小段行驶空间。",paint_vehicle_feedback:"实车反馈中断。",
  paint_dispatch_delay:"车载计算未能及时给出下一条行驶指令，小车已停止任务。",
  paint_home_unconfirmed:"停车后的实拍位置与出发位置未能对上。",start_off_straight:"请将车体中心放在外圈直道的白虚线上。",
  start_heading:"请将车头与白虚线对齐。",road_envelope:"车身或车轮过于靠近车道边缘。",
  vision_odometry_jump:"相机与车轮报告的位置变化不一致。",tracking_deviation:"实车偏离了白线。",
  odometry_progress:"车轮里程与沿线进度不一致。",finish_pose:"车身还未对准本次起点。",vision_stale:"相机画面超时。",
  motor_did_not_move:"车轮或里程计未确认实车持续前进。",paint_drive_feedback:"轮速或转向反馈超出本次循线范围。",
  paint_lidar_lost:"相机暂时看不到虚线，激光也未能确认车位。",lidar_bridge_limit:"实车已到激光接替的距离上限，需要重新认出虚线。",
  acquiring_lidar:"正在核对转弯处的连续激光定位。",lidar_uncertain:"转弯处的激光定位误差过大。",
  lidar_road_margin:"车位误差可能让外轮越过车道边缘。",vision_anchor_required:"需要重新看见外圈虚线才能继续。",
  home_camera_required:"回到出发区域后，相机尚未确认起点。",lidar_stale:"弯道激光定位超时。",lidar_odometry_jump:"激光与里程计报告的位移不一致。",
  camera_startup:"已连到小车，车上的相机服务未能启动。",gateway_startup:"已连到小车，底盘控制服务尚未就绪。",
  login_required:"请展开小车登录设置，输入该车的登录密码后重试。",robot_offline:"请确认小车已开机，并与本机连接同一局域网。",
  robot_identity:"检测到的小车与已配对设备身份不符。",control_busy:"底盘正在被占用，或仍有运动反馈。",lidar_busy:"雷达正在被其他任务使用。",
  navigation_busy:"车上有其他导航任务正在运行。",operator_link_lost:"操作页已停止续发指令，本次任务已终止。",start_mismatch:"起点或车头方向与喷绘位置不符。",
  sensors_stale:"未收到带有效时间戳的原车雷达和里程计数据。",localization_lost:"地图定位或雷达匹配未通过。",
  stop_unconfirmed:"停车反馈尚未确认。请在现场核对小车状态。",connection_ended:"实车连接已结束，未收到完整任务回执。",
  connection_error:"实车连接中断，请核对小车与局域网。",deployment_failed:"车端巡检文件未通过完整性校验。",
  route_clearance:explanations.blocked, map_changed:"地图版本或实车加载的地图与当前巡检区域不一致。",
  return_stop_unconfirmed:"尚未同时确认回到起点并停稳。",vehicle_service_error:"车端服务未能完成检查。",
  insufficient_turn_clearance:"实车雷达检测到转向净空不足。",obstacle_inside_experiment_margin:"实车前方净空不足。",
  start_reference_required:"当前路线尚缺起点实拍标定。请在固定起点采集喷绘地面图案并更新路线。",
  start_print_unconfirmed:"实车相机画面与起点喷绘图案不符，请核对摆位、车头和喷绘的位置。",
  gateway_unavailable:"底盘网关或看门狗状态异常。",lidar_source:"雷达数据来源未通过检查。",
  turn_scan_incomplete:"实车雷达尚未确认完整的转向净空。",chassis_outside_road:"实测车身位置超出已确认的可行驶道路。"
};
let state=null, route=null, owner=null, stopping=null, busy=false, online=false, polling=false, beating=false, revision=0;
let selected=false, loadingRoute=false;
const twinStage=el("twin-stage");
let twin=null, twinLoad=null, stationSpec=null;
const courseMirror=createCourseMirror();

function updateTwin() {
  const parking=stopping && stopping.request===state?.runId;
  const reported=parking ? {...state,stopRequested:true} : state;
  courseMirror.update(reported,online);
  const frame=courseMirror.frame();
  const lap=twinFrame(reported,route,online);
  const preview=online && !frame.active && ["waiting","complete","stopped"].includes(frame.status) ? stationUI.selection().preview : null;
  const from=preview && stationSpec?.stations.find(point=>point.id===preview.from);
  const to=preview && stationSpec?.stations.find(point=>point.id===preview.to);
  const previewLeg=from && to ? {start:from.xy,finish:to.xy} : null;
  let status=state || view.dataset.phase==="offline" ? courseStatusText[frame.status] : "正在读取实车状态";
  if(frame.status==="complete" && frame.pose)status="上次停车位置";
  if(previewLeg)status="路段预览 "+preview.from+" → "+preview.to;
  if(el("twin-status").textContent!==status)el("twin-status").textContent=status;
  el("twin").dataset.sync=frame.status;
  const order=el("twin-order");
  order.hidden=!frame.order.length;
  const detail=frame.order.length ? `${frame.order.join(" → ")} · ${frame.visited.length}/${frame.order.length} 已到点` : "";
  if(order.textContent!==detail)order.textContent=detail;
  el("lap-time").textContent=reported?.routeProfile==="six-fixed-v1" || lap.lapSeconds===null ? "—" : lap.lapSeconds.toFixed(2)+" 秒";
  const visible=isCurrentView() && el("station-twin").open;
  if(twin){
    if(!visible)twin.setVisible(false);
    twin.setFrame(previewLeg ? {...frame,leg:previewLeg} : frame);
    if(visible)twin.setVisible(true);
  }else if(visible && !twinLoad && stationSpec){
    twinLoad=import("./mani-twin-3d.js")
      .then(({createPatrolTwin})=>createPatrolTwin(twinStage,stationSpec,stationUI.pick))
      .then(scene=>{
        twin=scene;
        twin.setSelection(stationUI.selection());
        el("twin-message").hidden=true;
        el("twin-cameras").hidden=false;
        updateTwin();
      })
      .catch(error=>{
        console.error("Dashboard twin preview failed to load",error);
        twinLoad=null;
        mapMode(false);
        el("map-fallback").hidden=false;
      });
  }else if(visible && !stationSpec && !loadingRoute && route){
    el("twin-message").textContent="等待实车路线数据。";
  }
}

const cameraViews={
  lines:["reset-camera","皂化产线 · 全线巡检"],
  vehicle:["show-vehicle","MANI 实车近景"],
  overview:["show-campus","全厂数字孪生"]
};
function selectCamera(next) {
  if(!twin)return;
  twin.setCamera(next);
  el("twin-title").textContent=cameraViews[next][1];
  for(const [mode,[button]] of Object.entries(cameraViews)){
    el(button).setAttribute("aria-pressed",String(mode===next));
  }
}

const manualPhases={
  idle:["等待发车","从实车当前位置接入六点巡检，可在下方调整点序。"],
  connecting:["正在连接小车","正在连接已配对的 MANI。"],
  connected:["已连接小车","正在准备原厂航点导航。"],
  checking:["正在检查导航","正在核对已保存的巡检地图、雷达和底盘反馈。"],
  checked:["正在准备航点","巡检地图检查已完成，等待本次航点列表。"],
  localizing:["正在定位","小车正在确认它在巡检地图上的位置。"],
  ready:["定位检查通过","本次仅检查。可在确认场地清空后发车。"],
  running:["正在前往航点","小车按本次航点顺序行驶，可随时停止。"],
  blocked:["发车检查未通过","请核对现场位置与车端导航状态。"],
  completed:["已回到起点并停稳","本次外圈航点巡检已完成。"]
};
const manualReasons={
  six_start_footprint:"根据当前定位，车身与登记边界或设备区重叠。",
  six_no_access:"从当前朝向尚未找到车身可通过的接入段。",
  invalid_station_plan:"点序须包含 P1 至 P6 各一次。",
  network_discovery_timeout:"读取本机网络接口超时，本次未连接小车。",
  surveyed_scan_stale:"等待新的车载雷达扫描超时，小车保持静止。",
  surveyed_reanchor_disagreement:"两次独立的雷达定位结果不一致，小车保持静止。",
  manual_map_unavailable:"车端未能加载保存的巡检地图。",manual_map_mismatch:"实车加载的地图与巡检地图不一致。",
  manual_localization:"车端尚未确认地图定位。",manual_route_unavailable:"未取得本次外圈航点。",
  manual_initial_pose_changed:"小车已离开上次停车位置，当前画面尚未定位到喷绘。",
  manual_waypoint_timeout:"等待当前航点的到达回执超时。",manual_waypoint_failed:"车端未能到达当前航点。",
  manual_navigation_unavailable:"原厂航点导航服务未就绪。",manual_home_unconfirmed:"回到起点的反馈尚未确认。",
    manual_field_clear_required:"发车前需确认外圈和车身周围已清空。",
    manual_no_plan:"原厂导航未找到到达当前航点的通路。",manual_goal_failed:"原厂导航反馈当前航点未到达。",
    manual_goal_timeout:"等待当前航点的到达回执超时。",manual_goal_mismatch:"导航回执与当前航点不一致。",
    manual_path_detour:"原厂规划的路径偏离了本段外圈。",manual_planner_unavailable:"原厂路径规划服务尚未就绪。",
    unexpected_ros_topology:"底盘控制或传感器的实际连接与预期不同。",
    manual_lidar_unavailable:"已连接的雷达缺少原始扫描或过滤节点。",manual_nodes_unavailable:"等待雷达、定位或航点服务超时。",
    manual_no_wheel_response:"原厂导航已发出速度指令，四轮编码器仍无转动。请检查车身红色动力开关。",
    manual_measured_overspeed:"车轮实测速度超过本次巡检的保护限值，小车已停车。",
    manual_deadman_stopped:"车端已停止转发速度指令，本次巡航结束。",
    manual_measured_overspeed:"四轮编码器测得车速超过试跑上限，小车已停车。",
    manual_brake_unconfirmed:"本次制动距离或停车时间超出实测范围，小车已结束巡航。",
    manual_brake_proof_required:"当前速度档需要有效的制动实测记录。请先运行一圈采集制动数据。",
    manual_lap_crossing_unconfirmed:"本圈经过起点的位置尚未得到确认，小车已停车。",
    manual_tracking_deviation:"小车偏离外圈轨迹，已停车。",
    manual_tracking_heading:"车头与当前路段的目标方向偏差过大，小车已停车。",
    manual_localization_conflict:"车端两套定位结果出现明显分歧，小车已停车。",
    manual_visual_reanchor_required:"请将车摆回外圈白虚线，车头顺着行驶方向。相机确认车位后可重新开始。",
    manual_encoder_reset:"四轮编码器读数归零，小车已停车。",
    manual_encoder_jump:"底盘编码器出现不连续读数，小车已停车。",
    manual_course_stalled:"小车未继续沿外圈前进，已停车。",
    departure_expired:"预检待命已超时，请重新准备发车。",
    departure_goal_unconfirmed:"首段导航目标已失效，请重新预检。",
    departure_pose_changed:"待命期间车位或轮速发生变化，请重新定位。",
    fast_position_unconfirmed:"发车前两帧雷达与当前车位不一致，请重新定位。",
    manual_local_footprint_blocked:"车身预计通过的区域持续受阻，自动复扫超时，本次巡检已结束。"
};
const preflightSteps={
  camera:["正在读取相机","正在查找可用的地面标记。"],
  navigation:["正在启动导航","正在加载现场地图和车端导航节点。"],
  sensors:["正在等待传感器","正在读取雷达、车轮和底盘的实时反馈。"],
  laser_match:["正在匹配雷达地图","正在外圈地图上搜索小车的当前位置和朝向。"],
  laser_confirm:["正在复核停车位置","正在用新的雷达扫描独立核对上次停车后的车位。"],
  map_pose:["正在确认地图坐标","正在用现场扫描复核车端导航坐标。"],
  fast_scan:["正在复核实时雷达","本次发车计时已开始，正在复核两帧新扫描、当前位置和底盘。"],
  waypoints:["正在检查航点","正在从当前车位规划进入外圈的路线。"],
  chassis:["正在检查底盘","正在核对停车反馈、制动记录和底盘控制权。"]
};
const isManual=next=>(next?.navigation || route?.navigation)==="manual_waypoints";
const patrolActive=()=>Boolean(owner?.mode==="patrol" || (state?.active && state.mode==="patrol"));
const circuitDriving=next=>next?.phase==="running" && next.motionProfile==="registered_circuit" &&
  Number.isFinite(next.trackProgressM) && next.trackProgressM>0 && next.odometryM>0.005;
const waypointName=point=>typeof point==="string" ? point : (typeof point?.name==="string" ? point.name : "");
function pointLabel(point,stations) {
  if(Number.isInteger(point))return "第 "+point+" 点";
  const name=waypointName(point);
  if(name.startsWith("MANI_ACQUIRE_"))return "驶入外圈起点";
  const station=typeof point==="object" ? point : (Array.isArray(stations) && stations.find(s=>s?.name===name));
  if(station?.label)return station.label;
  const match=name?.match(/^MANI_PDF5_[0-9a-f]{12}_\d+_(HOME|BOTTOM_RIGHT|TOP_RIGHT|TOP_LEFT|BOTTOM_LEFT|BOTTOM|RIGHT|TOP|LEFT)(?:_(ENTRY|APEX|EXIT|MIDDLE|15DEG|30DEG|60DEG|75DEG))?$/i);
  const segment=station?.segment || match?.[1]?.toLowerCase();
  const role=station?.role || match?.[2]?.toLowerCase();
  const names={bottom:"下侧直道",right:"右侧直道",top:"上侧直道",left:"左侧直道",
    bottom_right:"右下弯",top_right:"右上弯",top_left:"左上弯",bottom_left:"左下弯",home:"返回起点"};
  const roles={entry:"入口",apex:"中点",exit:"出口",middle:"中点","15deg":" 15°","30deg":" 30°","60deg":" 60°","75deg":" 75°"};
  return names[segment] ? names[segment]+(roles[role] || "") : (name || "—");
}

function manualStatus(next) {
  const step=["checking","localizing","checked"].includes(next.phase) && preflightSteps[next.preflightStep];
  const phase=step || manualPhases[next.phase];
  if(phase){el("phase").textContent=phase[0];el("explanation").textContent=phase[1];}
  const acquiring=next.acquiring && next.motionProfile!=="registered_circuit";
  if(next.phase==="running" && acquiring){
    el("phase").textContent="正在驶入起点";
    el("explanation").textContent="小车正在对准外圈，到位后开始计圈。";
  }
  if(next.reason)el("explanation").textContent=manualReasons[next.reason] || failureExplanation(next) ||
    "车端反馈 "+next.reason+"。";
  const count=Number.isInteger(next.waypointCount) ? next.waypointCount :
              (Array.isArray(next.waypoints) ? next.waypoints.length : null);
  const arrived=Number.isInteger(next.reached) ? next.reached : null;
  el("waypoint").textContent=pointLabel(next.waypoint,next.waypoints);
  el("waypoint").title=waypointName(next.waypoint) || "";
  el("reached").textContent=arrived===null ? "—" : String(arrived)+(count===null ? "" : " / "+count);
  el("length").textContent=Number.isFinite(next.odometryM) ? next.odometryM.toFixed(2)+" 米" : "—";
  const target=Number.isInteger(next.targetLaps) ? next.targetLaps : 1;
  const completed=Number.isInteger(next.laps) ? next.laps : 0;
  if(next.mode==="patrol"){
    el("laps").textContent=completed+" 圈";
    if(circuitDriving(next)){
      el("phase").textContent="连续巡检第 "+(completed+1)+" 圈";
      el("explanation").textContent=next.trackStatus && !["clear","slowing_for_clearance"].includes(next.trackStatus) ?
        "车端正在核对路况。关闭连续巡检即可停车。" : "小车沿外圈行驶。关闭连续巡检即可停车。";
    }else if(next.phase==="running" && !acquiring){
      el("phase").textContent="正在启动巡检";
      el("explanation").textContent="正在核对行驶路线和底盘反馈。";
    }
    if(next.active && (next.phase==="stopping" || next.stopRequested || stopping?.request===next.runId)){
      el("phase").textContent=next.stopConfirmed ? "小车已停稳" : "正在停车";
      el("explanation").textContent=next.stopConfirmed ? "正在释放底盘控制。" : "正在确认车轮停稳。";
    }else if(next.phase==="stopped" && next.stopConfirmed && next.stopRequested && next.reason==="operator_link_lost"){
      el("phase").textContent="巡检已停止";
      el("explanation").textContent="车端已确认小车停稳。";
    }else if(!next.active && next.stopRequested && next.phase==="blocked" && next.reason==="operator_link_lost"){
      el("phase").textContent="启动已取消";
      el("explanation").textContent="小车尚未起步。";
    }
    return;
  }
  const finished=next.phase==="completed" && completed===target && next.stopConfirmed===true && count>0 && arrived===count;
  el("laps").textContent=next.phase==="idle" ? "—" : completed+" / "+target+" 圈";
  if(next.phase==="running" && target>1 && !acquiring){
    el("phase").textContent=(next.routeProfile==="surveyed-perimeter" ? "巡检第 " : "连续测试第 ")+Math.min(completed+1,target)+" 圈";
    el("explanation").textContent="小车沿外圈行驶，经过起点继续下一圈。";
  }
  if(finished && target>1)el("explanation").textContent=target+" 圈已完成，小车已沿外圈回到起点并停稳。";
  if(next.phase==="completed" && !finished){
    el("phase").textContent="等待完成确认";
    el("explanation").textContent="等待车端确认全部航点、返回起点和停车。";
  }
}

async function api(path, body, keepalive=false) {
  const init=body ? {method:"POST",headers:{"Content-Type":"application/json","X-ChemPatrol-Lap":"1"},
                     body:JSON.stringify(body),keepalive} : {cache:"no-store"};
  if (!keepalive) init.signal=AbortSignal.timeout(2400);
  const r=await fetch(service+path,init);
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}

function clearOwner() { owner=null; }
function failureExplanation(next) {
  if (next.reason==="operator_link_lost" && next.requiresOperatorLink===false) {
    return next.stopRequested ? "已发出停止请求，请查看实车停车反馈。" : "巡检服务与车端的通信中断，请核对实车停车反馈。";
  }
  return reasons[next.reason];
}
function paintStatus(next) {
  const badge=el("phase");
  const failed=["blocked","interrupted"].includes(next.phase) || next.stopConfirmed===false || next.reason==="robot_offline";
  const changing=next.active && (next.stopRequested || stopping?.request===next.runId ||
    ["connecting","connected","checking","checked","localizing","stopping"].includes(next.phase) ||
    (next.phase==="running" && (next.trackStatus==="waiting_for_clearance" || (next.mode==="patrol" && !circuitDriving(next)))));
  const settled=next.stopConfirmed===true || ["ready","running","surveying"].includes(next.phase);
  badge.classList.toggle("error",failed);
  badge.classList.toggle("pending",!failed && changing && !next.stopConfirmed);
  badge.classList.toggle("live",!failed && settled && (!changing || next.stopConfirmed===true));
}
function apply(next) {
  state=next;
  if (owner && (!next.active || next.runId!==owner.request)) clearOwner();
  if (owner && typeof next.requiresOperatorLink==="boolean") owner.requiresOperatorLink=next.requiresOperatorLink;
  if (stopping && !busy && (!next.active || next.runId!==stopping.request)) stopping=null;
  online=true;
  view.dataset.phase=next.phase;
  el("phase").textContent=statusNames[next.phase] || "任务状态待确认";
  el("explanation").textContent=explanations[next.phase] || failureExplanation(next) ||
    (next.reason ? "车端返回中止原因 "+next.reason+"。" : "本次任务已结束。");
  if(next.phase==="blocked" && next.plan?.issues?.some(i=>i.kind==="turn" && i.footprintOutside)){
    el("explanation").textContent="本次未起步。车身在虚线转角处会越出巡检车道，原地重测仍无法通过。";
  }
  if(next.reason==="curve_preflight"){
    const plan=next.plan,n=plan?.nominal;
    if(n){
      const detail=["小车已停稳。"];
      if(next.stopConfirmed!==true)detail[0]="本次没有起步。";
      if(n.unknownCells){
        const names={left:"左侧",right:"右侧",bottom:"下侧",top:"上侧"};
        const locations=Object.entries(plan.missingBySide || {}).filter(([,count])=>count>0).sort((a,b)=>b[1]-a[1]);
        detail.push("整车经过的区域还有 "+n.unknownCells+" 格待确认"+(locations.length?"（"+locations.map(([key,v])=>names[key]+" "+v+" 格").join("、")+"）":"")+"。");
        const depth=plan.depthReview;
        if(depth?.targetsOnCurrentUnknown)detail.push("按实测相机位姿，其中 "+depth.atScannerHeight+" 格在雷达高度得到深度回波确认，地面上方 2.5 厘米内有 "+depth.nearFloor+" 格得到五帧完整覆盖。");
      }
      if(n.occupiedCells)detail.push("规划车身与 "+n.occupiedCells+" 个占用格相交。");
      if(n.outsideCells)detail.push("车身会在 "+n.outsideCells+" 格内越过车道边界。");
      if(plan.clearance && Number.isFinite(plan.requiredClearanceM)){
        const c=plan.clearance,near=Math.min(c.occupiedM,c.registeredRoadM);
        if(near<plan.requiredClearanceM)detail.push("车身离"+(c.occupiedM<=c.registeredRoadM?"最近的障碍格":"最近的车道边界")+"约 "+(near*100).toFixed(1)+" 厘米，按当前定位和跟踪误差需留 "+(plan.requiredClearanceM*100).toFixed(1)+" 厘米。");
      }
      if(detail.length===1)detail.push("定位和跟踪误差尚待实车核验。");
      el("explanation").textContent=detail.join("");
    }else el("explanation").textContent="路线标定文件未通过校验，本次没有起步。";
  }
  if(next.reason==="robot_offline"){
    el("phase").textContent="未连上小车";
    el("explanation").textContent="请将小车连回本机所在的局域网。本次没有发出行驶指令。";
  }
  if(next.reason==="stale_hardware_twist"){
    el("phase").textContent="底盘速度反馈未归零";
    el("explanation").textContent="四轮和雷达显示车身静止，底盘仍回报运动速度。平台已拦下发车。";
    if(next.plan?.nominal?.unknownCells)el("explanation").textContent+=" 巡检车道另有 "+next.plan.nominal.unknownCells+" 格待补测。";
  }
  if(next.mode==="survey"){
    const detail={survey_sweep_blocked:"车辆前进所需的空间尚未测清。",survey_lidar_incomplete:"车载雷达未连续覆盖前方行驶范围。",survey_start_mismatch:"车身与已标定的补测起点不符。",survey_motion_deviation:"实测横向或转向偏差达到直行保护限值。",survey_distance_unconfirmed:"本次位移未获得完整确认。",survey_pose_unconfirmed:"雷达定位未通过复核。",motor_did_not_move:"未检测到符合指令的车轮和里程反馈。"};
    if(next.reason)el("explanation").textContent=detail[next.reason] || reasons[next.reason] || next.reason;
    if(next.reason==="survey_wall_clearance")el("explanation").textContent="雷达对侧边车道余量的测量触发停车。";
    if(next.reason==="survey_nearfield_unobserved")el("explanation").textContent="车头紧前方低于原车雷达的最小测距，当前观测无法确认起步空间。";
    if(next.phase==="stopped" && next.stopConfirmed && next.measuredM!=null)el("explanation").textContent+=" 已确认停稳，本段里程 "+(100*next.measuredM).toFixed(1)+" 厘米。";
    if(next.phase==="surveying" || next.phase==="surveyed")el("explanation").textContent="已直行 "+((next.measuredM||0)*100).toFixed(1)+" 厘米，计划 "+(next.plannedM*100).toFixed(0)+" 厘米。";
  }
  if(route?.navigation==="paint" && next.mode!=="survey"){
    const phases={idle:"将小车沿外圈虚线摆正，车头朝任一行驶方向。",
      connected:"已连到配对小车，正在准备循线。",checking:"正在读取相机、雷达和里程计。",
      localizing:"正在用车头相机寻找外圈虚线。",ready:"相机已认线。发车将从当前位置绕一圈并停车。",
      completed:"实车已绕过四边，回到本次出发位置并停稳。"};
    if(next.phase==="blocked")el("phase").textContent="起步检查未通过";
    if(next.phase==="ready")el("phase").textContent="已认出起点虚线";
    if(next.phase==="localizing")el("phase").textContent="正在识别外圈虚线";
    if(phases[next.phase])el("explanation").textContent=phases[next.phase];
    if(next.phase==="running" && Number.isFinite(next.measuredM) && Number.isFinite(next.lengthM)){
      el("phase").textContent="正在沿虚线巡检";
      el("explanation").textContent="已沿外圈行驶 "+next.measuredM.toFixed(2)+" 米，全长 "+next.lengthM.toFixed(2)+" 米。";
    }
    if(next.reason && reasons[next.reason])el("explanation").textContent=reasons[next.reason];
  }
  if(isManual(next)){
    manualStatus(next);
    if(next.routeProfile==="six-fixed-v1"){
      const count=next.stationPassages?.length||0;
      const total=next.stationTotal ?? 6;
      el("reached").textContent=count+" / "+total;
      el("waypoint").textContent=next.stationOrder?.[count]||(count===total?(next.finishMode==="last"?"末点":"返回出发位置"):"等待定位");
      if(total===1){
        const target=next.stationOrder[0];
        if(next.phase==="completed"&&count===1&&next.stopConfirmed){
          el("phase").textContent=(next.alreadyAtStation?"已在 ":"已到达 ")+target+"，已停稳";
          el("explanation").textContent="已核对目标点位置和停车反馈。";
        }else if(next.phase==="running"&&!next.stopRequested){
          el("phase").textContent=count===1?"正在核对 "+target+" 停车反馈":"正在前往 "+target;
          el("explanation").textContent=count===1?"等待确认车轮停稳。":"沿已登记车道前往指定点。";
        }else if(next.reason==="manual_home_unconfirmed"){
          el("explanation").textContent=target+" 的到点位置尚未确认。";
        }
      }else if(next.phase==="completed"&&count===6&&next.stopConfirmed){
        el("phase").textContent=next.finishMode==="last"?"六点完成，已停稳":"六点完成，已回到出发位置";
        el("explanation").textContent="已按序经过六个固定点，车轮已确认停稳。";
      }else if(next.phase==="running"&&next.stationOrder&&!next.stopRequested){
        el("phase").textContent=count===6?"六点已到达":"六点巡检中";
        el("explanation").textContent=count===6?(next.finishMode==="last"?"正在核对末点和停车反馈。":"正在返回本次实际出发位置。"):("下一站 "+next.stationOrder[count]+"，已到 "+count+" / 6。");
      }
    }
    if(next.active && next.phase==="running" && next.trackStatus==="waiting_for_clearance" &&
       !next.stopRequested && stopping?.request!==next.runId){
      el("phase").textContent="正在复扫通行空间";
      el("explanation").textContent="小车已暂停。连续确认车身可以通过后，将沿原路线自动续行。";
    }
  }else {
    if(next.phase==="running" && next.leg) el("phase").textContent="巡检第 "+next.leg+" 段 / "+(route?.plan.legs ?? "—");
    el("laps").textContent=(next.laps||0)+" / 1 圈";
  }
  if(next.phase==="prepared"){
    el("phase").textContent=next.awaitingDeparture?"预检通过，等待发车":"已确认发车，正在起步";
    el("explanation").textContent=next.awaitingDeparture?"底盘保持停稳。":"正在复核最新底盘和雷达反馈。";
  }
  if(next.routeProfile==="six-fixed-v1" && Number.isFinite(next.departureToMotionMs)){
    const label=next.firstGoalReady&&!next.fastMode?"距确认发车":"从发车到轮动";
    el("explanation").textContent+=" "+label+" "+(next.departureToMotionMs/1000).toFixed(2)+" 秒。";
  }
  if(next.stopConfirmed===false)el("explanation").textContent+=" 停车反馈未确认，请现场核对。";
  const live=next.liveAfter || next.live;
  el("feedback").textContent="";
  el("telemetry").textContent=live && Number.isFinite(live.rays) && Number.isFinite(live.velocityMps) ?
    (next.phase==="running" || next.phase==="completed" ? "检查反馈" : "本次检查反馈")+" · 有效雷达 "+live.rays+" 束，底盘线速度 "+live.velocityMps.toFixed(3)+" 米/秒。" : "";
  if(next.phase==="running" && isManual(next) && Number.isFinite(next.speedTest?.wheelMps) && Number.isFinite(next.speedTest?.targetMps)){
    el("telemetry").textContent="直道上限 "+Math.round(next.speedTest.targetMps*100)+" 厘米/秒，当前轮速 "+(next.speedTest.wheelMps*100).toFixed(1)+" 厘米/秒。";
  }
  if(next.reason==="login_required") el("login").open=true;
  if(next.phase==="idle" && !route && !loadingRoute)el("explanation").textContent="路线文件读取失败，请重新打开本机平台。";
  paintStatus(next); buttons(); updateTwin();
}
function conversationSnapshot() {
  const canPlan = isCurrentView() && document.hasFocus() && !el('run-six').disabled;
  const canStop = !el('stop').disabled;
  if (!online) {
    return {online,canPlan,canStop,status:'巡检服务暂时无法读取。请查看工作台的连接和停车状态。'};
  }
  const details = [el('phase').textContent.trim()].filter(Boolean);
  if (['departure_expired','departure_pose_changed','departure_goal_unconfirmed','fast_position_unconfirmed','manual_course_stalled'].includes(state?.reason)) details.push(el('explanation').textContent.trim());
  const progress = state?.routeProfile === 'six-fixed-v1' ? state.stationPassages : null;
  if (Array.isArray(progress) && (state.active || progress.length)) {
    const arrived = progress.map(visit => visit.id);
    const next = state.active && state.stationOrder?.find(id => !arrived.includes(id));
    details.push('已到 ' + arrived.length + '/' + (state.stationTotal ?? 6) + ' 点' + (arrived.length ? '（最近 ' + arrived.at(-1) + '）' : ''));
    if (next) details.push('下一站 ' + next);
  }
  if (Number.isFinite(state?.odometryM)) details.push('实测里程 ' + state.odometryM.toFixed(2) + ' 米');
  if (Number.isFinite(state?.departureToMotionMs)) details.push('确认后 ' + (state.departureToMotionMs/1000).toFixed(1) + ' 秒测得轮动');
  if (state?.stopConfirmed === true && !state.active && !details[0]?.includes('已停稳')) details.push('底盘已确认停稳');
  else if (state?.stopConfirmed === false) details.push('停车反馈未确认');
  if (state?.active && liveTracking) {
    if (liveTracking.servo === 'offline') details.push(liveTracking.servoDetail || '云台暂时离线');
    else if (liveTracking.state === 'tracking' && liveTracking.box) details.push('正在跟踪罐体' + (liveTracking.tankTarget != null ? ' #' + liveTracking.tankTarget : ''));
    else details.push(el('station-camera-state').textContent.trim());
  }
  return {
    online,canPlan,canStop,plan:stationUI.request(),
    runId:busy && !state?.active ? null : state?.runId,
    stopping:Boolean(stopping),active:Boolean(state?.active),busy,
    departureToMotionMs:state?.departureToMotionMs,
    status:details.filter(Boolean).join('。') + '。'
  };
}

function buttons() {
  const guard=el("clear-note");
  const guidance=state?.fixedRunsManagedByService
    ? "操作员下达发车指令即确认本次路线净空。定长巡检由平台后台执行，连续巡检请保持操作页前台。"
    : "操作员下达发车指令即确认本次路线净空。行驶中请保持操作页前台。";
  if(guard.textContent!==guidance)guard.textContent=guidance;
  el("run").disabled=!isCurrentView() || busy || !online || !route || Boolean(state?.active || stopping);
  stationUI.render(online?state:null,Boolean(busy||state?.active||stopping));
  consoleUI.sync(state,online,isCurrentView());
  syncPatrolCamera(state,online && isCurrentView());
  const occupied=Boolean(busy || state?.active || owner || stopping);
  if(occupied){
    replayLink.setAttribute("aria-disabled","true");
    replayLink.title="请在任务停车后查看实测回放";
  }else{
    replayLink.removeAttribute("aria-disabled");
    replayLink.removeAttribute("title");
  }
  const quick=el("run-six");
  quick.hidden=el("station-plan").hidden;
  quick.disabled=el("run").disabled||!stationUI.ready();
  const oneClick=el("run-two");
  oneClick.hidden=route?.navigation!=="manual_waypoints";
  oneClick.disabled=el("run").disabled;
  const patrol=el("patrol");
  const active=patrolActive();
  const parking=stopping?.mode==="patrol" || Boolean(state?.active && state.mode==="patrol" && (state.stopRequested || state.phase==="stopping"));
  patrol.hidden=route?.navigation!=="manual_waypoints";
  patrol.disabled=!isCurrentView() || parking || (!active && el("run").disabled);
  patrol.setAttribute("aria-checked",String(active && !parking));
  patrol.dataset.parking=String(parking);
  const driving=state?.active && state.mode==="patrol" && circuitDriving(state);
  el("patrol-state").textContent=parking ? (state?.stopConfirmed ? "已停稳" : "停车中") : active ? (driving ? "开启" : "启动中") : "关闭";
  el("run-ten").hidden=route?.navigation!=="manual_waypoints";
  el("run-ten").disabled=el("run").disabled;
  el("check").disabled=el("run").disabled;
  el("survey").disabled=el("run").disabled || route?.surveyEnabled===false;
  el("field").hidden=route?.surveyEnabled===false;
  const stopButton=el("stop");
  stopButton.hidden=false;
  view.dataset.driving=String(Boolean(!online || busy || state?.active || owner || stopping));
  stopButton.disabled=!isCurrentView() || !(state?.active || owner) || Boolean(stopping || state?.stopRequested);
  chat.sync(conversationSnapshot());
}
function lost() {
  el("telemetry").textContent="";
  online=false;
  if(state?.active && state.requiresOperatorLink===false){
    el("feedback").textContent="暂时读不到巡检进度，正在重新连接。";
    buttons(); updateTwin(); return;
  }
  if(!owner)el("phase").textContent="巡检服务未连接";
  else{el("feedback").textContent="巡检状态读取超时，正在重试。";buttons();updateTwin();return;}
  view.dataset.phase="offline";
  paintStatus({phase:"interrupted"});
  el("explanation").textContent="请从“启动平台”打开本机软件。任务进行中失联时，请核对现场停车状态。";
  el("feedback").textContent="";
  if(isManual(state)){el("length").textContent=el("waypoint").textContent=el("reached").textContent="—";}
  buttons(); updateTwin();
}
async function poll() {
  if(!isCurrentView() || polling || busy) return;
  polling=true;
  const at=revision;
  try {const next=await api("/state"); if(at===revision) apply(next);}
  catch {if(at===revision) lost();}
  finally {polling=false;}
}
async function start(mode,laps=1,routeProfile,stationPlan) {
  if(!isCurrentView() || busy || stopping || !online || state?.active || !route) return;
  const request=crypto.randomUUID(), key=crypto.randomUUID(), ticket=state.ticket;
  const mine={request,owner:key,mode,
    requiresOperatorLink:!(mode==="run" && state.fixedRunsManagedByService===true && route.navigation==="manual_waypoints")};
  owner=mine;
  busy=true; revision++; buttons();
  const password=el("pw").value;
  el("pw").value="";
  try {
    const {taskId,equipmentId,alarmId}=inspectionContext();
    const body={ticket,request,owner:key,mode,password,remember:el("remember").checked,...(taskId?{taskId,equipmentId,alarmId}:{})};
    if(mode==="run" && laps>1)body.laps=laps;
    if(routeProfile==="six-fixed-v1")Object.assign(body,stationPlan ?? stationUI.request());
    if(routeProfile)body.routeProfile=routeProfile;
    else if(route.navigation==="manual_waypoints" && ["check","run","patrol"].includes(mode))body.routeProfile="surveyed-perimeter";
    if(mode==="patrol" || ((route.navigation==="manual_waypoints" || route.navigation==="paint") && mode==="run"))body.fieldClear=true;
    const next=await api("/start",body);
    if(owner===mine){
      if(isCurrentView()) apply(next);
      else abandon();
    }
    return next;
  } catch {
    if(owner===mine){
      if(mine.requiresOperatorLink)abandon();
      else clearOwner();
      el("feedback").textContent="尚未收到发车确认，正在查询当前任务。";
    }
  }
  finally {busy=false; revision++; buttons(); poll();}
}
async function beat() {
  if(!owner?.requiresOperatorLink) return;
  if(!isCurrentView()||!document.hasFocus()) {abandon();return;}
  if(beating || busy) return;
  const mine=owner;
  beating=true;
  try {await api("/beat",{request:mine.request,owner:mine.owner});}
  catch {if(owner===mine) {abandon(); el("feedback").textContent="操作页失联，已停止续发指令。";}}
  finally {beating=false;}
}
function abandon() {
  if(owner?.requiresOperatorLink) stop(true);
}
async function stop(keepalive=false) {
  const task=owner || (state?.active ? {request:state.runId,mode:state.mode} : null);
  if(!task?.request || stopping?.request===task.request) return;
  stopping=task;
  clearOwner(); revision++; buttons(); updateTwin();
  if(!keepalive)el("feedback").textContent="已请求停止，正在等待实车回执。";
  try {
    const command={request:task.request};
    if(task.owner)command.owner=task.owner;
    const next=await api("/stop",command,keepalive);
    if(stopping===task && isCurrentView())apply(next);
  }catch {
    if(!keepalive && stopping===task)el("feedback").textContent="停止请求未获确认，请核对现场停车状态。";
  }finally {poll();}
}
function syncView() {
  const visible=isCurrentView();
  if(visible===selected)return;
  selected=visible;
  revision++;
  if(!visible){
    online=false;
    abandon();
  }
  buttons();
  updateTwin();
  if(visible){
    if(!route && !loadingRoute)readRoute();
    poll();
  }
}
async function readRoute() {
  loadingRoute=true;
  try {
    const r=await fetch("./lap-course.json",{cache:"no-store"});
    if(!r.ok)throw new Error();
    route=await r.json();
    const manual=route.navigation==="manual_waypoints";
    el("clear-note").hidden=!(manual || route.navigation==="paint");
    if(manual){
      el("manual-navigation").hidden=false;
      try{
        stationSpec=await api("/stations");
        stationUI.load(stationSpec);
        view.querySelector('[data-console="map-wait"]').hidden=true;
        api("/history").then(h=>stationUI.restore(h.runs.find(r=>r.routeProfile==="six-fixed-v1"&&r.stationPassages?.length))).catch(()=>{});
      }catch{view.querySelector('[data-console="map-wait"]').textContent="六点地图未连接。请确认巡检服务后刷新。";}
      el("run").textContent="原外圈路线（一圈）";
      el("check").textContent="仅检查定位";
    }else{
      el("length-label").textContent="规划全长";
      el("length").textContent=route.plan.lengthM.toFixed(2)+" 米";
    }
  }catch{
    route=null;
  }finally{
    loadingRoute=false;
  }
  if(state && online && isCurrentView())apply(state);
  else{buttons();updateTwin();}
}
function mapMode(threeD){
  el("map-fallback").hidden=true;
  el("map-plan").setAttribute("aria-pressed",String(!threeD));
  el("map-twin").setAttribute("aria-pressed",String(threeD));
  el("station-map").hidden=threeD;
  el("map-key").hidden=threeD;
  el("station-twin").hidden=!threeD;
  el("station-twin").open=threeD;
}
el("map-plan").onclick=()=>mapMode(false);
el("map-twin").onclick=()=>mapMode(true);
const chat=bindPatrolConversation(el("chat"),{
  snapshot:conversationSnapshot,
  start:plan=>start("run",1,"six-fixed-v1",plan),
  stop
});
el("station-twin").addEventListener("toggle",updateTwin);
el("reset-camera").addEventListener("click",()=>selectCamera("lines"));
el("show-vehicle").addEventListener("click",()=>selectCamera("vehicle"));
el("show-campus").addEventListener("click",()=>selectCamera("overview"));
el("patrol").addEventListener("click",()=>patrolActive() ? stop() : start("patrol"));
el("run-six").addEventListener("click",()=>start("run",1,"six-fixed-v1"));
el("run").addEventListener("click",()=>start("run"));
el("run-two").addEventListener("click",()=>start("run",2,"surveyed-perimeter"));
el("run-ten").addEventListener("click",()=>start("run",10));
el("check").addEventListener("click",()=>start("check",1,stationUI.ready()?"six-fixed-v1":(route?.navigation==="manual_waypoints"?"surveyed-perimeter":undefined)));
el("survey").addEventListener("click",()=>start("survey"));
el("stop").addEventListener("click",()=>stop());
document.addEventListener("visibilitychange",syncView);
window.addEventListener("platform-workspace-visibility",syncView);
window.addEventListener("hashchange",syncView);
window.addEventListener("blur",()=>queueMicrotask(()=>{if(!document.hasFocus())abandon()}));
window.addEventListener("pagehide",abandon);
window.addEventListener("pageshow",syncView);
if(panel)new MutationObserver(syncView).observe(panel,{attributes:true,attributeFilter:["hidden"]});
syncView();setInterval(poll,650);setInterval(beat,260);
