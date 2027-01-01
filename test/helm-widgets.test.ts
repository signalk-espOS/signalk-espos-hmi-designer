import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { HelloResponse, Layout, Widget } from '../webapp/src/schema'
import {
  layoutWithoutUnadvertisedFields,
  withoutUnadvertisedFields
} from '../webapp/src/schema'
import { fixedSourcesOf, SAIL_KINDS } from '../webapp/src/widgetBinds'
import { KIND_INFO } from '../webapp/src/widgetIcons'

const APP = readFileSync(
  fileURLToPath(new URL('../webapp/src/App.tsx', import.meta.url)),
  'utf8'
)

const KINDS = ['autopilot', 'heading_tape'] as const

const widget = (w: Partial<Widget> & { type: Widget['type'] }): Widget =>
  ({ id: 'w', x: 0, y: 0, w: 320, h: 260, ...w }) as Widget

const binds = (w: Widget): string[] => fixedSourcesOf(w).map((s) => s.bind)

const AP = [
  'steering.autopilot.target',
  'steering.autopilot.mode',
  'steering.autopilot.engaged',
  'steering.autopilot.state'
]

describe('helm widget kinds', () => {
  it.each(KINDS)('%s is in every palette list', (kind) => {
    expect(SAIL_KINDS.has(kind)).toBe(true)
    expect(KIND_INFO[kind].name).not.toBe('')
    expect(APP).toContain(`case '${kind}':`)
    const fallback = APP.slice(
      APP.indexOf('const availableKinds'),
      APP.indexOf('return Object.keys(hello.widgets)')
    )
    expect(fallback).toContain(`'${kind}'`)
    const filter = APP.slice(APP.indexOf('return Object.keys(hello.widgets)'))
    expect(filter).toContain(`k === '${kind}'`)
  })
})

describe('fixedSourcesOf for the helm widgets', () => {
  it('reads the autopilot and the magnetic heading', () => {
    expect(binds(widget({ type: 'autopilot' }))).toEqual([
      'steering.autopilot.state',
      'steering.autopilot.mode',
      'steering.autopilot.target',
      'steering.autopilot.engaged',
      'navigation.headingMagnetic',
      'steering.autopilot.availableActions'
    ])
    expect(binds(widget({ type: 'autopilot', heading_ref: 'true' }))).toContain(
      'navigation.headingTrue'
    )
  })

  it('leaves the available actions alone without the tack buttons', () => {
    expect(binds(widget({ type: 'autopilot', tack: false }))).not.toContain(
      'steering.autopilot.availableActions'
    )
  })

  it('reads heading, COG, waypoint and autopilot on the tape by default', () => {
    expect(binds(widget({ type: 'heading_tape' }))).toEqual([
      'navigation.headingMagnetic',
      'navigation.courseOverGroundMagnetic',
      'navigation.course.calcValues.bearingMagnetic',
      ...AP
    ])
  })

  it('follows the tape markers and reference', () => {
    expect(
      binds(
        widget({ type: 'heading_tape', heading_ref: 'true', markers: ['wind'] })
      )
    ).toEqual(['navigation.headingTrue', 'environment.wind.directionTrue'])
  })
})

describe('the tack option', () => {
  const tile = widget({ type: 'autopilot', tack: false })
  const hello = (fields: string[]): HelloResponse =>
    ({ widgets: { autopilot: { fields } } }) as unknown as HelloResponse

  it('stays for a panel that lists it, or none known', () => {
    expect(withoutUnadvertisedFields(tile, null)).toBe(tile)
    expect(withoutUnadvertisedFields(tile, hello(['modes', 'tack']))).toBe(tile)
  })

  it('goes for a panel without the tack buttons', () => {
    expect('tack' in withoutUnadvertisedFields(tile, hello(['modes']))).toBe(
      false
    )
  })
})

describe('history on value, arc and bar tiles', () => {
  const tile = widget({ type: 'value', bind: 'a.b', history_s: 3600 })
  const hello = (fields: string[]): HelloResponse =>
    ({ widgets: { value: { fields } } }) as unknown as HelloResponse

  it('keeps history_s for a panel that lists it, or none known', () => {
    expect(withoutUnadvertisedFields(tile, null)).toBe(tile)
    expect(withoutUnadvertisedFields(tile, hello(['bind', 'history_s']))).toBe(
      tile
    )
  })

  it('drops history_s for a panel that does not list it', () => {
    const out = withoutUnadvertisedFields(tile, hello(['bind']))
    expect('history_s' in out).toBe(false)
  })

  it('checks the fields each kind advertises', () => {
    const arc = widget({ type: 'arc', bind: 'a.b', history_s: 600 })
    const bar = widget({ type: 'bar', bind: 'a.b', history_s: 600 })
    const panel = {
      widgets: {
        value: { fields: ['history_s'] },
        arc: { fields: ['bind', 'history_s'] },
        bar: { fields: ['bind'] }
      }
    } as unknown as HelloResponse
    expect(withoutUnadvertisedFields(arc, panel)).toBe(arc)
    expect('history_s' in withoutUnadvertisedFields(bar, panel)).toBe(false)
  })

  it('drops history_s from a pushed layout the panel cannot take', () => {
    const layout: Layout = {
      schema: 1,
      name: 'helm',
      screens: [{ id: 's1', title: 'Helm', widgets: [tile] }]
    }
    const out = layoutWithoutUnadvertisedFields(layout, hello(['bind']))
    expect('history_s' in (out.screens[0]?.widgets[0] ?? {})).toBe(false)
    expect(layout.screens[0]?.widgets[0]).toBe(tile)
    expect(
      layoutWithoutUnadvertisedFields(layout, null).screens[0]?.widgets[0]
    ).toBe(tile)
  })
})
