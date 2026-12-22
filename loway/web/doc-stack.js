// A pilha de documentos da tela de login (loway.js) e da página inicial: folhas feitas de pontos (claros
// no tema escuro, escuros no claro), rotas de luz em arco e pontos que brilham. Gira sozinha; arrastar gira e inclina.
// Uso: mount(canvas, signal).
// as cores dos dois temas; o da página está em html[data-quiet] (loway-theme.js)
const DARK = {edge: '#eee', text: '#d4d4d4', back: '#9a9a9a', fill: ['#000', '#080808', '#2a2a2a'], shade: '#000', route: '#ffffff75', light: '#fff', glow: '#fff'}
const LIGHT = {edge: '#3f3f46', text: '#52525b', back: '#a1a1aa', fill: ['#ffffff', '#fbfbfc', '#e4e4e7'], shade: 'rgb(0 0 0 / .18)', route: 'rgb(10 10 10 / .38)', light: '#0a0a0a', glow: 'rgb(10 10 10 / .4)'}

export function mount(canvas, signal) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D indisponível')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')

  // As folhas: retângulos em pé (proporção A4) deitados no plano x-z, um acima do outro, um pouco
  // girados entre si, como papéis largados numa mesa.
  const W = 0.56, H = 0.79, N = 5, GAP = 0.13
  let seed = 7
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
  const sheets = Array.from({length: N}, (_, i) => {
    const turn = (i - (N - 1) / 2) * 0.09 + (rand() - 0.5) * 0.05
    const dx = (rand() - 0.5) * 0.08, dz = (rand() - 0.5) * 0.08, y = (i - (N - 1) / 2) * GAP
    const put = (x, z) => [x * Math.cos(turn) - z * Math.sin(turn) + dx, y, x * Math.sin(turn) + z * Math.cos(turn) + dz]
    const dots = []
    // a borda, em pontos bem juntos
    const step = 0.012
    for (let x = -W; x <= W; x += step) dots.push(put(x, -H), put(x, H))
    for (let z = -H + step; z < H; z += step) dots.push(put(-W, z), put(W, z))
    // o texto: um título grosso e linhas de tamanhos diferentes, como numa nota
    const lines = []
    for (let z = -H + 0.16, k = 0; z < H - 0.1; z += 0.085, k++) {
      if (k === 2 || (k > 2 && rand() < 0.12)) continue // um parágrafo de vez em quando
      const end = k < 2 ? -W + 0.14 + (k ? 0.5 : 0.75) : -W + 0.14 + (0.45 + rand() * 0.55) * (2 * W - 0.28)
      lines.push({z, end, title: k < 2})
    }
    const text = []
    for (const {z, end, title} of lines)
      for (let x = -W + 0.14; x <= end; x += 0.018) {
        text.push(put(x, z))
        if (title) text.push(put(x, z + 0.012))
      }
    return {y, put, corners: [put(-W, -H), put(W, -H), put(W, H), put(-W, H)], dots, text, lines}
  })
  const top = sheets[N - 1]

  // As "cidades": pontos no texto da folha de cima, onde cada pessoa está escrevendo; as rotas ligam
  // umas às outras num arco acima do papel (como rotas num mapa).
  const spots = [[-0.3, -0.55], [0.32, -0.38], [-0.12, -0.05], [0.3, 0.18], [-0.34, 0.42], [0.15, 0.62]]
    .map(([x, z]) => top.put(x, z))
  const routes = [[0, 1], [0, 2], [1, 3], [2, 4], [3, 5], [4, 5], [2, 3]]
  const paths = routes.map(([a, b]) => Array.from({length: 61}, (_, i) => {
    const t = i / 60
    const p = spots[a].map((v, j) => v * (1 - t) + spots[b][j] * t)
    p[1] += 0.3 * Math.sin(Math.PI * t)
    return p
  }))
  // a linha que alguém está digitando agora: cresce, para, apaga e recomeça
  const typing = top.lines[top.lines.length - 1]

  let progress = 0, typed = 0
  let yaw = 0.55, pitch = 0.62, x = 0, y = 0, pointer = null
  let frame = 0, last = 0, visible = true

  function draw() {
    if (!canvas.width) return
    const size = canvas.width, r = size * 0.4
    const look = document.documentElement.dataset.quiet === 'light' ? LIGHT : DARK
    const c = Math.cos(yaw), s = Math.sin(yaw), u = Math.cos(pitch), v = Math.sin(pitch)
    const proj = ([px, py, pz]) => {
      const z = pz * c - px * s
      return [(px * c + pz * s) * r, (z * v - py * u) * r]
    }
    ctx.clearRect(0, 0, size, size)
    ctx.save()
    ctx.translate(size * 0.5, size * 0.5)
    ctx.rotate(-0.12)
    const dot = Math.max(1, size * 0.0018)

    // de baixo para cima: cada folha cobre a de baixo, escondendo o que fica por trás
    for (const sheet of sheets) {
      const q = sheet.corners.map(proj)
      ctx.beginPath()
      q.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)))
      ctx.closePath()
      const fill = ctx.createLinearGradient(...q[0], ...q[2])
      fill.addColorStop(0, look.fill[0])
      fill.addColorStop(0.7, look.fill[1])
      fill.addColorStop(1, look.fill[2])
      ctx.fillStyle = fill
      ctx.shadowColor = look.shade
      ctx.shadowBlur = size / 40
      ctx.fill()
      ctx.shadowBlur = 0
      ctx.fillStyle = look.edge
      for (const p of sheet.dots) ctx.fillRect(...proj(p), dot, dot)
      ctx.fillStyle = sheet === top ? look.text : look.back
      for (const p of sheet.text) ctx.fillRect(...proj(p), dot, dot)
    }

    // a linha sendo digitada na folha de cima, e o cursor piscando no fim dela
    const from = -W + 0.14, len = Math.min(typed, 1) * (typing.end - from)
    ctx.fillStyle = look.edge
    for (let px = from; px <= from + len; px += 0.018) ctx.fillRect(...proj(top.put(px, typing.z + 0.085)), dot, dot)
    const lights = []
    const caret = proj(top.put(from + len + 0.02, typing.z + 0.085))

    // as rotas de luz e os pontos que correm por elas
    ctx.strokeStyle = look.route
    ctx.lineWidth = size / 1200
    paths.forEach((path, i) => {
      ctx.beginPath()
      path.forEach((p, k) => (k ? ctx.lineTo(...proj(p)) : ctx.moveTo(...proj(p))))
      ctx.stroke()
      lights.push(proj(path[(Math.floor(progress) + i * 13) % path.length]))
    })
    for (const p of spots) lights.push(proj(p))
    ctx.fillStyle = look.light
    ctx.shadowColor = look.glow
    ctx.shadowBlur = size / 85
    for (const p of lights) {
      ctx.beginPath()
      ctx.arc(...p, size / 310, 0, 2 * Math.PI)
      ctx.fill()
    }
    if (reduced.matches || Math.floor(progress / 18) % 2) ctx.fillRect(caret[0], caret[1] - size * 0.012, size / 400, size * 0.02)
    ctx.restore()
  }

  function loop(now) {
    // confere aqui também: o Chromium pode não disparar o 'change' com a página aberta. Para num quadro completo.
    if (reduced.matches) { typed = 1; draw(); return }
    if (last && pointer === null) yaw += (Math.min(now - last, 80) * Math.PI) / 75000
    if (last) {
      progress += Math.min(now - last, 80) / 45
      typed += Math.min(now - last, 80) / 4000
      if (typed > 1.6) typed = 0 // a linha fica pronta um tempo, depois recomeça
    }
    last = now
    draw()
    frame = requestAnimationFrame(loop)
  }
  function resume() {
    cancelAnimationFrame(frame)
    last = 0
    if (!signal.aborted && visible && !document.hidden && !reduced.matches) frame = requestAnimationFrame(loop)
  }
  function resize() {
    canvas.width = canvas.height = Math.min(1024, Math.round(canvas.clientWidth * devicePixelRatio))
    draw()
  }
  canvas.onpointerdown = (e) => {
    if (pointer !== null || e.button !== 0) return
    pointer = e.pointerId
    canvas.setPointerCapture(pointer)
    x = e.clientX
    y = e.clientY
  }
  canvas.onpointermove = (e) => {
    if (e.pointerId !== pointer) return
    const scale = Math.PI / (canvas.clientWidth * 0.76)
    yaw += (e.clientX - x) * scale
    // só de cima: por baixo a pilha seria só a folha do fundo. No toque, a vertical rola a página (touch-action: pan-y).
    if (e.pointerType !== 'touch') pitch = Math.max(0.2, Math.min(1.35, pitch + (e.clientY - y) * scale))
    x = e.clientX
    y = e.clientY
    if (reduced.matches) draw()
  }
  canvas.onlostpointercapture = (e) => {
    if (e.pointerId === pointer) pointer = null
  }
  const sizing = new ResizeObserver(resize)
  sizing.observe(canvas)
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    resume()
  })
  visibility.observe(canvas)
  document.addEventListener('visibilitychange', resume)
  reduced.addEventListener('change', resume)
  addEventListener('quiet-look', draw) // parada (movimento reduzido) também troca de cor
  if (reduced.matches) typed = 1
  resize()
  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame)
    sizing.disconnect()
    visibility.disconnect()
    document.removeEventListener('visibilitychange', resume)
    reduced.removeEventListener('change', resume)
    removeEventListener('quiet-look', draw)
  }, {once: true})
  resume()
}
