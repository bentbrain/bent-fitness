/// <reference lib="dom" />

import { vertexShader, fragmentShader } from "./ket-shaders";
import { createKetMotion } from "./ket-motion";
import model from "../assets/ket/live-mesh.json";
import type { KetExpression } from "./ket";

import type { KetTouch } from "./ket-motion";
export type { KetTouch } from "./ket-motion";

type Graphics = WebGLRenderingContext | WebGL2RenderingContext;
type Surface = { positions: number[]; normals: number[]; indices: number[] };
export type KetGeometry = {
  unit: number;
  camera: number[];
  limits: { yaw: number; pitch: number; roll: number; lift: number };
  body: Surface;
};

function compile(gl: Graphics, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("Ket could not allocate a shader.");
  try {
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(
        gl.getShaderInfoLog(shader) || "Ket could not compile a shader.",
      );
    }
    return shader;
  } catch (error) {
    gl.deleteShader(shader);
    throw error;
  }
}

function createProgram(gl: Graphics) {
  const program = gl.createProgram();
  if (!program) throw new Error("Ket could not allocate a program.");
  const shaders: WebGLShader[] = [];
  try {
    for (const { type, source } of [
      { type: gl.VERTEX_SHADER, source: vertexShader },
      { type: gl.FRAGMENT_SHADER, source: fragmentShader },
    ]) {
      const shader = compile(gl, type, source);
      shaders.push(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(
        gl.getProgramInfoLog(program) || "Ket could not link its program.",
      );
    }
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

export function createKetRenderer(
  gl: Graphics,
  expression: KetExpression,
  {
    geometry = model,
    random = Math.random,
    exclusiveContext = false,
    continuous = false,
  }: {
    geometry?: KetGeometry;
    random?: () => number;
    exclusiveContext?: boolean;
    continuous?: boolean;
  } = {},
) {
  const program = createProgram(gl);
  const locations = {
    position: gl.getAttribLocation(program, "a_position"),
    camera: gl.getUniformLocation(program, "u_camera"),
    sin: gl.getUniformLocation(program, "u_sin"),
    cos: gl.getUniformLocation(program, "u_cos"),
    lift: gl.getUniformLocation(program, "u_lift"),
    normal: gl.getAttribLocation(program, "a_normal"),
    pixel: gl.getUniformLocation(program, "u_pixel"),
    gaze: gl.getUniformLocation(program, "u_gaze"),
    eyes: gl.getUniformLocation(program, "u_eyes"),
    mouth: gl.getUniformLocation(program, "u_mouth"),
    joy: gl.getUniformLocation(program, "u_joy"),
  };
  const buffers: WebGLBuffer[] = [];
  function buffer() {
    const result = gl.createBuffer();
    if (!result) throw new Error("Ket could not allocate geometry.");
    buffers.push(result);
    return result;
  }
  function attribute(
    location: number,
    values: Float32Array<ArrayBuffer> | Int8Array<ArrayBuffer>,
  ) {
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer());
    gl.bufferData(gl.ARRAY_BUFFER, values, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(location);
    const normal = values instanceof Int8Array;
    gl.vertexAttribPointer(
      location,
      3,
      normal ? gl.BYTE : gl.FLOAT,
      normal,
      0,
      0,
    );
  }
  function dispose() {
    // Expo GL can confuse a buffer and a program with the same numeric name.
    // On iPhone, Ket owns the whole GLView and can unbind directly.
    if (exclusiveContext || gl.getParameter(gl.CURRENT_PROGRAM) === program) {
      gl.useProgram(null);
    }
    for (const item of buffers) gl.deleteBuffer(item);
    gl.deleteProgram(program);
  }

  try {
    const { body, limits } = geometry;
    const animate = createKetMotion(expression, continuous, random);
    gl.useProgram(program);
    attribute(
      locations.position,
      Float32Array.from(body.positions, (value) => value / geometry.unit),
    );
    attribute(locations.normal, Int8Array.from(body.normals));
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer());
    gl.bufferData(
      gl.ELEMENT_ARRAY_BUFFER,
      Uint16Array.from(body.indices),
      gl.STATIC_DRAW,
    );
    gl.uniformMatrix4fv(
      locations.camera,
      false,
      new Float32Array(geometry.camera),
    );
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.clearColor(0, 0, 0, 0);

    return {
      draw(seconds: number, target: KetTouch) {
        const pose = animate(seconds, target);
        const yaw = limits.yaw * pose.yaw;
        const pitch = limits.pitch * pose.pitch;
        const roll = limits.roll * pose.roll;
        gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.uniform3f(
          locations.sin,
          Math.sin(yaw),
          Math.sin(pitch),
          Math.sin(roll),
        );
        gl.uniform3f(
          locations.cos,
          Math.cos(yaw),
          Math.cos(pitch),
          Math.cos(roll),
        );
        gl.uniform1f(locations.lift, pose.lift * limits.lift);
        gl.uniform1f(locations.pixel, 1.3 / gl.drawingBufferWidth);
        gl.uniform2f(locations.gaze, pose.x, pose.y);
        gl.uniform4f(locations.eyes, ...pose.eyes);
        gl.uniform4f(locations.mouth, ...pose.mouth);
        gl.uniform1f(locations.joy, pose.joy);
        gl.drawElements(
          gl.TRIANGLES,
          body.indices.length,
          gl.UNSIGNED_SHORT,
          0,
        );
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
