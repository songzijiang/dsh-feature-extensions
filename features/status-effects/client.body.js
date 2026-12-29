// 由 tools/sync-upstream.mjs 从 dsh-status-effects/lib/client.js 机械切出。
// 这是一个**函数体**：调用方负责包成 function createXxx(require) { ... }。
// 改这里 = 改该功能的客户端实现；上游目录只作为对照，不参与构建。

    const React = require('react')
    const h = React.createElement

    const STATE_PATH = '/api/status-effects/state'
    const CONFIG_PATH = '/api/status-effects/config'
    // 动效层要尽量压在浮层之上；int32 上限是浏览器能接受的最大 z-index。
    const OVERLAY_Z = 2147483647
    const REV = '0.2.1'
    try {
      if (typeof window !== 'undefined' && window !== null) window.__DSSE_REV__ = REV
    } catch {
      /* 版本探针失败不影响功能 */
    }

    // ==================== 调色板 ====================

    /**
     * 动效粒子是装饰层，颜色不走 --dsw-* token（token 服务组件表面）。
     * 所以这里明写深浅两套：深色主题用亮色，浅色主题换成同色相压暗版，
     * 否则星尘、绽放这类近白粒子落在白底上直接看不见。
     */
    function isDarkTheme() {
      try {
        return typeof document !== 'undefined' && document.body !== null
          ? document.body.hasAttribute('data-ds-dark-theme')
          : true
      } catch {
        return true
      }
    }

    const PALETTES_DARK = {
      // 完成：暖金 + 青 + 紫，喜庆但不刺眼
      complete: ['#ffd166', '#ffb703', '#8ecae6', '#48cae4', '#c77dff', '#ff8fab', '#95d5b2'],
      tool: ['#4cc9f0', '#7bdff2', '#90e0ef', '#a9d6e5'],
      ask: ['#ffd166', '#ffb703', '#ffe8a3', '#ffc971'],
      error: ['#ef476f', '#ff6b6b', '#f4978e', '#ffb4a2'],
      // 彩纸：饱和度高、色相分散，落在深色 UI 上像节日碎纸
      confetti: ['#ff6b6b', '#ffd93d', '#6bcb77', '#4d96ff', '#c77dff', '#ff9f68', '#4cc9f0'],
      // 星尘：冷白偏蓝，柔和不抢眼
      stardust: ['#eaf6ff', '#cfe8ff', '#b6d8ff', '#ffffff'],
      // 绽放：粉紫暖调
      bloom: ['#ffafcc', '#ffd6e0', '#cdb4db', '#bde0fe', '#fff1e6'],
    }

    const PALETTES_LIGHT = {
      complete: ['#c98a00', '#b57400', '#2a8fb8', '#1f9bb5', '#7a4fd0', '#d9567a', '#2f8f5b'],
      tool: ['#1f8fc9', '#2a9ed8', '#4aa8d0', '#16759e'],
      ask: ['#d19a00', '#b07f00', '#dcb336', '#c99200'],
      error: ['#d13b5c', '#e05570', '#c93250', '#e07a86'],
      confetti: ['#d94f4f', '#c9a600', '#2f9e4f', '#2f6fd9', '#8f4fd9', '#e0762f', '#1f8fb8'],
      stardust: ['#6b8bb0', '#547aa0', '#7f9cc0', '#47657f'],
      bloom: ['#d96a98', '#c47aa0', '#9a6fc0', '#5f80d0', '#c98a5f'],
    }

    /** 按当前主题读色板，调用处不用关心深浅。 */
    const PALETTES = new Proxy(
      {},
      {
        get(_target, key) {
          if (typeof key !== 'string') return undefined
          const source = isDarkTheme() ? PALETTES_DARK : PALETTES_LIGHT
          return source[key]
        },
      },
    )

    function pick(list) {
      return list[Math.floor(Math.random() * list.length)]
    }

    /** 强度系数：subtle 时粒子更少、更淡。 */
    const INTENSITY = {
      full: { count: 1, alpha: 1, size: 1 },
      subtle: { count: 0.5, alpha: 0.62, size: 0.8 },
    }

    // ==================== 效果名（与宿主 lib/host.js 的 EFFECT_NAMES 逐字一致） ====================

    /** 效果名 → 中文名；设置页的按钮顺序就是 EFFECT_NAMES 的顺序。 */
    const EFFECT_OPTIONS = [
      { value: 'fireworks', label: '烟花' },
      { value: 'meteor', label: '流星' },
      { value: 'ripple', label: '涟漪' },
      { value: 'halo', label: '光环' },
      { value: 'confetti', label: '彩纸' },
      { value: 'stardust', label: '星尘' },
      { value: 'bloom', label: '绽放' },
      { value: 'none', label: '无' },
    ]
    const EFFECT_NAMES = EFFECT_OPTIONS.map((option) => option.value)

    /** 五个可配置条目 → 出厂效果；`click` 是本地鼠标左键。 */
    const DEFAULT_EFFECTS = Object.freeze({
      complete: 'confetti',
      tool: 'none',
      ask: 'halo',
      error: 'stardust',
      click: 'ripple',
    })

    const STATE_ROWS = [
      { kind: 'complete', label: '轮次完成', hint: '一轮正常结束时' },
      { kind: 'tool', label: '调用工具', hint: '每次工具开始执行' },
      { kind: 'ask', label: '向你提问', hint: '模型提问、等你回答时' },
      { kind: 'error', label: '轮次失败', hint: '报错 / 超长 / 被拦下' },
      { kind: 'click', label: '鼠标点击', hint: '在 DSH 里左键点一下（以鼠标位置为中心）' },
    ]

    /** 归一化「状态 → 效果」表；非法值退回出厂效果。 */
    function normalizeEffects(raw) {
      const source = raw !== null && typeof raw === 'object' ? raw : {}
      const out = {}
      for (const kind of Object.keys(DEFAULT_EFFECTS)) {
        const value = source[kind]
        out[kind] = typeof value === 'string' && EFFECT_NAMES.includes(value) ? value : DEFAULT_EFFECTS[kind]
      }
      return out
    }

    /**
     * 连续点击的最小间隔。点击是最频繁的触发源（拖选、连点、双击都是一串 pointerdown），
     * 不节流的话粒子数会在几百毫秒内堆到失控。110ms ≈ 每秒最多 9 次。
     */
    const CLICK_GAP_MS = 110

    /**
     * 左键点击该播什么（纯逻辑，便于自测）。
     *
     * @param chosen 「状态 → 效果」表（来自宿主快照）
     * @param lastAt 上一次播放的时间戳；null 表示还没播过
     * @returns 效果名；`null` = 这次不播（选了「无」/ 值非法 / 距上次太近）
     */
    function clickPlayback(chosen, lastAt, now, gapMs = CLICK_GAP_MS) {
      const effect = chosen?.click
      if (typeof effect !== 'string' || !EFFECT_NAMES.includes(effect) || effect === 'none') return null
      if (lastAt !== null && lastAt !== undefined && now - lastAt < gapMs) return null
      return effect
    }

    // ==================== 状态轮询（一个定时器，全部订阅者共用） ====================

    const DEFAULT_CONFIG = {
      enabled: true,
      intensity: 'full',
      pollMs: 300,
      // 小宠物（子智能体）开关，默认开；由宿主配置与偏好文件决定
      pets: true,
      effects: { ...DEFAULT_EFFECTS },
    }

    const store = (function () {
      const listeners = new Set()
      let timer = null
      let inFlight = false
      let since = null // null = 还没对齐基线（首帧只记 revision，不重放历史动画）
      let snapshot = { ask: null, config: DEFAULT_CONFIG, events: [], subagents: [] }

      function notify() {
        for (const listener of [...listeners]) {
          try {
            listener(snapshot)
          } catch {
            /* 单个订阅者出错不影响其它 */
          }
        }
      }

      async function refresh() {
        if (inFlight || listeners.size === 0) return
        try {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        } catch {
          /* ignore */
        }
        inFlight = true
        try {
          const url = since === null ? STATE_PATH : `${STATE_PATH}?since=${since}`
          const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' })
          if (!response.ok || listeners.size === 0) return
          const next = await response.json()
          if (next === null || typeof next !== 'object' || next.ok !== true || listeners.size === 0) return

          const revision = Number(next.revision ?? 0)
          let events = []
          if (since === null) {
            since = Number.isFinite(revision) ? revision : 0
          } else {
            since = Number.isFinite(revision) ? revision : since
            events = Array.isArray(next.events) ? next.events : []
            // 页面被后台节流后可能有几十条积压 —— 只播最新的三条，别刷屏。
            if (events.length > 3) events = events.slice(events.length - 3)
          }

          snapshot = {
            ask: next.ask ?? null,
            config: normalizeConfig(next.config),
            events,
            // 正在跑的子智能体 id 列表（宿主按 subagent/start|end 维护，另有两层兜底）：
            // 一个 id = 一只小宠物
            subagents: Array.isArray(next.subagents) ? next.subagents.map(String) : [],
          }
          notify()
        } catch {
          /* 网络瞬断忽略，下个周期再试 */
        } finally {
          inFlight = false
        }
      }

      function normalizeConfig(raw) {
        if (raw === null || typeof raw !== 'object') return DEFAULT_CONFIG
        const intensity = ['full', 'subtle', 'off'].includes(raw.intensity) ? raw.intensity : 'full'
        const pollMs = Number(raw.pollMs)
        return {
          enabled: raw.enabled !== false,
          intensity,
          pollMs: Number.isFinite(pollMs) && pollMs >= 120 ? pollMs : 300,
          pets: raw.pets !== false,
          effects: normalizeEffects(raw.effects),
        }
      }

      return {
        subscribe(listener) {
          listeners.add(listener)
          try {
            listener({ ...snapshot, events: [] })
          } catch {
            /* ignore */
          }
          if (timer === null) {
            void refresh()
            timer = setInterval(() => void refresh(), DEFAULT_CONFIG.pollMs)
          }
          return () => {
            listeners.delete(listener)
            if (listeners.size === 0) {
              if (timer !== null) {
                clearInterval(timer)
                timer = null
              }
              since = null
              snapshot = { ...snapshot, events: [] }
            }
          }
        },
        /** 轮询间隔随宿主配置变化：重建定时器（懒启动，没人订阅时不动）。 */
        retime(pollMs) {
          if (timer === null) return
          clearInterval(timer)
          timer = setInterval(() => void refresh(), pollMs)
        },
      }
    })()

    // ==================== 动效引擎 ====================

    const MAX_DT = 48 // 一帧最多补 48ms，防止切回前台时粒子瞬移

    /**
     * 建一个全屏动效引擎。
     *
     * 绘制模型：每帧先用 `destination-out` 把上一帧擦掉一部分（留下拖尾），再用
     * `lighter` 叠加新粒子。烟花/彗星这类发光效果靠这一手就有尾迹，不必逐粒子存历史。
     *
     * @param canvas 真实 canvas（测试时可传带 getContext 的假对象）
     * @param env { width, height, dpr, reducedMotion } —— 纯数据，便于自测
     */
    function createEffectsEngine(canvas, env) {
      const state = {
        width: Math.max(1, env.width),
        height: Math.max(1, env.height),
        dpr: env.dpr > 0 ? env.dpr : 1,
        reducedMotion: env.reducedMotion === true,
      }
      const context = canvas.getContext('2d')
      let effects = []
      let persistentHalo = null
      let running = false
      let raf = 0
      let lastTime = 0
      let intensity = 'full'
      let disposed = false

      function scale() {
        return state.reducedMotion ? INTENSITY.subtle : INTENSITY[intensity] ?? INTENSITY.full
      }

      function dark() {
        return state.reducedMotion || intensity === 'subtle'
      }

      function resize(width, height, dpr) {
        state.width = Math.max(1, width)
        state.height = Math.max(1, height)
        state.dpr = dpr > 0 ? dpr : 1
        if (typeof canvas.width === 'number') {
          canvas.width = Math.floor(state.width * state.dpr)
          canvas.height = Math.floor(state.height * state.dpr)
        }
        if (context !== null && typeof context.setTransform === 'function') {
          context.setTransform(state.dpr, 0, 0, state.dpr, 0, 0)
        }
      }

      /**
       * 把 `{ x, y }` 规整成画布内的一点；缺失或非数字返回 null（= 用效果自己的默认位置）。
       * 点击坐标来自 pointerdown 的 clientX/clientY，画布是 fixed inset:0，两者同为视口 CSS 像素。
       */
      function normalizeOrigin(origin) {
        if (origin === undefined || origin === null) return null
        const x = Number(origin.x)
        const y = Number(origin.y)
        if (!Number.isFinite(x) || !Number.isFinite(y)) return null
        return {
          x: Math.min(Math.max(x, 0), state.width),
          y: Math.min(Math.max(y, 0), state.height),
        }
      }

      // ---------- 效果：烟花 ----------

      function spawnFireworkBurst(delayMs, palette, factor, origin = null) {
        // origin 非空 = 鼠标点击触发：爆裂中心就是点击位置（带一点抖动，避免连点完全重叠）
        const originX =
          origin === null
            ? state.width * (0.18 + Math.random() * 0.64)
            : origin.x + (Math.random() - 0.5) * 26
        const originY =
          origin === null
            ? state.height * (0.16 + Math.random() * 0.3)
            : origin.y + (Math.random() - 0.5) * 26
        const color = pick(palette)
        const count = Math.round((64 + Math.random() * 46) * factor.count)
        const speedBase = 2.1 + Math.random() * 1.9
        const particles = []
        for (let index = 0; index < count; index += 1) {
          const angle = (Math.PI * 2 * index) / count + Math.random() * 0.1
          const speed = (speedBase + Math.random() * 3.1) * factor.size
          particles.push({
            x: originX,
            y: originY,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 1,
            decay: 0.0072 + Math.random() * 0.0095,
            color: Math.random() < 0.34 ? pick(palette) : color,
            size: (1.1 + Math.random() * 1.7) * factor.size,
            twinkle: Math.random() < 0.3,
          })
        }
        // 二次爆裂：一两颗小火星在稍后拖出小尾巴
        const sparks = []
        const sparkCount = Math.round(10 * factor.count)
        for (let index = 0; index < sparkCount; index += 1) {
          const angle = Math.random() * Math.PI * 2
          const speed = 0.7 + Math.random() * 1.3
          sparks.push({
            x: originX,
            y: originY,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 1,
            decay: 0.014,
            color: pick(palette),
            size: 1,
            delay: 180 + Math.random() * 260,
          })
        }
        return {
          kind: 'fireworks',
          age: -delayMs,
          done: false,
          update(dt) {
            if (this.age < 0) {
              this.age += dt
              return
            }
            stepParticles(particles, dt, 0.055)
            stepParticles(sparks, dt, 0.02, 1)
            this.done = particles.length === 0 && sparks.length === 0
          },
          draw(g) {
            if (this.age < 0) return
            drawParticles(g, particles, factor.alpha, true)
            drawParticles(g, sparks, factor.alpha, false)
          },
        }
      }

      function playFireworks(count, origin = null) {
        const factor = scale()
        // 点击触发的只放一束：连点很频繁，多束堆在同一点又吵又费粒子。
        const bursts =
          origin === null ? Math.max(1, Math.round(count * (factor.count < 1 ? 0.6 : 1))) : 1
        for (let index = 0; index < bursts; index += 1) {
          effects.push(
            spawnFireworkBurst(index * (150 + Math.random() * 260), PALETTES.complete, factor, origin),
          )
        }
      }

      // ---------- 效果：工具光轨（彗星） ----------

      function playComet(origin = null) {
        const factor = scale()
        const fromLeft = Math.random() < 0.5
        let startX
        let endX
        let startY
        let endY
        if (origin === null) {
          startX = fromLeft ? -60 : state.width + 60
          endX = fromLeft ? state.width * 0.68 : state.width * 0.32
          startY = state.height * (0.14 + Math.random() * 0.22)
          endY = startY + state.height * (0.16 + Math.random() * 0.2)
        } else {
          // 点击触发：光轨**穿过**点击位置（轨迹中点对准鼠标），方向随机。
          const halfW = Math.max(140, state.width * 0.26)
          const halfH = state.height * (0.05 + Math.random() * 0.05)
          startX = origin.x + (fromLeft ? -halfW : halfW)
          endX = origin.x + (fromLeft ? halfW : -halfW)
          startY = origin.y - halfH
          endY = origin.y + halfH
        }
        // 弧线抬升量：点击场景压小，免得轨迹明显偏离鼠标位置
        const arc = origin === null ? 0.1 : 0.035
        const duration = 560 + Math.random() * 260
        const trail = []
        const particles = []
        let elapsed = 0
        let emit = 0
        const color = pick(PALETTES.tool)
        return {
          kind: 'meteor',
          done: false,
          update(dt) {
            elapsed += dt
            const t = Math.min(1, elapsed / duration)
            const eased = 1 - (1 - t) * (1 - t) // ease-out
            const x = startX + (endX - startX) * eased
            const y = startY + (endY - startY) * eased - Math.sin(eased * Math.PI) * state.height * arc
            trail.push({ x, y, life: 1 })
            if (trail.length > 26) trail.shift()
            for (const point of trail) point.life -= 0.02 * (dt / 16)
            // 只在飞行途中撒火星：到终点后还继续发射的话，粒子永远清不完、效果不会结束。
            if (t < 1) {
              emit += dt
              while (emit > 34) {
                emit -= 34
                const angle = Math.random() * Math.PI * 2
                const speed = 0.4 + Math.random() * 1.1
                particles.push({
                  x,
                  y,
                  vx: Math.cos(angle) * speed,
                  vy: Math.sin(angle) * speed,
                  life: 1,
                  decay: 0.022,
                  color,
                  size: 1,
                  twinkle: false,
                })
              }
            }
            stepParticles(particles, dt, 0.012)
            this.done = t >= 1 && particles.length === 0
          },
          draw(g) {
            // 尾巴：从旧到新逐段画线，越新越亮
            for (let index = 1; index < trail.length; index += 1) {
              const from = trail[index - 1]
              const to = trail[index]
              const weight = (index / trail.length) * Math.max(0, to.life)
              if (weight <= 0) continue
              g.globalAlpha = weight * 0.85 * factor.alpha
              g.strokeStyle = color
              g.lineWidth = 1 + weight * 2.6
              g.beginPath()
              g.moveTo(from.x, from.y)
              g.lineTo(to.x, to.y)
              g.stroke()
            }
            const head = trail[trail.length - 1]
            if (head !== undefined) {
              g.globalAlpha = 0.95 * factor.alpha
              const glow = g.createRadialGradient(head.x, head.y, 0, head.x, head.y, 22)
              glow.addColorStop(0, color)
              glow.addColorStop(1, 'rgba(0,0,0,0)')
              g.fillStyle = glow
              g.beginPath()
              g.arc(head.x, head.y, 22, 0, Math.PI * 2)
              g.fill()
            }
            drawParticles(g, particles, factor.alpha, false)
          },
        }
      }

      // ---------- 效果：失败涟漪 ----------

      function playRipple(origin = null) {
        const factor = scale()
        const centerX = origin === null ? state.width * (0.3 + Math.random() * 0.4) : origin.x
        const centerY = origin === null ? state.height * (0.3 + Math.random() * 0.3) : origin.y
        const rings = 3
        // 点击触发时半径收小：连点时不会一圈圈铺满整屏
        const maxRadius =
          origin === null
            ? Math.min(state.width, state.height) * (0.32 + Math.random() * 0.16)
            : Math.min(state.width, state.height) * 0.16
        const duration = 900 + Math.random() * 300
        let elapsed = 0
        const shards = []
        const shardCount = Math.round(26 * factor.count)
        for (let index = 0; index < shardCount; index += 1) {
          const angle = Math.random() * Math.PI * 2
          const speed = 0.8 + Math.random() * 2.4
          shards.push({
            x: centerX,
            y: centerY,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed,
            life: 1,
            decay: 0.016,
            color: pick(PALETTES.error),
            size: 1.2,
            twinkle: false,
          })
        }
        return {
          kind: 'ripple',
          done: false,
          update(dt) {
            elapsed += dt
            stepParticles(shards, dt, 0.02)
            this.done = elapsed >= duration && shards.length === 0
          },
          draw(g) {
            if (elapsed < duration) {
              for (let index = 0; index < rings; index += 1) {
                const offset = index * 0.18
                const t = elapsed / duration - offset
                if (t <= 0 || t >= 1) continue
                const radius = maxRadius * t
                const alpha = (1 - t) * (1 - t) * 0.6 * factor.alpha
                g.globalAlpha = alpha
                g.strokeStyle = pick(PALETTES.error)
                g.lineWidth = 2.4 * (1 - t) + 0.6
                g.beginPath()
                g.arc(centerX, centerY, radius, 0, Math.PI * 2)
                g.stroke()
              }
            }
            drawParticles(g, shards, factor.alpha, false)
          },
        }
      }

      // ---------- 效果：提问光环（持续） ----------

      /**
       * 「模型在等你回答」的持续提示：作曲区上方一圈缓慢呼吸的暖色光环，
       * 边缘偶尔升起星点。它由宿主状态驱动开/关，而不是一次性闪烁。
       */
      function createHalo() {
        let elapsed = 0
        let stars = []
        let emit = 0
        let presence = 0 // 0→1 淡入淡出，避免出现/消失时跳变
        let active = false
        return {
          setActive(value) {
            active = value === true
          },
          get active() {
            return active || presence > 0.01
          },
          update(dt) {
            elapsed += dt
            const target = active ? 1 : 0
            presence += (target - presence) * Math.min(1, dt / 260)
            if (presence < 0.01 && !active) presence = 0
            emit += dt
            if (active && emit > 320) {
              emit = 0
              pushStar(stars)
            }
            stars = stepStars(stars, dt)
          },
          draw(g) {
            if (presence <= 0.01) return
            haloPaint(g, { presence, elapsed, stars, factor: scale() })
          },
        }
      }

      /**
       * 光环的几何与配色；持久光环与一次性光环共用同一份画法。
       *
       * **全程用径向渐变的环带，绝不描边。** 早先用 `stroke()` 画椭圆边，在深色背景上
       * 就是一条生硬的白圈（像"煎蛋"）：边缘发死、压不住呼吸感，跟周围柔光也接不上。
       * 现在靠渐变 stop 在环半径附近密集来造"环"，边缘自然消散。
       *
       * 不传 `center` = 「作曲区上方」的提问光环（压扁成地平线感）；点击特效传鼠标位置（正圆）。
       */
      function haloPaint(g, { presence, elapsed, stars, factor, center = null }) {
        const anchored = center !== null
        const centerX = anchored ? center.x : state.width / 2
        const centerY = anchored ? center.y : state.height - 104
        const squash = anchored ? 1 : 0.5
        const base = anchored ? 48 : 78
        const breathe = 0.5 + 0.5 * Math.sin(elapsed / 640)
        const radius = (base + breathe * base * 0.16) * (dark() ? 0.9 : 1)
        const strength = presence * factor.alpha * (dark() ? 0.62 : 1)
        if (strength <= 0.01) return

        // 亮度标定：每帧只擦 22%（destination-out），所以静止部分会累积到 ≈ 单帧值 / 0.22
        // （约 4.5 倍）。这里的 alpha 都是"单帧值"，别按最终观感去写，否则一片过曝白斑。

        // 关键：渐变的**起始半径**推到环上（r0 > 0），中心留空 —— 否则填成一颗发光的球，
        // 不是光环。中心也不要加"光核"：白核一大就成了眼球，环本身才是主体。

        // ① 主环带：半径附近 alpha 陡升陡降成"环脊"，外侧拖一点尾巴当柔光。
        //    刻意**不做**大范围外雾：低 alpha 暖色铺开在深色背景上就是一层发灰的脏雾。
        //    浅色主题下暖金在白底上对比不够，换成加深一档的琥珀并提高单帧 alpha。
        const band = g.createRadialGradient(
          centerX,
          centerY,
          radius * 0.88,
          centerX,
          centerY,
          radius * 1.22,
        )
        if (isDarkTheme()) {
          band.addColorStop(0, 'rgba(255, 209, 102, 0)')
          band.addColorStop(0.26, `rgba(255, 246, 214, ${0.2 * strength})`)
          band.addColorStop(0.44, `rgba(255, 226, 158, ${0.115 * strength})`)
          band.addColorStop(0.66, `rgba(255, 190, 70, ${0.035 * strength})`)
          band.addColorStop(1, 'rgba(255, 176, 60, 0)')
        } else {
          band.addColorStop(0, 'rgba(214, 150, 0, 0)')
          band.addColorStop(0.26, `rgba(230, 170, 30, ${0.3 * strength})`)
          band.addColorStop(0.44, `rgba(220, 160, 20, ${0.19 * strength})`)
          band.addColorStop(0.66, `rgba(200, 140, 10, ${0.07 * strength})`)
          band.addColorStop(1, 'rgba(190, 130, 0, 0)')
        }
        g.globalAlpha = 1
        g.fillStyle = band
        g.beginPath()
        g.ellipse(centerX, centerY, radius * 1.22, radius * 1.22 * squash, 0, 0, Math.PI * 2)
        g.fill()

        // ③ 环绕光点：沿环缓慢公转 + 闪烁 —— 光环"活着"的关键（会移动，不参与上面的累积）
        const orbiters = anchored ? 7 : 6
        for (let index = 0; index < orbiters; index += 1) {
          const phase = elapsed / 1100 + (index * Math.PI * 2) / orbiters
          const orbit = radius * (1.0 + 0.05 * Math.sin(elapsed / 700 + index))
          const x = centerX + Math.cos(phase) * orbit
          const y = centerY + Math.sin(phase) * orbit * squash
          const twinkle = 0.5 + 0.5 * Math.sin(elapsed / 260 + index * 1.9)
          g.globalAlpha = strength * (0.3 + 0.65 * twinkle)
          g.fillStyle = isDarkTheme() ? '#fff6d8' : '#c98a00'
          g.beginPath()
          g.arc(x, y, 1.3 + twinkle * 1.2, 0, Math.PI * 2)
          g.fill()
          g.globalAlpha = strength * 0.055 * twinkle
          g.beginPath()
          g.arc(x, y, 5 + 2.5 * twinkle, 0, Math.PI * 2)
          g.fill()
        }
        g.globalAlpha = 1

        // ⑤ 上升星点（提问场景的"灵气"）
        drawParticles(g, stars, factor.alpha, true)
      }

      /** 升起一颗星点（两个光环共用）。传 center 时从该点附近升起（点击特效）。 */
      function pushStar(stars, center = null) {
        const anchored = center !== null
        stars.push({
          x: anchored
            ? center.x + (Math.random() - 0.5) * 140
            : state.width * (0.5 + (Math.random() - 0.5) * 0.2),
          y: anchored ? center.y : state.height - 60,
          vx: (Math.random() - 0.5) * 0.32,
          vy: -0.5 - Math.random() * 0.6,
          life: 1,
          decay: 0.008,
          color: pick(PALETTES.ask),
          size: 1 + Math.random() * 1.2,
          twinkle: true,
        })
      }

      /** 推进星点（两个光环共用）。 */
      function stepStars(stars, dt) {
        for (const star of stars) {
          star.x += star.vx * (dt / 16)
          star.y += star.vy * (dt / 16)
          star.vy *= 0.995
          star.life -= star.decay * (dt / 16)
        }
        return stars.filter((star) => star.life > 0)
      }

      /**
       * 一次性光环（约 2 秒）：给「提问」选光环时的一次性播法，也给设置页预览按钮用。
       * 形状与持久光环完全一致，靠 presence 曲线自己淡入淡出。
       */
      function playHaloOnce(origin = null) {
        const factor = scale()
        const duration = 2000
        let stars = []
        let elapsed = 0
        let emit = 0
        return {
          kind: 'halo',
          done: false,
          update(dt) {
            elapsed += dt
            emit += dt
            if (elapsed < duration * 0.7 && emit > 260) {
              emit = 0
              pushStar(stars, origin)
            }
            stars = stepStars(stars, dt)
            this.done = elapsed >= duration && stars.length === 0
          },
          draw(g) {
            const t = elapsed / duration
            const presence = t < 0.22 ? t / 0.22 : t < 0.55 ? 1 : Math.max(0, 1 - (t - 0.55) / 0.45)
            if (presence <= 0.01) return
            haloPaint(g, { presence, elapsed, stars, factor, center: origin })
          },
        }
      }

      // ---------- 效果：彩纸（庆祝） ----------

      /**
       * 彩色纸屑从落点向四周喷出，带自转与重力，最后飘落淡出。
       *
       * 每片纸屑画成**一小段带线宽的短线**而不是旋转矩形：省掉 canvas 变换，
       * 角度存在粒子自身即可（自测与离线回放也能完整复现它）。
       */
      function playConfetti(origin = null) {
        const factor = scale()
        const centerX = origin === null ? state.width * (0.3 + Math.random() * 0.4) : origin.x
        const centerY = origin === null ? state.height * (0.34 + Math.random() * 0.22) : origin.y
        const count = Math.round((54 + Math.random() * 26) * factor.count)
        const speed = Math.min(state.width, state.height) * 0.012 * factor.size
        const pieces = []
        for (let index = 0; index < count; index += 1) {
          const angle = Math.random() * Math.PI * 2
          const velocity = speed * (0.5 + Math.random() * 1.5)
          pieces.push({
            x: centerX,
            y: centerY,
            vx: Math.cos(angle) * velocity * (0.7 + Math.random() * 0.9),
            vy: Math.sin(angle) * velocity - speed * 0.5,
            angle: Math.random() * Math.PI,
            spin: (Math.random() - 0.5) * 0.36,
            len: 4.5 + Math.random() * 4.5,
            wide: 1.8 + Math.random() * 1.4,
            life: 1,
            decay: 0.0055 + Math.random() * 0.005,
            color: pick(PALETTES.confetti),
          })
        }
        const duration = 1500 + Math.random() * 500
        let elapsed = 0
        return {
          kind: 'confetti',
          done: false,
          update(dt) {
            const steps = dt / 16
            elapsed += dt
            for (const piece of pieces) {
              piece.life -= piece.decay * steps
              piece.x += piece.vx * steps
              piece.y += piece.vy * steps
              piece.vy += 0.085 * steps // 重力
              piece.vx *= 0.988
              piece.vy *= 0.995
              piece.angle += piece.spin * steps
            }
            for (let index = pieces.length - 1; index >= 0; index -= 1) {
              if (pieces[index].life <= 0) pieces.splice(index, 1)
            }
            this.done = elapsed >= duration && pieces.length === 0
          },
          draw(g) {
            for (const piece of pieces) {
              const alpha = Math.max(0, Math.min(1, piece.life)) * factor.alpha
              if (alpha <= 0.01) continue
              const halfX = Math.cos(piece.angle) * piece.len * 0.5
              const halfY = Math.sin(piece.angle) * piece.len * 0.5
              g.globalAlpha = alpha
              g.strokeStyle = piece.color
              g.lineWidth = piece.wide
              g.beginPath()
              g.moveTo(piece.x - halfX, piece.y - halfY)
              g.lineTo(piece.x + halfX, piece.y + halfY)
              g.stroke()
            }
            g.globalAlpha = 1
          },
        }
      }

      // ---------- 效果：星尘 ----------

      /** 细小光点从落点向外飘散并闪烁，像一层会呼吸的星屑（比烟花安静得多）。 */
      function playStardust(origin = null) {
        const factor = scale()
        const centerX = origin === null ? state.width * (0.5 + (Math.random() - 0.5) * 0.3) : origin.x
        const centerY =
          origin === null ? state.height * (0.42 + (Math.random() - 0.5) * 0.2) : origin.y
        const count = Math.round((66 + Math.random() * 30) * factor.count)
        const spread = Math.min(state.width, state.height) * 0.2
        const stars = []
        for (let index = 0; index < count; index += 1) {
          const angle = Math.random() * Math.PI * 2
          const radius = spread * Math.pow(Math.random(), 0.6)
          stars.push({
            x: centerX + Math.cos(angle) * radius,
            y: centerY + Math.sin(angle) * radius,
            vx: Math.cos(angle) * (0.18 + Math.random() * 0.5),
            vy: Math.sin(angle) * (0.18 + Math.random() * 0.5) - 0.16 - Math.random() * 0.26,
            life: 1,
            decay: 0.006 + Math.random() * 0.009,
            size: (1 + Math.random() * 1.8) * factor.size,
            phase: Math.random() * Math.PI * 2,
            color: pick(PALETTES.stardust),
          })
        }
        const duration = 1700 + Math.random() * 500
        let elapsed = 0
        return {
          kind: 'stardust',
          done: false,
          update(dt) {
            const steps = dt / 16
            elapsed += dt
            for (const star of stars) {
              star.life -= star.decay * steps
              star.x += star.vx * steps
              star.y += star.vy * steps
              star.vx *= 0.996
              star.vy *= 0.996
            }
            for (let index = stars.length - 1; index >= 0; index -= 1) {
              if (stars[index].life <= 0) stars.splice(index, 1)
            }
            this.done = elapsed >= duration && stars.length === 0
          },
          draw(g) {
            for (const star of stars) {
              const twinkle = 0.45 + 0.55 * Math.sin(elapsed / 180 + star.phase)
              const alpha = Math.min(1, Math.max(0, star.life) * twinkle * 1.35) * factor.alpha
              if (alpha <= 0.02) continue
              g.globalAlpha = alpha * 0.26
              g.fillStyle = star.color
              g.beginPath()
              g.arc(star.x, star.y, star.size * 2.4, 0, Math.PI * 2)
              g.fill()
              g.globalAlpha = alpha
              g.beginPath()
              g.arc(star.x, star.y, star.size * 0.8, 0, Math.PI * 2)
              g.fill()
              // 十字星芒：这一点点尖角是"星"和"泡泡"的分界线
              const flare = star.size * (1.8 + twinkle)
              g.globalAlpha = alpha * 0.45
              g.strokeStyle = star.color
              g.lineWidth = 0.9
              g.beginPath()
              g.moveTo(star.x - flare, star.y)
              g.lineTo(star.x + flare, star.y)
              g.moveTo(star.x, star.y - flare)
              g.lineTo(star.x, star.y + flare)
              g.stroke()
            }
            g.globalAlpha = 1
          },
        }
      }

      // ---------- 效果：绽放 ----------

      /**
       * 八道花瓣状光芒从落点向外长开、整体缓旋，中心一点暖核。
       *
       * 每片"花瓣"是沿方向排布的一串渐小渐淡光斑（不是旋转椭圆），
       * 这样不需要 canvas 变换，几何全靠极坐标算。
       */
      function playBloom(origin = null) {
        const factor = scale()
        const centerX = origin === null ? state.width * (0.5 + (Math.random() - 0.5) * 0.2) : origin.x
        const centerY =
          origin === null ? state.height * (0.46 + (Math.random() - 0.5) * 0.16) : origin.y
        const petals = 8
        const reach = Math.min(state.width, state.height) * (origin === null ? 0.3 : 0.26)
        const blobs = []
        for (let petal = 0; petal < petals; petal += 1) {
          const tint = pick(PALETTES.bloom)
          for (let step = 1; step <= 5; step += 1) {
            blobs.push({
              petal,
              step,
              tint,
              offset: Math.random() * 0.5,
              size: (1.2 + (5 - step) * 1.1) * factor.size,
            })
          }
        }
        const duration = 1500 + Math.random() * 400
        let elapsed = 0
        return {
          kind: 'bloom',
          done: false,
          update(dt) {
            elapsed += dt
            this.done = elapsed >= duration
          },
          draw(g) {
            const t = Math.min(1, elapsed / duration)
            // 0→0.45 长开，之后缓缓收
            const grow = t < 0.45 ? t / 0.45 : Math.max(0, 1 - (t - 0.45) / 0.55)
            if (grow <= 0.02) return
            // 转得够快才不会"钉"在像素上被 lighter 累积到过曝（静止光斑会累到约 4.5 倍）
            const spin = elapsed / 900
            const base = grow * factor.alpha

            g.globalAlpha = base * 0.12
            g.fillStyle = isDarkTheme() ? '#fff4e6' : '#c96f3a'
            g.beginPath()
            g.arc(centerX, centerY, reach * 0.14 * (0.6 + grow * 0.6), 0, Math.PI * 2)
            g.fill()
            g.globalAlpha = base * 0.05
            g.beginPath()
            g.arc(centerX, centerY, reach * 0.26, 0, Math.PI * 2)
            g.fill()

            for (const blob of blobs) {
              const angle = (blob.petal * Math.PI * 2) / petals + spin + blob.offset * 0.2
              const distance = reach * grow * (0.15 + blob.step * 0.34)
              const x = centerX + Math.cos(angle) * distance
              const y = centerY + Math.sin(angle) * distance
              const fade = Math.max(0, 1 - (blob.step - 1) / 5)
              const alpha = base * (0.12 + fade * 0.3)
              if (alpha <= 0.02) continue
              g.globalAlpha = alpha * 0.18
              g.fillStyle = blob.tint
              g.beginPath()
              g.arc(x, y, blob.size * 2.4 * grow, 0, Math.PI * 2)
              g.fill()
              g.globalAlpha = alpha
              g.beginPath()
              g.arc(x, y, blob.size * grow, 0, Math.PI * 2)
              g.fill()
            }
            g.globalAlpha = 1
          },
        }
      }

      // ---------- 粒子工具 ----------

      function stepParticles(list, dt, gravity, delayField) {
        const steps = dt / 16
        for (let index = list.length - 1; index >= 0; index -= 1) {
          const particle = list[index]
          if (delayField !== undefined && particle.delay > 0) {
            particle.delay -= dt
            continue
          }
          particle.life -= particle.decay * steps
          if (particle.life <= 0) {
            list.splice(index, 1)
            continue
          }
          particle.x += particle.vx * steps
          particle.y += particle.vy * steps
          particle.vy += gravity * steps
          particle.vx *= 0.988
          particle.vy *= 0.988
        }
      }

      function drawParticles(g, list, alphaFactor, glow) {
        for (const particle of list) {
          if (particle.delay !== undefined && particle.delay > 0) continue
          let alpha = Math.max(0, particle.life) * alphaFactor
          if (particle.twinkle === true) alpha *= 0.55 + 0.45 * Math.random()
          if (alpha <= 0.01) continue
          g.globalAlpha = alpha
          g.fillStyle = particle.color
          if (glow) {
            g.beginPath()
            g.arc(particle.x, particle.y, particle.size * 1.9, 0, Math.PI * 2)
            g.globalAlpha = alpha * 0.22
            g.fill()
            g.globalAlpha = alpha
          }
          g.beginPath()
          g.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2)
          g.fill()
        }
      }

      // ---------- 循环 ----------

      /**
       * 同一效果的并发上限。
       *
       * 为什么需要：工具调用非常密集（一轮几十次），若每次都叠一个新的同款效果，
       * 屏幕上就会一直有一堆半亮的残影 —— 实测把「调用工具」设成光环时就是这样，
       * 看起来像"旧的一直不消失"。`keep` 是允许并存的最大数量，0 表示新的直接替换旧的。
       */
      function dropKind(kind, keep = 0) {
        const same = effects.filter((item) => item.kind === kind)
        const excess = same.length - Math.max(0, keep)
        for (let index = 0; index < excess; index += 1) {
          const at = effects.indexOf(same[index])
          if (at >= 0) effects.splice(at, 1)
        }
      }

      // 非浏览器环境（自测）没有 rAF：退化成手动 tick，不启动循环。
      const rafFn = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null
      const cafFn = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null

      // 检测当前主题是否为深色，浅色主题下改用 source-over 避免粒子在白底上隐身
      function isDarkSurface() {
        try {
          if (typeof document === 'undefined' || !document.documentElement) return true
          const root = document.documentElement
          if (root.getAttribute('data-theme') === 'light' || root.getAttribute('data-ds-dark-theme') === 'false') return false
          if (root.getAttribute('data-theme') === 'dark' || root.getAttribute('data-ds-dark-theme') === 'true') return true
          if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
            const bg = window.getComputedStyle(document.body || root).backgroundColor || ''
            const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
            if (m) {
              const lum = (0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3])) / 255
              return lum < 0.55
            }
          }
        } catch {
          /* ignore */
        }
        return true
      }

      function frame(now) {
        if (disposed) return
        const dt = lastTime === 0 ? 16 : Math.min(MAX_DT, Math.max(1, now - lastTime))
        lastTime = now

        // 拖尾：把上一帧按比例擦掉（减少动态效果时立即全清，避免残影）
        if (context !== null) {
          if (state.reducedMotion) {
            context.clearRect(0, 0, state.width, state.height)
          } else {
            context.globalCompositeOperation = 'destination-out'
            context.globalAlpha = 1
            context.fillStyle = 'rgba(0,0,0,0.22)'
            context.fillRect(0, 0, state.width, state.height)
          }
          context.globalCompositeOperation = isDarkSurface() ? 'lighter' : 'source-over'
        }

        for (const effect of effects) effect.update(dt)
        if (persistentHalo !== null) persistentHalo.update(dt)

        if (context !== null) {
          for (const effect of effects) effect.draw(context)
          if (persistentHalo !== null) persistentHalo.draw(context)
          context.globalAlpha = 1
          context.globalCompositeOperation = 'source-over'
        }

        effects = effects.filter((effect) => effect.done !== true)

        if (rafFn !== null && (effects.length > 0 || (persistentHalo !== null && persistentHalo.active))) {
          raf = rafFn(frame)
        } else {
          running = false
          lastTime = 0
          if (context !== null && rafFn !== null) context.clearRect(0, 0, state.width, state.height)
        }
      }

      function wake() {
        if (disposed || running || rafFn === null) return
        running = true
        lastTime = 0
        raf = rafFn(frame)
      }

      resize(state.width, state.height, state.dpr)

      return {
        resize,
        setIntensity(value) {
          intensity = ['full', 'subtle', 'off'].includes(value) ? value : 'full'
        },
        /**
         * 播一次动效。参数是**效果名**（fireworks / meteor / ripple / halo / confetti /
         * stardust / bloom），不是状态名 —— 状态到效果的映射由设置页决定，见 DEFAULT_EFFECTS。
         *
         * `origin` 可选：`{ x, y }`（视口 CSS 像素）。鼠标点击用它把动效中心定在点击位置；
         * 不传就按各效果自己的默认位置播。
         */
        play(effect, origin) {
          if (disposed || intensity === 'off') return
          if (effect === 'none' || effect === undefined) return
          const at = normalizeOrigin(origin)
          if (effect === 'fireworks') {
            dropKind('fireworks')
            playFireworks(2 + Math.floor(Math.random() * 3), at)
          } else if (effect === 'meteor') {
            dropKind('meteor', 3) // 工具调用密集，允许几道并存，但别无限叠
            effects.push(playComet(at))
          } else if (effect === 'ripple') {
            dropKind('ripple')
            effects.push(playRipple(at))
          } else if (effect === 'halo') {
            dropKind('halo')
            effects.push(playHaloOnce(at))
          } else if (effect === 'confetti') {
            dropKind('confetti')
            effects.push(playConfetti(at))
          } else if (effect === 'stardust') {
            dropKind('stardust')
            effects.push(playStardust(at))
          } else if (effect === 'bloom') {
            dropKind('bloom')
            effects.push(playBloom(at))
          }
          wake()
        },
        setAsk(active) {
          if (disposed) return
          if (persistentHalo === null) persistentHalo = createHalo()
          persistentHalo.setActive(active && intensity !== 'off')
          wake()
        },
        /**
         * 立刻清空正在播的一切。
         *
         * 设置页改完设置时调用 —— 否则"已经播出去"的旧效果会继续跑完（还有 1~2 秒），
         * 新设置的效果又叠上来，看上去就是"改成别的了、原来那个还亮着"。
         */
        clear() {
          if (disposed) return
          effects = []
          if (persistentHalo !== null) persistentHalo.setActive(false)
          if (context !== null && rafFn !== null) context.clearRect(0, 0, state.width, state.height)
        },
        /** 自测用：当前活动效果数（含持续光环）。 */
        debug() {
          return { effects: effects.length, halo: persistentHalo !== null && persistentHalo.active, running }
        },
        /** 自测用：手动推进一帧。 */
        tick(dt) {
          frame((lastTime === 0 ? 0 : lastTime) + dt)
        },
        dispose() {
          disposed = true
          running = false
          if (raf !== 0 && cafFn !== null) cafFn(raf)
          effects = []
          persistentHalo = null
        },
      }
    }

    // ==================== 组件 ====================

    function prefersReducedMotion() {
      try {
        return (
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches
        )
      } catch {
        return false
      }
    }

    // ==================== 宠物层（跟着子智能体出现的小宠物） ====================

    /** 宠物配色：柔和、互不撞色，最多按序循环使用。 */
    const PET_COLORS = ['#e8a87c', '#a8d5ba', '#9ec5fe', '#f6c6ea', '#ffd6a5', '#c9b6f0']
    const PET_SPEED = 34 // px/s —— 爬得慢才像宠物
    const PET_ENTER_MS = 420
    const PET_LEAVE_MS = 460

    function easeOutCubic(t) {
      return 1 - (1 - t) * (1 - t) * (1 - t)
    }

    /** 把 #rrggbb 调亮/调暗（amount 为 -1..1 的比例）。 */
    function shadeColor(hex, amount) {
      const raw = String(hex).replace('#', '')
      const num = Number.parseInt(raw.length === 3 ? raw.replace(/(.)/g, '$1$1') : raw, 16)
      if (!Number.isFinite(num)) return hex
      const shift = Math.round(255 * amount)
      const clamp = (value) => Math.max(0, Math.min(255, value))
      const r = clamp(((num >> 16) & 255) + shift)
      const g = clamp(((num >> 8) & 255) + shift)
      const b = clamp((num & 255) + shift)
      return `rgb(${r}, ${g}, ${b})`
    }

    /**
     * 宠物层：一块独立的全屏 canvas，专画「有子智能体在跑」时爬来爬去的小宠物。
     *
     * 为什么单独一层：粒子层每帧 `destination-out` 擦 22% 再用 `lighter` 叠加，
     * 宠物是实心小动物，混进去会拖出残影、还会被越擦越淡。两层各画各的互不干扰。
     *
     * 数量由宿主快照的 `subagents` 决定；这一层只负责「多了就爬进来、少了就淡出送走」。
     *
     * @param canvas 真实 canvas（测试时可传带 getContext 的假对象）
     * @param env { width, height, dpr, reducedMotion }
     */
    function createPetLayer(canvas, env) {
      const state = {
        width: Math.max(1, env.width),
        height: Math.max(1, env.height),
        dpr: env.dpr > 0 ? env.dpr : 1,
        reduced: env.reducedMotion === true,
      }
      const context = canvas.getContext('2d')
      const rafFn = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null
      const cafFn = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null
      const pets = new Map()
      let clock = 0
      let lastTime = 0
      let raf = 0
      let running = false
      let disposed = false

      function petSize() {
        return Math.max(16, Math.min(30, state.width * 0.019))
      }

      function resize(width, height, dpr) {
        state.width = Math.max(1, width)
        state.height = Math.max(1, height)
        state.dpr = dpr > 0 ? dpr : 1
        if (typeof canvas.width === 'number') {
          canvas.width = Math.floor(state.width * state.dpr)
          canvas.height = Math.floor(state.height * state.dpr)
        }
        if (context !== null && typeof context.setTransform === 'function') {
          context.setTransform(state.dpr, 0, 0, state.dpr, 0, 0)
        }
      }

      /** 在窗口下半部分挑一个新去处：既不挡正文，又像在桌面上闲逛。 */
      function pickTarget(pet) {
        const margin = petSize() * 1.1
        pet.targetX = margin + Math.random() * Math.max(1, state.width - margin * 2)
        pet.targetY = state.height * 0.52 + Math.random() * Math.max(1, state.height * 0.4)
      }

      function makePet(id, index) {
        const size = petSize()
        const pet = {
          id,
          x: state.width * (0.12 + Math.random() * 0.76),
          y: state.height + size * 1.6, // 从画面下沿之外爬进来，衔接不突兀
          targetX: 0,
          targetY: 0,
          heading: Math.random() < 0.5 ? -1 : 1,
          phase: Math.random() * 12,
          color: PET_COLORS[index % PET_COLORS.length],
          restUntil: clock + 120,
          appearAt: clock,
          leavingAt: null,
        }
        pickTarget(pet)
        return pet
      }

      function step(dt) {
        for (const pet of [...pets.values()]) {
          if (pet.leavingAt !== null) {
            // 淡出动画走完才真正移出集合（期间还留在场上，衔接才不突兀）
            if (clock - pet.leavingAt >= PET_LEAVE_MS) pets.delete(pet.id)
            continue
          }
          if (clock < pet.restUntil) {
            pet.phase += (dt / 1000) * 0.4 // 歇着的时候腿也轻轻动
            continue
          }
          const dx = pet.targetX - pet.x
          const dy = pet.targetY - pet.y
          const distance = Math.hypot(dx, dy)
          if (distance < 3) {
            pet.restUntil = clock + 500 + Math.random() * 1700
            pickTarget(pet)
            continue
          }
          const speed = (state.reduced ? PET_SPEED * 0.5 : PET_SPEED) * (dt / 1000)
          const move = Math.min(distance, speed)
          pet.x += (dx / distance) * move
          pet.y += (dy / distance) * move
          if (Math.abs(dx) > 0.5) pet.heading = dx > 0 ? 1 : -1
          pet.phase += (dt / 1000) * (state.reduced ? 0.5 : 1)
        }
      }

      /**
       * 一只圆滚滚的小生物：圆身体 + 高光 + 大眼睛 + 两条触角 + 四条短腿。
       *
       * 早先画的是"椭圆身体 + 单独一个头"，两个圆叠在一起像两只球粘住；改成单团身体后
       * 在任何尺寸下都干净，也让眼睛/触角有地方安放。
       */
      function drawPet(g, pet, alpha, scale) {
        const size = petSize() * scale
        const heading = pet.heading
        const bob = state.reduced ? 0 : Math.sin(pet.phase * 5.4) * size * 0.06
        const x = pet.x
        const y = pet.y + bob
        const swing = state.reduced ? 0 : Math.sin(pet.phase * 9)

        g.globalAlpha = alpha

        // 四条小短腿（前后交替摆）
        g.strokeStyle = shadeColor(pet.color, -0.34)
        g.lineWidth = Math.max(1.2, size * 0.1)
        for (let index = 0; index < 4; index += 1) {
          const offset = (index - 1.5) * size * 0.26
          const kick = swing * (index % 2 === 0 ? 1 : -1) * size * 0.16
          g.beginPath()
          g.moveTo(x + offset, y + size * 0.28)
          g.lineTo(x + offset + kick, y + size * 0.56)
          g.stroke()
        }

        // 圆身体
        g.fillStyle = pet.color
        g.beginPath()
        g.ellipse(x, y, size * 0.56, size * 0.52, 0, 0, Math.PI * 2)
        g.fill()

        // 左上高光：一点点就够，否则会显得像塑料球
        g.fillStyle = 'rgba(255, 255, 255, 0.24)'
        g.beginPath()
        g.ellipse(x - size * 0.17, y - size * 0.2, size * 0.2, size * 0.12, -0.5, 0, Math.PI * 2)
        g.fill()

        // 两根触角（顶端带小球）
        g.strokeStyle = shadeColor(pet.color, -0.18)
        g.lineWidth = Math.max(1, size * 0.05)
        for (const tilt of [-1, 1]) {
          const tipX = x + tilt * size * 0.16 + heading * size * 0.08
          const tipY = y - size * 0.8
          g.beginPath()
          g.moveTo(x + tilt * size * 0.13, y - size * 0.46)
          g.lineTo(tipX, tipY)
          g.stroke()
          g.fillStyle = shadeColor(pet.color, 0.14)
          g.beginPath()
          g.arc(tipX, tipY, size * 0.055, 0, Math.PI * 2)
          g.fill()
        }

        // 大眼睛：白底 + 深瞳，瞳孔朝行进方向偏一点
        const eyeY = y - size * 0.06
        for (const offset of [0.15, 0.4]) {
          const eyeX = x + heading * size * offset
          g.fillStyle = 'rgba(255, 255, 255, 0.96)'
          g.beginPath()
          g.arc(eyeX, eyeY, size * 0.13, 0, Math.PI * 2)
          g.fill()
          g.fillStyle = 'rgba(28, 36, 52, 0.92)'
          g.beginPath()
          g.arc(eyeX + heading * size * 0.035, eyeY + size * 0.01, size * 0.065, 0, Math.PI * 2)
          g.fill()
        }

        g.globalAlpha = 1
      }

      function draw() {
        if (context === null) return
        context.clearRect(0, 0, state.width, state.height)
        for (const pet of pets.values()) {
          const appear = pet.appearAt === null ? 1 : Math.min(1, (clock - pet.appearAt) / PET_ENTER_MS)
          const leave = pet.leavingAt === null ? 0 : Math.min(1, (clock - pet.leavingAt) / PET_LEAVE_MS)
          const alpha = easeOutCubic(appear) * (1 - easeOutCubic(leave))
          const scale = 0.6 + 0.4 * easeOutCubic(appear) - 0.35 * easeOutCubic(leave)
          if (alpha <= 0.02) continue
          drawPet(context, pet, alpha, scale)
        }
      }

      function frame(now) {
        raf = 0
        if (disposed) return
        const dt = lastTime === 0 ? 16 : Math.min(48, Math.max(1, now - lastTime))
        lastTime = now
        clock += dt
        step(dt)
        draw()
        running = false
        wake()
      }

      function wake() {
        if (disposed || running || rafFn === null) return
        if (pets.size === 0) {
          lastTime = 0
          if (context !== null) context.clearRect(0, 0, state.width, state.height)
          return
        }
        running = true
        raf = rafFn(frame)
      }

      resize(state.width, state.height, state.dpr)

      return {
        resize,
        /**
         * 对齐当前在跑的子智能体集合：新 id 生成宠物，消失的 id 标记送走（淡出后自己移除）。
         * 只是打标记，所以每 300ms 轮询一次也不会打断正在进行的动作。
         */
        sync(ids) {
          if (disposed) return
          const wanted = new Set(Array.isArray(ids) ? ids.map((id) => String(id)) : [])
          for (const pet of pets.values()) {
            if (!wanted.has(pet.id) && pet.leavingAt === null) pet.leavingAt = clock
          }
          let index = pets.size
          for (const id of wanted) {
            if (pets.has(id)) continue
            pets.set(id, makePet(id, index))
            index += 1
          }
          wake()
        },
        /** 立刻清空（强度 off / 插件禁用时用）。 */
        clear() {
          pets.clear()
          clock = 0
          lastTime = 0
          if (context !== null) context.clearRect(0, 0, state.width, state.height)
        },
        /** 自测用：手动推进（不依赖 rAF）。 */
        tick(dt) {
          clock += dt
          step(dt)
          draw()
        },
        /** 自测用：当前宠物快照。 */
        debug() {
          return [...pets.values()].map((pet) => ({
            id: pet.id,
            x: pet.x,
            y: pet.y,
            heading: pet.heading,
            leaving: pet.leavingAt !== null,
          }))
        },
        dispose() {
          disposed = true
          running = false
          lastTime = 0
          if (raf !== 0 && cafFn !== null) cafFn(raf)
          pets.clear()
        },
      }
    }

    // ==================== 预览通道（设置页 → 动效层） ====================

    /**
     * 设置页点「预览」时，要让它常驻在 `shell.overlay` 里的动效层播一次。
     * 两个组件都在本模块内，用一个极小的发布/订阅就够（不引入任何状态库）。
     */
    const previewBus = (function () {
      const listeners = new Set()
      return {
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        emit(message) {
          for (const listener of [...listeners]) {
            try {
              listener(message)
            } catch {
              /* 单个订阅者出错不影响其它 */
            }
          }
        },
      }
    })()

    /** 透明全屏层：宠物层 + 粒子层两块 canvas，都 pointer-events:none，不挡任何点击。 */
    function Effects() {
      const canvasRef = React.useRef(null)
      const petRef = React.useRef(null)

      React.useEffect(() => {
        const canvas = canvasRef.current
        const petCanvas = petRef.current
        if (canvas === null || petCanvas === null) return undefined
        const viewport = () => ({
          width: window.innerWidth,
          height: window.innerHeight,
          dpr: window.devicePixelRatio || 1,
          reducedMotion: prefersReducedMotion(),
        })
        const engine = createEffectsEngine(canvas, viewport())
        // 宠物层必须独立：粒子层每帧 destination-out 擦 22%，实心宠物会被擦出残影
        const petLayer = createPetLayer(petCanvas, viewport())

        let pollMs = 0
        let lastAskAt = null
        // 鼠标点击特效读「最近一次快照」里的配置：enabled 与 effects.click
        let lastConfig = DEFAULT_CONFIG
        let lastClickAt = null

        const unsubscribe = store.subscribe((snapshot) => {
          const config = snapshot.config
          const chosen = config.effects
          lastConfig = config
          engine.setIntensity(config.intensity)
          // 小宠物：有子智能体在跑就有几只。sync 只打标记，重复调用不会打断动作。
          // 三个开关任一关掉就当作"没有子智能体"（设置页的「关」= config.pets false）。
          petLayer.sync(
            config.enabled === false || config.intensity === 'off' || config.pets === false
              ? []
              : (snapshot.subagents ?? []),
          )
          if (pollMs !== config.pollMs) {
            pollMs = config.pollMs
            store.retime(config.pollMs)
          }

          // 一次性事件：完成 / 工具 / 失败。提问不在事件里播 —— 它有自己的状态逻辑（见下）。
          for (const event of snapshot.events ?? []) {
            const kind = event?.kind
            if (kind === undefined || kind === 'ask') continue
            const effect = chosen[kind]
            if (effect === undefined || effect === 'none') continue
            engine.play(effect)
          }

          // 提问状态：
          //   选「光环」→ 持续亮着，直到用户回答（宿主在 tool/result 时把 ask 清掉）
          //   选别的   → 每出现一次新的提问播一次（用 at 去重，避免每次轮询重播）
          const askAt =
            snapshot.ask === null || snapshot.ask === undefined
              ? null
              : Number(snapshot.ask.at) || 0
          if (chosen.ask === 'halo') {
            engine.setAsk(snapshot.ask !== null)
            lastAskAt = askAt
          } else {
            engine.setAsk(false)
            if (askAt !== null && askAt !== lastAskAt) {
              lastAskAt = askAt
              engine.play(chosen.ask)
            } else if (askAt === null) {
              lastAskAt = null
            }
          }
        })

        const unsubscribePreview = previewBus.subscribe((message) => {
          if (message?.action === 'clear') engine.clear()
          else if (message?.action === 'play' && typeof message.effect === 'string') {
            engine.play(message.effect)
          }
        })

        const onResize = () => {
          const next = viewport()
          engine.resize(next.width, next.height, next.dpr)
          petLayer.resize(next.width, next.height, next.dpr)
        }
        window.addEventListener('resize', onResize)

        /**
         * 鼠标左键点击 → 在点击位置播一次配置里的效果（「鼠标点击」那一行）。
         *
         * 用 **capture 阶段**监听 window：任何组件 stopPropagation 都拦不住它；画布本身是
         * `pointer-events: none`，也不会干扰页面自己的事件链。频繁点击由 clickPlayback 节流。
         */
        const onPointerDown = (event) => {
          if (event.button !== 0) return // 只认左键，中键/右键不播
          if (lastConfig.enabled === false) return
          const now =
            typeof performance !== 'undefined' && typeof performance.now === 'function'
              ? performance.now()
              : Date.now()
          const effect = clickPlayback(lastConfig.effects, lastClickAt, now, CLICK_GAP_MS)
          if (effect === null) return
          lastClickAt = now
          engine.play(effect, { x: event.clientX, y: event.clientY })
        }
        window.addEventListener('pointerdown', onPointerDown, true)

        return () => {
          unsubscribe()
          unsubscribePreview()
          window.removeEventListener('resize', onResize)
          window.removeEventListener('pointerdown', onPointerDown, true)
          engine.dispose()
          petLayer.dispose()
        }
      }, [])

      // 刻意**不** portal 到 document.body：官方 ui-plugin 指引明确要求
      // "Do not write DOM outside your component or append to document.body"，
      // 0.1.1 试过一次，随后 DSH 出现渲染进程崩溃/启动不出窗口，已回退。
      // 代价是设置对话框会盖住全屏预览 —— 预览改用设置页里的内嵌小画布（见 SettingsSection）。
      //
      // 两块 canvas 同一个 fixed 容器里：**宠物在下、粒子在上**（DOM 顺序即层序），
      // 这样烟花不会盖住小宠物，两者又都在所有 UI 之上、且不拦任何点击。
      return h(
        'div',
        {
          'aria-hidden': true,
          'data-dsh-status-effects': REV,
          style: {
            position: 'fixed',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
            zIndex: OVERLAY_Z,
          },
        },
        h('canvas', {
          ref: petRef,
          'data-dsh-status-effects-pets': REV,
          style: {
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          },
        }),
        h('canvas', {
          ref: canvasRef,
          style: {
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            pointerEvents: 'none',
          },
        }),
      )
    }

    // ==================== 设置页签：状态 → 效果 ====================

    // 与 dsh-tool-gate 的设置页同一套中性灰：浅色 / 深色主题都自适应。
    const LINE = 'rgba(128,128,128,0.28)'
    const SOFT = 'rgba(128,128,128,0.07)'

    const SG = {
      wrap: { display: 'flex', flexDirection: 'column', gap: '12px', fontSize: '13px', lineHeight: 1.55 },
      intro: { opacity: 0.75, fontSize: '12px' },
      rows: { display: 'flex', flexDirection: 'column', gap: '8px' },
      row: {
        display: 'flex',
        alignItems: 'center',
        gap: '10px',
        flexWrap: 'wrap',
        border: `1px solid ${LINE}`,
        borderRadius: '10px',
        padding: '9px 12px',
      },
      rowLabel: { minWidth: '76px', fontWeight: 600 },
      rowHint: { minWidth: '140px', flex: '1 1 140px', fontSize: '12px', opacity: 0.6 },
      group: { display: 'flex', gap: '6px', flexWrap: 'wrap' },
      option: {
        padding: '3px 11px',
        borderRadius: '999px',
        // 边框只能用 longhand（borderWidth / borderStyle / borderColor），**绝不能**和 `border`
        // 简写混用：选中态靠 `borderColor: currentColor` 覆盖，React 取消选中时只会把
        // `borderColor` 置空，而简写展开出来的 longhand 会回落到 CSS 初始值 currentColor ——
        // 旧按钮就永久残留一圈亮边框，看上去像"两个都选中了"。
        borderWidth: '1px',
        borderStyle: 'solid',
        borderColor: LINE,
        background: 'transparent',
        color: 'inherit',
        cursor: 'pointer',
        font: 'inherit',
        fontSize: '12px',
        opacity: 0.7,
      },
      optionActive: {
        background: 'rgba(128,128,128,0.22)',
        borderColor: 'currentColor',
        fontWeight: 600,
        opacity: 1,
      },
      footer: {
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        flexWrap: 'wrap',
        borderTop: `1px solid ${LINE}`,
        paddingTop: '10px',
      },
      previewBtn: {
        padding: '4px 12px',
        borderRadius: '999px',
        border: `1px solid ${LINE}`,
        background: SOFT,
        color: 'inherit',
        cursor: 'pointer',
        font: 'inherit',
        fontSize: '12px',
      },
      previewHead: { fontSize: '12px', opacity: 0.7 },
      previewBox: {
        height: '130px',
        border: `1px solid ${LINE}`,
        borderRadius: '10px',
        overflow: 'hidden',
        background: 'rgba(128,128,128,0.06)',
      },
      previewCanvas: { display: 'block', width: '100%', height: '100%' },
      mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '11px', opacity: 0.65 },
      error: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px' },
      ok: { color: 'var(--dsw-alias-state-success-primary)', fontSize: '12px' },
    }

    const INTENSITY_OPTIONS = [
      { value: 'full', label: '完整' },
      { value: 'subtle', label: '轻柔' },
      { value: 'off', label: '关闭' },
    ]

    /** 设置页签「状态动效」：支持动效强度、各状态效果与小宠物设置。 */
    function SettingsSection() {
      const [effects, setEffects] = React.useState(null)
      const [intensity, setIntensity] = React.useState('full')
      const [pets, setPets] = React.useState(true)
      const [error, setError] = React.useState(null)
      const [notice, setNotice] = React.useState(null)

      // 内嵌预览画布：设置对话框会盖住全屏动效层（动效层在 shell.overlay 里、层级更靠前），
      // 所以预览在页签自己的小画布上放 —— 既能看清效果，也不跟浮层抢层级。
      const previewRef = React.useRef(null)
      const previewEngineRef = React.useRef(null)

      /**
       * 配置读完、canvas 真的挂进 DOM 之后，才建预览引擎。
       *
       * 这里**不能**用 `[]` 依赖：`effects === null` 的首帧这个页签只渲染一行「读取设置…」，
       * 树里根本没有 canvas，effect 会拿到 `previewRef.current === null` 直接返回，
       * 而空依赖让它在 canvas 挂载后也永不重跑 —— 预览引擎永远是 null，
       * 表现就是「点预览没有任何反应」。
       */
      const previewReady = effects !== null

      React.useEffect(() => {
        if (!previewReady) return undefined
        const canvas = previewRef.current
        if (canvas === null) return undefined
        const size = () => ({
          width: Math.max(120, canvas.clientWidth || 640),
          height: Math.max(80, canvas.clientHeight || 130),
        })
        const first = size()
        const engine = createEffectsEngine(canvas, {
          width: first.width,
          height: first.height,
          dpr: window.devicePixelRatio || 1,
          reducedMotion: prefersReducedMotion(),
        })
        previewEngineRef.current = engine
        const onResize = () => {
          const next = size()
          engine.resize(next.width, next.height, window.devicePixelRatio || 1)
        }
        window.addEventListener('resize', onResize)
        return () => {
          window.removeEventListener('resize', onResize)
          engine.dispose()
          previewEngineRef.current = null
        }
      }, [previewReady])

      React.useEffect(() => {
        let alive = true
        fetch(CONFIG_PATH, { credentials: 'same-origin', cache: 'no-store' })
          .then(async (response) => {
            const body = await response.json().catch(() => null)
            if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`)
            return body
          })
          .then((body) => {
            if (!alive) return
            setEffects(normalizeEffects(body.effects))
            if (['full', 'subtle', 'off'].includes(body.intensity)) setIntensity(body.intensity)
            setPets(body.pets !== false)
          })
          .catch((problem) => {
            if (alive) setError(problem?.message ?? String(problem))
          })
        return () => {
          alive = false
        }
      }, [])

      const effectsSeq = React.useRef(0)
      const intensitySeq = React.useRef(0)
      const petsSeq = React.useRef(0)
      const choose = async (kind, value) => {
        const seq = (effectsSeq.current += 1)
        const previous = effects
        setEffects({ ...(effects ?? DEFAULT_EFFECTS), [kind]: value })
        setError(null)
        setNotice(null)
        try {
          const response = await fetch(CONFIG_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ effects: { [kind]: value } }),
          })
          const body = await response.json().catch(() => null)
          if (seq !== effectsSeq.current) return
          if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`)
          setEffects(normalizeEffects(body.effects))
          setNotice('已保存，立即生效')
        } catch (problem) {
          if (seq !== effectsSeq.current) return
          setEffects(previous)
          setError(problem?.message ?? String(problem))
        }
      }

      const chooseIntensity = async (value) => {
        const seq = (intensitySeq.current += 1)
        const previous = intensity
        setIntensity(value)
        setError(null)
        setNotice(null)
        try {
          const response = await fetch(CONFIG_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ intensity: value }),
          })
          const body = await response.json().catch(() => null)
          if (seq !== intensitySeq.current) return
          if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`)
          if (['full', 'subtle', 'off'].includes(body.intensity)) setIntensity(body.intensity)
          setNotice('已保存，立即生效')
        } catch (problem) {
          if (seq !== intensitySeq.current) return
          setIntensity(previous)
          setError(problem?.message ?? String(problem))
        }
      }

      const preview = (effect) => {
        if (effect === 'none') return
        const engine = previewEngineRef.current
        if (engine !== null) {
          engine.setIntensity(intensity === 'off' ? 'subtle' : intensity)
          engine.play(effect)
        }
      }

      const togglePets = async (value) => {
        const seq = (petsSeq.current += 1)
        const previous = pets
        setPets(value)
        setError(null)
        setNotice(null)
        try {
          const response = await fetch(CONFIG_PATH, {
            method: 'POST',
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ pets: value }),
          })
          const body = await response.json().catch(() => null)
          if (seq !== petsSeq.current) return
          if (!response.ok || body?.ok !== true) throw new Error(body?.error ?? `HTTP ${response.status}`)
          setPets(body.pets !== false)
          setNotice('已保存，立即生效')
        } catch (problem) {
          if (seq !== petsSeq.current) return
          setPets(previous)
          setError(problem?.message ?? String(problem))
        }
      }

      if (effects === null) {
        return h(
          'div',
          { style: SG.wrap },
          h('div', { style: SG.intro }, '自定义任务完成、工具调用、等待回复、失败及鼠标点击的全屏轻动效。'),
          h('div', { style: error === null ? SG.intro : SG.error }, error === null ? '正在读取设置…' : `读取失败：${error}`),
        )
      }

      return h(
        'div',
        { style: SG.wrap },
        h(
          'div',
          { style: SG.intro },
          '为每个会话状态选择喜欢的视觉动效，点选后自动保存并立即生效；选「无」表示该状态静默。',
        ),
        h(
          'div',
          { style: SG.row },
          h('div', { style: SG.rowLabel }, '动效强度'),
          h('div', { style: SG.rowHint }, '调节粒子数量与亮度，或临时静音全部动效'),
          h(
            'div',
            { style: SG.group },
            ...INTENSITY_OPTIONS.map((option) =>
              h(
                'button',
                {
                  key: option.value,
                  type: 'button',
                  title: `动效强度：${option.label}`,
                  'aria-pressed': intensity === option.value,
                  onClick: () => void chooseIntensity(option.value),
                  style: {
                    ...SG.option,
                    ...(intensity === option.value ? SG.optionActive : null),
                  },
                },
                option.label,
              ),
            ),
          ),
        ),
        h(
          'div',
          { style: SG.rows },
          ...STATE_ROWS.map((row) =>
            h(
              'div',
              { key: row.kind, style: SG.row },
              h('div', { style: SG.rowLabel }, row.label),
              h('div', { style: SG.rowHint }, row.hint),
              h(
                'div',
                { style: SG.group },
                ...EFFECT_OPTIONS.map((option) =>
                  h(
                    'button',
                    {
                      key: option.value,
                      type: 'button',
                      title: `${row.label} → ${option.label}`,
                      'aria-pressed': effects[row.kind] === option.value,
                      onClick: () => void choose(row.kind, option.value),
                      style: {
                        ...SG.option,
                        ...(effects[row.kind] === option.value ? SG.optionActive : null),
                      },
                    },
                    option.label,
                  ),
                ),
              ),
            ),
          ),
        ),
        h(
          'div',
          { style: SG.row },
          h('div', { style: SG.rowLabel }, '子智能体小宠物'),
          h('div', { style: SG.rowHint }, '后台运行子任务时，在屏幕角落显示可爱小宠物'),
          h(
            'div',
            { style: SG.group },
            ...[
              { value: true, label: '开' },
              { value: false, label: '关' },
            ].map((option) =>
              h(
                'button',
                {
                  key: option.label,
                  type: 'button',
                  title: `小宠物：${option.label}`,
                  'aria-pressed': pets === option.value,
                  onClick: () => void togglePets(option.value),
                  style: {
                    ...SG.option,
                    ...(pets === option.value ? SG.optionActive : null),
                  },
                },
                option.label,
              ),
            ),
          ),
        ),
        h(
          'div',
          { style: SG.footer },
          h('span', { style: { opacity: 0.65, fontSize: '12px' } }, '预览：'),
          ...EFFECT_OPTIONS.filter((option) => option.value !== 'none').map((option) =>
            h(
              'button',
              {
                key: option.value,
                type: 'button',
                style: SG.previewBtn,
                title: `播放一次${option.label}`,
                onClick: () => preview(option.value),
              },
              option.label,
            ),
          ),
          h('div', { style: { flex: 1 } }),
          error !== null ? h('span', { style: SG.error }, error) : null,
          notice !== null ? h('span', { style: SG.ok }, notice) : null,
        ),
        h('div', { style: SG.previewHead }, '效果预览区（点击上方预览按钮试看）'),
        h(
          'div',
          { style: SG.previewBox },
          h('canvas', { ref: previewRef, 'aria-hidden': true, style: SG.previewCanvas }),
        ),
      )
    }

    // ==================== 设置页签图标 ====================
    //
    // DSH 0.2.x 起设置外壳提供了官方 slot `settings.section.icon`：按 section id
    // 匹配（id 对不上不渲染），注册了图标就替换掉外壳的默认齿轮 fallback。
    // 旧做法（按按钮文字打标记 + CSS mask 盖住齿轮）已废弃：外壳现在把导航图标
    // 包在 span 里，原先的 `> svg:first-child` 隐藏规则不再命中，页签会同时画出
    // 插件图标和齿轮。
    /** 大小双星：动效/特效的通用符号，涵盖烟花、星尘、彩纸这批默认效果（24 格 / stroke 2 / currentColor）。 */
    function StatusEffectsNavIcon({ size = 16 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          focusable: 'false',
          style: { display: 'block' },
        },
        h('path', { d: 'M10.5 4 12.9 7.6 16.5 10 12.9 12.4 10.5 16 8.1 12.4 4.5 10 8.1 7.6z' }),
        h('path', { d: 'M18.5 14.5 19.7 16.3 21.5 17.5 19.7 18.7 18.5 20.5 17.3 18.7 15.5 17.5 17.3 16.3z' }),
      )
    }

    // ==================== 注册 ====================

    function apply(ctx) {
      // activate 阶段抛异常会被判定成「entry 未激活」→ 整个 web boot 失败、界面起不来。
        const register = (slotName, descriptor, Component, label) => {
          try {
            ctx?.slots?.inject(slotName, () => {
              try {
                return ctx.slots.register({ name: slotName, ...descriptor }, Component)
              } catch (error) {
                try {
                  ctx?.logger?.warn?.(`[status-effects] ${label}注册失败：${error?.message ?? error}`)
                } catch {
                  /* ignore */
                }
                return undefined
              }
            })
          } catch (error) {
            try {
              ctx?.logger?.warn?.(`[status-effects] ${label}注入失败：${error?.message ?? error}`)
            } catch {
              /* ignore */
            }
          }
        }

      try {
        if (ctx?.slots === undefined || typeof ctx.slots.inject !== 'function') return
        register('shell.overlay', { id: 'dsh-status-effects' }, Effects, '动效层')
        register(
          'settings.section',
          { id: 'status-effects', order: 95, label: () => '状态动效', inject: () => ({}) },
          SettingsSection,
          '设置页签',
        )
        // 官方图标 slot：id 与上面的 section 一致，外壳据此替换掉自己的默认齿轮图标。
        register(
          'settings.section.icon',
          { id: 'status-effects', order: 95, label: () => '状态动效' },
          StatusEffectsNavIcon,
          '设置页签图标',
        )
      } catch (error) {
        try {
          ctx?.logger?.warn?.(`[status-effects] apply 失败：${error?.message ?? error}`)
        } catch {
          /* ignore */
        }
      }
    }

    // 自测入口（tools/selftest.mjs 直接跑这些纯逻辑 / 引擎，运行时不用）。
    const api = {
      name: 'dsh-status-effects',
      inject: ['slots'],
      apply,
      __test__: {
        createEffectsEngine,
        PALETTES,
        INTENSITY,
        store,
        normalizeEffects,
        EFFECT_NAMES,
        DEFAULT_EFFECTS,
        previewBus,
        /** 设置页签的样式表：自测用来断言「选中态不与 border 简写混用」。 */
        SG,
        /** 鼠标点击 → 播什么（含节流）的纯逻辑。 */
        clickPlayback,
        CLICK_GAP_MS,
        /** 小宠物层（子智能体在跑时爬来爬去）。 */
        createPetLayer,
        PET_COLORS,
      },
    }

    return api
