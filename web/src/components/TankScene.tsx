import { OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { StandingWaveSlice } from '../types'

interface TankSceneProps {
  slice: StandingWaveSlice
  field: 'pressure' | 'motion'
  length: number
  width: number
  depth: number
  wallHeight?: number
}

const PRESSURE = new THREE.Color('#38BDF8')
const MOTION = new THREE.Color('#F59E0B')
const NEGATIVE = new THREE.Color('#0E3A50')
const BASE = new THREE.Color('#0F1115')

function FieldSlice({
  slice,
  field,
  length,
  width,
}: Pick<TankSceneProps, 'slice' | 'field' | 'length' | 'width'>) {
  const geometry = useMemo(() => {
    const rows = slice.y_m.length
    const columns = slice.x_m.length
    const values = field === 'pressure' ? slice.pressure_norm : slice.particle_motion_norm
    const positions = new Float32Array(rows * columns * 3)
    const colors = new Float32Array(rows * columns * 3)
    const indices: number[] = []
    const accent = field === 'pressure' ? PRESSURE : MOTION

    for (let row = 0; row < rows; row += 1) {
      for (let column = 0; column < columns; column += 1) {
        const index = row * columns + column
        const value = values[row]?.[column] ?? 0
        positions[index * 3] = (slice.x_m[column] ?? 0) - length / 2
        positions[index * 3 + 1] = (slice.y_m[row] ?? 0) - width / 2
        positions[index * 3 + 2] = 0

        const color = BASE.clone().lerp(
          field === 'pressure' && value < 0 ? NEGATIVE : accent,
          Math.abs(value),
        )
        colors[index * 3] = color.r
        colors[index * 3 + 1] = color.g
        colors[index * 3 + 2] = color.b

        if (row < rows - 1 && column < columns - 1) {
          const nextRow = index + columns
          indices.push(index, nextRow, index + 1, index + 1, nextRow, nextRow + 1)
        }
      }
    }

    const mesh = new THREE.BufferGeometry()
    mesh.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    mesh.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    mesh.setIndex(indices)
    mesh.computeVertexNormals()
    return mesh
  }, [field, length, slice, width])

  useEffect(() => () => geometry.dispose(), [geometry])

  return (
    <mesh geometry={geometry} position={[0, 0, slice.z_m]}>
      <meshStandardMaterial
        vertexColors
        side={THREE.DoubleSide}
        roughness={0.85}
        metalness={0}
      />
    </mesh>
  )
}

function TankWireframe({
  length,
  width,
  depth,
  wallHeight,
}: Pick<TankSceneProps, 'length' | 'width' | 'depth' | 'wallHeight'>) {
  const height = wallHeight ?? depth
  const wallEdges = useMemo(() => {
    const box = new THREE.BoxGeometry(length, width, height)
    const edges = new THREE.EdgesGeometry(box)
    box.dispose()
    return edges
  }, [height, length, width])

  const waterEdges = useMemo(() => {
    const plane = new THREE.PlaneGeometry(length, width)
    const edges = new THREE.EdgesGeometry(plane)
    plane.dispose()
    return edges
  }, [length, width])

  useEffect(() => () => wallEdges.dispose(), [wallEdges])
  useEffect(() => () => waterEdges.dispose(), [waterEdges])

  return (
    <>
      <lineSegments geometry={wallEdges} position={[0, 0, height / 2]}>
        <lineBasicMaterial color="#4A4A52" transparent opacity={0.7} />
      </lineSegments>
      <lineSegments geometry={waterEdges} position={[0, 0, depth]}>
        <lineBasicMaterial color="#38BDF8" transparent opacity={0.65} />
      </lineSegments>
    </>
  )
}

export function TankScene({ slice, field, length, width, depth, wallHeight }: TankSceneProps) {
  const outerH = wallHeight ?? depth
  return (
    <div className="scene-host" role="region" aria-label="Interactive 3D tank mode field">
      <Canvas
        camera={{ position: [length * 1.7, -width * 2, outerH * 1.5], up: [0, 0, 1], fov: 38 }}
        dpr={[1, 1.5]}
        gl={{ antialias: true, alpha: true }}
      >
        <ambientLight intensity={1.6} />
        <directionalLight position={[2, -3, 5]} intensity={1.2} />
        <TankWireframe length={length} width={width} depth={depth} wallHeight={outerH} />
        <FieldSlice slice={slice} field={field} length={length} width={width} />
        <gridHelper
          args={[Math.max(length, width) * 1.5, 10, '#2A2A30', '#1B1B20']}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, 0, -0.015]}
        />
        <OrbitControls makeDefault enableDamping minDistance={0.8} maxDistance={10} />
      </Canvas>
      <div className="scene-colorbar" aria-hidden="true">
        <span>{field === 'pressure' ? '-1.0' : '0.0'}</span>
        <span className="scene-colorbar-ramp" />
        <span>+1.0</span>
      </div>
      <span className="scene-axis scene-axis-x">X · m</span>
      <span className="scene-axis scene-axis-z">Z · m</span>
    </div>
  )
}
