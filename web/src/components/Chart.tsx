import { LineChart, ScatterChart } from 'echarts/charts'
import {
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components'
import * as echarts from 'echarts/core'
import type { EChartsOption } from 'echarts'
import { CanvasRenderer } from 'echarts/renderers'
import EChartsReactCore from 'echarts-for-react/lib/core'

echarts.use([
  LineChart,
  ScatterChart,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
  CanvasRenderer,
])

interface ChartProps {
  option: EChartsOption
}

export function Chart({ option }: ChartProps) {
  return (
    <div className="chart-fill">
      <EChartsReactCore
        echarts={echarts}
        option={option}
        notMerge
        style={{ height: '100%', width: '100%' }}
      />
    </div>
  )
}
