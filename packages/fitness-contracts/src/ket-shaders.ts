// Use the bell's local coordinates for the face. The features turn with the
// surface, while the light stays fixed as Ket moves.
export const vertexShader = `
  attribute vec3 a_position;
  attribute vec3 a_normal;
  uniform mat4 u_camera;
  uniform vec3 u_cos;
  uniform vec3 u_sin;
  uniform float u_lift;
  varying vec3 v_point;
  varying vec3 v_normal;

  vec3 turn(vec3 p) {
    p.xz = mat2(u_cos.x, -u_sin.x, u_sin.x, u_cos.x) * p.xz;
    p.yz = mat2(u_cos.y, u_sin.y, -u_sin.y, u_cos.y) * p.yz;
    p.xy = mat2(u_cos.z, u_sin.z, -u_sin.z, u_cos.z) * p.xy;
    return p;
  }

  void main() {
    v_point = a_position;
    v_normal = turn(a_normal);
    vec3 point = turn(a_position);
    point.y += u_lift;
    gl_Position = u_camera * vec4(point, 1.0);
  }
`;

export const fragmentShader = `
  precision highp float;
  varying vec3 v_point;
  varying vec3 v_normal;
  uniform float u_pixel;
  uniform vec2 u_gaze;
  // Left and right lid closure, happy arch, focused brow.
  uniform vec4 u_eyes;
  // Width, smile curve, shape and tilt.
  uniform vec4 u_mouth;
  uniform float u_joy;

  const vec3 volt = vec3(200., 245., 59.) / 255.;
  const vec3 ink = vec3(20., 22., 18.) / 255.;

  float fill(float distance) {
    return 1. - smoothstep(-u_pixel, u_pixel, distance);
  }

  float oval(vec2 p, vec2 radius) {
    return fill((length(p / radius) - 1.) * min(radius.x, radius.y));
  }

  // Rounded ends, with the centre of the stroke bent up or down.
  float arc(vec2 p, float width, float bend, float thickness) {
    float depth = abs(bend);
    vec2 q = vec2(abs(p.x), p.y * sign(bend));
    float radius = (width * width + depth * depth) / (2. * max(depth, 0.001));
    vec2 fromCenter = q + vec2(0., radius - depth);
    float d = fromCenter.x * (radius - depth) > fromCenter.y * width
      ? length(q - vec2(width, 0.))
      : abs(length(fromCenter) - radius);
    return fill(d - thickness);
  }

  float face(vec2 p) {
    float side = p.x < 0. ? -1. : 1.;
    vec2 eye = vec2(p.x - side * 0.618, p.y + 0.314);
    float closed = p.x < 0. ? u_eyes.x : u_eyes.y;
    float happy = u_eyes.z;

    // The upper lid travels further than the lower one during a blink.
    eye.y += 0.03 * closed;
    float height = mix(0.236, 0.074, closed);
    float focus = u_eyes.w * (1. - closed);
    float openEye = oval(eye, vec2(0.179, height));
    openEye *= fill(eye.y - 0.32 + focus * (0.235 - side * eye.x * 0.37));
    float lid = arc(eye, 0.15, mix(-0.085, 0.11, happy), 0.079);
    float shape = mix(openEye, lid, smoothstep(0.68, 1., closed));

    // On a pat the lids squeeze shut, then pop into a pair of hearts.
    vec2 h = vec2(abs(eye.x), eye.y - 0.06) * 0.75;
    float heart = h.y + h.x > 0.14
      ? length(h - vec2(0.09, 0.05)) - 0.124
      : (h.x - h.y - 0.215) * 0.707;
    float love = smoothstep(0.48, 0.96, u_joy);
    float eyes = mix(shape, fill(heart), love);

    vec2 m = vec2(p.x, p.y + 0.67 - p.x * u_mouth.w);
    float smile = arc(m, u_mouth.x, -u_mouth.y, 0.067);
    float opening = oval(m, vec2(u_mouth.x, 0.15));
    // A shallow curve along the top meets a broad, round bowl.
    vec2 edge = (m - vec2(0., 0.105)) / vec2(0.32, 0.304);
    float lower = (length(edge) - 1.) * 0.31;
    float upper = m.y - 0.159 - m.x * m.x * 0.49;
    float corner = max(0.12 - abs(lower - upper), 0.);
    float grin = fill(max(lower, upper) + corner * corner / 0.48);
    float laugh = max(u_joy, step(2., u_mouth.z));
    float mouth = mix(mix(smile, opening, step(1., u_mouth.z)), grin, laugh);
    return max(eyes, mouth);
  }

  void main() {
    // Match the Blender key light and keep the shadow on the underside.
    vec3 light = normalize(vec3(-0.16, 1., 0.90));
    float diffuse = dot(normalize(v_normal), light);
    vec3 shade = vec3(172., 223., 45.) / 255.;
    vec3 body = mix(shade, volt, smoothstep(-0.22 - u_pixel, -0.22 + u_pixel, diffuse));
    float features = v_point.z > 0.35 ? face(v_point.xy - u_gaze) : 0.;
    gl_FragColor = vec4(mix(body, ink, features), 1.);
  }
`;
