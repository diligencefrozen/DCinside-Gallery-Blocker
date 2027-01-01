// The full-window greeting is independent of the countdown and its effect replay.
(() => {
  "use strict";
  const themes = {
    새해: ["올해는 어떤 단어를 걸러볼까요?", "차단 키워드 정리하기", "optionKeywordInput", "#334e99"],
    설날: ["자주 쓰는 명절 인사를 담아두세요.", "인사말 양식 설정하기", "writeTemplate", "#854664"],
    삼일절: ["그날의 목소리를 기억합니다.", "읽기 설정 보기", "screenFocus", "#374f79"],
    어린이날: ["보고 싶은 글을 한눈에 펼쳐 보세요.", "분할 미리보기 설정하기", "previewSplit", "#2d71ac"],
    광복절: ["오늘은 글에 집중해 보세요.", "텍스트 전용 모드 보기", "screenText", "#766281"],
    추석: ["긴 연휴, 글을 이어서 읽어보세요.", "연속 읽기 설정하기", "previewContinuous", "#554e8b"],
    한글날: ["글을 쓰면서 글자 수를 확인해 보세요.", "글자 수 표시 설정하기", "writeCount", "#266579"],
    할로윈: ["갑자기 튀어나오는 사진이 걱정되나요?", "이미지 숨기기 설정하기", "screenImages", "#632e81"],
    크리스마스: ["관심 있는 단어가 들어간 새 글을 찾아보세요.", "관심 키워드 설정하기", "refreshKeywords", "#215976"]
  };
  const motion = DCBHolidayMotion;
  let dialog;

  function paintCrowd(ctx, w, h) {
    const shield = new Path2D("M-20 -11 L0 -19 20 -11 Q20 12 0 22 Q-20 12 -20 -11");
    const hat = new Path2D("M-10 -14 L-4 -34 7 -14Z");
    const size = Math.min(1.65,h/560);
    for (let row=0; row<3; row++) {
      const step = (26+row*12)*size;
      for (let x=0,i=0; x<w+step; x+=step,i++) {
        const color = ["#ffd672","#85f5e5","#b299ff","#ffb6d0"][(i+row)%4];
        ctx.save();
        ctx.translate(x,h*(.87+row*.062)+size*(Math.random()*17-24*(2*x/w-1)**2));
        ctx.scale(step/39,step/39);
        ctx.rotate(.14*Math.sin(i));
        const gradient = ctx.createLinearGradient(0,-22,0,20);
        gradient.addColorStop(0,"#a4d9ff");
        gradient.addColorStop(.48,"#386ac4");
        gradient.addColorStop(1,"#162f64");
        ctx.fillStyle=gradient;
        ctx.fill(shield);
        ctx.fillStyle=color;
        ctx.fill(hat);
        ctx.fillRect(-5,-36,4,4);
        ctx.fillStyle="#fff5dd";
        ctx.fillRect(-7,-21,10,2);
        if (i%2===0) {
          ctx.rotate(.5*Math.cos(i));
          ctx.shadowColor=ctx.fillStyle=color;
          ctx.shadowBlur=7;
          ctx.fillRect(16,-30,5,28);
          ctx.fillStyle="#fffada";
          ctx.fillRect(17,-30,2,28);
        }
        ctx.restore();
      }
    }
  }

  // Paint the scenery only on open or resize. The existing motion layer handles particles.
  function landscape(canvas, effect) {
    const w=canvas.clientWidth, h=canvas.clientHeight;
    if (!w || !h) return;
    const scale=Math.min(devicePixelRatio,2,2400/Math.max(w,h));
    canvas.width=Math.round(w*scale);
    canvas.height=Math.round(h*scale);
    const ctx=canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(scale,scale);
    for (let i=0; i<w*h/1200; i++) {
      ctx.fillStyle="rgba(233,245,255,"+(.2+Math.random()*.55)+")";
      const size=.6+Math.random()*1.4;
      ctx.fillRect(Math.random()*w,Math.random()*h,size,size);
    }
    for (let row=0;row<2;row++) {
      ctx.fillStyle=row ? "#0c1c3cdc" : "#192a50ad";
      ctx.beginPath();
      ctx.moveTo(0,h);
      for (let x=0;x<w+3;x+=3) {
        ctx.lineTo(x,h*(.83+row*.08+.048*Math.sin(x/58+row*2)+.024*Math.cos(x/22)));
      }
      ctx.lineTo(w,h);
      ctx.fill();
    }
    if (!["fireworks","snow"].includes(effect)) return;
    const tower=w*.14;
    ctx.fillStyle="#101b37";
    ctx.fillRect(tower-1,h*.47,2,h*.44);
    ctx.fillRect(tower-5,h*.56,10,9);
    ctx.fillStyle="#ffb281";
    ctx.fillRect(tower-5,h*.56,10,1);
    ctx.fillRect(tower-1,h*.47,2,2);
    for (let x=0;x<w;) {
      const width=6+Math.random()*15, y=h*(.84+.13*Math.random());
      ctx.fillStyle="#0b1935";
      ctx.fillRect(x,y,width,h-y);
      for (let a=x+2;a<x+width-1;a+=4) {
        for (let b=y+3;b<h;b+=5) {
          if (Math.random()<.65) continue;
          ctx.fillStyle=Math.random()>.5 ? "#ffe39299" : "#88d8ffa6";
          ctx.fillRect(a,b,1.6,2);
        }
      }
      x+=width+1;
    }
    if (effect==="fireworks") paintCrowd(ctx,w,h);
  }

  function show(name, year, settings, onClose) {
    if (dialog || !motion.allowed(settings) || document.hidden) return;
    const [lead, action, target, sky]=themes[name];
    const [greeting,effect]=DCBHolidays.specials[name];
    const quiet=effect==="taegeuk";
    const scene=document.createElement("dialog");
    scene.id="holidayScene";
    scene.setAttribute("aria-labelledby","holidayGreeting");
    scene.dataset.effect=effect;
    scene.style.setProperty("--sky",sky);
    function add(tag, cls, text) {
      const node=document.createElement(tag);
      node.className=cls;
      if (text) node.textContent=text;
      if (tag==="button") node.type="button";
      scene.append(node);
      return node;
    }
    const dawn=name==="광복절" ? add("div","sunrise") : null;
    if (effect==="bats") add("div","crescent");
    const light=add("div","aurora");
    const ground=add("canvas","landscape");
    ground.setAttribute("aria-hidden","true");
    const title=add("div","occasion");
    const text=name==="새해" ? String(year) : name==="삼일절" ? "3·1절" : name;
    title.setAttribute("aria-hidden","true");
    for (const letter of text) {
      const span=document.createElement("span");
      span.textContent=letter;
      title.append(span);
    }
    const heading=add("h2","greeting",name==="광복절" ? "광복의 기쁨을 기억합니다." : greeting);
    heading.id="holidayGreeting";
    heading.tabIndex=-1;
    heading.autofocus=true;
    const mascot=add("img","mascot");
    const costume=["balloons","fireworks"].includes(effect) ? "party" : effect;
    mascot.src="../shared/holiday-shield.svg#"+costume;
    mascot.alt="";
    add("div","invitation",lead);
    const close=add("button","dismiss","닫기 ×");
    const replay=add("button","restart","↻");
    replay.setAttribute("aria-label","전체 화면 다시 보기");
    const go=add("button","destination",action);
    function play() {
      for (const animation of scene.getAnimations({subtree:true})) {
        if (animation instanceof CSSAnimation) animation.currentTime=0;
        else if (!(animation instanceof CSSTransition)) animation.cancel();
      }
      Array.from(title.children).forEach((letter,i)=>{
        const start=quiet ? "translateY(8%)" : "translateY(35%) rotate(-6deg) scale(.75)";
        letter.animate([{opacity:0,transform:start},{opacity:1,transform:"none"}],
          {duration:780,delay:i*105,fill:"backwards",easing:quiet ? "ease-out" : "cubic-bezier(.2,.9,.28,1.3)"});
      });
      heading.animate([{opacity:0,transform:"translateY(6px)"},{}],{delay:430,duration:660,fill:"backwards"});
      light.animate([{opacity:.1},{opacity:1,offset:.65},{opacity:.75}],
        {duration:3600,easing:"ease-out"});
      dawn?.animate([{backgroundPosition:"0 30vh",opacity:0},{}],{duration:3500,easing:"ease-out"});
      if (!quiet) {
        mascot.animate([
          {transform:"translateY(18%) scale(.65)",opacity:0},
          {transform:"translateY(-4%) scale(1.04)",opacity:1,offset:.21},
          {transform:"translateY(1%)",offset:.38},
          {transform:"translateY(-3%) rotate(-3deg)",offset:.55},
          {transform:"translateY(1%) rotate(2deg)",offset:.81},
          {transform:"none"}
        ],{duration:3600,delay:260,fill:"backwards",easing:"ease-in-out"});
      }
      motion.play(effect,settings,{scene,continuous:effect==="snow"});
    }
    const observer=new ResizeObserver(()=>landscape(ground,effect));
    function dismiss() {
      if (scene!==dialog) return;
      observer.disconnect();
      motion.stop();
      dialog=null;
      scene.close();
      scene.remove();
      onClose?.();
    }
    close.onclick=dismiss;
    scene.addEventListener("cancel",e=>{e.preventDefault();dismiss();});
    scene.addEventListener("close",dismiss);
    replay.onclick=play;
    go.onclick=()=>{
      dismiss();
      DCBSettingsSearch.choose(target);
    };
    document.body.append(scene);
    scene.showModal();
    dialog=scene;
    observer.observe(ground);
    play();
  }
  globalThis.DCBHolidayScene = {
    show,
    get open() { return !!dialog; },
    close() { dialog?.close(); }
  };
})();
