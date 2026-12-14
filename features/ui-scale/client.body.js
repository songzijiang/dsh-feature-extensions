// 界面缩放客户端模块（由 tools/build-client.mjs 打包进 lib/client.js）

      var module = { exports: {} }

      var React = require('react')

      var REV = '1.0.0'
      var SCALES = [1, 1.5, 2]
      var STORAGE_KEY = 'dsh-ui-scale:factor'
      var SLOT = 'conversation.input.left'
      var STYLE_ID = 'dsh-ui-scale-style'

      function isScale(value) {
        for (var i = 0; i < SCALES.length; i += 1) {
          if (SCALES[i] === value) return true
        }
        return false
      }

      function nextScale(current) {
        var index = SCALES.indexOf(current)
        return SCALES[(index + 1) % SCALES.length]
      }

      function percent(scale) {
        return Math.round(scale * 100) + '%'
      }

      var factor = SCALES[0]
      var listeners = []

      function readStored() {
        try {
          var raw = window.localStorage.getItem(STORAGE_KEY)
          var value = Number(raw)
          return isScale(value) ? value : SCALES[0]
        } catch (error) {
          return SCALES[0]
        }
      }

      function writeStored(value) {
        try {
          window.localStorage.setItem(STORAGE_KEY, String(value))
        } catch (error) {
          /* ignore */
        }
      }

      function applyFactor(value) {
        var root = typeof document !== 'undefined' && document !== null ? document.documentElement : null
        if (root === null || root === undefined) return false
        var style = root.style
        if (style === null || style === undefined) return false
        try {
          if (value === 1) {
            if (typeof style.removeProperty === 'function') style.removeProperty('zoom')
            style.zoom = ''
          } else {
            style.zoom = String(value)
          }
          return true
        } catch (error) {
          return false
        }
      }

      function notify() {
        for (var i = 0; i < listeners.length; i += 1) {
          try {
            listeners[i](factor)
          } catch (error) {
            /* ignore */
          }
        }
      }

      function setFactor(value, options) {
        factor = isScale(value) ? value : SCALES[0]
        applyFactor(factor)
        if (!(options && options.persist === false)) writeStored(factor)
        notify()
        return factor
      }

      var CSS = [
        '.dsus-anchor{display:inline-flex;align-items:center;flex:none}',
        '.dsus-btn{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 7px;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1;font-variant-numeric:tabular-nums;cursor:pointer;white-space:nowrap;transition:background 150ms cubic-bezier(.2,0,0,1),color 150ms cubic-bezier(.2,0,0,1),border-color 150ms cubic-bezier(.2,0,0,1)}',
        '.dsus-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
        '.dsus-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#4d6bfe);outline-offset:1px}',
        '.dsus-btn-on{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#4d6bfe) 36%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#4d6bfe) 10%,transparent);color:var(--dsw-alias-brand-primary,#4d6bfe);font-weight:600}',
        '.dsus-icon{display:block;flex:none;opacity:.9}'
      ].join('\n')

      function ensureStyle() {
        if (typeof document === 'undefined' || document === null) return false
        try {
          if (typeof document.getElementById === 'function' && document.getElementById(STYLE_ID) !== null) return true
          var element = document.createElement('style')
          element.id = STYLE_ID
          if (typeof element.setAttribute === 'function') element.setAttribute('data-dsh-ui-scale', '')
          element.textContent = CSS
          var parent = document.head || document.body
          if (parent === null || parent === undefined || typeof parent.appendChild !== 'function') return false
          parent.appendChild(element)
          return true
        } catch (error) {
          return false
        }
      }

      function removeStyle() {
        if (typeof document === 'undefined' || document === null) return
        try {
          var el = typeof document.getElementById === 'function' ? document.getElementById(STYLE_ID) : null
          if (el && el.parentNode && typeof el.parentNode.removeChild === 'function') {
            el.parentNode.removeChild(el)
          }
        } catch (error) {
          /* ignore */
        }
      }

      function ScaleIcon() {
        return React.createElement(
          'svg',
          {
            className: 'dsus-icon',
            width: 13,
            height: 13,
            viewBox: '0 0 24 24',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.85,
            strokeLinecap: 'round',
            strokeLinejoin: 'round',
            'aria-hidden': true
          },
          React.createElement('circle', { cx: 11, cy: 11, r: 7 }),
          React.createElement('path', { d: 'M20 20l-3.5-3.5' }),
          React.createElement('path', { d: 'M11 8v6M8 11h6' })
        )
      }

      function ScaleButton() {
        var state = React.useState(function () {
          return factor
        })
        var current = state[0]
        var setCurrent = state[1]

        React.useEffect(function () {
          setCurrent(factor)
          listeners.push(setCurrent)
          return function () {
            var at = listeners.indexOf(setCurrent)
            if (at >= 0) listeners.splice(at, 1)
          }
        }, [])

        var next = nextScale(current)
        var label = '界面缩放：当前 ' + percent(current) + '，点击切换至 ' + percent(next)
        return React.createElement('span', { className: 'dsus-anchor' },
          React.createElement('button', {
            type: 'button',
            className: current === 1 ? 'dsus-btn' : 'dsus-btn dsus-btn-on',
            title: label,
            'aria-label': label,
            'data-dsh-ui-scale-factor': String(current),
            onClick: function () {
              setFactor(nextScale(factor))
            }
          },
          React.createElement(ScaleIcon, null),
          React.createElement('span', null, percent(current))
          )
        )
      }

      function apply(ctx) {
        ensureStyle()
        setFactor(readStored(), { persist: false })

        if (ctx !== null && ctx !== undefined && ctx.slots !== null && ctx.slots !== undefined) {
          ctx.slots.inject(SLOT, function () {
            return ctx.slots.register({ name: SLOT, id: 'dsh-ui-scale', order: 60, label: '界面缩放' }, ScaleButton)
          })
        }

        if (ctx !== null && ctx !== undefined && typeof ctx.effect === 'function') {
          ctx.effect(function () {
            return function () {
              setFactor(SCALES[0], { persist: false })
              removeStyle()
            }
          })
        }
      }

      module.exports = {
        name: 'dsh-ui-scale-client',
        inject: ['slots'],
        apply: apply,
        internals: {
          REV: REV,
          SCALES: SCALES,
          STORAGE_KEY: STORAGE_KEY,
          SLOT: SLOT,
          STYLE_ID: STYLE_ID,
          isScale: isScale,
          nextScale: nextScale,
          percent: percent,
          readStored: readStored,
          writeStored: writeStored,
          applyFactor: applyFactor,
          setFactor: setFactor,
          currentFactor: function () {
            return factor
          },
          resetFactor: function () {
            listeners = []
            factor = SCALES[0]
          },
          ScaleButton: ScaleButton,
          ensureStyle: ensureStyle
        }
      }

      return module.exports
