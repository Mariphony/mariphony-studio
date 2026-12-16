import * as SliderPrimitive from '@radix-ui/react-slider'

interface SliderProps {
  value: number
  min: number
  max: number
  step: number
  onChange: (value: number) => void
  label: string
}

export function Slider({ value, min, max, step, onChange, label }: SliderProps) {
  return (
    <SliderPrimitive.Root
      aria-label={label}
      className="slider-root"
      min={min}
      max={max}
      step={step}
      value={[value]}
      onValueChange={(values) => onChange(values[0] ?? min)}
    >
      <SliderPrimitive.Track className="slider-track">
        <SliderPrimitive.Range className="slider-range" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className="slider-thumb" />
    </SliderPrimitive.Root>
  )
}
