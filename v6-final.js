(function(){
  if (window.__V6_FINAL__) return;
  window.__V6_FINAL__ = true;

  function q(e){return document.createElement(e)}

  let dir=null;
  let rec=null;
  let chunks=[];
  let running=false;
  let start=0;
  let roomName="unknown_room";
  let timeTimer=null;
  let timeLabel=null;
  let btn=null;

  function log(msg){
    console.log("[V6-FINAL]", new Date().toISOString(), msg);
  }

  async function ensureDir(){
    if(dir) return;
    dir = await window.showDirectoryPicker();   // 不跨域，最稳定
    let p = await dir.queryPermission({mode:"readwrite"});
    if(p!=="granted") p = await dir.requestPermission({mode:"readwrite"});
    if(p!=="granted") throw new Error("no permission");
    log("Directory selected: " + dir.name);
  }

  function detectRoomName(){
    let el=document.querySelector("h1, .model__name, .room__title");
    if(el){
      let t=el.textContent.trim().replace(/[^a-zA-Z0-9_-]/g,"_");
      if(t.length>0) roomName=t;
    }
  }

  function findVideo(){
    let v=document.querySelector("video");
    if(v) return v;
    let fs=document.querySelectorAll("iframe");
    for(let i=0;i<fs.length;i++){
      try{
        let v2=fs[i].contentDocument && fs[i].contentDocument.querySelector("video");
        if(v2) return v2;
      }catch(e){}
    }
    return null;
  }

  async function saveFull(){
    if(!chunks.length){
      log("no chunks to save");
      return;
    }
    let blob=new Blob(chunks,{type:"video/webm"});
    chunks=[];

    let ts=new Date().toISOString().replace(/[:.]/g,"-");
    let fn=`${roomName}_${ts}.webm`;

    let sub=await dir.getDirectoryHandle(roomName,{create:true});
    let fh=await sub.getFileHandle(fn,{create:true});
    let w=await fh.createWritable();
    await w.write(blob);
    await w.close();
    log("saved "+fn);
  }

  async function startRec(){
    if(running) return;

    await ensureDir();
    detectRoomName();

    let v=findVideo();
    if(!v){
      log("no video element");
      return;
    }

    let s=null;
    try{
      if(v.captureStream) s=v.captureStream();
    }catch(e){}
    if(!s) s=v.srcObject;
    if(!s){
      log("no stream");
      return;
    }

    rec=new MediaRecorder(s,{mimeType:"video/webm;codecs=vp9"});
    rec.ondataavailable=e=>{
      if(e.data && e.data.size>0){
        chunks.push(e.data);
      }
    };

    rec.start();   // 单文件录制
    running=true;
    start=Date.now();

    timeTimer=setInterval(updateTime,500);
    updateTime();

    btn.textContent="Recording";
    btn.style.borderColor="rgba(0,255,0,0.8)";

    log("recording started");
  }

  async function stopRec(){
    if(!running) return;
    running=false;

    clearInterval(timeTimer);

    if(rec && rec.state==="recording"){
      const done = new Promise(resolve=>{
        rec.onstop = resolve;
      });
      rec.stop();
      await done;
    }

    await saveFull();

    btn.textContent="Record V6";
    btn.style.borderColor="rgba(255,255,255,0.6)";
    updateTime();

    log("recording stopped");
  }

  function updateTime(){
    if(!timeLabel) return;
    if(!running){
      timeLabel.textContent="00:00";
      return;
    }
    let ms=Date.now()-start;
    let s=Math.floor(ms/1000);
    let m=Math.floor(s/60);
    s=s%60;
    function pad(x){return x<10?"0"+x:x}
    timeLabel.textContent=`${pad(m)}:${pad(s)}`;
  }

  // 自动检测被踢 / 私聊 / 断流 → 自动停止录制（不刷新）
  const observer = new MutationObserver(()=>{
    if(!running) return;
    const txt = document.body.innerText || "";
    if(
      txt.includes("私聊") ||
      txt.includes("专属") ||
      txt.includes("已退出") ||
      txt.toLowerCase().includes("disconnected")
    ){
      stopRec();
    }
  });
  observer.observe(document.body,{childList:true,subtree:true});

  function buildUI(){
    if(document.getElementById("v6_btn")) return;

    btn=q("button");
    btn.id="v6_btn";
    btn.textContent="Record V6";
    Object.assign(btn.style,{
      position:"fixed",
      left:"20px",
      bottom:"20px",
      zIndex:999999,
      padding:"6px 10px",
      fontSize:"13px",
      background:"transparent",
      color:"rgba(255,255,255,0.9)",
      border:"1px solid rgba(255,255,255,0.6)",
      borderRadius:"4px",
      cursor:"pointer",
      backdropFilter:"blur(2px)",
      WebkitBackdropFilter:"blur(2px)"
    });

    timeLabel=q("span");
    timeLabel.id="v6_time";
    timeLabel.textContent="00:00";
    Object.assign(timeLabel.style,{
      position:"fixed",
      left:"120px",
      bottom:"24px",
      zIndex:999999,
      fontSize:"13px",
      color:"rgba(255,255,255,0.9)",
      background:"transparent",
      pointerEvents:"none"
    });

    document.body.appendChild(btn);
    document.body.appendChild(timeLabel);

    btn.onclick=async ()=>{
      if(!running){
        await startRec();
      }else{
        await stopRec();
      }
    };
  }

  buildUI();
})();
