export async function connectRobot({request,body,onProgress,onAttempt,current,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const job=await request('/connection/start',body);
 if(!current()){await request('/connection/cancel',{attemptId:job.attemptId}).catch(()=>{});throw new Error('连接已取消');}
 onAttempt(job.attemptId);
 for(let i=0;i<480;i++){
  if(!current())throw new Error('连接已取消');
  const status=await request('/connection/status?attemptId='+encodeURIComponent(job.attemptId));
  if(!current())throw new Error('连接已取消');
  if(status.state==='ready')return status.session;
  if(status.state==='error'||status.state==='cancelled'){const error=new Error(status.error||'连接已取消');error.code=status.errorCode||'connection_failed';throw error;}
  onProgress(status.message||'正在连接小车…');await sleep(250);
 }
 throw new Error('连接超时，请检查小车网络后重试。');
}

export async function reconnectRobot({request,sessionId,body,current,...options}){
 const info=await request('/connection/info');
 if(!current())throw new Error('连接已取消');
 if(!info.loginAvailable&&!info.credentialAvailable){const error=new Error('连接已断开，请在连接设置中重新输入密码。');error.code='credentials_required';throw error;}
 if(sessionId)await request('/stop',{sessionId});
 if(!current())throw new Error('连接已取消');
 return connectRobot({request,body:{...body,password:'',remember:false,reconnect:info.credentialAvailable===true},current,...options});
}
