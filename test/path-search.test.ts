import { describe, expect, it } from 'vitest'
import {
  collectPathInfo,
  formatPathValue,
  pathGroups,
  searchPaths,
  WRITABLE_GROUP
} from '../webapp/src/pathSearch'

const leaf = (value: unknown, meta?: Record<string, unknown>) => ({
  value,
  timestamp: '2026-11-14T17:00:00Z',
  ...(meta ? { meta } : {})
})

const tree = {
  uuid: 'urn:mrn:signalk:uuid:x',
  name: 'Boat',
  electrical: {
    batteries: {
      house: {
        voltage: leaf(13.2, { description: 'House bank voltage', units: 'V' }),
        current: leaf(-4.1, { units: 'A' })
      }
    }
  },
  tanks: {
    fuel: { 0: { currentLevel: leaf(0.5, { description: 'Diesel' }) } }
  },
  navigation: {
    position: leaf({ latitude: 1, longitude: 2 }),
    gnss: { satellitesInView: { values: {}, timestamp: 't' } }
  }
}

describe('collectPathInfo', () => {
  it('lists every leaf with its meta, sorted, and skips the vessel ids', () => {
    const infos = collectPathInfo(tree)
    expect(infos.map((i) => i.path)).toEqual([
      'electrical.batteries.house.current',
      'electrical.batteries.house.voltage',
      'navigation.gnss.satellitesInView',
      'navigation.position',
      'tanks.fuel.0.currentLevel'
    ])
    expect(infos[1]).toEqual({
      path: 'electrical.batteries.house.voltage',
      description: 'House bank voltage',
      units: 'V',
      value: 13.2
    })
  })
})

describe('searchPaths', () => {
  const infos = collectPathInfo(tree)

  it('matches every word against path and description', () => {
    expect(searchPaths(infos, 'house volt').map((i) => i.path)).toEqual([
      'electrical.batteries.house.voltage'
    ])
    expect(searchPaths(infos, 'diesel').map((i) => i.path)).toEqual([
      'tanks.fuel.0.currentLevel'
    ])
  })

  it('ranks paths that start with the query first', () => {
    const hits = searchPaths(
      [{ path: 'a.tanks' }, { path: 'tanks.fuel' }],
      'tanks'
    )
    expect(hits.map((i) => i.path)).toEqual(['tanks.fuel', 'a.tanks'])
  })

  it('limits to one subject area', () => {
    expect(searchPaths(infos, '', 'tanks')).toHaveLength(1)
    expect(pathGroups(infos)).toEqual(['electrical', 'navigation', 'tanks'])
  })
})

describe('formatPathValue', () => {
  it('keeps short readings', () => {
    expect(formatPathValue(13.21456, 'V')).toBe('13.215 V')
    expect(formatPathValue(true)).toBe('true')
    expect(formatPathValue({ a: 1 })).toBe('{…}')
    expect(formatPathValue(undefined)).toBe('')
    expect(formatPathValue(null)).toBe('–')
  })
})

describe('writable paths', () => {
  const infos = collectPathInfo({
    automation: {
      rules: {
        abc: {
          enabled: leaf(true, {
            displayName: 'Water heater',
            description: 'Heater on solar',
            supportsPut: true
          })
        }
      }
    },
    electrical: {
      batteries: { house: { voltage: leaf(13.2, { units: 'V' }) } },
      switches: { anchor: { state: leaf(0, { supportsPut: true }) } }
    }
  })

  it('reads the name and supportsPut from the meta', () => {
    expect(infos[0]).toMatchObject({
      path: 'automation.rules.abc.enabled',
      displayName: 'Water heater',
      writable: true
    })
    expect(infos[1]?.writable).toBeUndefined()
  })

  it('lists a path that takes a PUT before it has a value', () => {
    const only = collectPathInfo({
      electrical: {
        switches: {
          bow: { state: { meta: { supportsPut: true, displayName: 'Bow' } } }
        }
      }
    })
    expect(only).toEqual([
      {
        path: 'electrical.switches.bow.state',
        displayName: 'Bow',
        writable: true,
        announced: true
      }
    ])
  })

  it('still lists the paths under a writable node', () => {
    const paths = collectPathInfo({
      electrical: {
        switches: {
          bank: {
            meta: { supportsPut: true },
            state: leaf(1, { supportsPut: true })
          }
        }
      }
    }).map((i) => i.path)
    expect(paths).toEqual([
      'electrical.switches.bank',
      'electrical.switches.bank.state'
    ])
  })

  it('matches the display name', () => {
    expect(searchPaths(infos, 'heater').map((i) => i.path)).toEqual([
      'automation.rules.abc.enabled'
    ])
  })

  it('ranks writable paths first only when asked', () => {
    const paths = (w: boolean): string[] =>
      searchPaths(infos, 'electrical', undefined, w).map((i) => i.path)
    expect(paths(false)).toEqual([
      'electrical.batteries.house.voltage',
      'electrical.switches.anchor.state'
    ])
    expect(paths(true)).toEqual([
      'electrical.switches.anchor.state',
      'electrical.batteries.house.voltage'
    ])
  })

  it('filters to writable paths', () => {
    expect(searchPaths(infos, '', WRITABLE_GROUP).map((i) => i.path)).toEqual([
      'automation.rules.abc.enabled',
      'electrical.switches.anchor.state'
    ])
  })
})
