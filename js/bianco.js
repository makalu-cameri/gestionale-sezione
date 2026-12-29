const QUOTE = [1224, 4807];
export const TAPPE = [[.2027, 'La Visaille'], [.3121, 'Combal'], [.604, 'Rifugio Gonella'], [.7956, 'Piton des Italiens'], [.8964, 'Capanna Vallot']];
let dati = null;

const SFONDO = `
uniform vec2 uSchermo; uniform float uP;
vec3 cielo(vec2 f) {
  float y = f.y / uSchermo.y, x = f.x / uSchermo.x;
  vec3 alto = mix(vec3(.028,.052,.115), vec3(.07,.15,.32), uP);
  vec3 basso = mix(vec3(.10,.16,.29), vec3(.40,.50,.66), uP);
  vec3 c = mix(basso, alto, smoothstep(.30, .98, y));
  float sole = exp(-pow((x - 1.05) * 1.5, 2.) - pow((y - .52) * 4.2, 2.));
  c += vec3(.62,.30,.13) * sole * (.18 + .62 * uP);
  return mix(c, mix(vec3(.05,.085,.17), vec3(.17,.24,.37), uP), smoothstep(.36, .0, y));
}`;
const V_CIELO = `#version 300 es
in vec2 aP; void main() { gl_Position = vec4(aP, .9999, 1.); }`;
const F_CIELO = `#version 300 es
precision highp float; ${SFONDO} out vec4 o;
void main() { o = vec4(pow(cielo(gl_FragCoord.xy), vec3(.4545)), 1.); }`;
const V_TERRA = `#version 300 es
in vec3 aP; uniform mat4 uM; uniform vec2 uLato; uniform vec3 uOcchio; out vec2 vU; out float vH; out float vD;
void main() { vU = aP.xz / uLato; vH = aP.y; vD = distance(aP, uOcchio); gl_Position = uM * vec4(aP, 1.); }`;
const F_TERRA = `#version 300 es
precision highp float; ${SFONDO}
in vec2 vU; in float vH; in float vD; uniform sampler2D uColore, uLuce; uniform vec2 uLato; uniform float uSole, uT; out vec4 o;
float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
float nubi(vec2 p) { return n(p) * .55 + n(p * 2.1 + 7.) * .28 + n(p * 4.3 + 3.) * .17; }
void main() {
  vec3 a = texture(uColore, vU).rgb; a *= a;
  float l = texture(uLuce, vU).r; l *= l;
  float linea = mix(5.0, .6, uSole), s = smoothstep(linea - .25, linea + .55, vH);
  vec3 caldo = mix(vec3(2.3, 1.05, .62), vec3(2.0, 1.66, 1.30), uSole);
  vec3 c = a * mix(vec3(.13, .20, .38), vec3(.26, .36, .56), uP) + a * l * s * caldo;
  c = c / (1. + c * .16); c = mix(vec3(dot(c, vec3(.3, .6, .1))), c, 1.08);
  vec3 aria = cielo(gl_FragCoord.xy);
  c = mix(c, aria, clamp(1. - exp(-max(0., vD - 9.) * .035), 0., .6));
  vec2 k = vU * uLato;
  float nb = nubi(k * .55 + vec2(uT * .03, uT * .012));
  c = mix(c, aria * 1.05 + .02, smoothstep(2.15, 1.2, vH + (nb - .5) * 1.1) * .42 * smoothstep(.3, .75, nb));
  vec2 e = min(k, uLato - k);
  c = mix(aria, c, smoothstep(.15, 1.9, min(e.x, e.y) + (nb - .5) * 1.3));
  o = vec4(pow(clamp(c, 0., 1.), vec3(.4545)), 1.);
}`;
const V_VIA = `#version 300 es
in vec3 aP, aD, aQ; in vec2 aL; uniform mat4 uM; uniform vec2 uSchermo; uniform float uSpesso; out float vT; out float vL;
void main() {
  vec4 a = uM * vec4(aP, 1.), b = uM * vec4(aQ, 1.), k = uM * vec4(aD, 1.);
  vec2 d = (b.xy / b.w - k.xy / k.w) * uSchermo; d = length(d) > .001 ? normalize(d) : vec2(1, 0);
  a.xy += vec2(-d.y, d.x) * aL.x * uSpesso / uSchermo * a.w; a.z -= .0009 * a.w; vT = aL.y; vL = aL.x; gl_Position = a;
}`;
const F_VIA = `#version 300 es
precision highp float; in float vT; in float vL; uniform float uFatto, uForza; uniform vec4 uTinta; out vec4 o;
void main() { float f = step(vT, uFatto); float m = 1. - smoothstep(uTinta.a, 1., abs(vL)); vec4 c = mix(vec4(.85, .92, 1., .30), vec4(uTinta.rgb, 1.), f); if (uTinta.a < .1) c.a *= f * .33; o = vec4(c.rgb, c.a * m * uForza); }`;
const V_LUME = `#version 300 es
uniform mat4 uM; uniform vec3 uDove; uniform float uGrande; void main() { gl_Position = uM * vec4(uDove, 1.); gl_Position.z -= .002 * gl_Position.w; gl_PointSize = uGrande; }`;
const F_LUME = `#version 300 es
precision highp float; out vec4 o;
void main() { float d = length(gl_PointCoord - .5) * 2.; float g = pow(max(0., 1. - d), 2.4) * .75, p = 1. - smoothstep(.13, .18, d); o = vec4(mix(vec3(1., .66, .28), vec3(1., .97, .9), p), max(g, p)); }`;

async function immagine(nome) {
  const r = await fetch('img/' + nome);
  if (!r.ok) throw new Error(nome);
  return createImageBitmap(await r.blob());
}

async function terreno() {
  const r = await fetch('img/bianco.bin');
  if (!r.ok) throw new Error('bianco.bin');
  const b = await new Response(r.body.pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer();
  const [w, h, lx, lz, base, n] = new Uint16Array(b, 0, 6), via = new Uint16Array(b, 12, n * 2), k = 12 + n * 4;
  const giu = new Uint8Array(b, k, w * h), su = new Uint8Array(b, k + w * h, w * h), q = new Int32Array(w * h);
  for (let i = 0; i < q.length; i++) {
    const z = giu[i] | su[i] << 8, d = z & 1 ? -(z + 1) / 2 : z / 2, x = i % w, a = x ? q[i - 1] : 0, c = i >= w ? q[i - w] : 0;
    q[i] = d + a + c - (x && i >= w ? q[i - w - 1] : 0);
  }
  return { w, h, lato: [lx / 1000, lz / 1000], quote: Float32Array.from(q, v => (v + base) / 1000), via };
}

function strada(t) {
  const { w, h, lato, quote, via } = t;
  const alta = (x, z) => {
    const a = Math.min(w - 1.001, Math.max(0, x / lato[0] * (w - 1))), b = Math.min(h - 1.001, Math.max(0, z / lato[1] * (h - 1))), i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, k = j * w + i;
    return (quote[k] * (1 - u) + quote[k + 1] * u) * (1 - v) + (quote[k + w] * (1 - u) + quote[k + w + 1] * u) * v;
  };
  const p = [];
  for (let i = 0; i < via.length; i += 2) {
    const x = via[i] / 65535 * lato[0], z = via[i + 1] / 65535 * lato[1];
    if (p.length) {
      const [a, , c] = p[p.length - 1], n = Math.ceil(Math.hypot(x - a, z - c) / .035);
      for (let k = 1; k < n; k++) { const X = a + (x - a) * k / n, Z = c + (z - c) * k / n; p.push([X, alta(X, Z), Z]); }
    }
    p.push([x, alta(x, z), z]);
  }
  const lisce = p.map((_, i) => { let s = 0, n = 0; for (let k = Math.max(0, i - 6); k <= Math.min(p.length - 1, i + 6); k++) { s += p[k][1]; n++; } return s / n; });
  let km = 0, su = 0;
  const passi = p.map((c, i) => { if (i) { km += Math.hypot(c[0] - p[i - 1][0], c[2] - p[i - 1][2]); su += Math.max(0, lisce[i] - lisce[i - 1]); } return [km, su]; });
  const t01 = passi.map(([a, b]) => .4 * a / km + .6 * b / su), fine = p.length - 1;
  const metri = lisce.map((q, i) => q * 1000 + (QUOTE[0] - lisce[0] * 1000) * (1 - t01[i]) + (QUOTE[1] - lisce[fine] * 1000) * t01[i]);
  const media = (i, r) => { const s = [0, 0, 0]; let n = 0; r = Math.min(r, i, fine - i); for (let k = i - r; k <= i + r; k++) { n++; for (let j = 0; j < 3; j++) s[j] += p[k][j]; } return s.map(v => v / n); };
  return { p: p.map((c, i) => { const [x, y, z] = media(i, 5); return [x, Math.max(y, alta(x, z)) + .024, z]; }), t: t01, metri, alta };
}

export function preparaMonte() {
  if (!dati) dati = Promise.all([terreno(), immagine('bianco-colore.jpg'), immagine('bianco-luce.jpg')]).then(([t, colore, luce]) => ({ ...t, colore, luce, strada: strada(t) }));
  return dati;
}

export function lasciaMonte() {
  if (dati) dati.then(d => { d.colore.close(); d.luce.close(); }).catch(() => {});
  dati = null;
}

const per = (a, b) => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[i * 4 + j] += a[k * 4 + j] * b[i * 4 + k]; return o; };
const meno = (a, b) => a.map((v, i) => v - b[i]), croce = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], uno = a => { const l = Math.hypot(...a); return a.map(v => v / l); }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const misto = (a, b, t) => a + (b - a) * t, dolce = t => t * t * (3 - 2 * t);

export function accendiMonte(tela, d) {
  const gl = tela.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const programma = (v, f) => {
    const p = gl.createProgram();
    for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o)); gl.attachShader(p, o); }
    gl.linkProgram(p);
    const u = {};
    return { p, u: n => n in u ? u[n] : u[n] = gl.getUniformLocation(p, n), a: n => gl.getAttribLocation(p, n) };
  };
  const cielo = programma(V_CIELO, F_CIELO), terra = programma(V_TERRA, F_TERRA), via = programma(V_VIA, F_VIA), lume = programma(V_LUME, F_LUME);
  const memoria = (v, tipo = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(tipo, b); gl.bufferData(tipo, v, gl.STATIC_DRAW); return b; };
  const { w, h, lato, quote, strada: s } = d;
  const vCielo = gl.createVertexArray(); gl.bindVertexArray(vCielo); memoria(new Float32Array([-1, -1, 3, -1, -1, 3])); gl.enableVertexAttribArray(cielo.a('aP')); gl.vertexAttribPointer(cielo.a('aP'), 2, gl.FLOAT, false, 0, 0);
  const punti = new Float32Array(w * h * 3), indici = new Uint32Array((w - 1) * (h - 1) * 6);
  for (let i = 0; i < w * h; i++) { punti[i * 3] = i % w / (w - 1) * lato[0]; punti[i * 3 + 1] = quote[i]; punti[i * 3 + 2] = Math.floor(i / w) / (h - 1) * lato[1]; }
  for (let y = 0, k = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) { const a = y * w + x; indici.set([a, a + w, a + 1, a + 1, a + w, a + w + 1], k); k += 6; }
  const vTerra = gl.createVertexArray(); gl.bindVertexArray(vTerra); memoria(punti); gl.enableVertexAttribArray(terra.a('aP')); gl.vertexAttribPointer(terra.a('aP'), 3, gl.FLOAT, false, 0, 0); memoria(indici, gl.ELEMENT_ARRAY_BUFFER);
  const nastro = [];
  s.p.forEach((c, i) => { const da = s.p[Math.max(0, i - 4)], a = s.p[Math.min(s.p.length - 1, i + 4)]; nastro.push(...c, ...da, ...a, 1, s.t[i], ...c, ...da, ...a, -1, s.t[i]); });
  const vVia = gl.createVertexArray(); gl.bindVertexArray(vVia); memoria(new Float32Array(nastro));
  [['aP', 3, 0], ['aD', 3, 12], ['aQ', 3, 24], ['aL', 2, 36]].forEach(([n, k, da]) => { gl.enableVertexAttribArray(via.a(n)); gl.vertexAttribPointer(via.a(n), k, gl.FLOAT, false, 44, da); });
  const vuoto = gl.createVertexArray(), fine = gl.getExtension('EXT_texture_filter_anisotropic');
  const pelle = (img, n) => {
    gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (fine) gl.texParameterf(gl.TEXTURE_2D, fine.TEXTURE_MAX_ANISOTROPY_EXT, 8);
  };
  pelle(d.colore, 0); pelle(d.luce, 1);
  const cima = s.p[s.p.length - 1];
  const dove = p => { let a = 0, b = s.t.length - 1; while (b - a > 1) { const c = a + b >> 1; if (s.t[c] <= p) a = c; else b = c; } const k = Math.min(1, Math.max(0, (p - s.t[a]) / Math.max(1e-6, s.t[b] - s.t[a]))); return { punto: s.p[a].map((v, i) => misto(v, s.p[b][i], k)), metri: misto(s.metri[a], s.metri[b], k) }; };
  const soste = [...TAPPE.map(([p]) => dove(p).punto), cima];
  const libera = (a, b) => { for (let k = .02; k < .6; k += .006) { const x = misto(a[0], b[0], k), y = misto(a[1], b[1], k), z = misto(a[2], b[2], k); if (y > 5) return true; if (s.alta(x, z) > y + .02) return false; } return true; };
  return {
    metri: p => dove(p).metri,
    spegni() { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); },
    disegna(p, giro, alba, tempo) {
      const scala = Math.min(2, window.devicePixelRatio || 1), L = Math.round(tela.clientWidth * scala), A = Math.round(tela.clientHeight * scala);
      if (!L || !A) return;
      if (tela.width !== L || tela.height !== A) { tela.width = L; tela.height = A; }
      const forma = L / A, g = dolce(giro), largo = Math.max(1, Math.pow(1.45 / forma, forma < .8 ? .56 : .62));
      const stretto = forma < .8 ? 1 : 0, mira = [misto(7.6 - .5 * stretto, cima[0] + .1 - .75 * stretto, g), misto(2.3, 3.45, g), misto(7.2, cima[2] + .9, g)];
      const az = misto(.62, -.12, g), su = misto(.50, .30, g), lungi = misto(15.5, 9.0, g) * largo;
      const occhio = [mira[0] + Math.sin(az) * Math.cos(su) * lungi, mira[1] + Math.sin(su) * lungi, mira[2] + Math.cos(az) * Math.cos(su) * lungi];
      const z = uno(meno(occhio, mira)), x = uno(croce([0, 1, 0], z)), y = croce(z, x), f = 1 / Math.tan(.36), vic = .5, lon = 60;
      const vista = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, occhio), -dot(y, occhio), -dot(z, occhio), 1];
      const M = per([f / forma, 0, 0, 0, 0, f, 0, 0, 0, forma < .8 ? .22 : .24, (lon + vic) / (vic - lon), -1, 0, 0, 2 * lon * vic / (vic - lon), 0], vista);
      gl.viewport(0, 0, L, A);
      const usa = q => { gl.useProgram(q.p); gl.uniform2f(q.u('uSchermo'), L, A); gl.uniform1f(q.u('uP'), alba); gl.uniformMatrix4fv(q.u('uM'), false, M); };
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); usa(cielo); gl.bindVertexArray(vCielo); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthFunc(gl.LEQUAL);
      usa(terra); gl.uniform1i(terra.u('uColore'), 0); gl.uniform1i(terra.u('uLuce'), 1); gl.uniform2f(terra.u('uLato'), lato[0], lato[1]); gl.uniform3f(terra.u('uOcchio'), ...occhio); gl.uniform1f(terra.u('uSole'), alba); gl.uniform1f(terra.u('uT'), tempo);
      gl.bindVertexArray(vTerra); gl.drawElements(gl.TRIANGLES, indici.length, gl.UNSIGNED_INT, 0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
      usa(via); gl.bindVertexArray(vVia); gl.uniform1f(via.u('uFatto'), p);
      const riga = (spesso, tinta, forza) => { gl.uniform1f(via.u('uSpesso'), spesso * scala); gl.uniform4f(via.u('uTinta'), ...tinta); gl.uniform1f(via.u('uForza'), forza); gl.drawArrays(gl.TRIANGLE_STRIP, 0, s.p.length * 2); };
      gl.depthFunc(gl.GREATER); riga(3.2, [1, .72, .38, .5], .28);
      gl.depthFunc(gl.LEQUAL); riga(13, [1, .55, .18, 0], 1); riga(3.4, [1, .80, .48, .5], 1);
      gl.disable(gl.DEPTH_TEST); usa(lume); gl.bindVertexArray(vuoto); gl.uniform3f(lume.u('uDove'), ...dove(p).punto); gl.uniform1f(lume.u('uGrande'), 46 * scala); gl.drawArrays(gl.POINTS, 0, 1);
      return soste.map(c => { const v = [0, 1, 3].map(k => M[k] * c[0] + M[4 + k] * c[1] + M[8 + k] * c[2] + M[12 + k]); return { x: (v[0] / v[2] + 1) / 2 * tela.clientWidth, y: (1 - v[1] / v[2]) / 2 * tela.clientHeight, si: v[2] > 0 && libera(c, occhio) }; });
    }
  };
}
