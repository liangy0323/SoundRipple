// 两次绘制共享球心、半径和时间，单位坐标以球心为原点，向上为正。
const common = `
precision highp float;
precision highp int;

uniform vec2 uResolution;
uniform float uTime;
uniform float uLight;
uniform vec3 uPrimary;
uniform bool uCompact;
uniform bool uDust;
uniform vec4 uPointer;
uniform float uReveal;

const float PI = 3.14159265;

float radius() {
  return min(uResolution.x, uResolution.y) * 0.405;
}
`;

/**
 * 先覆盖画布绘制光场，再按顶点编号生成球内粒子。
 * 粒子的位置、寿命和明暗都能从时间直接求出，无需保存上一帧的状态。
 */
export const vertexSource = `#version 300 es
${common}
out vec4 vSpark;
out float vSize;

float random(uint id) {
  id = id * 747796405u + 2891336453u;
  id = ((id >> ((id >> 28u) + 4u)) ^ id) * 277803737u;
  return float((id >> 22u) ^ id) / 4294967295.0;
}

void main() {
  if (!uDust) {
    vec2 uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
    return;
  }

  uint id = uint(gl_VertexID) * 9u;
  float a = random(id);
  float b = random(id+1u);
  float group = random(id+2u);
  bool floating = group > (uCompact ? 0.82 : 0.90);
  float cycle = fract(uTime / (2.5 + 3.5 * random(id+3u)) + random(id+4u));
  float life = sin(PI * cycle);

  // 两侧形成弯曲的粒子带，底部较密，少量亮点越过声波。
  vec2 p;
  if (group < 0.28) {
    float angle = (a - 0.5) * 3.55;
    p = vec2(sin(angle), -cos(angle)) * (0.865 + 0.11 * sqrt(b));
  } else {
    float height = floating ? 1.91 : 1.15;
    p.y = height * b - 0.95;
    p.x = (2.0*a - 1.0) * sqrt(max(0.0, 0.94 - p.y*p.y));
  }
  float depth = (2.0 * random(id+5u) - 1.0) * sqrt(max(0.0, 1.0 - dot(p,p)));
  p.y += (cycle - 0.5) * (0.16 + 0.26 * random(id+6u));
  p.x += 0.009 * sin(2.0*uTime + 64.0*a);
  p += depth * (vec2(0.17, 0.10) * sin(vec2(0.43, 0.37) * uTime) + uPointer.xy * uPointer.z * 0.12);
  vec2 offset = p - uPointer.xy;
  p += offset * exp(-7.0 * dot(offset,offset)) * (uPointer.z + 2.0 * uPointer.w);

  float edge = 1.0 - smoothstep(0.91, 0.985, length(p));
  float reveal = smoothstep(0.0, 0.42, uReveal - 0.27*(p.y+1.0));
  float blink = 0.7 + 0.3*sin(4.5*uTime + b*92.0);
  float size = (0.85 + 1.3*random(id+7u)) * (0.48 + 0.65*life) * (1.0 + 0.24*depth);
  float basin = 1.0 - smoothstep(-0.74, -0.04, p.y);
  float side = smoothstep(0.7, 0.94, length(p)) * (1.0 - smoothstep(-0.32, 0.18, p.y));
  float strength = floating ? 0.74 : 0.66 * max(basin, side);
  float alpha = edge * smoothstep(0.02, 0.55, life) * blink * strength * reveal;
  alpha *= 1.0 + 0.30*depth;
  float variation = random(id+8u);
  vec3 tint = mix(uPrimary * vec3(0.68,0.91,1.00), uPrimary, variation);
  tint = mix(tint, vec3(0.85,1.0,0.96), smoothstep(0.71,1.0,variation));
  vSpark = vec4(tint, alpha);
  vSize = max(0.6, size * radius() / (uCompact ? 52.0 : 145.0));
  gl_PointSize = vSize + 2.0;
  gl_Position = vec4((p + vec2(0.0, 0.04)) * radius() * 2.0 / uResolution, 0.0, 1.0);
}
`;

/**
 * 两套主题共用明亮的粒子和声波。浅色界面用深青色球心衬托波峰，
 * 缩短透明过渡，避免白色背景透进球体后冲淡细节。
 */
export const fragmentSource = `#version 300 es
${common}
in vec4 vSpark;
in float vSize;
out vec4 fragColor;

float bell(float distance, float width) {
  float q = distance / width;
  return exp(-q*q);
}

// 声部之间在相位和振幅上错开，逐层汇聚到左右两侧的同一个采样点。
vec2 signalAt(vec2 p, float t) {
  float envelope = max(0.0, 1.0 - p.x*p.x);
  float volume = 0.235 + 0.055*sin(3.2*t) + 0.046*cos(5.7*t);
  float cursor = fract(t * 0.34 + 0.42) * 2.6 - 1.3;
  float pulse = 1.0 - smoothstep(0.0, 0.28, abs(p.x - cursor));
  int layers = uCompact ? 4 : 9;
  vec2 sum = vec2(0.0);
  for (int i = 0; i < layers; ++i) {
    float depth = float(i)/float(layers - 1);
    float phase = 2.5 * depth;
    float wave = sin(5.8*p.x - 2.1*t + phase) + 0.22*sin(11.0*p.x + t - phase);
    float y = (volume * wave + 0.18 * (depth - 0.5)) * envelope + 0.07*p.x;
    float d = abs(p.y - y) / (uCompact ? 0.036 : 0.009);
    float line = exp(-d*d);
    float glow = 0.07 / (1.0 + d*d*0.044);
    sum += vec2(line + glow, line * depth) * (0.36 + 0.84*depth + 0.52*pulse);
  }
  return 1.0 - exp(-sum * 1.50);
}

void main() {
  if (uDust) {
    vec2 q = abs(gl_PointCoord - 0.5) * (vSize + 2.0);
    vec2 coverage = clamp(0.5*vSize + 0.5 - q, 0.0, 1.0);
    float alpha = vSpark.a * coverage.x * coverage.y;
    fragColor = vec4(vSpark.rgb * alpha, alpha);
    return;
  }

  vec2 p = (gl_FragCoord.xy - 0.5*uResolution) / radius() - vec2(0.0, 0.04);
  float r = length(p);
  float pool = bell(length(p + vec2(0.0,0.83)), 0.62);
  float inside = 1.0 - smoothstep(mix(0.86, 0.96, uLight), 1.0, r);
  float mist = (0.10 + 0.29*pool) * inside * uReveal;
  vec2 wave = vec2(0.0);
  if (r < 1.0 && abs(p.y) < 0.64) {
    wave = signalAt(p, uTime) * (1.0 - smoothstep(0.76, 0.99, r)) * uReveal;
  }

  vec3 back = vec3(0.04,0.08,0.09);
  if (uLight > 0.5) {
    float softLight = bell(length(p + vec2(0.50,-0.57)), 0.56);
    back = vec3(0.01,0.055,0.09) + vec3(0.02,0.36,0.32)*softLight;
    mist += 0.14 * inside * r*r*r*r * uReveal;
  }
  vec3 crest = vec3(0.87 + 0.08*uLight, 1.0, 0.98);
  float alpha = inside * mix(uCompact ? 0.88 : 0.60, 1.0, uLight) * uReveal;
  vec4 color = vec4(back * alpha, alpha);
  color = mix(color, vec4(uPrimary, 1.0), mist);
  color = mix(color, vec4(mix(uPrimary, crest, wave.y), 1.0), wave.x * (0.92 + 0.08*uLight));
  float shadow = bell(p.x, 0.49) * bell(p.y + 1.095, 0.06) * 0.14 * uReveal;
  fragColor = mix(color, vec4(0.0, 0.10, 0.09, 1.0), shadow);
}
`;
