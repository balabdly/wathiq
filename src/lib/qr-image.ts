import { create } from 'qrcode'

export function qrImageDataUrl(payload: string): string {
  if (!payload) return ''

  const { modules } = create(payload, { errorCorrectionLevel: 'M' })
  const quietZone = 4
  const size = modules.size + 2 * quietZone
  const path: string[] = []

  for (let row = 0; row < modules.size; row++) {
    for (let column = 0; column < modules.size; column++) {
      if (modules.get(row, column)) path.push(`M${column + quietZone} ${row + quietZone}h1v1h-1z`)
    }
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="white"/><path d="${path.join('')}"/></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
