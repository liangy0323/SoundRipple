// 与参考波面相同的 80 × 10 平面、透视视角和噪声场。每个实例绘制一条横向三角带。
export const vertexSource = /* glsl */ `#version 300 es
precision highp float;

uniform vec2 grid;
uniform float phase;
uniform float amplitude;
uniform float complexity;
out vec3 normal;
out vec3 world;
out vec2 uv;

vec2 gradient(vec2 p) {
  float angle = fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453123) * 6.28318530718;
  return vec2(cos(angle), sin(angle));
}

float perlin(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 s = f * f * (3.0 - 2.0 * f);
  vec2 x = vec2(1.0, 0.0);
  vec2 y = vec2(0.0, 1.0);
  return mix(
    mix(dot(gradient(i), f), dot(gradient(i + x), f - x), s.x),
    mix(dot(gradient(i + y), f - y), dot(gradient(i + 1.0), f - 1.0), s.x),
    s.y
  );
}

float heightAt(vec2 p) {
  vec2 field = vec2(phase - p.x * 2.0, p.y * complexity + phase * 2.0);
  return perlin(field) * (0.5 - 0.5 * cos(p.x * 6.28318530718)) * amplitude;
}

void main() {
  uv = vec2(gl_VertexID / 2, gl_InstanceID + gl_VertexID % 2) / grid;
  uv.y = 1.0 - uv.y;
  float h = heightAt(uv);
  float dx = heightAt(uv + vec2(0.1 / 80.0, 0.0)) - h;
  float dz = heightAt(uv + vec2(0.0, 0.1 / 10.0)) - h;
  normal = vec3(-dx, 0.1, -dz);
  world = vec3((uv.x - 0.5) * 80.0, h, (0.5 - uv.y) * 10.0);

  // 固定相机位于 (0, 1, 10)，绕 X 轴倾斜 0.1 弧度，水平视场角 162°。
  vec3 view = world - vec3(0.0, 1.0, 10.0);
  view.yz = mat2(cos(0.1), sin(0.1), -sin(0.1), cos(0.1)) * view.yz;
  gl_Position = vec4(view.xy * vec2(1.0, 80.0 / 22.0) * tan(radians(9.0)), 0.0, -view.z);
}
`;

export const fragmentSource = /* glsl */ `#version 300 es
precision highp float;

uniform vec3 primary;
uniform vec3 accent;
in vec3 normal;
in vec3 world;
in vec2 uv;
out vec4 pixel;

void main() {
  vec3 direction = normalize(world - vec3(0.0, 1.0, 10.0));
  float grazing = length(cross(normalize(normal), direction));
  float opacity = (0.16 + 0.58 * pow(grazing, 10.0)) * uv.y;
  vec3 tint = mix(primary, accent, smoothstep(0.15, 0.85, uv.x));
  pixel = vec4(tint * opacity, opacity);
}
`;
