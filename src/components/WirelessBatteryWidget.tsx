import { useStore } from '../store/appStore'
import type { WirelessBatteryDevice, WirelessDeviceKind } from '../../shared/types'

/** Get icon color based on user rules: >50% green, 20..50% yellow, <20% red */
export function getBatteryLevelColor(percent: number): string {
  if (percent > 50) return '#22c55e' // Green
  if (percent >= 20) return '#eab308' // Yellow / Amber
  return '#ef4444' // Red
}

/** Crisp device SVG icons matching Mini-Drop design language */
function DeviceIcon({ kind, color }: { kind: WirelessDeviceKind; color: string }) {
  switch (kind) {
    case 'mouse':
      return (
        <svg
          width="13"
          height="15"
          viewBox="0 0 14 18"
          fill="none"
          stroke={color}
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <rect x="2" y="1" width="10" height="16" rx="5" />
          <path d="M7 4v3.5" />
        </svg>
      )

    case 'keyboard':
      return (
        <svg
          width="15"
          height="12"
          viewBox="0 0 18 14"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <rect x="1.5" y="2" width="15" height="10" rx="2" />
          <path d="M4.5 5.5h.01M7.5 5.5h.01M10.5 5.5h.01M13.5 5.5h.01M4.5 8.5h.01M7 8.5h4M13.5 8.5h.01" />
        </svg>
      )

    case 'headset':
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 18 18"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <path d="M3 11V9a6 6 0 0 1 12 0v2" />
          <rect x="1.5" y="10.5" width="3.5" height="5" rx="1.5" />
          <rect x="13" y="10.5" width="3.5" height="5" rx="1.5" />
        </svg>
      )

    case 'gamepad':
      return (
        <svg
          width="15"
          height="12"
          viewBox="0 0 18 14"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <rect x="2" y="3" width="14" height="8" rx="3" />
          <path d="M5 7h2M6 6v2M12 7h.01M14 6h.01" />
        </svg>
      )

    case 'phone':
      return (
        <svg
          width="12"
          height="15"
          viewBox="0 0 14 18"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <rect x="2.5" y="1" width="9" height="16" rx="2" />
          <path d="M7 14h.01" />
        </svg>
      )

    case 'speaker':
      return (
        <svg
          width="14"
          height="14"
          viewBox="0 0 18 18"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <rect x="3" y="2" width="12" height="14" rx="2" />
          <circle cx="9" cy="6" r="1.5" />
          <circle cx="9" cy="11.5" r="2.5" />
        </svg>
      )

    default:
      return (
        <svg
          width="14"
          height="12"
          viewBox="0 0 18 14"
          fill="none"
          stroke={color}
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ flexShrink: 0 }}
        >
          <rect x="1.5" y="2" width="13" height="10" rx="2" />
          <path d="M16.5 5.5v3" />
        </svg>
      )
  }
}

/** Lightning bolt icon shown when device is charging */
function ChargingIcon() {
  return (
    <svg
      width="8"
      height="10"
      viewBox="0 0 10 14"
      fill="#38bdf8"
      style={{ marginLeft: -1, marginRight: 1, flexShrink: 0 }}
      aria-label="Charging"
    >
      <path d="M6 1L1 8h4l-1 5 6-7H6l1-5z" />
    </svg>
  )
}

function DevicePill({ device }: { device: WirelessBatteryDevice }) {
  const color = getBatteryLevelColor(device.percent)
  const tooltip = `${device.name} • ${device.percent}%${device.charging ? ' (Charging)' : ''}${device.via ? ` • ${device.via}` : ''}`

  return (
    <div
      className="footer-capsule"
      title={tooltip}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '0 8px',
        cursor: 'default',
        userSelect: 'none',
        height: 28,
        transition: 'background 0.18s ease'
      }}
    >
      <DeviceIcon kind={device.kind} color={color} />
      {device.charging && <ChargingIcon />}
      <span
        className="footer-capsule-count"
        style={{
          fontSize: '11px',
          fontWeight: 600,
          color: 'rgba(255, 255, 255, 0.85)',
          paddingRight: 0
        }}
      >
        {device.percent}%
      </span>
    </div>
  )
}

export function WirelessBatteryWidget() {
  const show = useStore((s) => s.settings.showWirelessBattery ?? true)
  const devices = useStore((s) => s.wirelessDevices)

  // Zero footprint if disabled or no wireless devices detected
  if (!show || !devices || devices.length === 0) {
    return null
  }

  return (
    <div
      className="wireless-battery-group"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        flexShrink: 0
      }}
    >
      {devices.map((device) => (
        <DevicePill key={device.key} device={device} />
      ))}
    </div>
  )
}
