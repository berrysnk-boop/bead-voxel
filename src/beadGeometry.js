import * as THREE from 'three'

/** MARD 2.6mm bead proportions (screen unit cell = 1) */
export const BEAD_OUTER_MM = 2.6
export const BEAD_INNER_MM = 1.0
export const BEAD_HEIGHT_MM = 2.5

export const BEAD_OUTER_R = 0.46
export const BEAD_INNER_R = BEAD_OUTER_R * (BEAD_INNER_MM / BEAD_OUTER_MM)
export const BEAD_HEIGHT = 0.88
/** Yellow locating rod fits through the hollow core */
export const ROD_RADIUS = BEAD_INNER_R * 0.92

let _beadGeo = null

/** Hollow cylinder (extruded ring) shared geometry */
export function getHollowBeadGeometry() {
  if (_beadGeo) return _beadGeo

  const shape = new THREE.Shape()
  shape.absarc(0, 0, BEAD_OUTER_R, 0, Math.PI * 2, false)
  const hole = new THREE.Path()
  hole.absarc(0, 0, BEAD_INNER_R, 0, Math.PI * 2, true)
  shape.holes.push(hole)

  _beadGeo = new THREE.ExtrudeGeometry(shape, {
    depth: BEAD_HEIGHT,
    bevelEnabled: false,
    curveSegments: 20,
  })
  // Extrude along +Z; rotate so height is along Y
  _beadGeo.rotateX(-Math.PI / 2)
  _beadGeo.translate(0, BEAD_HEIGHT / 2, 0)
  _beadGeo.computeVertexNormals()
  return _beadGeo
}
