import React from 'react'
import type { WidgetKind } from './schema'

/** Library entry for a widget kind: the name people know it by, a line
 *  icon (stroke only, colored by the button's text) and extra words the
 *  library search should match. */
export interface KindInfo {
  name: string
  icon: React.ReactNode
  keywords: string
}

const svg = (children: React.ReactNode): React.ReactNode => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    {children}
  </svg>
)

export const KIND_INFO: Record<WidgetKind, KindInfo> = {
  label: {
    name: 'Label',
    icon: svg(<path d="M5 7h14M5 12h10M5 17h7" />),
    keywords: 'text caption description'
  },
  value: {
    name: 'Value',
    icon: svg(
      <>
        <rect x="3" y="5" width="18" height="14" rx="3" />
        <path d="M8 13h5M8 10h8" />
      </>
    ),
    keywords: 'number readout big'
  },
  toggle: {
    name: 'Switch',
    icon: svg(
      <>
        <rect x="3" y="8" width="18" height="8" rx="4" />
        <circle cx="16" cy="12" r="2.5" />
      </>
    ),
    keywords: 'toggle relay on off'
  },
  arc: {
    name: 'Gauge',
    icon: svg(
      <>
        <path d="M4 17a8 8 0 1 1 16 0" />
        <path d="M12 17l4-5" />
      </>
    ),
    keywords: 'arc dial round'
  },
  bar: {
    name: 'Bar',
    icon: svg(
      <>
        <rect x="3" y="9" width="18" height="6" rx="3" />
        <path d="M6 12h7" />
      </>
    ),
    keywords: 'level progress'
  },
  bargroup: {
    name: 'Bar group',
    icon: svg(<path d="M6 19V9M12 19V5M18 19v-7" />),
    keywords: 'tanks batteries bars'
  },
  button: {
    name: 'Button',
    icon: svg(
      <>
        <rect x="4" y="7" width="16" height="10" rx="3" />
        <path d="M9 12h6" />
      </>
    ),
    keywords: 'press put action'
  },
  notifications: {
    name: 'Alarms',
    icon: svg(
      <>
        <path d="M12 4l9 15H3z" />
        <path d="M12 10v4M12 17v.5" />
      </>
    ),
    keywords: 'notifications list alerts'
  },
  anchor: {
    name: 'Anchor',
    icon: svg(
      <>
        <circle cx="12" cy="5" r="2" />
        <path d="M12 7v13M5 13a7 7 0 0 0 14 0M9 10h6" />
      </>
    ),
    keywords: 'anchor watch radius'
  },
  anchor_track: {
    name: 'Anchor track',
    icon: svg(
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M9 14c1-3 3-4 6-3" />
        <circle cx="15" cy="11" r="1" />
      </>
    ),
    keywords: 'anchor swing track'
  },
  voice: {
    name: 'Voice',
    icon: svg(<path d="M4 12h2M8 8v8M12 5v14M16 8v8M20 12h-2" />),
    keywords: 'wake word assistant'
  },
  speaker: {
    name: 'Speaker',
    icon: svg(
      <>
        <path d="M4 10v4h4l5 4V6L8 10z" />
        <path d="M16 9a4 4 0 0 1 0 6" />
      </>
    ),
    keywords: 'mute sound audio'
  },
  mic: {
    name: 'Microphone',
    icon: svg(
      <>
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M6 11a6 6 0 0 0 12 0M12 17v4" />
      </>
    ),
    keywords: 'mic mute'
  },
  volume: {
    name: 'Volume',
    icon: svg(
      <>
        <path d="M4 10v4h4l5 4V6L8 10z" />
        <path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />
      </>
    ),
    keywords: 'loudness audio'
  },
  stream: {
    name: 'Stream',
    icon: svg(
      <>
        <rect x="3" y="5" width="18" height="12" rx="2" />
        <path d="M8 21h8M12 17v4" />
      </>
    ),
    keywords: 'video dashboard browser mirror'
  },
  slider: {
    name: 'Slider',
    icon: svg(
      <>
        <path d="M4 12h16" />
        <circle cx="9" cy="12" r="3" />
      </>
    ),
    keywords: 'brightness dimmer setpoint'
  },
  tank: {
    name: 'Tank',
    icon: svg(
      <>
        <rect x="7" y="3" width="10" height="18" rx="5" />
        <path d="M7 13h10" />
      </>
    ),
    keywords: 'level fuel water waste holding'
  },
  battery: {
    name: 'Battery',
    icon: svg(
      <>
        <rect x="3" y="7" width="16" height="10" rx="2" />
        <path d="M21 10v4M11 9l-2 3h4l-2 3" />
      </>
    ),
    keywords: 'soc charge voltage current bms'
  },
  lamp: {
    name: 'Lamp',
    icon: svg(
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
      </>
    ),
    keywords: 'light led indicator status alarm'
  },
  trend: {
    name: 'Trend',
    icon: svg(<path d="M3 17l5-5 4 3 8-8M3 21h18" />),
    keywords: 'history chart graph depth wind'
  },
  wind: {
    name: 'Wind',
    icon: svg(
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 4l-2 5h4zM6 12h1M17 12h1" />
      </>
    ),
    keywords: 'wind angle awa twa close hauled sailing'
  },
  compass: {
    name: 'Compass',
    icon: svg(
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 6l2 6-2 6-2-6z" />
      </>
    ),
    keywords: 'heading cog bearing sailing'
  },
  heel: {
    name: 'Heel',
    icon: svg(
      <>
        <path d="M4 9a8 8 0 0 0 16 0" />
        <path d="M12 17l3-9" />
      </>
    ),
    keywords: 'heel roll inclinometer attitude sailing'
  },
  performance: {
    name: 'Performance',
    icon: svg(
      <>
        <path d="M5 17a8 8 0 1 1 14 0" />
        <path d="M12 13l4-4" />
      </>
    ),
    keywords: 'polar speed vmg target sailing'
  },
  rudder: {
    name: 'Rudder',
    icon: svg(
      <>
        <path d="M4 8a8 8 0 0 0 16 0" />
        <path d="M12 4v8l3 6" />
      </>
    ),
    keywords: 'rudder angle steering helm'
  },
  autopilot: {
    name: 'Autopilot',
    icon: svg(
      <>
        <circle cx="12" cy="9" r="5" />
        <path d="M12 4v2M7 9h2M15 9h2M5 20h4M15 20h4M12 14v6" />
      </>
    ),
    keywords: 'autopilot pilot steering helm course standby wind track'
  },
  heading_tape: {
    name: 'Heading tape',
    icon: svg(
      <>
        <path d="M3 8h18v10H3z" />
        <path d="M7 8v3M11 8v4M15 8v3M19 8v3M12 5l-2 3h4z" />
      </>
    ),
    keywords: 'heading compass course tape cog bearing helm'
  },
  chart: {
    name: 'Chart',
    icon: svg(
      <>
        <path d="M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z" />
        <path d="M9 4v14M15 6v14" />
      </>
    ),
    keywords: 'chart map plotter ais targets navigation position'
  },
  position: {
    name: 'Position',
    icon: svg(
      <>
        <path d="M12 21s-6-6-6-11a6 6 0 0 1 12 0c0 5-6 11-6 11z" />
        <circle cx="12" cy="10" r="2" />
      </>
    ),
    keywords: 'position latitude longitude gps lat lon waypoint'
  },
  clock: {
    name: 'Clock',
    icon: svg(
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 8v4l3 2" />
      </>
    ),
    keywords: 'clock time date utc local'
  },
  horizon: {
    name: 'Horizon',
    icon: svg(
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M4.5 14l15-4M9 12h6" />
      </>
    ),
    keywords: 'horizon attitude roll pitch heel trim artificial'
  },
  select: {
    name: 'Choice',
    icon: svg(
      <>
        <rect x="2" y="8" width="6" height="8" rx="1.5" />
        <rect x="9" y="8" width="6" height="8" rx="1.5" />
        <rect x="16" y="8" width="6" height="8" rx="1.5" />
        <path d="M11 12h2" />
      </>
    ),
    keywords: 'select choice mode buttons segmented options put'
  },
  timer: {
    name: 'Start timer',
    icon: svg(
      <>
        <circle cx="12" cy="13" r="7" />
        <path d="M12 13V9M10 3h4M18 6l1.5-1.5" />
      </>
    ),
    keywords: 'timer race start countdown regatta stopwatch'
  },
  alert: {
    name: 'Alert tile',
    icon: svg(
      <>
        <path d="M12 4l9 16H3z" />
        <path d="M12 10v4M12 17v.5" />
      </>
    ),
    keywords: 'alert alarm notification warning state bilge'
  }
}

/** Whether a library search matches a kind: its name, its JSON type or one
 *  of its keywords. */
export function kindMatches(kind: WidgetKind, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const info = KIND_INFO[kind]
  return (
    kind.toLowerCase().includes(q) ||
    info.name.toLowerCase().includes(q) ||
    info.keywords.split(' ').some((k) => k.startsWith(q))
  )
}
