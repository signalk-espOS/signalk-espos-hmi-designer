import { describe, it, expect } from 'vitest'
import {
  dayBase,
  panelThemeModes,
  resolvePanelTheme,
  firmwareMeets,
  isHelloResponse,
  mergeTheme,
  parseFirmwareVersion,
  tabStripModes,
  tabIconNames,
  tabStripLabelModes,
  parseTabIconArt,
  tabIconFace,
  layoutWithoutUnadvertisedTabFaces,
  DEFAULT_FONT_SIZES,
  fontSizeOptions,
  type AnchorWidget,
  type ButtonWidget,
  type LabelWidget,
  type StreamWidget,
  type SliderWidget,
  type Widget,
  type WidgetKind,
  type HelloResponse,
  type Layout
} from '../webapp/src/schema'

describe('isHelloResponse', () => {
  it('accepts a minimal hello', () => {
    expect(
      isHelloResponse({
        schema: 1,
        widgets: {}
      })
    ).toBe(true)
  })

  it('rejects null', () => {
    expect(isHelloResponse(null)).toBe(false)
  })

  it('rejects missing schema', () => {
    expect(isHelloResponse({ widgets: {} })).toBe(false)
  })

  it('rejects missing widgets', () => {
    expect(isHelloResponse({ schema: 1 })).toBe(false)
  })
})

describe('parseFirmwareVersion', () => {
  it('extracts semver from a prefixed firmware string', () => {
    expect(parseFirmwareVersion('p4-cockpit-jlp-0.1.0')).toEqual({
      major: 0,
      minor: 1,
      patch: 0
    })
  })

  it('returns null for missing input', () => {
    expect(parseFirmwareVersion(undefined)).toBeNull()
  })

  it('accepts a pre-release or build suffix', () => {
    // Regression: espos-p4-cockpit reported "p4-cockpit-jlp-2.0.0-dev",
    // which the old end-anchored regex could not parse. The designer then
    // reported it as "older than 0.1.0" and refused to push to firmware
    // that was in fact far newer.
    expect(parseFirmwareVersion('p4-cockpit-jlp-2.0.0-dev')).toEqual({
      major: 2,
      minor: 0,
      patch: 0
    })
    expect(parseFirmwareVersion('p4-cockpit-jlp-1.2.3+g1a2b3c4')).toEqual({
      major: 1,
      minor: 2,
      patch: 3
    })
  })

  it('returns null for an unparseable string', () => {
    expect(parseFirmwareVersion('garbage')).toBeNull()
  })
})

describe('firmwareMeets', () => {
  it('lets a suffixed build satisfy the minimum', () => {
    expect(firmwareMeets('p4-cockpit-jlp-2.0.0-dev', '0.1.0')).toBe(true)
  })

  it('accepts an exact match', () => {
    expect(firmwareMeets('p4-cockpit-jlp-0.1.0', '0.1.0')).toBe(true)
  })

  it('accepts a higher patch', () => {
    expect(firmwareMeets('p4-cockpit-jlp-0.1.3', '0.1.0')).toBe(true)
  })

  it('accepts a higher minor', () => {
    expect(firmwareMeets('p4-cockpit-jlp-0.2.0', '0.1.5')).toBe(true)
  })

  it('rejects an older patch', () => {
    expect(firmwareMeets('p4-cockpit-jlp-0.0.9', '0.1.0')).toBe(false)
  })

  it('accepts a higher major', () => {
    expect(firmwareMeets('p4-cockpit-jlp-1.0.0', '0.1.0')).toBe(true)
  })

  it('rejects an older major even with higher minor + patch', () => {
    expect(firmwareMeets('p4-cockpit-jlp-0.9.9', '1.0.0')).toBe(false)
  })

  it('rejects undefined firmware (cannot tell)', () => {
    expect(firmwareMeets(undefined, '0.1.0')).toBe(false)
  })
})

describe('anchor widget', () => {
  it("'anchor' is a WidgetKind and an AnchorWidget is a Widget", () => {
    const kind: WidgetKind = 'anchor'
    const w: AnchorWidget = {
      type: 'anchor',
      id: 'a1',
      x: 0,
      y: 0,
      w: 240,
      h: 240,
      display: { unit: 'm', decimals: 1 }
    }
    // Assignable to the Widget union (fails to compile if the union
    // wasn't extended).
    const asWidget: Widget = w
    expect(kind).toBe('anchor')
    expect(asWidget.type).toBe('anchor')
    // Anchor owns a fixed navigation.anchor.* family, so it carries no
    // user `bind`.
    expect('bind' in w).toBe(false)
  })

  it("'stream' round-trips with only advertised fields", () => {
    const kind: WidgetKind = 'stream'
    const w: StreamWidget = {
      type: 'stream',
      id: 's1',
      x: 0,
      y: 0,
      w: 1024,
      h: 544,
      port: 5004,
      touch: true,
      touch_port: 5005
    }
    const asWidget: Widget = w
    expect(kind).toBe('stream')
    // The device's /hello field list for stream has no label/display/bind
    // and the firmware rejects unadvertised fields — StreamWidget keeps
    // them type-invalid, so writing them is a compile error, not just a
    // runtime omission.
    // @ts-expect-error label is not an advertised stream field
    const withLabel: StreamWidget = { ...w, label: 'nope' }
    // @ts-expect-error bind is not an advertised stream field
    const withBind: StreamWidget = { ...w, bind: 'nope' }
    // @ts-expect-error display is not an advertised stream field
    const withDisplay: StreamWidget = { ...w, display: {} }
    expect(withLabel.type).toBe('stream')
    expect(withBind.type).toBe('stream')
    expect(withDisplay.type).toBe('stream')
    expect(asWidget.type).toBe('stream')
  })
})

describe('label widget', () => {
  it('show_description defaults to unset (value shown by default)', () => {
    const w: LabelWidget = {
      type: 'label',
      id: 'l1',
      x: 0,
      y: 0,
      w: 240,
      h: 100,
      bind: 'electrical.switches.bmsDnc.state'
    }
    const asWidget: Widget = w
    expect(asWidget.type).toBe('label')
    expect(w.show_description).toBeUndefined()
  })

  it('show_description opts back into the description-preferred behaviour', () => {
    const w: LabelWidget = {
      type: 'label',
      id: 'l2',
      x: 0,
      y: 0,
      w: 240,
      h: 100,
      bind: 'electrical.switches.bmsDnc.state',
      show_description: true
    }
    const round = JSON.parse(JSON.stringify(w))
    expect(round.show_description).toBe(true)
  })
})

describe('slider widget', () => {
  it("'slider' is a WidgetKind, a SliderWidget is a Widget, has bind (unlike volume)", () => {
    const kind: WidgetKind = 'slider'
    const w: SliderWidget = {
      type: 'slider',
      id: 's1',
      x: 0,
      y: 0,
      w: 320,
      h: 100,
      bind: 'electrical.batteries.house.stateOfCharge',
      min: 0,
      max: 100,
      // A 0-1 ratio path mapped onto the slider's 0-100 UI range.
      display: { scale: 100 }
    }
    const asWidget: Widget = w
    expect(kind).toBe('slider')
    expect(asWidget.type).toBe('slider')
    expect('bind' in w).toBe(true)
    // Round-trips through JSON.
    const round = JSON.parse(JSON.stringify(w))
    expect(round).toEqual(w)
  })
})

describe('sailing widgets', () => {
  it('round-trips a page of the five instruments with their options', () => {
    const widgets: Widget[] = [
      {
        type: 'wind',
        id: 'w',
        x: 0,
        y: 0,
        w: 300,
        h: 300,
        range: 'close',
        true_wind: false,
        target_angle: true,
        display: { unit: 'm/s', scale: 1, decimals: 1 }
      },
      {
        type: 'compass',
        id: 'c',
        x: 300,
        y: 0,
        w: 300,
        h: 300,
        heading_ref: 'true',
        markers: ['cog', 'wind']
      },
      { type: 'heel', id: 'h', x: 600, y: 0, w: 300, h: 220, warn_heel: 20 },
      { type: 'performance', id: 'p', x: 0, y: 300, w: 300, h: 300 },
      { type: 'rudder', id: 'r', x: 300, y: 300, w: 300, h: 220, max: 35 },
      {
        type: 'chart',
        id: 'map',
        x: 600,
        y: 300,
        w: 480,
        h: 360,
        chart: 'auto',
        zoom: 12,
        ais: true,
        ais_range: 3
      }
    ]
    const layout: Layout = {
      schema: 1,
      name: 'sail',
      screens: [{ id: 'sail', title: 'Sail', widgets }]
    }
    expect(JSON.parse(JSON.stringify(layout))).toEqual(layout)
    for (const w of widgets) expect('bind' in w).toBe(false)
  })
})

describe('helm widgets', () => {
  it('round-trips the autopilot, the tape and a history tile', () => {
    const widgets: Widget[] = [
      {
        type: 'autopilot',
        id: 'ap',
        x: 0,
        y: 0,
        w: 320,
        h: 260,
        label: 'Autopilot',
        modes: ['auto', 'wind'],
        tack: false,
        heading_ref: 'true'
      },
      {
        type: 'heading_tape',
        id: 'tape',
        x: 320,
        y: 0,
        w: 480,
        h: 110,
        markers: ['cog', 'autopilot'],
        span: 60
      },
      {
        type: 'value',
        id: 'v',
        x: 0,
        y: 260,
        w: 200,
        h: 120,
        bind: 'navigation.speedOverGround',
        history_s: 3600
      }
    ]
    const layout: Layout = {
      schema: 1,
      name: 'helm',
      screens: [{ id: 'helm', title: 'Helm', widgets }]
    }
    expect(JSON.parse(JSON.stringify(layout))).toEqual(layout)
  })
})

describe('button null press_value', () => {
  it('accepts null press_value (raise-anchor button)', () => {
    const w: ButtonWidget = {
      type: 'button',
      id: 'raise',
      x: 0,
      y: 0,
      w: 120,
      h: 60,
      bind: 'navigation.anchor.position',
      press_value: null
    }
    const asWidget: Widget = w
    expect(asWidget.type).toBe('button')
    expect(w.press_value).toBe(null)
    // Round-trips through JSON as a real null (not dropped).
    const round = JSON.parse(JSON.stringify(w))
    expect(round.press_value).toBe(null)
  })
})

describe('layout theme', () => {
  it('round-trips the theme block and leaves an absent one absent', () => {
    const themed: Layout = {
      schema: 1,
      name: 'themed',
      theme: { bg: '#000000', accent: '#ff8800' },
      screens: [{ id: 'main', title: 'Main', widgets: [] }]
    }
    expect(JSON.parse(JSON.stringify(themed))).toEqual(themed)
    const plain: Layout = {
      schema: 1,
      name: 'plain',
      screens: [{ id: 'main', title: 'Main', widgets: [] }]
    }
    expect('theme' in JSON.parse(JSON.stringify(plain))).toBe(false)
  })

  it('mergeTheme sets and clears single fields', () => {
    expect(mergeTheme(undefined, { bg: '#000000' })).toEqual({ bg: '#000000' })
    expect(
      mergeTheme({ bg: '#000000', fg: '#ffffff' }, { fg: undefined })
    ).toEqual({ bg: '#000000' })
    expect(mergeTheme({ bg: '#000000' }, { accent: '#ff8800' })).toEqual({
      bg: '#000000',
      accent: '#ff8800'
    })
  })

  it('mergeTheme drops the block once the last field is cleared', () => {
    expect(mergeTheme({ bg: '#000000' }, { bg: undefined })).toBeUndefined()
    expect(mergeTheme(undefined, { bg: undefined })).toBeUndefined()
  })
})

describe('tab strip modes', () => {
  const hello = (tab_strip?: string[]) => ({
    schema: 1,
    display: { w: 320, h: 240, ...(tab_strip ? { tab_strip } : {}) },
    widgets: {}
  })

  it('offers only fixed to firmware that lists no modes', () => {
    expect(tabStripModes(undefined)).toEqual(['fixed'])
    expect(tabStripModes(hello())).toEqual(['fixed'])
  })

  it('offers overlay-bottom when the device lists it', () => {
    expect(tabStripModes(hello(['fixed', 'overlay-bottom']))).toEqual([
      'fixed',
      'overlay-bottom'
    ])
  })

  it('ignores a tab_strip that is not a list', () => {
    const odd = {
      schema: 1,
      display: { w: 320, h: 240, tab_strip: 'overlay-bottom' },
      widgets: {}
    } as unknown as Parameters<typeof tabStripModes>[0]
    expect(tabStripModes(odd)).toEqual(['fixed'])
  })

  it('ignores modes this designer does not know', () => {
    expect(tabStripModes(hello(['fixed', 'overlay-left']))).toEqual(['fixed'])
  })
})

describe('panel themes', () => {
  const withThemes = (themes: unknown): HelloResponse =>
    ({
      schema: 1,
      widgets: {},
      display: { w: 1024, h: 600, themes }
    }) as HelloResponse

  it('lists only the modes the device names', () => {
    expect(
      panelThemeModes(withThemes(['auto', 'day', 'dark', 'night']))
    ).toEqual(['auto', 'day', 'dark', 'night'])
    expect(panelThemeModes(withThemes(['day', 'sepia']))).toEqual(['day'])
  })

  it('treats a missing or non-array list as no themes', () => {
    expect(panelThemeModes(null)).toEqual([])
    expect(panelThemeModes(withThemes(undefined))).toEqual([])
    expect(panelThemeModes(withThemes('auto,day'))).toEqual([])
  })

  it('defaults auto by day to dark only when the layout sets colors', () => {
    expect(dayBase(undefined)).toBe('day')
    expect(dayBase({ accent: '#ff0000' })).toBe('dark')
    expect(dayBase({ bg: '#000000', day_base: 'day' })).toBe('day')
  })

  it('lets the preview pick win over the layout mode', () => {
    expect(resolvePanelTheme({ mode: 'night' })).toBe('night')
    expect(resolvePanelTheme({ mode: 'night' }, 'day')).toBe('day')
    expect(resolvePanelTheme({ mode: 'auto', day_base: 'dark' })).toBe('dark')
    expect(resolvePanelTheme(undefined)).toBe('day')
  })
})

describe('font size options', () => {
  const withFonts = (font_sizes?: unknown, digit_font_sizes?: unknown) =>
    ({
      schema: 1,
      widgets: {},
      display: { w: 320, h: 240, font_sizes, digit_font_sizes }
    }) as HelloResponse
  const px = (o: { px: number }[]) => o.map((x) => x.px)

  it('offers the default sizes to firmware that lists none', () => {
    expect(px(fontSizeOptions(undefined, 'label'))).toEqual([
      ...DEFAULT_FONT_SIZES
    ])
    expect(px(fontSizeOptions(withFonts(), 'value'))).toEqual([
      ...DEFAULT_FONT_SIZES
    ])
  })

  it('offers the sizes the device lists, sorted and once each', () => {
    expect(
      px(fontSizeOptions(withFonts([48, 14, 40, 14, 20]), 'label'))
    ).toEqual([14, 20, 40, 48])
  })

  it('adds the digit-only sizes to a value tile only', () => {
    const h = withFonts([14, 48], [60, 140])
    expect(fontSizeOptions(h, 'value')).toEqual([
      { px: 14, digits: false },
      { px: 48, digits: false },
      { px: 60, digits: true },
      { px: 140, digits: true }
    ])
    expect(px(fontSizeOptions(h, 'label'))).toEqual([14, 48])
    expect(px(fontSizeOptions(h, 'toggle'))).toEqual([14, 48])
  })

  it('ignores lists that are not lists of positive whole numbers', () => {
    expect(px(fontSizeOptions(withFonts('48'), 'label'))).toEqual([
      ...DEFAULT_FONT_SIZES
    ])
    expect(
      px(fontSizeOptions(withFonts([14, -2, 0, 20.5, '36', 48]), 'label'))
    ).toEqual([14, 48])
    expect(px(fontSizeOptions(withFonts([14], { 0: 60 }), 'value'))).toEqual([
      14
    ])
  })

  it("keeps the widget's own size listed when the device lacks it", () => {
    expect(px(fontSizeOptions(undefined, 'value', 72))).toEqual([
      14, 16, 20, 28, 36, 72
    ])
    expect(px(fontSizeOptions(undefined, 'value', 28))).toEqual([
      14, 16, 20, 28, 36
    ])
  })
})

describe('tab icons', () => {
  const hello = (display: Record<string, unknown>) =>
    ({
      schema: 1,
      display: { w: 1024, h: 600, ...display },
      widgets: {}
    }) as unknown as Parameters<typeof tabIconNames>[0]

  it('offers no icons to firmware that lists none', () => {
    expect(tabIconNames(undefined)).toEqual([])
    expect(tabIconNames(hello({}))).toEqual([])
    expect(tabStripLabelModes(hello({}))).toEqual([])
  })

  it('lists the names once, strings only', () => {
    expect(
      tabIconNames(hello({ tab_icons: ['engine', 'tank', 'engine', 3, ''] }))
    ).toEqual(['engine', 'tank'])
  })

  it('ignores tab_icons that is not a list', () => {
    expect(tabIconNames(hello({ tab_icons: 'engine' }))).toEqual([])
  })

  it('offers none only when the device lists it', () => {
    expect(tabStripLabelModes(hello({ tab_icons: ['engine'] }))).toEqual([
      'below'
    ])
    expect(
      tabStripLabelModes(
        hello({ tab_icons: ['engine'], tab_strip_labels: ['below', 'none'] })
      )
    ).toEqual(['below', 'none'])
  })

  it('reads the artwork the bundle carries', () => {
    const json = JSON.stringify({
      sizes: [20],
      icons: [
        { name: 'engine', viewBox: '0 0 24 24', d: 'M0,0 L1,1 Z' },
        { name: 'broken', viewBox: '0 0 24 24' },
        'junk'
      ]
    })
    const art = parseTabIconArt(json)
    expect([...art.keys()]).toEqual(['engine'])
    expect(art.get('engine')?.d).toBe('M0,0 L1,1 Z')
  })

  it('has no artwork from a bundle built without icons', () => {
    expect(parseTabIconArt('').size).toBe(0)
    expect(parseTabIconArt('{not json').size).toBe(0)
  })

  it('keeps a screen icon and tab_strip_labels through JSON', () => {
    const layout: Layout = {
      schema: 1,
      name: 't',
      tab_strip_labels: 'none',
      screens: [{ id: 'tanks', title: 'Tanks', icon: 'tank', widgets: [] }]
    }
    expect(JSON.parse(JSON.stringify(layout))).toEqual(layout)
  })
})

describe('tab icon face', () => {
  it('draws the default strip as the panel does', () => {
    expect(tabIconFace(56, 'below')).toEqual({
      iconPx: 28,
      titles: true,
      fits: true
    })
    expect(tabIconFace(56, 'none')).toEqual({
      iconPx: 36,
      titles: false,
      fits: true
    })
  })

  it('drops the title, then the icon, as the strip gets lower', () => {
    expect(tabIconFace(40, 'below')).toMatchObject({ titles: false })
    expect(tabIconFace(24, 'below')).toMatchObject({ fits: false })
  })
})

describe('tab faces in a push', () => {
  const layout: Layout = {
    schema: 1,
    name: 't',
    tab_strip_labels: 'none',
    screens: [{ id: 'a', title: 'A', icon: 'tank', widgets: [] }]
  }

  it('keeps what the panel lists', () => {
    const hello = {
      schema: 1,
      display: {
        w: 1024,
        h: 600,
        tab_icons: ['tank'],
        tab_strip_labels: ['below', 'none']
      },
      widgets: {}
    }
    expect(layoutWithoutUnadvertisedTabFaces(layout, hello)).toEqual(layout)
  })

  it('leaves out what a panel without tab icons does not list', () => {
    const hello = { schema: 1, display: { w: 1024, h: 600 }, widgets: {} }
    const out = layoutWithoutUnadvertisedTabFaces(layout, hello)
    expect(out.tab_strip_labels).toBeUndefined()
    expect(out.screens[0]?.icon).toBeUndefined()
    expect(layout.screens[0]?.icon).toBe('tank')
  })
})
