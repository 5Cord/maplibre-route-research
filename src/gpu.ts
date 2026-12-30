import type { Point } from "./geometry";
// One triangle pair per segment. Vertex coordinates are already projected in CSS pixels.
export function renderer(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true });
  if (!gl) return null;
  const program = gl.createProgram()!;
  for (const [kind, source] of [
    [
      gl.VERTEX_SHADER,
      "layout(location=0) in vec2 p;uniform vec2 size;void main(){gl_Position=vec4((2.0*p/size-1.0)*vec2(1,-1),0,1);}",
    ],
    [
      gl.FRAGMENT_SHADER,
      "precision highp float;out vec4 color;void main(){color=vec4(1.,.702,.306,1.);}",
    ],
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, "#version 300 es\n" + source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader)!);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program)!);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const size = gl.getUniformLocation(program, "size");
  return (paths: Point[][]) => {
    const data: number[] = [];
    for (const path of paths)
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1],
          b = path[i],
          x = b.x - a.x,
          y = b.y - a.y;
        const k = 1.6 / (Math.hypot(x, y) || 1),
          dx = -k * y,
          dy = k * x;
        const v = [
          a.x + dx,
          a.y + dy,
          b.x + dx,
          b.y + dy,
          a.x - dx,
          a.y - dy,
          b.x - dx,
          b.y - dy,
        ];
        data.push(...v.slice(0, 6), ...v.slice(2));
      }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(size, canvas.clientWidth, canvas.clientHeight);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, data.length / 2);
  };
}
