import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { HelloResponse, Layout, Widget } from '../webapp/src/schema'
import {
  layoutWithoutUnadvertisedFields,
  withoutUnadvertisedFields
} from '../webapp/src/schema'
import {
  fixedSourcesOf,
  objectPathsOf,
  SAIL_KINDS
} from '../webapp/src/widgetBinds'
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
      'steering.autopilot.availableActions',
      'steering.rudderAngle',
      'environment.wind.angleApparent',
      'navigation.course.calcValues.bearingMagnetic',
      'navigation.course.calcValues.distance',
      'navigation.course.calcValues.crossTrackError',
      'navigation.course.calcValues.timeToGo',
      'navigation.course.activeRoute.pointIndex',
      'navigation.course.activeRoute.pointTotal',
      'steering.autopilot.target.headingMagnetic',
      'steering.autopilot.target.headingTrue',
      'navigation.magneticVariation'
    ])
    const north = binds(widget({ type: 'autopilot', heading_ref: 'true' }))
    expect(north).toContain('navigation.headingTrue')
    expect(north).toContain('navigation.course.calcValues.bearingTrue')
  })

  it('names the route point as the field subjects the renderer knows', () => {
    const keys = fixedSourcesOf(widget({ type: 'autopilot' })).map((s) => s.key)
    expect(keys).toContain('navigation.course.activeRoute#pointIndex')
    expect(keys).toContain('navigation.course.activeRoute#pointTotal')
  })

  it('names the route object, which the path list lacks', () => {
    const sources = fixedSourcesOf(widget({ type: 'autopilot' }))
    const known = ['navigation.course.calcValues.distance']
    expect(objectPathsOf(sources, known)).toEqual([
      'navigation.course.activeRoute'
    ])
    expect(
      objectPathsOf(sources, [...known, 'navigation.course.activeRoute'])
    ).toEqual([])
  })

  it('leaves out an object the server sends as part of another path', () => {
    const sources = fixedSourcesOf(
      widget({ type: 'position', bind: 'custom.fix.position' })
    )
    expect(objectPathsOf(sources, ['custom.fix'])).toEqual([])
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
      ...AP,
      'steering.autopilot.target.headingMagnetic',
      'steering.autopilot.target.headingTrue',
      'navigation.magneticVariation'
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
