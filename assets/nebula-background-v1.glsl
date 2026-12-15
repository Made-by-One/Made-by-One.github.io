#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uPointer;
uniform vec2 uPointerVelocity;
uniform float uPointerActive;
uniform vec2 uWakePosition;
uniform float uWakeStrength;
uniform float uLightTheme;
uniform vec2 uSceneOffset;

const int VOLUME_STEPS = 12;

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 gradient2(vec2 p) {
    float angle = hash12(p) * 6.28318530718;
    return vec2(cos(angle), sin(angle));
}

float perlin(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

    float a = dot(gradient2(i + vec2(0.0, 0.0)), f - vec2(0.0, 0.0));
    float b = dot(gradient2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
    float c = dot(gradient2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
    float d = dot(gradient2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));

    return 0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    mat2 rot = mat2(1.62, -1.18, 1.18, 1.62);

    for (int i = 0; i < 5; i++) {
        value += amplitude * perlin(p);
        p = rot * p + 0.17;
        amplitude *= 0.52;
    }
    return value;
}

vec2 rotate2(vec2 p, float angle) {
    float s = sin(angle);
    float c = cos(angle);
    return mat2(c, -s, s, c) * p;
}

float dotField(vec2 pixel, float density) {
    vec2 grid = pixel / 5.2;
    vec2 local = fract(grid) - 0.5;
    vec2 cell = floor(grid);

    float cellRandom = hash12(cell);
    float radius = mix(0.105, 0.405, smoothstep(0.04, 0.72, density));
    float dotShape = 1.0 - smoothstep(radius, radius + 0.075, length(local));
    float visibility = smoothstep(0.075, 0.28, density);

    return dotShape * visibility * mix(0.36, 1.0, cellRandom);
}

float densityField(
    vec2 p,
    float z,
    vec2 pointer,
    vec2 pointerVelocity,
    vec2 wakePosition,
    float wakeStrength,
    out float bandHint,
    out vec2 particleSpace
) {
    float t = uTime;
    float depthBias = 1.0 - z;

    vec2 q = vec2(
        fbm(p * (2.05 + z * 0.25) + vec2(0.0, t * (0.11 - z * 0.02))),
        fbm(p * (2.00 + z * 0.35) + vec2(5.2 + z * 2.0, -t * (0.09 + z * 0.015)))
    );

    vec2 r = vec2(
        fbm(p * (3.1 - z * 0.35) + 2.15 * q + vec2(1.7, t * (0.16 - z * 0.03))),
        fbm(p * (3.0 - z * 0.20) + 2.15 * q + vec2(8.3, -t * (0.13 + z * 0.02)))
    );

    vec2 warped = p
        + (q - 0.5) * mix(vec2(0.90, 0.70), vec2(0.45, 0.33), z)
        + (r - 0.5) * mix(0.24, 0.10, z);

    // Pseudo 3D curl: farther layers rotate slightly differently to create volume.
    vec2 vortexCenter = vec2(0.09, -0.01);
    vec2 vortexVec = warped - vortexCenter;
    float vortexRadius = length(vortexVec);
    float vortexNoise = fbm(vortexVec * (1.65 + z * 0.7) + vec2(t * 0.06, -t * 0.05));
    float vortexAngle = (0.18 + (vortexNoise - 0.5) * 0.16) * exp(-vortexRadius * vortexRadius * (1.5 - z * 0.35));
    warped = vortexCenter + rotate2(vortexVec, vortexAngle * (0.85 + depthBias * 0.35));

    // Gentle local response to cursor movement. Velocity is in normalized
    // screen units per second; its influence is deliberately small and bounded.
    vec2 rel = warped - pointer;
    float ptrDist2 = dot(rel, rel);
    float influence = exp(-ptrDist2 * mix(5.2, 3.8, z)) * uPointerActive;
    float pointerSpeed = min(length(pointerVelocity), 1.8);
    vec2 velocityDirection = pointerVelocity / max(length(pointerVelocity), 0.001);
    vec2 radial = rel / max(length(rel), 0.001);
    vec2 tangent = vec2(-radial.y, radial.x);
    float tangentialMotion = dot(velocityDirection, tangent);

    warped += velocityDirection * pointerSpeed * influence * 0.0035;
    warped += tangent * tangentialMotion * pointerSpeed * influence * 0.009;

    // A soft after-wake remains behind the cursor and fades like diffusion.
    vec2 wakeRel = warped - wakePosition;
    float wakeFalloff = exp(-dot(wakeRel, wakeRel) * 8.0) * wakeStrength;
    vec2 wakeTangent = normalize(vec2(-wakeRel.y, wakeRel.x) + vec2(0.0001));
    warped += wakeTangent * wakeFalloff * 0.022;
    warped -= wakeRel * wakeFalloff * 0.008;

    particleSpace = warped;
    float broadNoise = fbm(warped * (3.55 + z * 0.65) + vec2(t * 0.05, -t * 0.04));
    float fineNoise = fbm(warped * (8.1 + z * 1.4) + vec2(-t * 0.12, t * 0.095));
    float microNoise = perlin(warped * (22.0 + z * 5.0) + vec2(t * 0.20, -t * 0.16));

    // The familiar diagonal silhouette, but layered across depth.
    float spine = warped.y
        - 0.105 * sin(warped.x * 3.1 - t * 0.22 + z * 0.8)
        - 0.042 * sin(warped.x * 7.7 + t * 0.13 - z * 1.2)
        - mix(0.22, 0.15, z) * warped.x
        - (q.y - 0.5) * mix(0.20, 0.12, z);

    float mainBand = exp(-spine * spine * mix(5.0, 7.0, z))
        * exp(-warped.x * warped.x * mix(0.52, 0.72, z));

    float branchDistanceA = (
        warped.y - (
            0.17 * sin(warped.x * 2.35 + t * 0.16 + z)
            + 0.11 * warped.x + 0.17
        )
    ) / mix(0.125, 0.08, z);
    float branchAlongA = (warped.x - 0.16) / mix(0.62, 0.45, z);
    float branchA = exp(-branchDistanceA * branchDistanceA) * exp(-branchAlongA * branchAlongA);

    float branchDistanceB = (
        warped.y - (
            -0.13 * sin(warped.x * 3.0 - t * 0.14 - z)
            + 0.06 * warped.x - 0.14
        )
    ) / mix(0.10, 0.06, z);
    float branchAlongB = (warped.x + 0.22) / mix(0.50, 0.38, z);
    float branchB = exp(-branchDistanceB * branchDistanceB) * exp(-branchAlongB * branchAlongB);

    float turbulence = smoothstep(0.22, 0.80, broadNoise * 0.62 + fineNoise * 0.38);
    float tornEdge = 0.50 + 0.50 * smoothstep(0.18, 0.84, fineNoise + (microNoise - 0.5) * 0.42);

    float density = mainBand * turbulence * tornEdge;
    density += branchA * smoothstep(0.30, 0.80, fineNoise) * 0.40;
    density += branchB * smoothstep(0.26, 0.76, broadNoise) * 0.28;

    // Bright knots give the illusion of thicker front-facing volume.
    float knotA = exp(-dot(warped - vec2(-0.22, 0.02), warped - vec2(-0.22, 0.02)) / mix(0.030, 0.018, z));
    float knotB = exp(-dot(warped - vec2(0.08, -0.01), warped - vec2(0.08, -0.01)) / mix(0.028, 0.016, z));
    float knotC = exp(-dot(warped - vec2(0.48, 0.10), warped - vec2(0.48, 0.10)) / mix(0.040, 0.022, z));
    float cores = (knotA + knotB * 0.90 + knotC * 0.72) * mainBand * mix(0.14, 0.26, depthBias);
    density += cores;

    bandHint = clamp(mainBand, 0.0, 1.0);
    return clamp(density, 0.0, 1.0);
}

void main() {
    vec2 pixel = gl_FragCoord.xy;
    vec2 uv = pixel / uResolution;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

    vec2 pointer = (uPointer - 0.5) * vec2(aspect, 1.0);
    vec2 pointerVelocity = uPointerVelocity * vec2(aspect, 1.0);
    vec2 wakePosition = (uWakePosition - 0.5) * vec2(aspect, 1.0);

    float accum = 0.0;
    float alpha = 0.0;
    float frontDensity = 0.0;
    float midDensity = 0.0;
    float bandHintFront = 0.0;
    float bandHintMid = 0.0;
    vec2 frontGrid = pixel;
    vec2 midGrid = pixel;

    for (int i = 0; i < VOLUME_STEPS; i++) {
        float z = float(i) / float(VOLUME_STEPS - 1);
        float depth = 1.0 - z;

        vec2 sampleP = p;
        sampleP *= mix(1.16, 0.72, z);
        sampleP += vec2(-0.08 * z, 0.03 * z);

        // Layer parallax makes the fog feel spatial rather than flat.
        // Tiny depth parallax only; cursor velocity is not injected as a
        // frame-to-frame positional offset (that was causing the jelly wobble).
        sampleP += pointer * (0.015 * depth);
        vec2 cameraShift = uSceneOffset * mix(1.0, 0.18, z);
        sampleP += cameraShift;

        float bandHint = 0.0;
        vec2 particleSpace;
        float d = densityField(
            sampleP, z, pointer * mix(1.16, 0.72, z) + vec2(-0.08*z,0.03*z) + cameraShift + pointer*(0.015*depth), pointerVelocity,
            wakePosition * mix(1.16, 0.72, z) + vec2(-0.08*z,0.03*z) + cameraShift + pointer*(0.015*depth), uWakeStrength, bandHint, particleSpace
        );

        // The lattice lives in the same moving material coordinates as the fog.
        // Keep the original nominal pitch and use a restrained amount of local
        // deformation to avoid folding or stretching the individual dots.
        vec2 lattice = pixel + (cameraShift + pointer*(0.015*depth)
            + (particleSpace-sampleP)*0.32) * uResolution.y / mix(1.16,0.72,z);

        float weight = mix(0.15, 0.045, z);
        accum += d * weight * (1.0 - alpha);
        alpha += d * mix(0.12, 0.045, z) * (1.0 - alpha);

        if (i == 1) {
            frontGrid = lattice;
            frontDensity = d;
            bandHintFront = bandHint;
        }
        if (i == 5) {
            midGrid = lattice;
            midDensity = d;
            bandHintMid = bandHint;
        }
    }

    float volume = clamp(accum, 0.0, 1.0);
    float front = max(frontDensity, volume * 0.75);
    float densityForDots = mix(front, volume, 0.45);

    // Stronger soft body behind the dots = more 3D volume.
    float haze = pow(volume, 1.18) * 0.28 + pow(midDensity, 1.35) * 0.10;

    float dots = dotField(frontGrid, densityForDots);
    float dotsFine = dotField(midGrid + vec2(1.6, -0.9), densityForDots * 0.52) * 0.18;

    vec2 starCell = floor(midGrid / 3.1);
    float starSeed = hash12(starCell);
    float stars = step(0.992, starSeed)
        * smoothstep(0.18, 0.72, densityForDots) * 0.55;

    vec2 materialUV = frontGrid / uResolution;
    float cloudLineY = 0.52 + 0.16 * (materialUV.x-0.5)*aspect;
    float streakCarrier = max(bandHintFront, bandHintMid) * smoothstep(0.14, 0.48, volume);

    float columnId = floor(frontGrid.x / 7.0);
    float columnSeed = hash12(vec2(columnId, 17.4));
    float columnX = (columnId + 0.5) * 7.0;
    float columnWidth = 0.36 + columnSeed * 0.78;
    float columnDelta = (frontGrid.x - columnX) / columnWidth;
    float columnLine = exp(-columnDelta * columnDelta);

    float columnStart = cloudLineY + 0.01 + hash12(vec2(columnId, 4.1)) * 0.045;
    float columnEnd = columnStart + 0.12 + hash12(vec2(columnId, 9.7)) * 0.18;
    float columnMask = smoothstep(columnStart, columnStart + 0.05, materialUV.y)
        * (1.0 - smoothstep(columnEnd - 0.05, columnEnd, materialUV.y));

    float columnPulse = 0.50 + 0.50 * sin(uTime * 1.4 + columnId * 0.17);
    float streakZone = smoothstep(0.26, 0.40, uv.x) * (1.0 - smoothstep(0.85, 0.95, uv.x));

    float streaks = columnLine * columnMask * streakZone
        * streakCarrier * columnPulse;
    streaks *= step(0.60, columnSeed);

    float rowId = floor(pixel.y / 2.0);
    float rowSeed = hash12(vec2(rowId, 31.7) + floor(uTime * 1.6));
    float rowY = (rowId + 0.5) * 2.0;
    float rowLine = 1.0 - smoothstep(0.35, 1.15, abs(pixel.y - rowY));

    float glitchStart = 0.22 + hash12(vec2(rowId, 6.3)) * 0.58;
    float glitchLength = 0.025 + hash12(vec2(rowId, 12.8)) * 0.085;
    float glitchSegment = smoothstep(glitchStart, glitchStart + 0.008, uv.x)
        * (1.0 - smoothstep(glitchStart + glitchLength - 0.008, glitchStart + glitchLength, uv.x));
    float glitch = rowLine * glitchSegment * step(0.997, rowSeed) * 0.34;

    float scanlines = 0.955 + 0.045 * sin(pixel.y * 1.18);
    float grain = hash12(pixel + floor(uTime * 8.0)) - 0.5;
    float vignette = 1.0 - smoothstep(0.26, 1.18, length(p * vec2(0.78, 1.10)));

    float luminance = 0.0;
    luminance += haze;
    luminance += dots * 0.92;
    luminance += dotsFine;
    luminance += stars;
    luminance += streaks * 0.34;
    luminance += glitch;
    luminance *= scanlines * vignette;
    luminance += grain * 0.006;
    luminance = pow(clamp(luminance, 0.0, 0.96), 0.88);

    float monochrome = mix(luminance, 1.0 - luminance, uLightTheme);
    gl_FragColor = vec4(vec3(monochrome), 1.0);
}