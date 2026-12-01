// Shared daytime illumination for the overview, equipment preview and full plant browser.
export const plantSunDirection = Object.freeze([-.66, .83, .39])
export const plantSunColor = 0xffefd9

let skyPixels
const skyWidth = 512
const skyHeight = 256

function lattice(x, z) {
  let n = Math.imul(x, 374761393) ^ Math.imul(z, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z)
  const dx = x - ix, dz = z - iz
  const u = dx * dx * (3 - 2 * dx), v = dz * dz * (3 - 2 * dz)
  const lower = lattice(ix, iz) * (1 - u) + lattice(ix + 1, iz) * u
  const upper = lattice(ix, iz + 1) * (1 - u) + lattice(ix + 1, iz + 1) * u
  return lower * (1 - v) + upper * v
}

function daylightPixels() {
  const data = new Float32Array(skyWidth * skyHeight * 4)
  const length = Math.hypot(...plantSunDirection)
  const [sunX, sunY, sunZ] = plantSunDirection.map(value => value / length)
  for (let row = 0; row < skyHeight; row++) {
    const latitude = ((row + .5) / skyHeight - .5) * Math.PI
    const y = Math.sin(latitude), horizontal = Math.cos(latitude)
    const elevation = Math.pow(Math.max(0, y), .58)
    const ground = Math.min(1, Math.max(0, -y * 5.5))
    for (let col = 0; col < skyWidth; col++) {
      const longitude = ((col + .5) / skyWidth - .5) * Math.PI * 2
      const x = horizontal * Math.cos(longitude), z = horizontal * Math.sin(longitude)
      const alongSun = Math.max(0, x * sunX + y * sunY + z * sunZ)
      const px = x * 3.2 / (Math.max(0, y) + .20)
      const pz = z * 3.2 / (Math.max(0, y) + .20)
      const cover = .55 * noise(px, pz) + .30 * noise(px * 2.6 + 9, pz * 2.6) + .15 * noise(px * 6, pz * 6 - 11)
      const cloud = Math.max(0, Math.min(.72, (cover - .49) * 2.5)) * Math.min(1, Math.max(0, y * 7))
      const glow = Math.pow(alongSun, 13) * .36 + Math.pow(alongSun, 520) * 3.8
      const r = (.73 - .64 * elevation) * (1 - cloud) + 1.28 * cloud + glow
      const g = (.92 - .66 * elevation) * (1 - cloud) + 1.37 * cloud + glow * .86
      const b = (1.16 - .56 * elevation) * (1 - cloud) + 1.45 * cloud + glow * .65
      const k = (row * skyWidth + col) * 4
      data[k] = r * (1 - ground) + .16 * ground
      data[k + 1] = g * (1 - ground) + .15 * ground
      data[k + 2] = b * (1 - ground) + .13 * ground
      data[k + 3] = 1
    }
  }
  return data
}

export function createPlantSky(three) {
  skyPixels ??= daylightPixels()
  const texture = new three.DataTexture(skyPixels, skyWidth, skyHeight, three.RGBAFormat, three.FloatType)
  texture.name = "Plant daylight"
  texture.mapping = three.EquirectangularReflectionMapping
  texture.colorSpace = three.LinearSRGBColorSpace
  texture.minFilter = texture.magFilter = three.LinearFilter
  texture.needsUpdate = true
  return texture
}

export function setOverviewSun(renderer, scene, sun) {
  sun.position.set(...plantSunDirection).normalize().multiplyScalar(570)
  sun.castShadow = true
  const resolution = Math.min(2048, renderer.capabilities.maxTextureSize)
  sun.shadow.mapSize.set(resolution, resolution)
  Object.assign(sun.shadow.camera, { left: -307, right: 307, bottom: -264, top: 264, near: 125, far: 1000 })
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.bias = -.00013
  sun.shadow.normalBias = .10
  sun.shadow.radius = 1.6
  renderer.shadowMap.enabled = true
  // The overview plant is static. Refresh the map when the model arrives or the view hides a roof.
  renderer.shadowMap.autoUpdate = false
  renderer.shadowMap.needsUpdate = true
  scene.add(sun, sun.target)
}

export function prepareOverviewSurfaces(root, renderer) {
  const textures = new Set()
  const ground = /Site_|Roads_|Curbs_|Apron|paving|pours|Landscape_belts|Far_background_ground|nameplate/i
  const maxAnisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy())
  root.traverse(mesh => {
    if (!mesh.isMesh) return
    mesh.receiveShadow = true
    mesh.castShadow = !ground.test(mesh.name) && !ground.test(mesh.parent?.name || "")
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      for (const map of [material.map, material.normalMap, material.roughnessMap, material.metalnessMap]) {
        if (!map || textures.has(map)) continue
        textures.add(map)
        map.anisotropy = maxAnisotropy
        map.needsUpdate = true
      }
    }
  })
  renderer.shadowMap.needsUpdate = true
}

