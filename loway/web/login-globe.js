// Adapted from LowayTech/website 4d5cf6a, globe2d.ts and scene.ts.
export async function mount(canvas, signal) {
  const url = new URL('./land.json', import.meta.url)
  url.search = new URL(import.meta.url).search
  const rows = await (await fetch(url, {signal})).json()
  if (signal.aborted) return
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D indisponível')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const points = []
  for (const [lat, count, indices] of rows) {
    const a = (lat * Math.PI) / 180
    for (const j of indices) {
      const b = (j * 2 * Math.PI) / count - Math.PI
      points.push([Math.cos(a) * Math.sin(b), Math.sin(a), Math.cos(a) * Math.cos(b)])
    }
  }
  function position(latitude, longitude) {
    const lat = latitude * Math.PI / 180, lon = longitude * Math.PI / 180
    return [Math.cos(lat)*Math.sin(lon), Math.sin(lat), Math.cos(lat)*Math.cos(lon)]
  }
  const cities = [
    [-23.55, -46.63],
    [40.71, -74],
    [51.5, -0.12],
    [6.52, 3.38],
    [-34.6, -58.38],
    [35.68, 139.69],
    [1.35, 103.8],
    [25.2, 55.27],
    [19.43, -99.13],
  ].map(([lat, lon]) => position(lat, lon))
  const routes = [
    [0, 1],
    [0, 2],
    [0, 3],
    [1, 2],
    [4, 0],
    [2, 7],
    [5, 6],
    [6, 7],
    [8, 1],
    [3, 7],
  ]
  const paths = routes.map(([a,b]) => Array.from({length:81}, (_,i) => {
    const t = i/80
    const p = cities[a].map((v,j) => v*(1-t) + cities[b][j]*t)
    const scale = (1 + 0.18*Math.sin(Math.PI*t))/Math.hypot(...p)
    return p.map(v => v*scale)
  }))
  let progress = 0
  let yaw = 0.62,
    pitch = 0.15,
    x = 0,
    y = 0,
    pointer = null
  let frame = 0,
    last = 0,
    visible = true
  function draw() {
    if (!canvas.width) return
    const angle = yaw
    const size = canvas.width,
      r = ((size * 1.85) / 4.9)
    ctx.clearRect(0, 0, size, size)
    ctx.save()
    ctx.translate(size / 2, size / 2)
    ctx.rotate(0.409)
    const rim = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
    rim.addColorStop(0, '#000')
    rim.addColorStop(0.83, '#080808')
    rim.addColorStop(1, '#444')
    ctx.fillStyle = rim
    ctx.beginPath()
    ctx.arc(0, 0, r, 0, Math.PI * 2)
    ctx.fill()
    const c = Math.cos(angle),
      s = Math.sin(angle),
      u = Math.cos(pitch),
      v = Math.sin(pitch)
    ctx.fillStyle = '#eee'
    const dot = Math.max(1, size * 0.0018)
    for (const [px, py, pz] of points) {
      const z = pz * c - px * s
      if (z * u + py * v < 0) continue
      ctx.fillRect((px * c + pz * s) * r, (z * v - py * u) * r, dot, dot)
    }
    function project([px,py,pz]) {
      const z = pz*c - px*s, x = px*c + pz*s, y = z*v - py*u
      if (z*u + py*v < 0 && x*x+y*y < 1) return null
      return [x*r, y*r]
    }
    const lights = cities.map(project)
    ctx.strokeStyle = '#ffffff75'
    ctx.lineWidth = size/1200
    paths.forEach((path,i) => {
      ctx.beginPath()
      let pen = false
      for (const point of path) {
        const p = project(point)
        if (p) {
          if (pen) ctx.lineTo(...p)
          else ctx.moveTo(...p)
        }
        pen = !!p
      }
      ctx.stroke()
      lights.push(project(path[(Math.floor(progress)+i*13)%path.length]))
    })
    ctx.shadowColor = '#fff'
    ctx.shadowBlur = size/85
    for (const p of lights) {
      if (!p) continue
      ctx.beginPath()
      ctx.arc(...p, size/310, 0, 2*Math.PI)
      ctx.fill()
    }
    ctx.restore()
  }
  function loop(now) {
    if (last && pointer === null) yaw += (Math.min(now - last, 80) * Math.PI) / 75000
    if (last) progress += Math.min(now-last,80)/45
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
    pitch = Math.max(-1.3, Math.min(1.3, pitch + (e.clientY - y) * scale))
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
  resize()
  signal.addEventListener('abort', () => {
    cancelAnimationFrame(frame)
    sizing.disconnect()
    visibility.disconnect()
    document.removeEventListener('visibilitychange', resume)
    reduced.removeEventListener('change', resume)
  }, {once:true})
  resume()
}
