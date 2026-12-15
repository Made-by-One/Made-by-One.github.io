(() => {
  if (document.querySelector(".mbo-signal-canvas")) return;

  const canvas = document.createElement("canvas");
  canvas.className = "mbo-signal-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);

  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: "low-power"
  });

  if (!gl) {
    document.body.classList.add("mbo-signal-fallback");
    canvas.remove();
    return;
  }

  const vertexSource = `
    attribute vec2 a_position;
    varying vec2 v_uv;
    void main() {
      v_uv = a_position * 0.5 + 0.5;
      gl_Position = vec4(a_position, 0.0, 1.0);
    }
  `;

  const fragmentSource = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif

    varying vec2 v_uv;
    uniform vec2 u_resolution;
    uniform float u_time;
    uniform vec2 u_mouse;
    uniform float u_light;
    uniform vec3 u_accent;
    uniform vec3 u_accent2;
    uniform vec3 u_fg;

    float hash21(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise2(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      float a = hash21(i);
      float b = hash21(i + vec2(1.0, 0.0));
      float c = hash21(i + vec2(0.0, 1.0));
      float d = hash21(i + vec2(1.0, 1.0));
      return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
    }

    float particle(vec2 uv, float radius) {
      vec2 cell = uv * u_resolution / 7.4;
      vec2 local = fract(cell) - 0.5;
      return 1.0 - smoothstep(radius, radius + 0.075, length(local));
    }

    void main() {
      vec2 uv = v_uv;
      uv += u_mouse * 0.0015;
      float x = uv.x;
      float y = 1.0 - uv.y;
      float t = u_time * 0.055;

      float warp = noise2(uv * vec2(8.0, 6.0) + vec2(t, -t * 0.42));
      float fineWarp = noise2(uv * vec2(19.0, 13.0) + vec2(-t * 0.65, t * 0.32));
      float curve = 0.555 - 0.285 * smoothstep(0.53, 0.99, x)
                  + 0.018 * sin(x * 12.0 - t * 1.5)
                  + (warp - 0.5) * 0.035;
      float distanceToFlow = abs(y - curve);
      float envelope = smoothstep(0.34, 0.48, x) * (1.0 - smoothstep(0.955, 1.02, x));
      float width = 0.125 + warp * 0.035;
      float cloud = exp(-pow(distanceToFlow / width, 2.0)) * envelope;
      float core = exp(-pow(distanceToFlow / 0.042, 2.0)) * envelope;
      float haze = exp(-pow(distanceToFlow / 0.205, 2.0)) * envelope;
      float broken = 0.28 + 0.72 * smoothstep(0.16, 0.78, fineWarp);

      float dotRadius = mix(0.13, 0.36, smoothstep(0.10, 0.92, cloud * (0.52 + fineWarp)));
      float dots = particle(uv, dotRadius);
      float dotEnergy = dots * cloud * broken;

      float upperCloud = exp(-pow((y - (0.295 - 0.06 * smoothstep(0.76, 1.0, x))) / 0.075, 2.0))
                       * smoothstep(0.80, 0.91, x);
      float upperDots = particle(uv + vec2(0.001, 0.0), 0.24) * upperCloud * (0.3 + fineWarp * 0.7);

      float leftEdge = (1.0 - smoothstep(0.055, 0.16, x)) * (1.0 - smoothstep(0.22, 0.47, y));
      float rightEdge = smoothstep(0.88, 0.99, x) * smoothstep(0.70, 0.93, y);
      float edgeDots = particle(uv, 0.19) * (leftEdge + rightEdge)
                     * (0.24 + 0.46 * noise2(uv * vec2(14.0, 10.0)));

      float columnId = floor(x * 190.0);
      float columnSeed = hash21(vec2(columnId, 4.2));
      float columnX = (columnId + 0.5 + (columnSeed - 0.5) * 0.35) / 190.0;
      float columnWidth = 0.0009 + columnSeed * 0.0011;
      float columnLine = exp(-pow((x - columnX) / columnWidth, 2.0));
      float columnStart = 0.15 + hash21(vec2(columnId, 8.7)) * 0.16;
      float columnEnd = 0.47 + hash21(vec2(columnId, 12.1)) * 0.20;
      float columnY = smoothstep(columnStart, columnStart + 0.035, y)
                    * (1.0 - smoothstep(columnEnd - 0.045, columnEnd, y));
      float columnZone = smoothstep(0.43, 0.53, x) * (1.0 - smoothstep(0.73, 0.81, x));
      float streaks = columnLine * columnY * columnZone * step(0.56, columnSeed);
      float streakPulse = 0.58 + 0.42 * sin(u_time * 0.72 + columnId * 0.18);
      streaks *= streakPulse;

      float rowId = floor(y * 245.0);
      float rowSeed = hash21(vec2(rowId, 21.4));
      float rowY = (rowId + 0.5) / 245.0;
      float glitchLine = 1.0 - smoothstep(0.0007, 0.0018, abs(y - rowY));
      float glitchStart = 0.36 + rowSeed * 0.22;
      float glitchEnd = glitchStart + 0.035 + hash21(vec2(rowId, 7.1)) * 0.09;
      float glitchSegment = smoothstep(glitchStart, glitchStart + 0.008, x)
                          * (1.0 - smoothstep(glitchEnd - 0.008, glitchEnd, x));
      float glitch = glitchLine * glitchSegment * step(0.984, rowSeed);

      vec3 violet = mix(u_accent, vec3(0.88, 0.48, 1.0), 0.30);
      vec3 blue = vec3(0.24, 0.62, 1.0);
      vec3 signalColor = mix(violet, blue, smoothstep(0.64, 0.99, x));
      signalColor = mix(signalColor, vec3(0.96, 0.79, 1.0), core * 0.76);

      vec3 color = signalColor * dotEnergy * 1.45;
      color += signalColor * upperDots * 0.82;
      color += violet * haze * 0.13;
      color += vec3(0.88, 0.60, 1.0) * core * 0.22;
      color += vec3(0.55, 0.40, 1.0) * streaks * 0.58;
      color += vec3(0.35, 0.62, 1.0) * streaks * 0.16;
      color += mix(violet, blue, x) * edgeDots * 0.72;
      color += vec3(0.94, 0.57, 1.0) * glitch * 0.62;

      float redFringe = exp(-pow((y - curve + 0.009) / 0.012, 2.0)) * envelope;
      float blueFringe = exp(-pow((y - curve - 0.009) / 0.012, 2.0)) * envelope;
      color.r += redFringe * 0.075;
      color.b += blueFringe * 0.10;

      float scanline = 0.965 + 0.035 * sin(gl_FragCoord.y * 1.35);
      float grain = hash21(gl_FragCoord.xy + vec2(floor(u_time * 5.0))) - 0.5;
      float vignette = 1.0 - 0.20 * smoothstep(0.55, 1.45, length((uv - 0.5) * vec2(1.0, 0.85)));
      color *= scanline * vignette;
      color += u_fg * grain * 0.006;

      float alpha = dotEnergy * 0.86
                  + upperDots * 0.52
                  + haze * 0.16
                  + core * 0.12
                  + streaks * 0.34
                  + edgeDots * 0.48
                  + glitch * 0.30;
      float lightFactor = mix(1.0, 0.25, u_light);
      color *= lightFactor;
      alpha *= lightFactor;

      gl_FragColor = vec4(max(color, vec3(0.0)), clamp(alpha, 0.0, 0.88));
    }
  `;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(error || "Shader compilation failed");
    }
    return shader;
  }

  function buildProgram() {
    const program = gl.createProgram();
    const vertex = compile(gl.VERTEX_SHADER, vertexSource);
    const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(error || "Shader program link failed");
    }
    return program;
  }

  let program;
  try {
    program = buildProgram();
  } catch (error) {
    canvas.remove();
    document.body.classList.add("mbo-signal-fallback");
    console.warn("MADE BY ONE shader:", error);
    return;
  }

  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1, -1, 1, -1, -1, 1,
    -1, 1, 1, -1, 1, 1
  ]), gl.STATIC_DRAW);

  const position = gl.getAttribLocation(program, "a_position");
  gl.enableVertexAttribArray(position);
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

  const uniforms = {
    resolution: gl.getUniformLocation(program, "u_resolution"),
    time: gl.getUniformLocation(program, "u_time"),
    mouse: gl.getUniformLocation(program, "u_mouse"),
    light: gl.getUniformLocation(program, "u_light"),
    accent: gl.getUniformLocation(program, "u_accent"),
    accent2: gl.getUniformLocation(program, "u_accent2"),
    fg: gl.getUniformLocation(program, "u_fg")
  };

  const probe = document.createElement("canvas").getContext("2d");
  function colorVector(value, fallback) {
    probe.fillStyle = fallback;
    probe.fillStyle = value || fallback;
    const normalized = probe.fillStyle;
    let channels;
    if (normalized[0] === "#") {
      let hex = normalized.slice(1);
      if (hex.length === 3) hex = hex.split("").map(part => part + part).join("");
      const number = parseInt(hex, 16);
      channels = [(number >> 16) & 255, (number >> 8) & 255, number & 255];
    } else {
      const match = normalized.match(/rgba?\\(([^)]+)\\)/);
      channels = match ? match[1].split(",").slice(0, 3).map(Number) : [167, 139, 250];
    }
    return channels.map(channel => Math.max(0, Math.min(1, channel / 255)));
  }

  const root = document.documentElement;
  let accent = [0.61, 0.47, 1.0];
  let accent2 = [0.86, 0.79, 1.0];
  let foreground = [0.96, 0.96, 1.0];
  let lightTheme = 0;
  let elapsed = 0;
  let previousFrame = 0;
  let raf = 0;
  let pointerX = 0;
  let pointerY = 0;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function draw() {
    if (!canvas.width || !canvas.height) return;
    gl.useProgram(program);
    gl.uniform1f(uniforms.time, elapsed);
    gl.uniform2f(uniforms.mouse, pointerX, pointerY);
    gl.uniform1f(uniforms.light, lightTheme);
    gl.uniform3fv(uniforms.accent, accent);
    gl.uniform3fv(uniforms.accent2, accent2);
    gl.uniform3fv(uniforms.fg, foreground);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    document.body.classList.add("mbo-signal-ready");
  }

  function syncTheme() {
    const style = getComputedStyle(root);
    accent = colorVector(style.getPropertyValue("--accent"), "#9b78ff");
    accent2 = colorVector(style.getPropertyValue("--accent-2"), "#dccbff");
    foreground = colorVector(style.getPropertyValue("--fg"), "#f7f7ff");
    lightTheme = root.dataset.theme === "light" ? 1 : 0;
    draw();
  }

  function resize() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, width < 700 ? 0.78 : 0.92);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
    draw();
  }

  function frame(now) {
    raf = 0;
    if (document.hidden) return;
    if (previousFrame && now - previousFrame < 32) {
      raf = requestAnimationFrame(frame);
      return;
    }
    if (previousFrame) elapsed += Math.min(0.06, (now - previousFrame) / 1000);
    previousFrame = now;
    draw();
    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (reducedMotion) {
      draw();
      return;
    }
    if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    previousFrame = 0;
  }

  window.addEventListener("resize", resize, { passive: true });
  window.addEventListener("pointermove", event => {
    pointerX = Math.max(-1, Math.min(1, event.clientX / Math.max(1, window.innerWidth) * 2 - 1));
    pointerY = Math.max(-1, Math.min(1, 1 - event.clientY / Math.max(1, window.innerHeight) * 2));
    if (reducedMotion) draw();
  }, { passive: true });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else start();
  });

  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    stop();
    document.body.classList.remove("mbo-signal-ready");
    document.body.classList.add("mbo-signal-fallback");
  });

  new MutationObserver(syncTheme).observe(root, {
    attributes: true,
    attributeFilter: ["data-theme"]
  });

  resize();
  syncTheme();
  start();
})();