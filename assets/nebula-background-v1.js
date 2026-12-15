(() => {
  if (window.__mboNebulaBackground) return;
  window.__mboNebulaBackground = true;

  const canvas = document.createElement("canvas");
  canvas.id = "mbo-nebula-bg";
  canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);

  const gl = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: "high-performance"
  });

  if (!gl) {
    canvas.remove();
    return;
  }

  const vertexSource = [
    "attribute vec2 a_position;",
    "void main(){ gl_Position = vec4(a_position, 0.0, 1.0); }"
  ].join("\n");

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader) || "Unknown shader compile error";
      gl.deleteShader(shader);
      throw new Error(message);
    }
    return shader;
  }

  function link(vertex, fragment) {
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) || "Shader link error");
    }
    return program;
  }

  async function boot() {
    try {
      const response = await fetch("./assets/nebula-background-v1.glsl?v=1.0.7", {
        cache: "force-cache"
      });
      if (!response.ok) throw new Error("Nebula shader could not be loaded.");
      const fragmentSource = await response.text();

      const vertex = compile(gl.VERTEX_SHADER, vertexSource);
      const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
      const program = link(vertex, fragment);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      gl.useProgram(program);

      const quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
        -1, -1, 1, -1, -1, 1,
        -1, 1, 1, -1, 1, 1
      ]), gl.STATIC_DRAW);

      const position = gl.getAttribLocation(program, "a_position");
      gl.enableVertexAttribArray(position);
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

      // One-time gradient bake; nearest lookup preserves the lattice interpolation.
      const lut = new Uint8Array(256*256*4);
      const fract=x=>x-Math.floor(x);
      for(let y=0;y<256;y++)for(let x=0;x<256;x++){
        let a=fract(x*.1031),b=fract(y*.1031),c=a;
        const d=a*(b+33.33)+b*(c+33.33)+c*(a+33.33);
        a+=d;b+=d;c+=d;
        const angle=fract((a+b)*c)*Math.PI*2;
        const vx=Math.round((Math.cos(angle)*.5+.5)*65535),vy=Math.round((Math.sin(angle)*.5+.5)*65535),i=(y*256+x)*4;
        lut[i]=vx>>8;lut[i+1]=vx&255;lut[i+2]=vy>>8;lut[i+3]=vy&255;
      }
      const gradient=gl.createTexture();gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,gradient);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,256,256,0,gl.RGBA,gl.UNSIGNED_BYTE,lut);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);
      gl.uniform1i(gl.getUniformLocation(program,"uGradientLUT"),0);
      const uniforms = {
        resolution: gl.getUniformLocation(program, "uResolution"),
        time: gl.getUniformLocation(program, "uTime"),
        pointer: gl.getUniformLocation(program, "uPointer"),
        pointerVelocity: gl.getUniformLocation(program, "uPointerVelocity"),
        pointerActive: gl.getUniformLocation(program, "uPointerActive"),
        wakePosition: gl.getUniformLocation(program, "uWakePosition"),
        wakeStrength: gl.getUniformLocation(program, "uWakeStrength"),
        lightTheme: gl.getUniformLocation(program, "uLightTheme"),
        scene: gl.getUniformLocation(program, "uSceneOffset")
      };

      let width = 1;
      let height = 1;
      let elapsed = 0;
      let lastFrame = 0;
      let lastPaint = 0;
      let sceneX=0,sceneY=0,routeX=0,routeTarget=0;
      let cameraX=0,cameraY=0,aimX=0,aimY=0;
      let activePage=document.querySelector('.page:not(.hidden)');
      const routeOrder=['page-home','page-projects','page-games','page-docs','page-doc','page-about','page-game-detail'];
      const routeObserver=new MutationObserver(()=>{
        const page=document.querySelector('.page:not(.hidden)');
        if(page&&page!==activePage){routeTarget=(Math.max(0,routeOrder.indexOf(page.id))%4-1.5)*.075;activePage=page;}
      });
      document.querySelectorAll('.page').forEach(p=>routeObserver.observe(p,{attributes:true,attributeFilter:['class']}));
      let lastInput = -Infinity;
      let scrollUntil=0, timer=0;
      const touchDevice=matchMedia('(pointer: coarse)');
      const touchOnly=matchMedia('(any-pointer: coarse) and (hover: none)');
      const mobileBackground=()=>touchDevice.matches||touchOnly.matches;
      let raf = 0;
      let lightTheme = document.documentElement.dataset.theme === "light" ? 1 : 0;

      const target = { x: 0.5, y: 0.5 };
      const current = { x: 0.5, y: 0.5 };
      const velocity = { x: 0, y: 0 };
      const wakePosition = { x: 0.5, y: 0.5 };
      let wakeStrength = 0;
      let pointerActive = 0;

      const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

      function resize() {
        width = Math.max(1, window.innerWidth);
        height = Math.max(1, window.innerHeight);

        // Keep the full-screen shader inside a pixel budget on high-DPI displays.
        const pixelBudget = width <= 760 ? 280000 : 720000;
        const pixelBudgetScale = Math.sqrt(pixelBudget / (width * height));
        const renderScale = Math.max(0.42, Math.min(1, pixelBudgetScale));
        const dpr = Math.min(window.devicePixelRatio || 1, renderScale);

        canvas.width = Math.max(1, Math.round(width * dpr));
        canvas.height = Math.max(1, Math.round(height * dpr));
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
        render();
      }

      function updateFluid(dt) {
        // Critically damped pointer follow: lag without bounce or jelly-like oscillation.
        const omega = 7.5;
        const damping = 2.0 * omega;
        const ax = omega * omega * (target.x - current.x) - damping * velocity.x;
        const ay = omega * omega * (target.y - current.y) - damping * velocity.y;

        velocity.x += ax * dt;
        velocity.y += ay * dt;

        const speed = Math.hypot(velocity.x, velocity.y);
        if (speed > 1.6) {
          const scale = 1.6 / speed;
          velocity.x *= scale;
          velocity.y *= scale;
        }

        current.x += velocity.x * dt;
        current.y += velocity.y * dt;

        // The wake is an energy envelope, not an oscillating spring.
        const fluidSpeed = Math.hypot(velocity.x, velocity.y);
        wakeStrength = Math.max(wakeStrength, Math.min(fluidSpeed * 0.20, 0.30));
        wakeStrength *= Math.exp(-1.45 * dt);
        wakePosition.x = current.x - velocity.x * 0.045;
        wakePosition.y = current.y - velocity.y * 0.045;
      }

      function render() {
        gl.uniform1f(uniforms.time, elapsed);
        gl.uniform2f(uniforms.pointer, current.x, current.y);
        gl.uniform2f(uniforms.pointerVelocity, velocity.x, velocity.y);
        gl.uniform1f(uniforms.pointerActive, pointerActive);
        gl.uniform2f(uniforms.wakePosition, wakePosition.x, wakePosition.y);
        gl.uniform1f(uniforms.wakeStrength, wakeStrength);
        gl.uniform1f(uniforms.lightTheme, lightTheme);
        gl.uniform2f(uniforms.scene,sceneX,sceneY);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      }

      function frame(now) {
        raf = 0;
        if (document.hidden) return;
        if (!lastFrame) lastFrame = now;

        const dt = Math.min((now - lastFrame) / 1000, 0.10);
        lastFrame = now;
        elapsed += dt;
        const ease=1-Math.exp(-dt*3.2);

        routeX+=(routeTarget-routeX)*ease;
        const scroll=window.scrollY/Math.max(1,height);
        const mobileCamera=mobileBackground();
        cameraX+=((mobileCamera?0:aimX)-cameraX)*ease;
        cameraY+=((mobileCamera?0:aimY)-cameraY)*ease;
        sceneX+=(routeX+cameraX*.19-sceneX)*ease;
        sceneY+=(Math.tanh(scroll*.55)*.34+cameraY*.13-sceneY)*ease;
        // Preserve the original render resolution, all 12 layers and all 5 noise octaves.
        // Integrate in stable substeps, but do not submit redundant expensive GPU frames.
        if(mobileBackground()){pointerActive=0;wakeStrength=0;current.x=target.x=wakePosition.x=.5;current.y=target.y=wakePosition.y=.5;velocity.x=velocity.y=0;}else{let remaining=dt;while(remaining>0){const step=Math.min(remaining,1/60);updateFluid(step);remaining-=step;}}
        const active=now-lastInput<1600||wakeStrength>.025;
        const mobile=mobileBackground();
        const scrolling=mobile&&now<scrollUntil;
        const interval=1000/(mobile?(active?24:15):(active?30:24));
        if(!scrolling&&now-lastPaint>=interval-2){render();lastPaint=now;}
        if(mobile){timer=setTimeout(()=>{timer=0;raf=requestAnimationFrame(frame)},scrolling?90:Math.max(0,interval-18));}
        else raf=requestAnimationFrame(frame);
      }

      function start() {
        if (motion.matches) {
          sceneX=sceneY=cameraX=cameraY=aimX=aimY=0;
          render();
          return;
        }
        if (!raf && !timer && !document.hidden) {
          lastFrame = 0;
          raf = requestAnimationFrame(frame);
        }
      }

      function stop() {
        if (raf) cancelAnimationFrame(raf);
        if(timer)clearTimeout(timer);
        timer=0;raf = 0;
        lastFrame = 0;
      }

      const themeObserver = new MutationObserver(() => {
        lightTheme = document.documentElement.dataset.theme === "light" ? 1 : 0;
        render();
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme"]
      });

      window.addEventListener("resize", resize, { passive: true });
      window.addEventListener("scroll",()=>{if(touchDevice.matches)scrollUntil=performance.now()+180;},{passive:true});
      window.addEventListener("pointermove", event => {
        if(mobileBackground()||event.pointerType==="touch")return;
        lastInput=performance.now();
        aimX=2*event.clientX/Math.max(1,width)-1;
        aimY=1-2*event.clientY/Math.max(1,height);
        target.x = event.clientX / Math.max(1, width);
        target.y = 1 - event.clientY / Math.max(1, height);
        pointerActive = 1;
      }, { passive: true });

      document.documentElement.addEventListener("pointerleave", () => {
        pointerActive = 0;
        aimX=aimY=0;
      });

      document.addEventListener("visibilitychange", () => {
        if (document.hidden) stop();
        else start();
      });

      motion.addEventListener('change',()=>{stop();start();});
      canvas.addEventListener("webglcontextlost", event => {
        event.preventDefault();
        stop();
        canvas.remove();
      });

      gl.clearColor(0, 0, 0, 1);
      resize();
      start();
    } catch (error) {
      canvas.remove();
      console.warn("[Made by One] Nebula background unavailable:", error);
    }
  }

  boot();
})();