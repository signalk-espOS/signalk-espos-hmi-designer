import { describe, it, expect } from 'vitest'
import type { Screen, Widget } from '../webapp/src/schema'
import {
  LAYOUT_SUBSCRIPTIONS,
  budgetWarning,
  layoutSubscriptions,
  recordedOf,
  screensOverBudget,
  subscriptionsOf
} from '../webapp/src/pathBudget'

const widget = (w: Partial<Widget> & { type: Widget['type'] }): Widget =>
  ({ id: 'w', x: 0, y: 0, w: 200, h: 100, ...w }) as Widget

const values = (n: number, prefix = 'p'): Widget[] =>
  Array.from({ length: n }, (_, i) =>
    widget({ type: 'value', id: `${prefix}${i}`, bind: `${prefix}.${i}` })
  )

const screen = (title: string, widgets: Widget[]): Screen => ({
  id: title,
  title,
  widgets
})

describe('panel subscription budget', () => {
  it('leaves the panel three of its 48', () => {
    expect(LAYOUT_SUBSCRIPTIONS).toBe(45)
  })

  it('counts what the panel subscribes, not what it only writes', () => {
    expect(subscriptionsOf(widget({ type: 'button', bind: 'a.b' }))).toEqual([])
    expect(
      subscriptionsOf(widget({ type: 'slider', bind: '@brightness' }))
    ).toEqual([])
    expect(subscriptionsOf(widget({ type: 'toggle', bind: 'a.b' }))).toEqual([
      'a.b'
    ])
    expect(subscriptionsOf(widget({ type: 'anchor' }))).toHaveLength(4)
  })

  it('counts each field of an object value on its own', () => {
    expect(subscriptionsOf(widget({ type: 'horizon' }))).toEqual([
      'navigation.attitude#roll',
      'navigation.attitude#pitch'
    ])
  })

  it('counts an autopilot tile by what its size has room for', () => {
    // 13 at the default size, as JLP-PROTOCOL.md says; 17 with the waypoint
    expect(
      subscriptionsOf(widget({ type: 'autopilot', w: 320, h: 260 }))
    ).toHaveLength(13)
    expect(
      subscriptionsOf(widget({ type: 'autopilot', w: 320, h: 400 }))
    ).toHaveLength(17)
    expect(
      subscriptionsOf(
        widget({ type: 'autopilot', w: 200, h: 140, tack: false })
      )
    ).toHaveLength(8)
  })

  it('takes the recorded paths of trends and history tiles', () => {
    expect(
      recordedOf(widget({ type: 'value', bind: 'a.b', history_s: 600 }))
    ).toEqual(['a.b'])
    expect(recordedOf(widget({ type: 'value', bind: 'a.b' }))).toEqual([])
    expect(
      recordedOf(widget({ type: 'trend', bind: 'a.b', bind2: 'c.d' }))
    ).toEqual(['a.b', 'c.d'])
  })

  it('passes a full screen and flags one over the limit', () => {
    expect(screensOverBudget([screen('Nav', values(45))])).toEqual([])
    expect(screensOverBudget([screen('Nav', values(46))])).toEqual([
      { index: 0, title: 'Nav', count: 46 }
    ])
  })

  it('counts a path shown twice once', () => {
    const twice = [
      ...values(45),
      widget({ type: 'bar', id: 'again', bind: 'p.0' })
    ]
    expect(screensOverBudget([screen('Nav', twice)])).toEqual([])
  })

  it('adds the recorded paths of other screens to every screen', () => {
    const history = values(5, 'h').map(
      (w) => ({ ...w, history_s: 3600 }) as Widget
    )
    const over = screensOverBudget([
      screen('Engine', history),
      screen('Nav', values(41))
    ])
    expect(over).toEqual([{ index: 1, title: 'Nav', count: 46 }])
  })

  it('names the screens over the limit', () => {
    expect(budgetWarning([])).toBeNull()
    expect(budgetWarning([{ index: 1, title: '', count: 50 }])).toContain(
      'screen 2 (50)'
    )
  })

  it('takes the limit the panel reports, else the old one', () => {
    const hello = (subscriptions?: unknown) =>
      ({
        schema: 1,
        display: { w: 1024, h: 600, subscriptions },
        widgets: {}
      }) as unknown as Parameters<typeof layoutSubscriptions>[0]
    expect(layoutSubscriptions(hello(125))).toBe(125)
    expect(layoutSubscriptions(hello())).toBe(45)
    expect(layoutSubscriptions(hello('125'))).toBe(45)
    expect(layoutSubscriptions(hello(-1))).toBe(45)
    expect(layoutSubscriptions(null)).toBe(45)
    const busy = [screen('Nav', values(100))]
    expect(screensOverBudget(busy, layoutSubscriptions(hello(125)))).toEqual([])
    expect(budgetWarning(screensOverBudget(busy, 93), 93)).toContain(
      'follow 93 Signal K paths'
    )
  })
})
