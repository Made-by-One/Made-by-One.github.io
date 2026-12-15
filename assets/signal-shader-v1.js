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
      float value = 0.0;
      float amplitude = 0.5;
      mat2 rotation = mat2(1.6, -1.2, 1.2, 1.6);
      for (int i = 0; i < 4; i++) {
        value += noise2(p) * amplitude;
        p = rotation * p;
        amplitude *= 0.5;
      }
      return value;
    }

    float cross2(vec2 a, vec2 b) {
      return a.x * b.y - a.y * b.x;
    }

    vec2 rotate2(vec2 p, float angle) {
      float c = cos(angle);
      float s = sin(angle);
      return mat2(c, -s, s, c) * p;
    }

    float sdEllipse(vec2 p, vec2 radius) {
      return (length(p / radius) - 1.0) * min(radius.x, radius.y);
    }

    float sdSegment(vec2 p, vec2 a, vec2 b) {
      vec2 pa = p - a;
      vec2 ba = b - a;
      float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.00001), 0.0, 1.0);
      return length(pa - ba * h);
    }

    float sdTriangle(vec2 p, vec2 a, vec2 b, vec2 c) {
      float edge = min(
        min(sdSegment(p, a, b), sdSegment(p, b, c)),
        sdSegment(p, c, a)
      );
      float orientation = sign(cross2(b - a, c - a));
      float inside = step(0.0, orientation * cross2(b - a, p - a));
      inside *= step(0.0, orientation * cross2(c - b, p - b));
      inside *= step(0.0, orientation * cross2(a - c, p - c));
      return mix(edge, -edge, inside);
    }

    float sdQuad(vec2 p, vec2 a, vec2 b, vec2 c, vec2 d) {
      float edge = min(
        min(sdSegment(p, a, b), sdSegment(p, b, c)),
        min(sdSegment(p, c, d), sdSegment(p, d, a))
      );
      float orientation = sign(cross2(b - a, c - a));
      float inside = step(0.0, orientation * cross2(b - a, p - a));
      inside *= step(0.0, orientation * cross2(c - b, p - b));
      inside *= step(0.0, orientation * cross2(d - c, p - c));
      inside *= step(0.0, orientation * cross2(a - d, p - d));
      return mix(edge, -edge, inside);
    }

    float dotGrid(vec2 p, vec2 scale, float radius) {
      vec2 cell = p * scale;
      vec2 id = floor(cell);
      vec2 f = fract(cell) - 0.5;
      f += (vec2(hash21(id), hash21(id + vec2(19.7))) - 0.5) * 0.08;
      return 1.0 - smoothstep(radius, radius + 0.055, length(f));
    }

    float catShape(vec2 p) {
      float torso = sdEllipse(rotate2(p - vec2(-0.18, -0.30), -0.13), vec2(0.34, 0.58));
      float haunch = sdEllipse(p - vec2(-0.32, -0.52), vec2(0.30, 0.31));
      float chest = sdEllipse(rotate2(p - vec2(0.03, -0.18), -0.18), vec2(0.23, 0.48));
      float neck = sdEllipse(rotate2(p - vec2(0.12, 0.13), -0.20), vec2(0.18, 0.34));
      float head = sdEllipse(p - vec2(0.22, 0.43), vec2(0.26, 0.25));
      float muzzle = sdEllipse(p - vec2(0.43, 0.34), vec2(0.14, 0.095));
      float earLeft = sdTriangle(p, vec2(0.00, 0.56), vec2(0.075, 0.96), vec2(0.27, 0.63));
      float earRight = sdTriangle(p, vec2(0.25, 0.60), vec2(0.42, 0.90), vec2(0.47, 0.55));
      float tail = sdSegment(p, vec2(-0.34, -0.58), vec2(-0.65, -0.83)) - 0.065;
      return min(min(min(min(torso, haunch), min(chest, neck)), min(head, muzzle)), min(min(earLeft, earRight), tail));
    }

    vec4 catScene(vec2 p, float time) {
      float d = catShape(p);
      float inside = 1.0 - smoothstep(-0.008, 0.014, d);
      float e = 0.008;
      vec2 gradient = vec2(
        catShape(p + vec2(e, 0.0)) - catShape(p - vec2(e, 0.0)),
        catShape(p + vec2(0.0, e)) - catShape(p - vec2(0.0, e))
      );
      vec2 normal = normalize(gradient + vec2(0.0001));
      float light = clamp(0.38 + 0.62 * dot(normal, normalize(vec2(-0.62, 0.78))), 0.0, 1.0);
      float dots = dotGrid(p, vec2(96.0, 90.0), 0.12 + light * 0.065) * inside;
      float microDots = dotGrid(p + vec2(0.002, 0.0), vec2(146.0, 136.0), 0.075) * inside;
      float rim = exp(-abs(d) * 110.0) * inside;
      float halo = exp(-max(d, 0.0) * 5.5) * 0.035;
      float eye = 1.0 - smoothstep(0.012, 0.026, length(p - vec2(0.34, 0.45)));
      float nose = 1.0 - smoothstep(0.008, 0.018, length(p - vec2(0.53, 0.34)));
      float whiskers = exp(-sdSegment(p, vec2(0.43, 0.32), vec2(0.68, 0.28)) * 150.0)
                     + exp(-sdSegment(p, vec2(0.43, 0.35), vec2(0.68, 0.39)) * 150.0);
      vec3 dotsColor = mix(u_accent, u_accent2, 0.2 + light * 0.62);
      dotsColor = mix(dotsColor, u_fg, smoothstep(0.72, 1.0, light) * 0.2);
      vec3 color = dotsColor * dots * (0.32 + light * 0.72);
      color += u_accent2 * microDots * 0.12;
      color += u_accent2 * rim * 0.18;
      color += u_accent * halo;
      color += u_fg * (eye * 0.8 + nose * 0.5 + whiskers * 0.12);
      float dust = dotGrid(p + vec2(time * 0.001, 0.0), vec2(42.0, 38.0), 0.045);
      dust *= step(0.83, hash21(floor(p * vec2(42.0, 38.0)) + vec2(7.0)));
      color += u_accent2 * dust * 0.13;
      float alpha = clamp(dots * (0.38 + light * 0.5) + microDots * 0.1 + rim * 0.2 + halo + eye * 0.7 + nose * 0.45 + whiskers * 0.08 + dust * 0.12, 0.0, 0.94);
      return vec4(color, alpha);
    }

    vec4 cubeScene(vec2 p, float time) {
      float topD = sdQuad(p, vec2(-0.70, 0.06), vec2(0.0, 0.40), vec2(0.70, 0.06), vec2(0.0, -0.30));
      float leftD = sdQuad(p, vec2(-0.70, 0.06), vec2(0.0, -0.30), vec2(0.0, -0.88), vec2(-0.70, -0.52));
      float rightD = sdQuad(p, vec2(0.0, -0.30), vec2(0.70, 0.06), vec2(0.70, -0.52), vec2(0.0, -0.88));
      float topFace = 1.0 - smoothstep(0.0, 0.016, topD);
      float leftFace = 1.0 - smoothstep(0.0, 0.016, leftD);
      float rightFace = 1.0 - smoothstep(0.0, 0.016, rightD);
      float topDots = dotGrid(p, vec2(96.0, 88.0), 0.16) * topFace;
      float sideDots = dotGrid(p, vec2(80.0, 88.0), 0.15) * max(leftFace, rightFace);
      float topScan = 0.5 + 0.5 * sin(p.y * 190.0 + time * 0.75);
      float sideLines = 1.0 - smoothstep(0.035, 0.095, abs(fract((p.x + 0.72) * 42.0) - 0.5));
      float sideTexture = sideLines * max(leftFace, rightFace) * (0.18 + 0.25 * topScan);

      float plumeD = min(
        sdEllipse(p - vec2(-0.12, 0.62), vec2(0.53, 0.34)),
        sdEllipse(p - vec2(0.28, 0.54), vec2(0.42, 0.28))
      );
      float plumeNoise = fbm(p * 5.5 + vec2(time * 0.025, -time * 0.018));
      float plume = 1.0 - smoothstep(-0.08, 0.12, plumeD + (plumeNoise - 0.5) * 0.18);
      plume *= smoothstep(0.28, 0.5, p.y + 0.25);
      float plumeDots = dotGrid(p, vec2(102.0, 92.0), 0.12 + plumeNoise * 0.035) * plume;

      float strandX = (p.x + 0.70) * 48.0;
      float strandCell = floor(strandX);
      float strand = 1.0 - smoothstep(0.025, 0.11, abs(fract(strandX) - 0.5));
      float strandY = smoothstep(-1.62, -1.36, p.y) * (1.0 - smoothstep(-0.98, -0.78, p.y));
      float strandNoise = hash21(vec2(strandCell, 8.0));
      float strandPulse = 0.3 + 0.7 * (0.5 + 0.5 * sin(time * 1.2 + strandCell * 0.31 + p.y * 4.0));
      float strands = strand * strandY * step(abs(p.x), 0.73) * strandPulse * (0.25 + 0.75 * strandNoise);

      float edges = exp(-abs(topD) * 220.0) + exp(-abs(leftD) * 210.0) + exp(-abs(rightD) * 210.0);
      vec3 color = u_accent * (topFace * 0.12 + leftFace * 0.10 + rightFace * 0.13);
      color += u_accent2 * topDots * 0.38;
      color += u_fg * sideDots * 0.13;
      color += u_accent2 * sideTexture * 0.55;
      color += mix(u_accent, u_accent2, plumeNoise) * (plume * 0.04 + plumeDots * 0.48);
      color += u_accent * strands * 0.38 + u_accent2 * strands * 0.15;
      color += u_accent2 * edges * (0.22 + 0.06 * sin(time));
      float halo = exp(-dot(p - vec2(0.0, -0.12), p - vec2(0.0, -0.12)) * 2.8) * 0.07;
      color += u_accent * halo;
      float alpha = clamp(topFace * 0.16 + leftFace * 0.14 + rightFace * 0.15 + topDots * 0.3 + sideDots * 0.12 + sideTexture * 0.15 + plume * 0.08 + plumeDots * 0.35 + strands * 0.42 + edges * 0.25 + halo, 0.0, 0.92);
      return vec4(color, alpha);
    }

    float birdShape(vec2 p) {
      float body = sdEllipse(rotate2(p - vec2(-0.02, -0.08), 0.10), vec2(0.25, 0.11));
      float head = sdEllipse(p - vec2(0.25, 0.16), vec2(0.12, 0.13));
      float beak = sdTriangle(p, vec2(0.34, 0.20), vec2(0.56, 0.15), vec2(0.34, 0.10));
      float nearWing = sdEllipse(rotate2(p - vec2(-0.27, 0.24), 0.68), vec2(0.43, 0.12));
      float farWing = sdEllipse(rotate2(p - vec2(0.38, 0.02), -0.06), vec2(0.48, 0.095));
      float tail = sdTriangle(p, vec2(-0.18, -0.04), vec2(-0.62, -0.22), vec2(-0.31, -0.30));
      float legs = sdSegment(p, vec2(0.02, -0.16), vec2(-0.02, -0.34)) - 0.022;
      return min(min(min(body, head), min(beak, nearWing)), min(farWing, min(tail, legs)));
    }

    vec4 birdScene(vec2 p, float time) {
      float pixelSize = 112.0;
      vec2 pixelPoint = (floor(p * pixelSize) + 0.5) / pixelSize;
      float d = birdShape(pixelPoint);
      float mask = 1.0 - smoothstep(-0.006, 0.012, d);
      float dots = dotGrid(p, vec2(112.0, 112.0), 0.13) * mask;
      float micro = dotGrid(p, vec2(168.0, 168.0), 0.07) * mask;
      float fringeA = 1.0 - smoothstep(-0.006, 0.02, birdShape(p + vec2(0.012, 0.0)));
      float fringeB = 1.0 - smoothstep(-0.006, 0.02, birdShape(p - vec2(0.012, 0.0)));
      float row = floor(p.y * 72.0);
      float rowSeed = hash21(vec2(row, 5.0));
      float scan = 1.0 - smoothstep(0.0, 0.018, abs(fract(p.y * 72.0 + rowSeed * 0.18) - 0.5));
      float streakLength = smoothstep(-0.12, 0.18, p.x) * (1.0 - smoothstep(0.52 + rowSeed * 0.55, 1.25, p.x));
      float streaks = scan * step(0.62, rowSeed) * streakLength;
      float pulse = 0.8 + 0.2 * sin(time * 1.3 + row * 0.08);
      vec3 color = u_fg * mask * 0.62;
      color += u_accent2 * dots * 0.36;
      color += u_accent * micro * 0.12;
      color += u_accent2 * fringeA * 0.075;
      color += u_accent * fringeB * 0.065;
      color += mix(u_accent, u_accent2, rowSeed) * streaks * pulse * 0.3;
      float alpha = clamp(mask * 0.65 + dots * 0.24 + micro * 0.1 + max(fringeA, fringeB) * 0.06 + streaks * 0.16, 0.0, 0.92);
      return vec4(color, alpha);
    }

    vec4 cloudScene(vec2 p, float time) {
      float baseShape = min(
        min(sdEllipse(p - vec2(-0.46, 0.02), vec2(0.48, 0.24)), sdEllipse(p - vec2(-0.08, 0.18), vec2(0.48, 0.34))),
        min(sdEllipse(p - vec2(0.36, 0.10), vec2(0.50, 0.25)), sdEllipse(p - vec2(0.03, -0.02), vec2(0.70, 0.18)))
      );
      float broadNoise = fbm(p * 4.2 + vec2(time * 0.018, time * 0.008));
      float fineNoise = fbm(p * 12.0 + vec2(-time * 0.026, time * 0.012));
      float cloudD = baseShape + (broadNoise - 0.5) * 0.20 + (fineNoise - 0.5) * 0.045;
      float mask = 1.0 - smoothstep(-0.045, 0.07, cloudD);
      float density = clamp(0.35 + broadNoise * 0.48 + fineNoise * 0.17, 0.0, 1.0);
      float dots = dotGrid(p, vec2(112.0, 84.0), 0.105 + density * 0.055) * mask;
      float fineDots = dotGrid(p + vec2(0.002, 0.0), vec2(164.0, 124.0), 0.07) * mask;
      float edge = exp(-abs(cloudD) * 52.0) * mask;
      vec3 cloudColor = mix(u_accent, u_accent2, 0.24 + density * 0.54);
      cloudColor = mix(cloudColor, u_fg, smoothstep(0.76, 1.0, density) * 0.3);
      vec3 color = cloudColor * dots * 0.62 + u_fg * fineDots * 0.11;
      color += u_accent2 * edge * 0.12;
      float halo = exp(-max(cloudD, 0.0) * 4.2) * 0.035;
      color += u_accent * halo;
      float alpha = clamp(mask * 0.045 + dots * 0.7 + fineDots * 0.11 + edge * 0.1 + halo, 0.0, 0.9);
      return vec4(color, alpha);
    }

    void main() {
      float aspect = u_resolution.x / max(u_resolution.y, 1.0);
      vec2 p = (v_uv - 0.5) * vec2(aspect, 1.0) * 2.0;
      p += u_mouse * vec2(0.035, 0.025);
      float phase = u_time / 8.5;
      float sceneIndex = mod(floor(phase), 4.0);
      float transition = smoothstep(0.78, 0.98, fract(phase));

      vec4 currentScene;
      if (sceneIndex < 0.5) {
        currentScene = catScene(p, u_time);
      } else if (sceneIndex < 1.5) {
        currentScene = cubeScene(p, u_time);
      } else if (sceneIndex < 2.5) {
        currentScene = birdScene(p, u_time);
      } else {
        currentScene = cloudScene(p, u_time);
      }

      vec4 nextScene = currentScene;
      if (transition > 0.001) {
        if (sceneIndex < 0.5) {
          nextScene = cubeScene(p, u_time);
        } else if (sceneIndex < 1.5) {
          nextScene = birdScene(p, u_time);
        } else if (sceneIndex < 2.5) {
          nextScene = cloudScene(p, u_time);
        } else {
          nextScene = catScene(p, u_time);
        }
      }

      vec4 artwork = mix(currentScene, nextScene, transition);
      float themeFactor = mix(1.0, 0.78, u_light);
      vec3 color = artwork.rgb * themeFactor;
      float scanline = 0.985 + 0.015 * sin(gl_FragCoord.y * 0.8);
      color *= scanline;
      gl_FragColor = vec4(max(color, vec3(0.0)), artwork.a);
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

  function makeProgram(vertex, fragment) {
    const program = gl.createProgram();
    const vertexShader = compile(gl.VERTEX_SHADER, vertex);
    const fragmentShader = compile(gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);
    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);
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

  const colorProbe = document.createElement("canvas").getContext("2d");
  function colorVector(value, fallback) {
    colorProbe.fillStyle = fallback;
    colorProbe.fillStyle = value || fallback;
    const normalized = colorProbe.fillStyle;
    let channels;
    if (normalized[0] === "#") {
      let hex = normalized.slice(1);
      if (hex.length === 3) hex = hex.split("").map(channel => channel + channel).join("");
      const number = parseInt(hex, 16);
      channels = [(number >> 16) & 255, (number >> 8) & 255, number & 255];
    } else {
      const match = normalized.match(/rgba?\(([^)]+)\)/);
      channels = match ? match[1].split(",").slice(0, 3).map(Number) : [167, 139, 250];
    }
    return channels.map(channel => Math.max(0, Math.min(1, channel / 255)));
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
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    dpr = Math.min(window.devicePixelRatio || 1, width < 500 ? 1.15 : 1.45);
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
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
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