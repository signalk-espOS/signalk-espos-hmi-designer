import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  selectOptionProblem,
  type Layout,
  type Widget
} from '../webapp/src/schema'
import {
  bindsOf,
  fixedSourcesOf,
  BIND_WRITING_KINDS,
  NO_DATA_KINDS
} from '../webapp/src/widgetBinds'
import { kindHasData } from '../webapp/src/WidgetSheet'
import { KIND_INFO } from '../webapp/src/widgetIcons'

const APP = readFileSync(
  fileURLToPath(new URL('../webapp/src/App.tsx', import.meta.url)),
  'utf8'
)

const KINDS = [
  'position',
  'clock',
  'horizon',
  'select',
  'timer',
  'alert'
] as const

const widget = (w: Partial<Widget> & { type: Widget['type'] }): Widget =>
  ({ id: 'w', x: 0, y: 0, w: 240, h: 110, ...w }) as Widget

describe('info widget kinds', () => {
  it.each(KINDS)('%s is in every palette list', (kind) => {
    expect(KIND_INFO[kind].name).not.toBe('')
    expect(APP).toContain(`case '${kind}':`)
    const fallback = APP.slice(
      APP.indexOf('const availableKinds'),
      APP.indexOf('return Object.keys(hello.widgets)')
    )
    expect(fallback).toContain(`'${kind}'`)
    expect(APP).toContain(`k === '${kind}'`)
  })

  it('reads the position as fields of its path', () => {
    expect(fixedSourcesOf(widget({ type: 'position' }))).toEqual([
      {
        bind: 'navigation.position.latitude',
        key: 'navigation.position#latitude',
        units: 'deg'
      },
      {
        bind: 'navigation.position.longitude',
        key: 'navigation.position#longitude',
        units: 'deg'
      }
    ])
    const wp = widget({
      type: 'position',
      bind: 'navigation.course.nextPoint.position'
    })
    expect(fixedSourcesOf(wp).map((s) => s.key)).toEqual([
      'navigation.course.nextPoint.position#latitude',
      'navigation.course.nextPoint.position#longitude'
    ])
    // The object itself is no value bind.
    expect(bindsOf(wp)).toEqual([])
  })

  it('reads roll and pitch for the horizon', () => {
    expect(
      fixedSourcesOf(widget({ type: 'horizon' })).map((s) => s.key)
    ).toEqual(['navigation.attitude#roll', 'navigation.attitude#pitch'])
  })

  it('binds a select as a writing path and an alert as no value', () => {
    expect(BIND_WRITING_KINDS.has('select')).toBe(true)
    expect(
      bindsOf(
        widget({
          type: 'select',
          bind: 'electrical.switches.wiper.mode',
          options: [{ value: 'off' }, { value: 'slow' }]
        })
      )
    ).toEqual(['electrical.switches.wiper.mode'])
    expect(
      bindsOf(widget({ type: 'alert', bind: 'notifications.bilge' }))
    ).toEqual([])
  })

  it('gives the clock and the timer no data tab', () => {
    for (const k of ['clock', 'timer'] as const) {
      expect(NO_DATA_KINDS.has(k)).toBe(true)
      expect(kindHasData(k)).toBe(false)
    }
    expect(kindHasData('position')).toBe(true)
  })

  it('round-trips a layout with the new kinds and stale_s', () => {
    const layout: Layout = {
      schema: 1,
      name: 't',
      stale_s: 30,
      screens: [
        {
          id: 'main',
          title: 'Main',
          widgets: [
            widget({ type: 'position', format: 'dms' }),
            widget({ type: 'clock', id: 'c', format: 'datetime', utc: true }),
            widget({ type: 'horizon', id: 'h', pitch_range: 15 }),
            widget({
              type: 'select',
              id: 's',
              bind: 'a.b',
              options: [
                { label: 'One', value: 1 },
                { label: 'Two', value: 2 },
                { value: true }
              ]
            }),
            widget({ type: 'timer', id: 't', minutes: 10 }),
            widget({ type: 'alert', id: 'a', bind: 'notifications.bilge' })
          ]
        }
      ]
    }
    expect(JSON.parse(JSON.stringify(layout))).toEqual(layout)
  })
})

describe('select options the panel takes', () => {
  it('refuses what the panel could not send as written', () => {
    expect(selectOptionProblem({ value: 'slow' })).toBeNull()
    expect(selectOptionProblem({ value: true })).toBeNull()
    expect(selectOptionProblem({ value: 2147483647 })).toBeNull()
    expect(selectOptionProblem({ value: 12.3457 })).toBeNull()
    expect(selectOptionProblem({ value: 0.1 })).toBeNull()
    expect(selectOptionProblem({ value: '' })).not.toBeNull()
    expect(selectOptionProblem({ value: 'null' })).not.toBeNull()
    expect(selectOptionProblem({ value: 2147483648 })).not.toBeNull()
    expect(selectOptionProblem({ value: 12.345678 })).not.toBeNull()
  })
})
