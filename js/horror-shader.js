// Shader de postproceso "análogo de terror": VHS / película vieja / cámara de seguridad.
// Se aplica a la imagen completa después de dibujar la escena 3D.
//
// Para ajustar el look, cambia los números marcados con  ← AJUSTA

export const HorrorShader = {
  uniforms: {
    tDiffuse: { value: null },   // la imagen de la escena
    uTime:    { value: 0 },
    uRes:     { value: null },   // tamaño de la pantalla en píxeles CSS
    uFrenzy:  { value: 0 },      // 0..1 durante el frenesí (clic)
    uGlitch:  { value: 0 }       // 0..1 fallas aleatorias
  },

  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,

  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec2  uRes;
    uniform float uFrenzy;
    uniform float uGlitch;
    varying vec2 vUv;

    float hash(vec2 p) {
      p = fract(p * vec2(123.34, 456.21));
      p += dot(p, p + 45.32);
      return fract(p.x * p.y);
    }
    float noise1(float x) {
      float i = floor(x), f = fract(x);
      return mix(hash(vec2(i, 0.0)), hash(vec2(i + 1.0, 0.0)), smoothstep(0.0, 1.0, f));
    }

    void main() {
      float t = uTime;
      float g = uGlitch;

      // ── Pantalla curva de tele vieja
      vec2 c = vUv * 2.0 - 1.0;
      c *= 1.0 + dot(c, c) * 0.04;                       // ← AJUSTA curvatura
      vec2 uv = c * 0.5 + 0.5;

      // ── Franja de "tracking" VHS que baja lentamente
      float bandY = 1.0 - fract(t * 0.06);
      float band = smoothstep(0.05, 0.0, abs(uv.y - bandY));

      // ── Temblor horizontal por línea + desgarros en las fallas
      float line = floor(uv.y * uRes.y / 2.0);
      float jit = hash(vec2(line, floor(t * 30.0))) - 0.5;
      float tear = step(0.75, hash(vec2(floor(uv.y * 18.0), floor(t * 24.0))));
      uv.x += jit * (0.0010 + band * 0.012) + (hash(vec2(floor(uv.y * 18.0), floor(t * 24.0) + 5.0)) - 0.5) * tear * g * 0.08;

      // ── Aberración cromática (colores separados), más fuerte en bordes y fallas
      float ca = 0.0012 + dot(c, c) * 0.0035 + g * 0.012 + uFrenzy * 0.007;   // ← AJUSTA
      vec3 col;
      col.r = texture2D(tDiffuse, uv + vec2(ca, 0.0)).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - vec2(ca, 0.0)).b;
      float a = texture2D(tDiffuse, uv).a;               // 0 = fondo transparente (se ve el CSS)

      // ── Color: desaturado, negros aplastados, tinte verdoso enfermizo
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, 0.3);                       // ← AJUSTA saturación (0 = blanco y negro)
      col = pow(col, vec3(1.2));                          // ← AJUSTA contraste en sombras
      col *= vec3(0.92, 1.0, 0.80);                       // ← AJUSTA tinte (r, g, b)
      // Frenesí: todo se vuelve rojo sangre
      col = mix(col, vec3(l * 1.4, l * 0.12, l * 0.10), uFrenzy * 0.7);

      // ── Ruido en la franja de tracking
      col += band * 0.10 * (hash(uv * uRes + t) - 0.3);

      // ── Líneas de TV
      col *= 0.88 + 0.12 * sin(vUv.y * uRes.y * 2.2);     // ← AJUSTA intensidad

      // ── Grano de película animado
      float grain = hash(gl_FragCoord.xy + fract(t * 7.13) * 371.0) - 0.5;
      col += grain * (0.10 + g * 0.08);                   // ← AJUSTA grano

      // ── Rayones verticales de película que aparecen de vez en cuando
      float sframe = floor(t * 9.0);
      float sx = hash(vec2(sframe, 3.0));
      float scratch = step(0.85, hash(vec2(sframe, 7.0))) * smoothstep(0.0012, 0.0, abs(vUv.x - sx));
      col = mix(col, vec3(0.75), scratch * 0.4);

      // ── Parpadeo de la luz
      col *= 0.92 + 0.08 * noise1(t * 11.0) - 0.15 * g * hash(vec2(floor(t * 40.0), 1.0));

      // ── Viñeta pesada
      float v = length(c * vec2(0.85, 1.0));
      float vig = smoothstep(0.45, 1.3, v);
      col *= 1.0 - vig;                                   // ← AJUSTA viñeta

      // Fondo transparente: donde no hay ojos, solo queda la sombra de la viñeta (negro semitransparente)
      float outA = a + (1.0 - a) * vig;

      // Fuera de la pantalla curva: negro
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { col = vec3(0.0); outA = 1.0; }

      // El canvas usa alfa premultiplicado: el color no puede pasar al alfa
      gl_FragColor = vec4(min(max(col, 0.0), vec3(outA)), outA);
    }
  `
};
