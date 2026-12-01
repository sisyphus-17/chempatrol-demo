export function newState(){return {generation:0,session:'',phase:'stopped',research:false,fast:false,onboard:false,onboardFeed:false,automaticRecovery:false,lastSequence:0,displayed:null,renderTimes:[],renderCount:0,lastDisplayedSequence:0};}
export function resetState(state){const generation=state.generation+1;Object.assign(state,newState(),{generation});}
export function resetFrameRate(state){state.renderTimes=[];state.renderCount=0;state.lastDisplayedSequence=0;}
export function noteDisplayed(state,sequence,now){if(sequence<=state.lastDisplayedSequence||!Number.isFinite(now))return;state.lastDisplayedSequence=sequence;state.renderCount++;state.renderTimes.push(now);state.renderTimes=state.renderTimes.filter(t=>t>=now-5000).slice(-128);}
export function displayRate(state,now){const times=state.renderTimes.filter(t=>t>=now-5000);return times.length>1&&now>times[0]?(times.length-1)*1000/(now-times[0]):0;}
export function matchingAnalysis(f){const a=f?.analysis;return Boolean(a&&a.status==='completed'&&a.researchOnly===true&&a.cameraEligible===false&&a.sourceSessionId===f.sourceSessionId&&a.sequence===f.sequence&&Number.isFinite(a.latencyMs)&&a.latencyMs>=0&&a.latencyMs<(f.kind==='mani-six-class-photo'?6501:4000)&&Array.isArray(a.detections)&&a.detections.length<=100&&a.detections.every(d=>['BULGE','CRACK','FROST','INDICATOR','CORROSION','LIQUID_LEAK'].includes(d.class)&&Number.isFinite(d.confidence)&&d.confidence>=.35&&d.confidence<=1&&Array.isArray(d.box)&&d.box.length===4&&d.box.every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&d.box[2]>0&&d.box[3]>0&&d.box[0]+d.box[2]<=1.000001&&d.box[1]+d.box[3]<=1.000001));}
export function displayable(state,session,generation,frame){return state.session===session&&state.generation===generation&&state.phase==='live'&&frame.sequence===state.lastSequence&&freshFrame(frame)&&(!state.research||matchingAnalysis(frame));}
export function freshFrame(frame,now=Date.now()){
 const time=Date.parse(frame?.capturedAt);
 return frame?.sourceType==='MANI_RGB'&&Number.isSafeInteger(frame.sequence)&&frame.sequence>0&&Number.isFinite(time)&&time<=now+1000&&now-time<4000;
}
export function acceptFrame(state,session,frame,now=Date.now()){
 if(!session||state.session!==session||state.phase!=='live'||!freshFrame(frame,now)||(state.research&&!matchingAnalysis(frame))||frame.sequence<=state.lastSequence)return false;
 state.lastSequence=frame.sequence;return true;
}
export function canSave(state,now=Date.now()){return Boolean(state.session&&state.phase==='live'&&freshFrame(state.displayed,now));}
