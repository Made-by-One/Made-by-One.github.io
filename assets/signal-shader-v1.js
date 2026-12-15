(() => {
  const hero = document.querySelector("#page-home .hero");
  if (!hero) return;

  document.querySelectorAll(".mbo-signal-canvas").forEach(node => node.remove());
  document.body.classList.remove("mbo-signal-ready", "mbo-signal-fallback");

  const canvas = document.createElement("canvas");
  canvas.className = "mbo-signal-canvas";
  canvas.setAttribute("aria-hidden", "true");
  hero.prepend(canvas);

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
    canvas.remove();
    document.body.classList.add("mbo-signal-fallback");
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
      vec2 cell = uv * u_resolution / 7.2;
      vec2 local = fract(cell) - 0.5;
      return 1.0 - smoothstep(radius, radius + 0.075, length(local));
    }

    void main() {
      vec2 uv = v_uv;
      float x = uv.x;
      float y = 1.0 - uv.y;
      float t = u_time * 0.76;

      float warp = noise2(uv * vec2(8.0, 6.0) + vec2(t * 0.32, -t * 0.24));
      float detail = noise2(uv * vec2(19.0, 13.0) + vec2(-t * 0.48, t * 0.34));
      float mouseField = exp(-pow(length((uv - u_mouse) * vec2(1.0, 0.82)) / 0.22, 2.0));

      float curve = 0.585
                  - 0.285 * smoothstep(0.48, 0.99, x)
                  + 0.022 * sin(x * 13.0 - t * 2.0)
                  + 0.012 * sin(x * 25.0 + t * 1.2)
                  + (warp - 0.5) * 0.045
                  + (u_mouse.y - 0.5) * mouseField * 0.035;

      float envelope = smoothstep(0.16, 0.34, x) * (1.0 - smoothstep(0.95, 1.015, x));
      float width = 0.135 + warp * 0.035;
      float distanceToFlow = abs(y - curve);
      float cloud = exp(-pow(distanceToFlow / width, 2.0)) * envelope;
      float core = exp(-pow(distanceToFlow / 0.039, 2.0)) * envelope;
      float haze = exp(-pow(distanceToFlow / 0.205, 2.0)) * envelope;

      float flowPulse = 0.66 + 0.34 * sin(x * 14.0 - u_time * 1.95 + warp * 3.2);
      vec2 flowUV = uv + vec2(t * 0.052, sin(u_time * 0.55) * 0.004);
      float dotRadius = mix(0.16, 0.34, smoothstep(0.08, 0.88, cloud * (0.52 + detail)));
      float dots = particle(flowUV, dotRadius);
      float broken = 0.22 + 0.78 * smoothstep(0.12, 0.84, detail);
      float dotEnergy = dots * cloud * broken * flowPulse;

      float upperCloud = exp(-pow((y - (0.285 - 0.055 * smoothstep(0.76, 1.0, x))) / 0.075, 2.0))
                       * smoothstep(0.79, 0.91, x);
      float upperDots = particle(flowUV + vec2(0.002, 0.0), 0.25)
                      * upperCloud * (0.28 + detail * 0.72);

      float columnId = floor(x * 188.0);
      float columnSeed = hash21(vec2(columnId, 4.2));
      float columnX = (columnId + 0.5 + (columnSeed - 0.5) * 0.28) / 188.0;
      float columnWidth = 0.0008 + columnSeed * 0.00115;
      float columnLine = exp(-pow((x - columnX) / columnWidth, 2.0));
      float streakPhase = fract(columnSeed + u_time * 0.18);
      float streakTrail = smoothstep(streakPhase - 0.19, streakPhase - 0.12, y)
                        * (1.0 - smoothstep(streakPhase - 0.018, streakPhase + 0.028, y));
      float columnZone = smoothstep(0.40, 0.51, x) * (1.0 - smoothstep(0.77, 0.86, x));
      float streaks = columnLine * streakTrail * columnZone * step(0.48, columnSeed);
      streaks *= 0.55 + 0.45 * sin(u_time * 2.4 + columnId * 0.16);

      float rowId = floor(y * 245.0);
      float rowSeed = hash21(vec2(rowId, 21.4));
      float rowLine = 1.0 - smoothstep(0.0007, 0.0019, abs(y - (rowId + 0.5) / 245.0));
      float glitchStart = fract(rowSeed + u_time * 0.065) * 0.84;
      float glitchEnd = glitchStart + 0.025 + hash21(vec2(rowId, 7.1)) * 0.075;
      float glitchSegment = smoothstep(glitchStart, glitchStart + 0.008, x)
                          * (1.0 - smoothstep(glitchEnd - 0.008, glitchEnd, x));
      float glitch = rowLine * glitchSegment * step(0.984, rowSeed);

      vec3 violet = mix(u_accent, vec3(0.90, 0.48, 1.0), 0.34);
      vec3 blue = vec3(0.26, 0.64, 1.0);
      vec3 signalColor = mix(violet, blue, smoothstep(0.63, 0.99, x));
      signalColor = mix(signalColor, vec3(0.98, 0.82, 1.0), core * 0.78);

      float mouseGlow = mouseField * cloud;
      vec3 color = signalColor * dotEnergy * 1.62;
      color += signalColor * upperDots * 0.92;
      color += violet * haze * 0.12;
      color += vec3(0.96, 0.70, 1.0) * core * 0.25;
      color += vec3(0.62, 0.45, 1.0) * streaks * 0.74;
      color += vec3(0.35, 0.66, 1.0) * streaks * 0.20;
      color += signalColor * mouseGlow * 0.22;
      color += vec3(0.94, 0.59, 1.0) * glitch * 0.70;

      float scanline = 0.96 + 0.04 * sin(gl_FragCoord.y * 1.25);
      float grain = hash21(gl_FragCoord.xy + vec2(floor(u_time * 8.0))) - 0.5;
      float vignette = 1.0 - 0.17 * smoothstep(0.55, 1.42, length((uv - 0.5) * vec2(1.0, 0.85)));
      color *= scanline * vignette;
      color += u_fg * grain * 0.005;

      float alpha = dotEnergy * 0.90
                  + upperDots * 0.58
                  + haze * 0.14
                  + core * 0.14
                  + streaks * 0.40
                  + glitch * 0.34
                  + mouseGlow * 0.08;

      float lightFactor = mix(1.0, 0.24, u_light);
      color *= lightFactor;
      alpha *= lightFactor;
      gl_FragColor = vec4(max(color, vec3(0.0)), clamp(alpha, 0.0, 0.9));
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
    console.warn("MADE BY ONE signal shader:", error);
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
      const match = normalized.match(/rgba?\(([^)]+)\)/);
      channels = match ? match[1].split(",").slice(0, 3).map(Number) : [155, 120, 255];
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
  let pointerX = 0.5;
  let pointerY = 0.5;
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
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, window.innerWidth < 700 ? 0.78 : 0.92);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
    draw();
  }

  function frame(now) {
    raf = 0;
    if (document.hidden) return;
    if (previousFrame && now - previousFrame < 22) {
      raf = requestAnimationFrame(frame);
      return;
    }
    if (previousFrame) elapsed += Math.min(0.08, (now - previousFrame) / 1000);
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

  function updatePointer(event) {
    const rect = canvas.getBoundingClientRect();
    pointerX = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)));
    pointerY = Math.max(0, Math.min(1, 1 - (event.clientY - rect.top) / Math.max(1, rect.height)));
    if (reducedMotion) draw();
  }

  hero.addEventListener("pointermove", updatePointer, { passive: true });
  hero.addEventListener("pointerleave", () => {
    pointerX = 0.5;
    pointerY = 0.5;
    if (reducedMotion) draw();
  }, { passive: true });

  window.addEventListener("resize", resize, { passive: true });
  if ("ResizeObserver" in window) {
    new ResizeObserver(resize).observe(hero);
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else start();
  });

  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    stop();
    canvas.remove();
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