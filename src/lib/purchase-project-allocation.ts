import type { POItem } from './purchases-types'

function roundRatio(numerator: bigint, denominator: bigint): bigint {
  return (numerator * BigInt(2) + denominator) / (denominator * BigInt(2))
}

export function purchaseLineAmount(line: POItem): number {
  if (!Number.isFinite(line.quantity) || !Number.isFinite(line.unit_price)) return 0
  const quantity = BigInt(Math.round(line.quantity * 1000))
  const unitPrice = BigInt(Math.round(line.unit_price * 100))
  return Number(roundRatio(quantity * unitPrice, BigInt(1000))) / 100
}

export function previewProjectShares(line: POItem) {
  const shares = [...(line.project_allocations ?? [])].sort((a, b) => a.project_id - b.project_id)
  if (!Number.isFinite(line.quantity) || !Number.isFinite(line.unit_price) || !shares.length || (shares.length > 1 && shares.some(share =>
    !Number.isFinite(share.weight) || share.weight < 0.000001 || share.weight > 100_000_000
  ))) return []

  const weights = shares.map(share => ({
    project_id: share.project_id,
    units: shares.length === 1 ? BigInt(1_000_000) : BigInt(Math.round(share.weight * 1_000_000)),
  }))
  const totalWeight = weights.reduce((sum, share) => sum + share.units, BigInt(0))
  const quantity = BigInt(Math.round(line.quantity * 1000))
  const unitPrice = BigInt(Math.round(line.unit_price * 100))
  const cents = roundRatio(quantity * unitPrice, BigInt(1000))
  let cumulative = BigInt(0)

  return weights.map(share => {
    const before = cumulative
    cumulative += share.units
    return {
      project_id: share.project_id,
      weight: Number(share.units) / 1_000_000,
      amount: Number(roundRatio(cents * cumulative, totalWeight) - roundRatio(cents * before, totalWeight)) / 100,
      quantity: Number(roundRatio(quantity * cumulative, totalWeight) - roundRatio(quantity * before, totalWeight)) / 1000,
    }
  })
}
