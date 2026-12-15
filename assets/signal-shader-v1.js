(() => {
  const host = document.querySelector(".hero-visual");
  if (!host) return;

  const oldStage = host.querySelector(".star-stage");
  if (oldStage) oldStage.remove();

  const stage = document.createElement("div");
  stage.className = "star-stage";
  stage.setAttribute("aria-hidden", "true");
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  stage.append(canvas);
  host.prepend(stage);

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
    host.classList.add("shader-fallback");
    return;
  }

  const vertexSource = \`
    attribute vec2 a_position;
    varying vec2 v_uv;
    void main() {
      v_uv = a_position * 0.5 + 0.5;
      gl_Position = vec4(a_position, 0.0, 1.0);
    }
  \`;

  const fragmentSource = \`
    precision highp float;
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
      p += dot(p, p + 45.32);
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
      float v = 0.0;
      float a = 0.5;
      mat2 m = mat2(1.6, -1.2, 1.2, 1.6);
      for (int i = 0; i < 4; i++) {
        v += noise2(p) * a;
        p = m * p;
        a *= 0.5;
      }
      return v;
    }

    float cross2(vec2 a, vec2 b) {
      return a.x * b.y - a.y * b.x;
    }

    float segmentDistance(vec2 p, vec2 a, vec2 b) {
      vec2 pa = p - a;
      vec2 ba = b - a;
      float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.00001), 0.0, 1.0);
      return length(pa - ba * h);
    }

    float quadDistance(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d) {
      float edge = min(
        min(segmentDistance(p, a, b), segmentDistance(p, b, c)),
        min(segmentDistance(p, c, d), segmentDistance(p, d, a))
      );
      float orientation = sign(cross2(b - a, c - a));
      float inside = step(0.0, orientation * cross2(b - a, p - a));
      inside *= step(0.0, orientation * cross2(c - b, p - b));
      inside *= step(0.0, orientation * cross2(d - c, p - c));
      inside *= step(0.0, orientation * cross2(a - d, p - d));
      return mix(edge, -edge, inside);
    }

    float ellipseField(vec2 p, vec2 center, vec2 radius) {
      return 1.0 - length((p - center) / radius);
    }

    float dotGrid(vec2 p, vec2 scale, float radius) {
      vec2 q = p * scale;
      vec2 id = floor(q);
      vec2 f = fract(q) - 0.5;
      f += (vec2(hash21(id), hash21(id + vec2(19.7))) - 0.5) * 0.12;
      float d = length(f);
      return 1.0 - smoothstep(radius, radius + 0.055, d);
    }

    void main() {
      float aspect = u_resolution.x / max(u_resolution.y, 1.0);
      vec2 p = (v_uv - 0.5) * vec2(aspect, 1.72) * 2.0;
      p += u_mouse * vec2(0.035, 0.026);

      float time = u_time;
      vec3 color = vec3(0.0);
      float alpha = 0.0;

      // A restrained field of light anchors the object without a flat backdrop.
      vec2 haloPoint = p - vec2(0.0, -0.28);
      float halo = exp(-dot(haloPoint * vec2(0.72, 1.0), haloPoint * vec2(0.72, 1.0)) * 2.45);
      float haloA = halo * mix(0.105, 0.075, u_light);
      color += u_accent * haloA;
      alpha = max(alpha, haloA * 0.68);

      // Organic signal cloud: overlapping volumes, distorted by slow procedural noise.
      vec2 cp = p - vec2(0.0, 0.57 + 0.022 * sin(time * 0.42));
      float cloudShape = max(
        max(
          ellipseField(cp, vec2(-0.38, -0.04), vec2(0.43, 0.25)),
          ellipseField(cp, vec2(0.00, 0.09), vec2(0.46, 0.32))
        ),
        max(
          ellipseField(cp, vec2(0.38, -0.035), vec2(0.40, 0.25)),
          ellipseField(cp, vec2(-0.14, 0.21), vec2(0.29, 0.22))
        )
      );
      float cloudNoise = fbm(cp * 6.8 + vec2(time * 0.025, -time * 0.018));
      cloudShape += (cloudNoise - 0.48) * 0.16;
      float cloudMask = smoothstep(-0.035, 0.075, cloudShape);
      float cloudDots = dotGrid(p, vec2(79.0, 75.0), 0.23) * cloudMask;
      float cloudFine = dotGrid(p + vec2(0.0015, 0.0), vec2(143.0, 136.0), 0.09) * cloudMask;
      float cloudTone = smoothstep(0.22, 0.82, cloudNoise);
      vec3 cloudColor = mix(u_accent, u_accent2, 0.26 + cloudTone * 0.55);
      float cloudVolume = cloudMask * (0.035 + 0.035 * cloudTone);
      color += cloudColor * cloudVolume;
      color += cloudColor * cloudDots * (0.28 + cloudTone * 0.52);
      color += u_fg * cloudFine * 0.13;
      // Sub-pixel separation is deliberately restrained and stays inside the studio palette.
      float fringeR = dotGrid(p + vec2(0.006, 0.0), vec2(79.0, 75.0), 0.23) * cloudMask;
      float fringeB = dotGrid(p - vec2(0.006, 0.0), vec2(79.0, 75.0), 0.23) * cloudMask;
      color += vec3(u_accent2.r, u_accent.g * 0.34, u_accent2.b) * vec3(fringeR, cloudDots, fringeB) * 0.105;
      alpha = max(alpha, cloudVolume + cloudDots * 0.56 + cloudFine * 0.12);

      // Three planes make a precise isometric core rather than a decorative 3D icon.
      float topD = quadDistance(
        p,
        vec2(-0.91, -0.22), vec2(0.0, 0.19),
        vec2(0.91, -0.22), vec2(0.0, -0.65)
      );
      float leftD = quadDistance(
        p,
        vec2(-0.91, -0.22), vec2(0.0, -0.65),
        vec2(0.0, -1.27), vec2(-0.91, -0.84)
      );
      float rightD = quadDistance(
        p,
        vec2(0.0, -0.65), vec2(0.91, -0.22),
        vec2(0.91, -0.84), vec2(0.0, -1.27)
      );
      float topFace = 1.0 - smoothstep(0.0, 0.018, topD);
      float leftFace = 1.0 - smoothstep(0.0, 0.018, leftD);
      float rightFace = 1.0 - smoothstep(0.0, 0.018, rightD);
      float core = max(topFace, max(leftFace, rightFace));

      float topDots = dotGrid(p, vec2(93.0, 87.0), 0.20) * topFace;
      float sideDots = dotGrid(p, vec2(76.0, 82.0), 0.20) * max(leftFace, rightFace);
      float topScan = 0.5 + 0.5 * sin(p.y * 190.0 + time * 0.7);
      float sideLines = 1.0 - smoothstep(0.035, 0.09, abs(fract((p.x + 0.94) * 38.0) - 0.5));
      float leftTexture = sideLines * leftFace * (0.18 + 0.22 * topScan);
      float rightTexture = sideLines * rightFace * (0.18 + 0.28 * topScan);

      color += u_accent * topFace * 0.12;
      color += u_accent2 * topDots * 0.34;
      color += u_accent * (leftFace * 0.09 + rightFace * 0.12);
      color += u_accent2 * (leftTexture + rightTexture) * 0.55;
      color += u_fg * sideDots * 0.11;
      alpha = max(alpha, core * 0.15 + topDots * 0.28 + sideDots * 0.12);

      // Crisp contour lines, with a slow travelling scan.
      float topEdge = exp(-abs(topD) * 230.0);
      float leftEdge = exp(-abs(leftD) * 220.0);
      float rightEdge = exp(-abs(rightD) * 220.0);
      float edgePulse = 0.72 + 0.28 * sin(time * 0.9 + p.x * 2.4);
      float edges = (topEdge + leftEdge + rightEdge) * edgePulse;
      color += u_accent2 * edges * 0.31;
      alpha = max(alpha, edges * 0.38);

      // Vertical data filaments descend from the core and dissolve into the field.
      float strandX = (p.x + 0.93) * 36.0;
      float strandCell = floor(strandX);
      float strand = 1.0 - smoothstep(0.045, 0.16, abs(fract(strandX) - 0.5));
      float strandNoise = hash21(vec2(strandCell, 8.0));
      float strandPulse = 0.35 + 0.65 * (0.5 + 0.5 * sin(time * 1.25 + strandCell * 0.31 + p.y * 3.8));
      float strandTop = 1.0 - smoothstep(-1.28, -1.18, p.y);
      float strandBottom = smoothstep(-1.82 - strandNoise * 0.18, -1.62 - strandNoise * 0.12, p.y);
      float strandMask = strand * strandTop * strandBottom * step(0.0, 0.94 - abs(p.x));
      float strandFade = (0.18 + 0.82 * strandPulse) * (0.35 + 0.65 * strandNoise);
      float strands = strandMask * strandFade;
      color += u_accent * strands * 0.36;
      color += u_accent2 * strands * 0.13;
      alpha = max(alpha, strands * 0.46);

      // Sparse particles, scan texture and optical falloff complete the signal.
      vec2 dustGrid = p * vec2(35.0, 42.0);
      vec2 dustId = floor(dustGrid);
      float dustPoint = dotGrid(p + vec2(time * 0.0015, 0.0), vec2(35.0, 42.0), 0.045);
      float dust = dustPoint * step(0.82, hash21(dustId + vec2(4.3)));
      float dustFade = smoothstep(-1.95, -0.45, p.y) * (1.0 - smoothstep(1.1, 1.8, abs(p.x)));
      color += u_fg * dust * dustFade * 0.19;

      float sweepY = 0.94 - mod(time * 0.17, 2.5);
      float sweep = exp(-abs(p.y - sweepY) * 68.0) * (cloudMask + core * 0.55);
      color += u_accent2 * sweep * 0.12;
      alpha = max(alpha, sweep * 0.16);

      float scan = 0.975 + 0.025 * sin(gl_FragCoord.y * 0.72);
      float grain = hash21(floor(gl_FragCoord.xy * 0.5) + floor(time * 7.0)) - 0.5;
      color *= scan;
      color += u_accent2 * grain * 0.009 * clamp(alpha, 0.0, 1.0);
      alpha = clamp(max(alpha, dust * dustFade * 0.16), 0.0, 0.94);

      // Keep the stage transparent: the page's original theme remains the true background.
      gl_FragColor = vec4(max(color, vec3(0.0)), alpha);
    }
  \`;

  function compile(type, source) {
    const item = gl.createShader(type);
    gl.shaderSource(item, source);
    gl.compileShader(item);
    if (!gl.getShaderParameter(item, gl.COMPILE_STATUS)) {
      const error = gl.getShaderInfoLog(item);
      gl.deleteShader(item);
      throw new Error(error || "Shader compilation failed");
    }
    return item;
  }

  function makeProgram(vertex, fragment) {
    const program = gl.createProgram();
    const vs = compile(gl.VERTEX_SHADER, vertex);
    const fs = compile(gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(error || "Program link failed");
    }
    return program;
  }

  let program;
  try {
    program = makeProgram(vertexSource, fragmentSource);
  } catch (error) {
    stage.remove();
    host.classList.add("shader-fallback");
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

  function colorVector(value, fallback) {
    const probe = document.createElement("canvas").getContext("2d");
    probe.fillStyle = fallback;
    probe.fillStyle = value || fallback;
    const normalized = probe.fillStyle;
    let parts;
    if (normalized[0] === "#") {
      let hex = normalized.slice(1);
      if (hex.length === 3) hex = hex.split("").map(x => x + x).join("");
      const n = parseInt(hex, 16);
      parts = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    } else {
      const match = normalized.match(/rgba?\(([^)]+)\)/);
      parts = match ? match[1].split(",").slice(0, 3).map(Number) : [167, 139, 250];
    }
    return parts.map(n => Math.max(0, Math.min(1, n / 255)));
  }

  const root = document.documentElement;
  let accent = [0.65, 0.54, 0.98];
  let accent2 = [0.84, 0.80, 1.0];
  let foreground = [0.96, 0.95, 0.97];
  let isLight = 0;

  function syncTheme() {
    const style = getComputedStyle(root);
    accent = colorVector(style.getPropertyValue("--accent"), "#a78bfa");
    accent2 = colorVector(style.getPropertyValue("--accent-2"), "#d7cbff");
    foreground = colorVector(style.getPropertyValue("--fg"), "#f6f5f8");
    isLight = root.dataset.theme === "light" ? 1 : 0;
    draw();
  }

  let width = 1;
  let height = 1;
  let dpr = 1;
  let pointerX = 0;
  let pointerY = 0;
  let time = 0;
  let last = 0;
  let raf = 0;
  let visible = true;
  let ready = false;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function resize() {
    const rect = host.getBoundingClientRect();
    width = Math.max(1, rect.width);
    height = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, width < 500 ? 1.2 : 1.5);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniforms.resolution, canvas.width, canvas.height);
    draw();
  }

  function draw() {
    if (!program || !canvas.width || !canvas.height) return;
    gl.useProgram(program);
    gl.uniform1f(uniforms.time, time);
    gl.uniform2f(uniforms.mouse, pointerX, pointerY);
    gl.uniform1f(uniforms.light, isLight);
    gl.uniform3fv(uniforms.accent, accent);
    gl.uniform3fv(uniforms.accent2, accent2);
    gl.uniform3fv(uniforms.fg, foreground);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    if (!ready) {
      ready = true;
      host.classList.add("shader-ready");
    }
  }

  function frame(now) {
    raf = 0;
    if (!visible || document.hidden) return;
    if (last) time += Math.min(0.04, (now - last) / 1000);
    last = now;
    draw();
    if (!reducedMotion) raf = requestAnimationFrame(frame);
  }

  function wake() {
    if (!raf && visible && !document.hidden && !reducedMotion) {
      raf = requestAnimationFrame(frame);
    } else if (reducedMotion) {
      draw();
    }
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  }

  host.addEventListener("pointermove", event => {
    const rect = host.getBoundingClientRect();
    pointerX = Math.max(-1, Math.min(1, (event.clientX - rect.left) / rect.width * 2 - 1));
    pointerY = Math.max(-1, Math.min(1, 1 - (event.clientY - rect.top) / rect.height * 2));
    if (reducedMotion) draw();
  }, { passive: true });

  host.addEventListener("pointerleave", () => {
    pointerX = 0;
    pointerY = 0;
    if (reducedMotion) draw();
  }, { passive: true });

  new ResizeObserver(resize).observe(host);
  new IntersectionObserver(entries => {
    visible = Boolean(entries[0] && entries[0].isIntersecting);
    if (visible) wake();
    else stop();
  }, { threshold: 0.02 }).observe(host);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
    else wake();
  });

  new MutationObserver(syncTheme).observe(root, {
    attributes: true,
    attributeFilter: ["data-theme"]
  });

  resize();
  syncTheme();
  wake();
})();