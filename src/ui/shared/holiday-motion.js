// Viewport-sized effects shared by the popup and the short options preview.
(() => {
  "use strict";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const labels = {fireworks:"폭죽", snow:"눈", blossom:"매화", moon:"달빛", hangul:"자모",
    bats:"박쥐", balloons:"풍선", taegeuk:"태극"};
  let frame, canvas;
  function stop() {
    cancelAnimationFrame(frame);
    canvas?.remove();
    canvas = null;
  }
  function allowed(settings) {
    return settings.settingsMotion && settings.holidayMotion && !reduced.matches;
  }
  function dot(ctx, x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function glow(ctx, x, y, r, color) {
    const light = ctx.createRadialGradient(x, y, 0, x, y, r);
    light.addColorStop(0, color);
    light.addColorStop(1, color + "00");
    ctx.fillStyle = light;
    ctx.fillRect(x-r, y-r, r*2, r*2);
  }
  function fireworks(ctx, w, h, scene) {
    const palette = ["#ffe098","#90e8ff","#ffa6d9","#b9a2ff","#89ffdf"];
    // Each shell launches from below the window, decelerates, then splits into
    // sparks with drag and gravity. The last three shells overlap in a finale.
    const launches = scene ? [
      [.17,.32,-.55], [.83,.42,-.23], [.49,.12,.42], [.16,.49,1.05],
      [.8,.27,1.38], [.16,.35,2.16], [.50,.10,2.32], [.84,.35,2.23]
    ] : [
      [.32,.31,0], [.74,.48,.38], [.52,.19,.81], [.23,.63,1.3],
      [.81,.26,1.78], [.5,.47,2.12], [.18,.23,2.27], [.77,.68,2.43]
    ];
    const shells = launches.map(([x,y,delay],index) => ({
      x:w*x, y:h*y, delay, color:palette[index % palette.length],
      sparks:Array.from({length:96}, (_,i)=>{
        const angle = Math.PI*2*i/96 + Math.random()*.045;
        const speed = Math.min(w,h,680) * (scene ? .15 + Math.random()*.17 : .12 + Math.random()*.26);
        return {vx:Math.cos(angle)*speed, vy:Math.sin(angle)*speed,
          life:.75+Math.random()*.8, color:i%5 ? palette[index % palette.length] : "#fff5d5"};
      })
    }));
    return time => {
      ctx.globalCompositeOperation = "lighter";
      for (const shell of shells) {
        const {x,y,color,sparks,delay} = shell;
        const t = time - delay - .48;
        if (t < -.48 || t > 1.6) continue;
        if (t < 0) {
          const Y = y + (h-y) * Math.pow(-t/.48, 1.55);
          for (let i=0; i<16; i++) {
            ctx.globalAlpha = 1 - i/16;
            dot(ctx,x,Y+i*3,2-i/10,color);
          }
          ctx.globalAlpha = .7;
          glow(ctx,x,Y,11,color);
          continue;
        }
        if (t < .28) {
          ctx.globalAlpha = .48*(1-t/.28);
          glow(ctx,x,y,30+t*240,color);
        }
        const reach = 1-Math.exp(-3.1*t);
        const tail = 1-Math.exp(-3.1*Math.max(0,t-(scene ? .2 : .065)));
        ctx.lineWidth = 1.45;
        for (const p of sparks) {
          if (t >= p.life) continue;
          const X = x + p.vx*reach, Y = y + p.vy*reach + 62*t*t;
          ctx.globalAlpha = Math.pow(1-t/p.life,.75);
          ctx.strokeStyle = p.color;
          ctx.beginPath();
          ctx.moveTo(x+p.vx*tail, y+p.vy*tail+62*Math.max(0,t-.065)**2);
          ctx.lineTo(X,Y);
          ctx.stroke();
          dot(ctx,X,Y,1.35,p.color);
        }
      }
    };
  }
  function taegeuk(ctx,w,h,scene) {
    const radius = Math.min(54,w*.1);
    return t=>{
      const fade = Math.min(1,t/1.1,(5-t)/1.3);
      ctx.save();
      ctx.globalAlpha = fade*.86;
      ctx.translate(scene ? w*.86 : w*.78,(scene ? h*.47 : h*.25)+24*(1-fade));
      ctx.rotate(Math.atan2(2,3));
      glow(ctx,0,0,2*radius,"#edf6ff");
      dot(ctx,0,0,radius+2,"#fffdf7");
      dot(ctx,0,0,radius,"#174da1");
      ctx.fillStyle="#d43150";
      ctx.beginPath();
      ctx.arc(0,0,radius,Math.PI,2*Math.PI);
      ctx.fill();
      dot(ctx,-radius/2,0,radius/2,"#d43150");
      dot(ctx,radius/2,0,radius/2,"#174da1");
      ctx.restore();
    };
  }
  function drift(ctx,w,h,type,continuous,scene) {
    const moon = type === "moon", snow = type === "snow", flower = type === "blossom";
    const colors = flower ? ["#ffd2e1","#ffaacc","#fff2ee"] : ["#ffd48b","#9dd8ff","#d2aaff","#92edcc"];
    const density = snow ? .14 : type === "balloons" ? .025 : type === "bats" || type === "hangul" ? .045 : .4;
    const count = scene && (moon || flower) ? Math.min(126, Math.round(w*.13)) : Math.min(300, Math.round(w*density));
    const pieces = Array.from({length:count}, (_,i)=>({
      x:Math.random()*w, y:Math.random()*(h+48), size:1+Math.random()*2.7,
      phase:Math.random()*6.28, color:colors[i%colors.length], letter:"ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎㅏㅑㅓㅕㅗㅛㅜㅠㅡㅣ"[i%24]
    }));
    return t => {
      const fade = continuous ? Math.min(1,t*1.5) : Math.min(1,t*3,(5-t)*1.2);
      if (moon) {
        ctx.globalAlpha = fade*.8;
        const y = h*(scene ? .66-.23*Math.min(t/3,1) : .26-.08*Math.min(t/3,1));
        const x = w*(scene ? .86 : .78);
        const radius = scene ? Math.min(w*.09,h*.09,92) : 34;
        glow(ctx,x,y,radius*2.8,"#ffeaa1");
        dot(ctx,x,y,radius,"#fff0bc");
      }
      for (const p of pieces) {
        const a = t*(snow ? .7 : 1.7)+p.phase;
        const x = p.x+Math.sin(a)*15;
        const speed = moon ? -15 : snow ? 12+p.size*8 : 29+p.size*32;
        const y = (p.y + t*speed + h+48)%(h+48)-24;
        ctx.globalAlpha = fade*(.56+.36*Math.sin(a));
        if (moon) {
          glow(ctx,x,y,p.size*(scene ? 2 : 3),"#ffe46e");
          dot(ctx,x,y,1.3,"#fff4aa");
        } else if (snow) {
          ctx.globalAlpha = fade*(.24+.075*p.size+.08*Math.sin(a));
          dot(ctx,x,y,p.size*.62,"#f1fbff");
          if (p.size>3.4) {
            ctx.lineWidth=1;
            ctx.strokeStyle="#f1fbff";
            ctx.beginPath();
            for (let i=0;i<6;i++) {
              const angle=a+i*Math.PI/3;
              ctx.moveTo(x,y);
              ctx.lineTo(x+5*Math.cos(angle),y+5*Math.sin(angle));
            }
            ctx.stroke();
          }
        } else if (type === "balloons") {
          const r = 7 + p.size*2;
          const top = h+50-(p.y*.55+t*(90+p.size*22))%(h+115);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x,top+r);
          ctx.quadraticCurveTo(x+9*Math.sin(a),top+r+14,x-3,top+r+30);
          ctx.stroke();
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.ellipse(x,top,r,r*1.24,0,0,Math.PI*2);
          ctx.fill();
          dot(ctx,x-r*.35,top-r*.55,r*.22,"#ffffff");
        } else if (type === "bats") {
          ctx.save();
          ctx.translate((p.x + t*(95+p.size*28))%(w+60)-30,p.y+Math.sin(a*2)*20);
          ctx.fillStyle=scene ? "#c5a8ff" : "#ffb360";
          ctx.scale(.65+p.size/5,.75+.36*Math.sin(15*t+p.phase));
          ctx.beginPath();
          ctx.moveTo(0,6);
          for (const side of [1,-1]) {
            ctx.moveTo(0,6);
            ctx.quadraticCurveTo(side*5,-1,side*10,2);
            ctx.quadraticCurveTo(side*10,-4,side*17,-7);
            ctx.quadraticCurveTo(side*9,-11,side*3,-2);
            ctx.lineTo(side*2,-6);
            ctx.lineTo(0,-3);
          }
          ctx.fill();
          ctx.restore();
        } else if (type === "hangul") {
          ctx.fillStyle=p.color;
          ctx.font="bold "+Math.round(12+p.size*4)+"px sans-serif";
          ctx.fillText(p.letter,x,y);
        } else if (scene && flower) {
          ctx.save();
          ctx.translate(x,y);
          ctx.rotate(a);
          ctx.fillStyle=p.color;
          ctx.scale(p.size*1.35,p.size*1.35);
          ctx.beginPath();
          for (let i=0;i<5;i++) {
            ctx.rotate(Math.PI*2/5);
            ctx.ellipse(0,-1,.72,1,0,0,Math.PI*2);
          }
          ctx.fill();
          dot(ctx,0,0,.42,"#ffde89");
          ctx.restore();
        } else {
          ctx.save();
          ctx.translate(x,y);
          ctx.rotate(a);
          ctx.fillStyle=p.color;
          ctx.beginPath();
          ctx.ellipse(0,0,p.size*2,p.size,0,0,Math.PI*2);
          ctx.fill();
          ctx.restore();
        }
      }
    };
  }
  // Side flourishes keep the center clear for the greeting and primary action.
  function flourishes(ctx,w,h,burst) {
    const scale=Math.min(w,h,760)/480;
    const pieces=Array.from({length:burst ? 74 : 20},(_,i)=>({
      side:i%2, x:.035+Math.random()*.29, y:.28+Math.random()*.53,
      phase:Math.random()*Math.PI*2, size:(2.5+Math.random()*5)*scale,
      color:["#ffe391","#91eaff","#ffc7df","#c5bcff"][i%4]
    }));
    const star=new Path2D("M0 -1Q.08 -.1 .75 0Q.08 .1 0 1Q-.08 .1 -.75 0Q-.08 -.1 0 -1");
    return t=>{
      for (const piece of pieces) {
        const {side,x,y,phase,size,color}=piece;
        const age=(t-phase*.14)%2.3;
        ctx.save();
        ctx.translate(side ? w : 0,0);
        if (side) ctx.scale(-1,1);
        ctx.fillStyle=color;
        if (burst && phase<4.7 && age>0) {
          ctx.translate(w*x*(1-Math.exp(-age*1.6)), h*(.95-y*age+.26*age*age));
          ctx.rotate(phase+age*4);
          ctx.globalAlpha=Math.min(1,age*3);
          ctx.scale(Math.cos(age*5+phase),1);
          ctx.fillRect(-size*.38,-size,size*.76,size*2);
        } else {
          const pulse=(1+Math.sin(phase+4*t))*.5;
          ctx.translate(w*x,h*y);
          ctx.scale(size*pulse,size*pulse);
          ctx.globalAlpha=pulse*.9;
          ctx.fill(star);
        }
        ctx.restore();
      }
    };
  }
  function play(type, settings, {continuous=false, scene=null}={}) {
    stop();
    if (!labels[type] || !allowed(settings) || document.hidden) return;
    canvas = document.createElement("canvas");
    canvas.id = "holidayMotionLayer";
    canvas.setAttribute("aria-hidden","true");
    (scene || document.body).append(canvas);
    const {width:w,height:h} = canvas.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio,2,scene ? 2560/Math.max(w,h) : Infinity);
    canvas.width = Math.round(w*scale);
    canvas.height = Math.round(h*scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return stop();
    ctx.scale(scale,scale);
    const burst = type === "fireworks";
    const snowfall = type === "snow" && continuous;
    const draw = burst ? fireworks(ctx,w,h,scene) : type === "taegeuk" ? taegeuk(ctx,w,h,scene) : drift(ctx,w,h,type,snowfall,scene);
    const accent = scene && type!=="taegeuk" && !snowfall ? flourishes(ctx,w,h,burst) : null;
    const start = performance.now();
    let lastPaint = -Infinity;
    function animate(now) {
      const elapsed = Math.max(0,(now-start)/1000);
      // Keep the last frame behind the greeting without running an idle animation.
      const t = scene && !snowfall ? Math.min(elapsed,burst ? 3.07 : 3.9) : elapsed;
      if (!snowfall && t >= (burst ? 4.55 : 5)) return stop();
      if (!snowfall || now-lastPaint >= 32) {
        ctx.clearRect(0,0,w,h);
        ctx.save();
        draw(t);
        ctx.restore();
        accent?.(t);
        lastPaint = now;
      }
      if (elapsed===t) frame = requestAnimationFrame(animate);
    }
    frame = requestAnimationFrame(animate);
  }
  document.addEventListener("visibilitychange",()=>{
    if (canvas?.parentElement===document.body) stop();
  });
  window.addEventListener("pagehide",stop);
  reduced.addEventListener("change",stop);
  globalThis.DCBHolidayMotion = { play, stop, allowed, labels, reduced };
})();
