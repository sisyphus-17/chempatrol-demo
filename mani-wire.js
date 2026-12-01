export class PacketDecoder{
 constructor(maxJpeg=1024*1024){this.buffer=new Uint8Array(0);this.maxJpeg=maxJpeg;this.maxPacket=12+32768+maxJpeg;}
 push(chunk){
  if(!(chunk instanceof Uint8Array)||this.buffer.length+chunk.length>this.maxPacket*2)throw new Error('视频数据超出缓冲上限');
  const combined=new Uint8Array(this.buffer.length+chunk.length);combined.set(this.buffer);combined.set(chunk,this.buffer.length);this.buffer=combined;const frames=[];
  while(this.buffer.length>=12){
   const view=new DataView(this.buffer.buffer,this.buffer.byteOffset,12),n=view.getUint32(4),m=view.getUint32(8);
   if(view.getUint32(0)!==0x4d4e4631||n<1||n>32768||m<4||m>this.maxJpeg)throw new Error('视频帧格式无效');
   const end=12+n+m;if(this.buffer.length<end)break;
   const meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(this.buffer.subarray(12,12+n)));
   if(!meta||Array.isArray(meta)||typeof meta!=='object')throw new Error('视频元数据无效');
   frames.push({meta,jpeg:this.buffer.slice(12+n,end)});this.buffer=this.buffer.slice(end);
  }
  return frames;
 }
 end(){if(this.buffer.length)throw new Error('视频帧传输未完成');}
}
