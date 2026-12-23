import { useEffect, useRef } from 'react'

type Ribbon = {
  color: string
  center: number
  amplitude: number
  phase: number
  frequency: number
  drift: number
}

const ribbons: Ribbon[] = [
  { color: '102,72,244', center: .89, amplitude: .185, phase: -1.08, frequency: 5.3, drift: 0.21 },
  { color: '29,102,255', center: .85, amplitude: .17, phase: -1.9, frequency: 5.95, drift: -.23 },
  { color: '88,82,255', center: .84, amplitude: .15, phase: -.15, frequency: 4.93, drift: .19 },
  { color: '60,183,255', center: .96, amplitude: .16, phase: -2.6, frequency: 6.25, drift: -.31 },
]

// Each group of curves unfolds like a ribbon. The center stays clear for the title.
export function Waves({ paused }: { paused: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const time = useRef(0)
  useEffect(() => {
    const canvas = ref.current!
    const ctx = canvas.getContext('2d')!
    let w = 0, h = 0, frame = 0, last = 0
    function paint() {
      ctx.clearRect(0, 0, w, h)
      const t = time.current
      const lines = w < 700 ? 44 : 72
      const step = Math.max(6, w / 146)
      ribbons.forEach(({color, center, amplitude, phase, frequency, drift}, group) => {
        const shift = Math.sin(t * drift + group) * .48
        ctx.strokeStyle = 'rgb(' + color + ')'
        for (let i = 0; i < lines; i++) {
          const u = i / lines
          const a = u - .5
          ctx.lineWidth = i % 12 === 0 ? 1.05 : .72
          ctx.globalAlpha = (.20 + .25 * Math.sin(Math.PI * u)) * (group === 3 ? .65 : 1)
          ctx.beginPath()
          for (let x = -step; x <= w + step; x += step) {
            const k = x / w
            const angle = k * frequency + phase + shift
            const wave = Math.sin(angle + a * 1.6) * amplitude
            const fold = .062 * Math.sin(k * 8 + group + a * 2.8 - t * drift)
            const y = center + wave + fold + a * .20 - .09 * k
            const envelope = w < 760 ? .46 : .80
            ctx.lineTo(x, h * (.90 + (y - .90) * envelope))
          }
          ctx.stroke()
        }
      })
    }
    function resize() {
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      paint()
    }
    function animate(now: number) {
      if (now - last >= 1000 / 30 - 1) {
        time.current += Math.min((now - last) / 1000, .06)
        last = now
        paint()
      }
      frame = requestAnimationFrame(animate)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    if (!paused) frame = requestAnimationFrame(animate)
    return () => { observer.disconnect(); cancelAnimationFrame(frame) }
  }, [paused])
  return <canvas className="waves" ref={ref} aria-hidden="true" />
}

export function Orb() {
  return <div className="orb" aria-hidden="true">
    <svg viewBox="0 0 180 180" fill="none">
      <defs>
        <radialGradient id="glass" cx=".28" cy=".22" r=".92">
          <stop stopColor="#f4ffff"/><stop offset=".18" stopColor="#92efff"/>
          <stop offset=".39" stopColor="#6c92ff"/><stop offset=".65" stopColor="#3b46f4"/>
          <stop offset=".85" stopColor="#7361ff"/><stop offset="1" stopColor="#d0ccff"/>
        </radialGradient>
        <linearGradient id="sheen" x2=".28" y2="1">
          <stop stopColor="#fff"/><stop offset=".62" stopColor="#8eefff" stopOpacity=".14"/>
          <stop offset="1" stopColor="#93faff"/>
        </linearGradient>
        <linearGradient id="film" x1="0" x2="1" y1=".7" y2=".35">
          <stop stopColor="#ccffff"/><stop offset=".18" stopColor="#5c6aff"/>
          <stop offset=".55" stopColor="#3834e8"/><stop offset=".92" stopColor="#d69eff"/><stop offset="1" stopColor="#ecf1ff"/>
        </linearGradient>
        <radialGradient id="rim">
          <stop offset=".75" stopColor="#fff" stopOpacity="0"/>
          <stop offset=".94" stopColor="#f3fdff" stopOpacity=".32"/>
          <stop offset=".99" stopColor="#fff" stopOpacity=".86"/>
          <stop offset="1" stopColor="#91a2ff"/>
        </radialGradient>
        <clipPath id="disc"><circle cx="90" cy="90" r="77"/></clipPath>
        <filter id="soft"><feGaussianBlur stdDeviation="3.3"/></filter>
      </defs>
      <g clipPath="url(#disc)">
        <circle cx="90" cy="90" r="77" fill="url(#glass)"/>
        <g className="orbit">
          <path d="M-5 75 Q66 173 121 58 T170 156 L47 192Z" fill="url(#film)" filter="url(#soft)"/>
          <path d="M6 80 Q73 164 129 61 T178 151" stroke="url(#sheen)" strokeWidth="2"/>
          <ellipse cx="92" cy="93" rx="67" ry="76" stroke="url(#sheen)" strokeWidth="5" transform="rotate(52 92 93)" filter="url(#soft)"/>
          <path d="M26 48 C101 -14 70 156 168 90 C202 130 47 217 26 48Z" fill="url(#sheen)" opacity=".55"/>
        </g>
        <g className="orbit counter">
          <path d="M-5 77 C24 165 149 31 182 91 C133 1 43 -22 -5 77Z" fill="url(#film)" opacity=".55" filter="url(#soft)"/>
          <path d="M10 71 C43 154 133 17 177 84" stroke="url(#sheen)" strokeWidth="1.5"/>
          <ellipse cx="95" cy="91" rx="63" ry="73" stroke="url(#sheen)" strokeWidth="1.5" transform="rotate(72 95 91)"/>
        </g>
        <circle cx="90" cy="90" r="77" fill="url(#rim)"/>
        <ellipse cx="61" cy="38" rx="33" ry="10" transform="rotate(-25 61 38)" fill="#fff" opacity=".82" filter="url(#soft)"/>
        <path d="M36 44 Q50 25 80 21" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".85"/>
        <path d="M105 155 Q144 145 154 113" stroke="#fff" strokeWidth="2" strokeLinecap="round" opacity=".8"/>
      </g>
      <path d="M90 52 C95 79 101 85 128 90 C101 95 95 101 90 128 C85 101 79 95 52 90 C79 85 85 79 90 52Z" fill="white"/>
    </svg>
  </div>
}
