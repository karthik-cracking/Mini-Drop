import { describe, it, expect } from 'vitest'
import { normalizeDeviceKind, parseBatteryHubOutput, parseBatteryHistoryTsv } from '../electron/main/battery'
import { getBatteryLevelColor } from '../src/components/WirelessBatteryWidget'

describe('Wireless Battery Monitor', () => {
  describe('normalizeDeviceKind', () => {
    it('correctly maps mouse kinds', () => {
      expect(normalizeDeviceKind('mouse')).toBe('mouse')
      expect(normalizeDeviceKind('Gaming Mouse')).toBe('mouse')
      expect(normalizeDeviceKind('Kreo Ikarus Mouse')).toBe('mouse')
    })

    it('correctly maps keyboard kinds', () => {
      expect(normalizeDeviceKind('keyboard')).toBe('keyboard')
      expect(normalizeDeviceKind('Mechanical Keyboard')).toBe('keyboard')
    })

    it('correctly maps headset kinds', () => {
      expect(normalizeDeviceKind('headset')).toBe('headset')
      expect(normalizeDeviceKind('Wireless Headphone')).toBe('headset')
      expect(normalizeDeviceKind('Bluetooth Earbuds')).toBe('headset')
    })

    it('correctly maps gamepad kinds', () => {
      expect(normalizeDeviceKind('gamepad')).toBe('gamepad')
      expect(normalizeDeviceKind('Xbox Wireless Controller')).toBe('gamepad')
    })

    it('correctly maps phone and speaker', () => {
      expect(normalizeDeviceKind('phone')).toBe('phone')
      expect(normalizeDeviceKind('bluetooth speaker')).toBe('speaker')
    })

    it('defaults unknown kinds to other', () => {
      expect(normalizeDeviceKind('unknown')).toBe('other')
      expect(normalizeDeviceKind('')).toBe('other')
    })
  })

  describe('parseBatteryHubOutput', () => {
    it('parses valid BatteryHub CLI json array output', () => {
      const sample = JSON.stringify([
        {
          key: 'kysona:3554:FB0E',
          name: 'Kreo Ikarus',
          via: '2.4 GHz receiver',
          kind: 'mouse',
          percent: 75,
          level: '',
          detail: '',
          charging: false,
          asleep: false,
          connected: true,
          millivolts: 4013,
          graceSec: 1800
        }
      ])

      const result = parseBatteryHubOutput(sample)
      expect(result).toHaveLength(1)
      expect(result[0]).toEqual({
        key: 'kysona:3554:FB0E',
        name: 'Kreo Ikarus',
        via: '2.4 GHz receiver',
        kind: 'mouse',
        percent: 75,
        charging: false,
        asleep: false,
        connected: true
      })
    })

    it('handles multiple devices including charging and headset', () => {
      const sample = JSON.stringify({
        devices: [
          {
            key: 'mouse:1',
            name: 'Wireless Mouse',
            kind: 'mouse',
            percent: 85,
            charging: true,
            connected: true
          },
          {
            key: 'headset:1',
            name: 'Gaming Headset',
            kind: 'headset',
            percent: 30,
            charging: false,
            connected: true
          },
          {
            key: 'offline:1',
            name: 'Old Keyboard',
            kind: 'keyboard',
            percent: 0,
            connected: false
          }
        ]
      })

      const result = parseBatteryHubOutput(sample)
      expect(result).toHaveLength(2) // offline device excluded
      expect(result[0].kind).toBe('mouse')
      expect(result[0].charging).toBe(true)
      expect(result[1].kind).toBe('headset')
      expect(result[1].percent).toBe(30)
    })

    it('returns empty array on malformed or empty json', () => {
      expect(parseBatteryHubOutput('')).toEqual([])
      expect(parseBatteryHubOutput('invalid json {')).toEqual([])
      expect(parseBatteryHubOutput('[]')).toEqual([])
    })
  })

  describe('parseBatteryHistoryTsv', () => {
    it('decodes hex-encoded device keys and percent from tsv content', () => {
      const nowSec = Math.floor(Date.now() / 1000)
      // "kysona:3554:FB0E" in 8-char hex chunks:
      const hexKey = '0000006B00000079000000730000006F0000006E000000610000003A000000330000003500000035000000340000003A00000046000000420000003000000045'
      const tsv = `${nowSec}\t${hexKey}\t75\t0\n`
      const devices = parseBatteryHistoryTsv(tsv)
      expect(devices).toHaveLength(1)
      expect(devices[0].key).toBe('kysona:3554:FB0E')
      expect(devices[0].percent).toBe(75)
      expect(devices[0].charging).toBe(false)
      expect(devices[0].kind).toBe('mouse')
    })
  })

  describe('getBatteryLevelColor (User Thresholds)', () => {
    it('returns green for > 50%', () => {
      expect(getBatteryLevelColor(51)).toBe('#22c55e')
      expect(getBatteryLevelColor(80)).toBe('#22c55e')
      expect(getBatteryLevelColor(100)).toBe('#22c55e')
    })

    it('returns yellow for 20% to 50%', () => {
      expect(getBatteryLevelColor(50)).toBe('#eab308')
      expect(getBatteryLevelColor(35)).toBe('#eab308')
      expect(getBatteryLevelColor(20)).toBe('#eab308')
    })

    it('returns red for < 20%', () => {
      expect(getBatteryLevelColor(19)).toBe('#ef4444')
      expect(getBatteryLevelColor(10)).toBe('#ef4444')
      expect(getBatteryLevelColor(1)).toBe('#ef4444')
      expect(getBatteryLevelColor(0)).toBe('#ef4444')
    })
  })
})
