import { useLayoutEffect, useMemo, useRef } from 'react'
import { Center, Bounds } from '@react-three/drei'
import * as THREE from 'three'
import {
  getHollowBeadGeometry,
  BEAD_HEIGHT,
  ROD_RADIUS,
} from './beadGeometry.js'

const ROD_COLOR = '#FFD400'

/**
 * Beads stay in the same world XYZ as the voxel mesh.
 * Explode gap only pulls consecutive display layers apart along the slice axis.
 */
export function PatternScene({ pattern, mode, layerIndex, explodeGap }) {
  if (!pattern?.layers?.length) return null

  const layers =
    mode === 'layer'
      ? [pattern.layers[layerIndex] || pattern.layers[0]]
      : pattern.layers

  return (
    <Bounds
      key={`${mode}-${layerIndex}-${pattern.layers.length}-${pattern.axis}-${explodeGap}`}
      fit
      clip
      observe
      margin={1.35}
    >
      <Center>
        <WorldBeads
          layers={layers}
          pattern={pattern}
          explodeGap={mode === 'layer' ? 0 : explodeGap}
          showRods={mode !== 'layer'}
        />
      </Center>
    </Bounds>
  )
}

function beadRotation(axis) {
  if (axis === 'x') return [0, 0, -Math.PI / 2]
  if (axis === 'z') return [Math.PI / 2, 0, 0]
  return [0, 0, 0]
}

function worldOf(cell, fallbackU, fallbackV, fallbackL) {
  return {
    ix: cell?.ix ?? fallbackU,
    iy: cell?.iy ?? fallbackL,
    iz: cell?.iz ?? fallbackV,
  }
}

function WorldBeads({ layers, pattern, explodeGap, showRods }) {
  const meshRef = useRef()
  const geo = useMemo(() => getHollowBeadGeometry(), [])
  const axis = pattern.axis || 'y'
  const gap = Math.max(0, explodeGap)

  const gs = pattern.gridSize || {
    x: pattern.width,
    y: pattern.height,
    z: pattern.depth,
  }
  const ox = (gs.x - 1) / 2
  const oy = (gs.y - 1) / 2
  const oz = (gs.z - 1) / 2

  const cells = useMemo(
    () =>
      layers.flatMap((layer) =>
        layer.cells.map((c) => ({ ...c, displayLayer: layer.index })),
      ),
    [layers],
  )

  const place = (ix, iy, iz, displayLayer) => {
    let x = ix - ox
    let y = iy - oy
    let z = iz - oz
    if (axis === 'x') x += displayLayer * gap
    else if (axis === 'z') z += displayLayer * gap
    else y += displayLayer * gap
    return [x, y, z]
  }

  useLayoutEffect(() => {
    const mesh = meshRef.current
    if (!mesh || !cells.length) return
    const dummy = new THREE.Object3D()
    const color = new THREE.Color()
    const rot = beadRotation(axis)
    dummy.rotation.set(rot[0], rot[1], rot[2])

    for (let i = 0; i < cells.length; i++) {
      const c = cells[i]
      const { ix, iy, iz } = worldOf(c, c.u, c.v, c.displayLayer)
      const [x, y, z] = place(ix, iy, iz, c.displayLayer)
      dummy.position.set(x, y, z)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      color.set(c.hex)
      mesh.setColorAt(i, color)
    }
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }, [cells, ox, oy, oz, axis, gap])

  const rods = useMemo(() => {
    if (!showRods || !pattern.rods?.length) return []
    const layerByIndex = new Map(pattern.layers.map((l) => [l.index, l]))

    return pattern.rods
      .map((rod, i) => {
        const from = layerByIndex.get(rod.fromLayer)
        const to = layerByIndex.get(rod.toLayer)
        if (!from || !to) return null

        const pick =
          to.cells.find((c) => c.u === rod.u && c.v === rod.v) ||
          from.cells.find((c) => c.u === rod.u && c.v === rod.v) ||
          to.cells[0] ||
          from.cells[0]
        if (!pick) return null

        const a = worldOf(
          from.cells.find((c) => c.u === rod.u && c.v === rod.v) || pick,
          rod.u,
          rod.v,
          rod.fromLayer,
        )
        const b = worldOf(pick, rod.u, rod.v, rod.toLayer)
        const [x0, y0, z0] = place(a.ix, a.iy, a.iz, rod.fromLayer)
        const [x1, y1, z1] = place(b.ix, b.iy, b.iz, rod.toLayer)

        const position = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]
        const length = Math.max(
          BEAD_HEIGHT * 0.4,
          Math.hypot(x1 - x0, y1 - y0, z1 - z0),
        )

        return {
          key: `rod-${i}`,
          position,
          length,
          rotation: beadRotation(axis),
        }
      })
      .filter(Boolean)
  }, [showRods, pattern.rods, pattern.layers, ox, oy, oz, axis, gap])

  if (!cells.length) return null

  return (
    <group>
      <instancedMesh ref={meshRef} args={[geo, undefined, cells.length]}>
        <meshStandardMaterial roughness={0.55} metalness={0.05} />
      </instancedMesh>
      {rods.map((rod) => (
        <mesh key={rod.key} position={rod.position} rotation={rod.rotation}>
          <cylinderGeometry args={[ROD_RADIUS, ROD_RADIUS, rod.length, 12]} />
          <meshBasicMaterial color={ROD_COLOR} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}
