import type { EChartsOption } from 'echarts'

export const MONO = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, monospace'

export const INK = {
  pressure: '#38BDF8',
  motion: '#F59E0B',
  alert: '#F43F5E',
  secondary: '#A1A1AA',
  muted: '#858590',
  grid: 'rgba(255, 255, 255, 0.06)',
  axis: 'rgba(255, 255, 255, 0.12)',
}

export const axisTick = { color: INK.muted, fontSize: 10, fontFamily: MONO }

export const axisName = {
  color: INK.muted,
  fontSize: 10,
  fontFamily: MONO,
  letterSpacing: 1,
}

export const splitLine = { lineStyle: { color: INK.grid, width: 1 } }

export const axisLine = { lineStyle: { color: INK.axis, width: 1 } }

export function baseOption(trigger: 'axis' | 'item' = 'axis'): EChartsOption {
  return {
    backgroundColor: 'transparent',
    animation: false,
    textStyle: { fontFamily: MONO, fontSize: 10, color: INK.secondary },
    tooltip: {
      trigger,
      backgroundColor: '#141418',
      borderColor: 'rgba(255, 255, 255, 0.12)',
      borderWidth: 1,
      padding: [7, 10],
      extraCssText: 'border-radius: 4px; box-shadow: none;',
      textStyle: { color: '#FAFAFA', fontFamily: MONO, fontSize: 11 },
      axisPointer:
        trigger === 'axis'
          ? { type: 'line', lineStyle: { color: 'rgba(255, 255, 255, 0.24)', width: 1 } }
          : undefined,
    },
  }
}

export const legendStyle = {
  top: 0,
  left: 0,
  itemWidth: 14,
  itemHeight: 2,
  itemGap: 16,
  icon: 'roundRect',
  textStyle: { color: INK.secondary, fontFamily: MONO, fontSize: 10 },
}

export const lineWidth = 1.5
