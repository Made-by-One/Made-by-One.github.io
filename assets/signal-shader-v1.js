(() => {
  if (document.querySelector(".mbo-signal-canvas")) return;
  const canvas = document.createElement("canvas");
  canvas.className = "mbo-signal-canvas";
  canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);
  const gl = canvas.getContext("webgl", {
    alpha: true, antialias: false, depth: false, stencil: false,
    premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: "low-power"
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
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + vec2(45.32));
      return fract(p.x * p.y);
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
    float fbm(vec2 p) {
      float value = 0.0;
      float amplitude = 0.5;
      mat2 turn = mat2(1.6, -1.2, 1.2, 1.6);
      for (int i = 0; i < 3; i++) {
        value += noise2(p) * amplitude;
        p = turn * p;
        amplitude *= 0.5;
      }
      return value;
    }
    float halftone(vec2 p, vec2 scale, float radius) {
      vec2 cell = p * scale;
      vec2 id = floor(cell);
      vec2 local = fract(cell) - 0.5;
      vec2 jitter = (vec2(hash21(id), hash21(id + vec2(17.3))) - 0.5) * 0.055;
      return 1.0 - smoothstep(radius, radius + 0.045, length(local + jitter));
    }
    void main() {
      float aspect = u_resolution.x / max(u_resolution.y, 1.0);
      vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0) * 2.0;
      p += u_mouse * vec2(0.014, 0.010);
      float t = u_time * 0.075;
      vec2 warp = vec2(
        fbm(p * 1.35 + vec2(t, -t * 0.45)),
        fbm(p * 1.55 + vec2(-t * 0.32, t * 0.62))
      );
      vec2 q = p + (warp - 0.5) * 0.20;
      float ridge = -0.02 + q.x * 0.12
        + 0.22 * sin(q.x * 1.08 - t * 1.55)
        + 0.045 * sin(q.x * 2.45 + t * 0.72);
      float distanceToFlow = abs(q.y - ridge);
      float flow = exp(-distanceToFlow * 7.2);
      float bloom = exp(-distanceToFlow * 2.5);
      float atmosphere = fbm(q * 3.0 + vec2(t * 0.25, -t * 0.16));
      float rightBias = smoothstep(-0.55, 0.20, q.x);
      float upperBias = smoothstep(-0.92, -0.04, q.y);
      float cloudMass = smoothstep(0.43, 0.73, atmosphere) * rightBias * (0.28 + upperBias * 0.72);
      float lowMist = exp(-pow((q.y + 0.56 + q.x * 0.10) * 2.0, 2.0)) * rightBias;
      float dots = halftone(q, vec2(92.0, 70.0), 0.145 + flow * 0.085 + cloudMass * 0.035);
      float fineDots = halftone(q + vec2(0.002, -0.001), vec2(142.0, 108.0), 0.065);
      float dotEnergy = dots * (flow * 0.70 + cloudMass * 0.34 + lowMist * 0.12) * rightBias;
      float fineEnergy = fineDots * (flow * 0.20 + cloudMass * 0.16) * rightBias;
      float columnId = floor((q.x + 1.85) * 92.0);
      float columnLocal = fract((q.x + 1.85) * 92.0) - 0.5;
      float columnSeed = hash21(vec2(columnId, 8.4));
      float columnLine = 1.0 - smoothstep(0.018, 0.075, abs(columnLocal));
      float columnHeight = smoothstep(-0.82, -0.20, q.y) * (1.0 - smoothstep(0.48, 0.92, q.y));
      float columnPulse = 0.42 + 0.58 * (0.5 + 0.5 * sin(u_time * 1.05 + columnId * 0.22));
      float columns = columnLine * columnHeight * step(0.56, columnSeed) * rightBias * columnPulse;
      float centerBeam = exp(-pow((q.x - 0.12) * 3.8, 2.0)) * exp(-pow((q.y + 0.05) * 1.35, 2.0));
      float sideBeam = exp(-pow((q.x - 0.88) * 2.0, 2.0)) * exp(-pow((q.y - 0.34) * 1.4, 2.0));
      float glitchRow = floor((q.y + 1.0) * 64.0);
      float glitchSeed = hash21(vec2(glitchRow, 19.7));
      float glitchLine = 1.0 - smoothstep(0.0015, 0.005, abs(fract((q.y + 1.0) * 64.0) - 0.5));
      float glitchSegment = smoothstep(-0.72, -0.42, q.x) * (1.0 - smoothstep(0.24, 0.68, q.x));
      float glitch = glitchLine * glitchSegment * step(0.982, glitchSeed);
      float fringeLeft = exp(-abs((q.y + 0.010) - ridge) * 7.0) * rightBias;
      float fringeRight = exp(-abs((q.y - 0.010) - ridge) * 7.0) * rightBias;
      vec3 signal = mix(u_accent, u_accent2, smoothstep(0.12, 0.86, flow * 0.68 + cloudMass * 0.38));
      vec3 color = signal * dotEnergy * 0.82;
      color += u_accent2 * fineEnergy * 0.22;
      color += u_accent * bloom * rightBias * 0.055;
      color += u_accent2 * centerBeam * 0.16;
      color += u_accent * sideBeam * 0.08;
      color += u_accent * columns * 0.28;
      color += u_accent2 * columns * 0.08;
      color += u_accent2 * glitch * 0.20;
      color.r += u_accent2.r * fringeLeft * 0.035;
      color.b += u_accent2.b * fringeRight * 0.055;
      float vignette = 1.0 - smoothstep(1.15, 2.25, length(p * vec2(0.52, 0.88)));
      float scanline = 0.965 + 0.035 * sin(gl_FragCoord.y * 1.18);
      float grain = hash21(gl_FragCoord.xy + vec2(floor(u_time * 7.0))) - 0.5;
      color *= scanline * vignette;
      color += u_fg * grain * 0.009;
      float alpha = dotEnergy * 0.62 + fineEnergy * 0.12
        + bloom * rightBias * 0.075 + centerBeam * 0.09 + sideBeam * 0.035
        + columns * 0.22 + glitch * 0.10 + lowMist * 0.025 + 0.006;
      float lightFactor = mix(1.0, 0.38, u_light);
      color *= lightFactor;
      alpha *= lightFactor;
      gl_FragColor = vec4(max(color, vec3(0.0)), clamp(alpha, 0.0, 0.72));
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
  function createProgram() {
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
      throw new Error(error || "Program link failed");
    }
    return program;
  }
  let program;
  try {
    program = createProgram();
  } catch (error) {
    canvas.remove();
    document.body.classList.add("mbo-signal-fallback");
    console.warn("MADE BY ONE background shader:", error);
    return;
  }
  gl.useProgram(program);
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1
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
      if (hex.length === 3) hex = hex.split("").map(x => x + x).join("");
      const number = parseInt(hex, 16);
      channels = [(number >> 16) & 255, (number >> 8) & 255, number & 255];
    } else {
      const match = normalized.match(/rgba?\(([^)]+)\)/);
      channels = match ? match[1].split(",").slice(0, 3).map(Number) : [167, 139, 250];
    }
    return channels.map(value => Math.max(0, Math.min(1, value / 255)));
  }
  const root = document.documentElement;
  let accent = [0.655, 0.545, 0.98];
  let accent2 = [0.843, 0.796, 1.0];
  let foreground = [0.965, 0.96, 0.975];
  let isLight = 0;
  let time = 0;
  let last = 0;
  let raf = 0;
  let pointerX = 0;
  let pointerY = 0;
  let dpr = 1;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function draw() {
    if (!canvas.width || !canvas.height) return;
    gl.useProgram(program);
    gl.uniform1f(uniforms.time, time);
    gl.uniform2f(uniforms.mouse, pointerX, pointerY);
    gl.uniform1f(uniforms.light, isLight);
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
    accent = colorVector(style.getPropertyValue("--accent"), "#a78bfa");
    accent2 = colorVector(style.getPropertyValue("--accent-2"), "#d7cbff");
    foreground = colorVector(style.getPropertyValue("--fg"), "#f6f5f8");
    isLight = root.dataset.theme === "light" ? 1 : 0;
    draw();
  }
  function resize() {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    dpr = Math.min(window.devicePixelRatio || 1, width < 600 ? 1.0 : 1.25);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
    draw();
  }
  function frame(now) {
    raf = 0;
    if (document.hidden) return;
    if (last) time += Math.min(0.05, (now - last) / 1000);
    last = now;
    draw();
    raf = requestAnimationFrame(frame);
  }
  function start() {
    if (reducedMotion) { draw(); return; }
    if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
  }
  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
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
  new MutationObserver(syncTheme).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  resize();
  syncTheme();
  start();
})();