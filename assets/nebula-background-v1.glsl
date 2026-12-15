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

const int VOLUME_STEPS = 6;

float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}

vec2 gradient2(vec2 p) {
    float a = hash12(p) * 6.28318530718;
    return vec2(cos(a), sin(a));
}

// Gradient Perlin noise with quintic interpolation.
float perlin(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);

    float a = dot(gradient2(i), f);
    float b = dot(gradient2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
    float c = dot(gradient2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
    float d = dot(gradient2(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));

    return clamp(0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y), 0.0, 1.0);
}

float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    mat2 rotation = mat2(1.62, -1.18, 1.18, 1.62);

    for (int i = 0; i < 3; i++) {
        value += amplitude * perlin(p);
        p = rotation * p + 0.13;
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

    float randomCell = hash12(cell);
    float radius = mix(0.105, 0.405, smoothstep(0.04, 0.72, density));
    float shape = 1.0 - smoothstep(radius, radius + 0.075, length(local));
    float visibility = smoothstep(0.075, 0.28, density);

    return shape * visibility * mix(0.36, 1.0, randomCell);
}

float densityField(
    vec2 p,
    float z,
    vec2 pointer,
    vec2 pointerVelocity,
    vec2 wakePosition,
    float wakeStrength,
    out float bandHint
) {
    float t = uTime;
    float depthBias = 1.0 - z;

    // Layer-specific Perlin warping creates parallax and actual depth variation.
    vec2 q = vec2(
        fbm(p * (2.05 + z * 0.22) + vec2(0.0, t * 0.105)),
        fbm(p * (2.00 + z * 0.28) + vec2(5.2 + z * 1.8, -t * 0.09))
    );

    vec2 r = vec2(
        fbm(p * (3.0 - z * 0.25) + 2.0 * q + vec2(1.7, t * 0.145)),
        fbm(p * (2.95 - z * 0.16) + 2.0 * q + vec2(8.3, -t * 0.12))
    );

    vec2 warped = p
        + (q - 0.5) * mix(vec2(0.88, 0.66), vec2(0.46, 0.34), z)
        + (r - 0.5) * mix(0.22, 0.095, z);

    // Restrained background vortex: the cloud curls, it never becomes a ribbon.
    vec2 vortexCenter = vec2(0.08, -0.015);
    vec2 vortexVector = warped - vortexCenter;
    float vortexRadius = length(vortexVector);
    float vortexNoise = fbm(vortexVector * 1.65 + vec2(t * 0.055, -t * 0.045));
    float vortexAngle = (0.155 + (vortexNoise - 0.5) * 0.10)
        * exp(-vortexRadius * vortexRadius * 1.4)
        * (0.84 + depthBias * 0.25);
    warped = vortexCenter + rotate2(vortexVector, vortexAngle);

    // Low-amplitude cursor advection. No frame-by-frame position kick.
    vec2 relative = warped - pointer;
    float distanceSquared = dot(relative, relative);
    float influence = exp(-distanceSquared * 5.0) * uPointerActive;
    float speed = min(length(pointerVelocity), 1.8);
    vec2 direction = pointerVelocity / max(length(pointerVelocity), 0.001);
    vec2 radial = relative / max(length(relative), 0.001);
    vec2 tangent = vec2(-radial.y, radial.x);
    float tangentialMotion = dot(direction, tangent);

    warped += direction * speed * influence * 0.0032;
    warped += tangent * tangentialMotion * speed * influence * 0.007;

    // A soft wake diffuses behind the cursor and fades instead of wobbling.
    vec2 wakeVector = warped - wakePosition;
    float wake = exp(-dot(wakeVector, wakeVector) * 7.5) * wakeStrength;
    vec2 wakeTangent = normalize(vec2(-wakeVector.y, wakeVector.x) + vec2(0.0001));
    warped += wakeTangent * wake * 0.015;
    warped -= wakeVector * wake * 0.005;

    float broadNoise = fbm(warped * (3.55 + z * 0.45) + vec2(t * 0.05, -t * 0.04));
    float fineNoise = fbm(warped * (8.0 + z * 1.0) + vec2(-t * 0.11, t * 0.09));
    float microNoise = perlin(warped * (21.0 + z * 4.0) + vec2(t * 0.18, -t * 0.15));

    // Organic diagonal cloud silhouette retained from the earlier successful pass.
    float spine = warped.y
        - 0.108 * sin(warped.x * 3.1 - t * 0.20 + z * 0.7)
        - 0.043 * sin(warped.x * 7.6 + t * 0.12 - z)
        - mix(0.20, 0.145, z) * warped.x
        - (q.y - 0.5) * mix(0.19, 0.11, z);

    float mainBand = exp(-spine * spine * mix(5.1, 6.8, z))
        * exp(-warped.x * warped.x * mix(0.54, 0.70, z));

    float branchAOffset = warped.y
        - (0.16 * sin(warped.x * 2.3 + t * 0.15 + z * 0.8)
        + 0.11 * warped.x + 0.16);
    float branchA = exp(-branchAOffset * branchAOffset / 0.015)
        * exp(-pow((warped.x - 0.16) / 0.56, 2.0));

    float branchBOffset = warped.y
        - (-0.13 * sin(warped.x * 2.9 - t * 0.13 - z * 0.7)
        + 0.06 * warped.x - 0.14);
    float branchB = exp(-branchBOffset * branchBOffset / 0.012)
        * exp(-pow((warped.x + 0.21) / 0.46, 2.0));

    float turbulence = smoothstep(0.22, 0.78, broadNoise * 0.64 + fineNoise * 0.36);
    float tornEdge = 0.48 + 0.52 * smoothstep(
        0.18, 0.82, fineNoise + (microNoise - 0.5) * 0.38
    );

    float density = mainBand * turbulence * tornEdge;
    density += branchA * smoothstep(0.30, 0.78, fineNoise) * 0.38;
    density += branchB * smoothstep(0.27, 0.75, broadNoise) * 0.28;

    // Small bright knots, kept soft so the cloud remains airy.
    vec2 k1 = warped - vec2(-0.22, 0.02);
    vec2 k2 = warped - vec2(0.08, -0.015);
    vec2 k3 = warped - vec2(0.48, 0.10);
    float knots = exp(-dot(k1, k1) / 0.032)
        + exp(-dot(k2, k2) / 0.029) * 0.82
        + exp(-dot(k3, k3) / 0.043) * 0.65;
    density += knots * mainBand * 0.12 * depthBias;

    bandHint = clamp(mainBand, 0.0, 1.0);
    return clamp(density, 0.0, 1.0);
}

void main() {
    vec2 pixel = gl_FragCoord.xy;
    vec2 uv = pixel / uResolution;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    float ink = mix(1.0, 0.0, uLightTheme);
    if (uv.x < 0.20 || uv.y < 0.07 || uv.y > 0.95) {
        gl_FragColor = vec4(vec3(ink), 0.0);
        return;
    }

    // Shift the nebula slightly right so it lives behind the composition,
    // leaving the left side quieter for headings and copy.
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
    p.x -= 0.17;

    vec2 pointer = (uPointer - 0.5) * vec2(aspect, 1.0);
    pointer.x -= 0.17;
    vec2 pointerVelocity = uPointerVelocity * vec2(aspect, 1.0);
    vec2 wakePosition = (uWakePosition - 0.5) * vec2(aspect, 1.0);
    wakePosition.x -= 0.17;

    float accumulated = 0.0;
    float opacity = 0.0;
    float frontDensity = 0.0;
    float middleDensity = 0.0;
    float frontBand = 0.0;
    float middleBand = 0.0;

    for (int i = 0; i < VOLUME_STEPS; i++) {
        float z = float(i) / float(VOLUME_STEPS - 1);
        float depth = 1.0 - z;

        vec2 samplePoint = p * mix(1.14, 0.76, z);
        samplePoint += vec2(-0.075 * z, 0.028 * z);
        samplePoint += pointer * (0.012 * depth);

        float bandHint = 0.0;
        float density = densityField(
            samplePoint, z, pointer, pointerVelocity,
            wakePosition, uWakeStrength, bandHint
        );

        float weight = mix(0.135, 0.047, z);
        accumulated += density * weight * (1.0 - opacity);
        opacity += density * mix(0.105, 0.038, z) * (1.0 - opacity);

        if (i == 1) {
            frontDensity = density;
            frontBand = bandHint;
        }
        if (i == 4) {
            middleDensity = density;
            middleBand = bandHint;
        }
    }

    float volume = clamp(accumulated, 0.0, 1.0);
    float dotDensity = mix(max(frontDensity, volume * 0.72), volume, 0.46);

    float haze = pow(volume, 1.18) * 0.25
        + pow(middleDensity, 1.30) * 0.075;

    float dots = dotField(pixel, dotDensity);
    float fineDots = dotField(pixel + vec2(1.4, -0.8), dotDensity * 0.50) * 0.14;

    vec2 particleCell = floor(pixel / 3.1);
    float particleSeed = hash12(particleCell + floor(uTime * 0.38));
    float particles = step(0.993, particleSeed)
        * smoothstep(0.16, 0.68, dotDensity) * 0.48;

    // Thin vertical streaks rise from brighter parts of the cloud.
    float columnId = floor(pixel.x / 7.0);
    float columnSeed = hash12(vec2(columnId, 17.4));
    float columnX = (columnId + 0.5) * 7.0;
    float columnDelta = (pixel.x - columnX) / (0.38 + columnSeed * 0.78);
    float columnLine = exp(-columnDelta * columnDelta);

    float cloudLineY = 0.52 + 0.16 * p.x;
    float columnStart = cloudLineY + 0.012 + hash12(vec2(columnId, 4.1)) * 0.04;
    float columnEnd = columnStart + 0.12 + hash12(vec2(columnId, 9.7)) * 0.19;
    float columnMask = smoothstep(columnStart, columnStart + 0.05, uv.y)
        * (1.0 - smoothstep(columnEnd - 0.05, columnEnd, uv.y));

    float pulse = 0.55 + 0.45 * sin(uTime * 1.25 + columnId * 0.17);
    float streakZone = smoothstep(0.28, 0.42, uv.x)
        * (1.0 - smoothstep(0.84, 0.94, uv.x));
    float streakCarrier = max(frontBand, middleBand)
        * smoothstep(0.12, 0.46, volume);
    float streaks = columnLine * columnMask * streakZone
        * streakCarrier * pulse * step(0.60, columnSeed);

    // Sparse horizontal signal tears.
    float rowId = floor(pixel.y / 2.0);
    float rowSeed = hash12(vec2(rowId, 31.7) + floor(uTime * 1.4));
    float rowY = (rowId + 0.5) * 2.0;
    float rowLine = 1.0 - smoothstep(0.35, 1.15, abs(pixel.y - rowY));
    float glitchStart = 0.22 + hash12(vec2(rowId, 6.3)) * 0.58;
    float glitchLength = 0.025 + hash12(vec2(rowId, 12.8)) * 0.085;
    float glitchSegment = smoothstep(glitchStart, glitchStart + 0.008, uv.x)
        * (1.0 - smoothstep(
            glitchStart + glitchLength - 0.008,
            glitchStart + glitchLength, uv.x
        ));
    float glitch = rowLine * glitchSegment * step(0.997, rowSeed) * 0.28;

    float scanlines = 0.965 + 0.035 * sin(pixel.y * 1.18);
    float grain = hash12(pixel + floor(uTime * 7.0)) - 0.5;
    float vignette = 1.0 - smoothstep(0.30, 1.22, length(p * vec2(0.78, 1.10)));

    float luminance = haze + dots * 0.92 + fineDots + particles
        + streaks * 0.30 + glitch;
    luminance *= scanlines * vignette;
    luminance += grain * 0.004;
    luminance = pow(clamp(luminance, 0.0, 0.92), 0.90);

    // Transparent ink: white particles on black, black particles on white.
    gl_FragColor = vec4(vec3(ink), luminance);
}