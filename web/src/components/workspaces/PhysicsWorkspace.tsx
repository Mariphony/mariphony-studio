import { useState } from 'react'
import type { PhysicsView } from '../../types'
import { Acidification } from '../physics/Acidification'
import { Localization } from '../physics/Localization'
import { ParticleMotion } from '../physics/ParticleMotion'
import { RayTrace } from '../physics/RayTrace'
import { TankCalibrator } from '../physics/TankCalibrator'

interface PhysicsWorkspaceProps {
  online: boolean | null
  onProbe: () => void
}

export function PhysicsWorkspace({ online, onProbe }: PhysicsWorkspaceProps) {
  const [view, setView] = useState<PhysicsView>('tank')
  if (view === 'particle') {
    return <ParticleMotion view="particle" onViewChange={setView} online={online} onProbe={onProbe} />
  }
  if (view === 'acidification') {
    return (
      <Acidification view="acidification" onViewChange={setView} online={online} onProbe={onProbe} />
    )
  }
  if (view === 'raytrace') {
    return <RayTrace view="raytrace" onViewChange={setView} online={online} onProbe={onProbe} />
  }
  if (view === 'localization') {
    return (
      <Localization
        view="localization"
        onViewChange={setView}
        online={online}
        onProbe={onProbe}
      />
    )
  }
  return <TankCalibrator view="tank" onViewChange={setView} online={online} onProbe={onProbe} />
}
