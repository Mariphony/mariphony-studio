import type { PhysicsView } from '../../types'
import { Seg } from '../WorkspaceShared'

interface PhysicsTabsProps {
  view: PhysicsView
  onChange: (view: PhysicsView) => void
}

export function PhysicsTabs({ view, onChange }: PhysicsTabsProps) {
  return (
    <section className="rail-section rail-section-tight">
      <h2 className="rail-label">Module</h2>
      <Seg
        full
        label="Physics module"
        value={view}
        onChange={onChange}
        options={[
          { value: 'tank', label: 'Tank' },
          { value: 'particle', label: 'Particle' },
          { value: 'acidification', label: 'pH' },
          { value: 'raytrace', label: 'Ray Trace' },
          { value: 'localization', label: 'DOA / TDOA' },
        ]}
      />
    </section>
  )
}

