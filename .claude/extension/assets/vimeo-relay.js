// A bounded adapter for Vimeo's immediate-parent API through TinyJS's local relay.
export async function connectVimeo(frame,localURL,onEvent){
  const origin=new URL(localURL).origin;let active=null,poisoned=false,queue=Promise.resolve();
  function receive(event){
    const packet=event.data;
    if(event.source!==frame.contentWindow||event.origin!==origin||!packet||packet.tinyjsEmbed!=='v1'||packet.type!=='event'||packet.origin!=='https://player.vimeo.com')return;
    let data=packet.message;try{if(typeof data==='string')data=JSON.parse(data);}catch{return;}
    if(!data||typeof data!=='object')return;
    onEvent(data);
    if(data.event==='error'&&active&&data.data?.method===active.method){const item=active;active=null;clearTimeout(item.timer);item.reject(Error(data.data.name+': '+data.data.message));}
    else if(active&&(data.method===active.method||(active.method==='ping'&&data.event==='ready'))){const item=active;active=null;clearTimeout(item.timer);item.resolve(data.value);}
  }
  addEventListener('message',receive);
  function call(method,value){
    if(value===undefined&&(method==='play'||method==='pause'))value={};
    const task=queue.then(()=>new Promise((resolve,reject)=>{
      if(poisoned){reject(Error('Player connection needs reload'));return;}
      const timer=setTimeout(()=>{poisoned=true;active=null;reject(Error('No Vimeo reply: '+method));},8000);
      active={method,resolve,reject,timer};
      frame.contentWindow.postMessage({tinyjsEmbed:'v1',type:'command',message:{method,...(value===undefined?{}:{value})}},origin);
    }));queue=task.catch(()=>{});return task;
  }
  async function status(){return {time:await call('getCurrentTime'),paused:await call('getPaused'),muted:await call('getMuted'),volume:await call('getVolume'),duration:await call('getDuration')};}
  const player={call,status,dispose(){poisoned=true;removeEventListener('message',receive);if(active){clearTimeout(active.timer);active.reject(Error('Player disposed'));active=null;}}};
  try{
    await call('ping');
    for(const name of ['play','pause','timeupdate','seeked','volumechange','error','ended'])await call('addEventListener',name);
    return player;
  }catch(error){player.dispose();throw error;}
}
