// Installed only in the main document. Raw file URLs and OAuth headers never enter the page.
export const relativeScript = String.raw`
(function(){
 if(window.AgentHubFiles)return;
 const pending=new Map(), original=window.fetch.bind(window);
 let seq=0;
 function rpc(data,progress){
  return new Promise((resolve,reject)=>{
   const id=++seq;
   pending.set(id,{resolve,reject,progress});
   window.ReactNativeWebView.postMessage(JSON.stringify({...data,id,channel:'relative-v1'}));
  });
 }
 window.__driveReply=(id,value)=>{
  const task=pending.get(id);if(!task)return;
  if(value.transferred!=null){if(task.progress)task.progress(value.transferred,value.size);return}
  pending.delete(id);
  if(value.error)task.reject(new Error(value.error));else task.resolve(value);
 };
 async function open(path,progress){
  const f=await rpc({op:'open',path},progress);
  return {size:f.size,type:f.type,slice(a,b){
   return {async arrayBuffer(){
    const bytes=new Uint8Array(b-a);
    for(let i=a;i<b;){
     const r=await rpc({op:'read',handle:f.handle,offset:i,count:Math.min(b-i,524288)});
     const s=atob(r.base64);
     if(!s.length||s.length>b-i)throw Error('読み込みに失敗しました。');
     for(let j=0;j<s.length;j++)bytes[i-a+j]=s.charCodeAt(j);
     i+=s.length;
    }
    return bytes.buffer;
   }};
  }};
 }
 window.AgentHubFiles={open};
 window.fetch=async function(resource,init){
  if(typeof resource!=='string'||/^(?:[a-z][a-z\d+.-]*:|\/|#|\?)/i.test(resource))return original(resource,init);
  const method=(init?.method||'GET').toUpperCase();
  if(method!=='GET'&&method!=='HEAD')throw TypeError('Only relative GET/HEAD supported');
  const f=await open(resource.split(/[?#]/)[0]);
  const range=new Headers(init?.headers).get('Range');
  let start=0,end=f.size;
  if(range){
   const m=/^bytes=(\d+)-(\d*)$/.exec(range);
   if(!m)return new Response(null,{status:416});
   start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2])+1);
   if(start>=end)return new Response(null,{status:416});
  }
  const headers={'Content-Length':String(end-start),'Content-Type':f.type};
  if(range)headers['Content-Range']='bytes '+start+'-'+(end-1)+'/'+f.size;
  return new Response(method==='HEAD'?null:await f.slice(start,end).arrayBuffer(),{headers,status:range?206:200});
 };
})();true;
`;
