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

  // 无数据监控
  let lastDataTime=0;
  let noDataTimer=null;

  // 强制切片（防止长时崩溃）
  const MAX_SEGMENT_MS = 20*60*1000; // ★ 20 分钟硬切片
  let segmentStart=0;
  let segmentTimer=null;

  function log(msg){
    console.log("[V6-FINAL]", new Date().toISOString(), msg);
  }

  async function ensureDir(){
    if(dir) return;
    dir = await window.showDirectoryPicker();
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

  function startNoDataWatch(){
    lastDataTime = Date.now();
    if(noDataTimer) clearInterval(noDataTimer);
    noDataTimer = setInterval(async ()=>{
      if(!running) return;
      const now = Date.now();
      // 10 秒无数据 → 判定假录制
      if(now - lastDataTime > 10000){
        log("no data for 10s, stopping to avoid fake recording");
        await stopRec(true); // 监控触发
      }
    }, 2000);
  }

  function stopNoDataWatch(){
    if(noDataTimer){
      clearInterval(noDataTimer);
      noDataTimer=null;
    }
  }

  function startSegmentWatch(){
    segmentStart = Date.now();
    if(segmentTimer) clearInterval(segmentTimer);
    segmentTimer = setInterval(async ()=>{
      if(!running) return;
      const now = Date.now();
      if(now - segmentStart > MAX_SEGMENT_MS){
        log("segment reached 20min, rotating file");
        await rotateSegment();
      }
    }, 5000);
  }

  function stopSegmentWatch(){
    if(segmentTimer){
      clearInterval(segmentTimer);
      segmentTimer=null;
    }
  }

  async function rotateSegment(){
    const wasRunning = running;
    await stopRec(false, true); // 切片停止
    if(wasRunning){
      await startRec(); // 立即重启录制
    }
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

    // 避免一开始就假录
    if(
      v.readyState === 0 ||
      v.videoWidth === 0 ||
      v.srcObject == null
    ){
      log("video not ready or no stream, abort start");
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

    chunks = []; // ★ 每次开始录制前清空分片，防止残留
    rec=new MediaRecorder(s,{mimeType:"video/webm;codecs=vp9"});

    rec.ondataavailable=e=>{
      if(e.data && e.data.size>0){
        chunks.push(e.data);
        lastDataTime = Date.now();
      }
    };

    rec.onstop = ()=>{
      log("MediaRecorder onstop");
    };

    rec.start();
    running=true;
    start=Date.now();
    segmentStart = Date.now();

    timeTimer=setInterval(updateTime,500);
    updateTime();

    startNoDataWatch();
    startSegmentWatch();

    btn.textContent="Recording";
    btn.style.borderColor="rgba(0,255,0,0.8)";

    log("recording started");
  }

  async function stopRec(fromMonitor=false, isSegmentRotate=false){
    if(!running) return;
    running=false;

    clearInterval(timeTimer);
    stopNoDataWatch();
    stopSegmentWatch();

    if(rec && rec.state==="recording"){
      const done = new Promise(resolve=>{
        rec.onstop = resolve;
      });
      try{
        rec.stop();
      }catch(e){
        log("rec.stop error: "+e);
        resolve();
      }
      await done;
    }

    await saveFull();

    btn.textContent="Record V6";
    btn.style.borderColor="rgba(255,255,255,0.6)";
    updateTime();

    if(isSegmentRotate){
      log("recording stopped for segment rotation");
    }else if(fromMonitor){
      log("recording stopped by no-data monitor");
    }else{
      log("recording stopped manually");
    }

    rec = null; // ★ 确保下次重新创建干净实例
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

  // 自动检测被踢 / 私聊 / 断流 → 自动停止录制
  const observer = new MutationObserver(async ()=>{
    if(!running) return;

    const txt = (document.body.innerText || "").toLowerCase();
    const hitText =
      txt.includes("私聊") ||
      txt.includes("专属") ||
      txt.includes("已退出") ||
      txt.includes("disconnected");

    let v = findVideo();
    let videoBroken = false;
    if(v){
      if(
        v.readyState === 0 ||
        v.videoWidth === 0 ||
        v.srcObject == null
      ){
        videoBroken = true;
      }
    }else{
      videoBroken = true;
    }

    if(hitText || videoBroken){
      log("detected private/exit/disconnect or broken video, stopping");
      await stopRec(true);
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
