import { describe, it, expect, vi, afterEach } from 'vitest'
import {
  fetchPathMeta,
  fetchPathMetaOrFail,
  readPathMeta
} from '../webapp/src/api'

describe('fetchPathMeta', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('does not query the server for sentinel binds', async () => {
    // Regression: `@drop_here` is a local device action, not a SignalK
    // path. Fetching its meta 404s on every layout load and litters the
    // browser console.
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    await expect(fetchPathMeta('@drop_here')).resolves.toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('does not query the server for an empty bind', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    await expect(fetchPathMeta('')).resolves.toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('still fetches a real SignalK path, dots become slashes', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ units: 'm' })
    })
    vi.stubGlobal('fetch', fetchSpy)
    await expect(
      fetchPathMeta('environment.depth.belowTransducer')
    ).resolves.toEqual({ units: 'm' })
    expect(fetchSpy).toHaveBeenCalledWith(
      '/signalk/v1/api/vessels/self/environment/depth/belowTransducer/meta'
    )
  })
})

describe('readPathMeta', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('takes what Signal K sends', () => {
    const m = {
      description: 'Speed',
      units: 'm/s',
      zones: [],
      displayUnits: { formula: 'value * 1.94384', symbol: 'kn' }
    }
    expect(readPathMeta(m)).toEqual(m)
    expect(readPathMeta({})).toEqual({})
  })

  it('refuses fields the designer would fail on later', () => {
    expect(() => readPathMeta(null)).toThrow()
    expect(() => readPathMeta([])).toThrow()
    expect(() => readPathMeta({ displayUnits: { formula: 17 } })).toThrow(
      'displayUnits.formula'
    )
    expect(() => readPathMeta({ displayUnits: 'kn' })).toThrow()
    expect(() => readPathMeta({ zones: {} })).toThrow()
    expect(() => readPathMeta({ description: 3 })).toThrow()
  })

  it('makes fetchPathMetaOrFail fail on such a reply', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ displayUnits: { formula: 17 } })
      })
    )
    await expect(
      fetchPathMetaOrFail('navigation.speedOverGround')
    ).rejects.toThrow()
  })
})
