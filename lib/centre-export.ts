'use client'

/**
 * Centre export utilities for JSON, TXT, and PDF formats.
 *
 * All functions operate on ExamCenter[] objects and produce downloadable
 * browser files. Nothing is hardcoded — all data comes from the database.
 */

import type { ExamCenter } from '@/components/admin/FleetMap'

type VerificationStatus = 'verified' | 'provisional' | 'unverified'

export interface ExportableCenter {
  id: string
  name: string
  code: string | null
  district: string
  region: string
  verificationStatus: VerificationStatus
  lat: number
  lng: number
  radius?: number
}

/** Normalise an ExamCenter into an export-friendly shape. */
export function normaliseCenter(c: ExamCenter): ExportableCenter {
  return {
    id: c.id || '',
    name: c.name,
    code: c.code || '',
    district: c.districtName || '',
    region: c.regionName || '',
    verificationStatus: (c.verificationStatus || 'unverified') as VerificationStatus,
    lat: Number(c.lat) || 0,
    lng: Number(c.lng) || 0,
    radius: c.radius,
  }
}

/** Group exportable centres by region. */
export function groupByRegion(centers: ExportableCenter[]): Record<string, ExportableCenter[]> {
  const grouped: Record<string, ExportableCenter[]> = {}
  for (const c of centers) {
    if (!grouped[c.region]) grouped[c.region] = []
    grouped[c.region].push(c)
  }
  return grouped
}

/** Sort centres alphabetically by name within each region. */
export function sortCenters(centers: ExportableCenter[]): ExportableCenter[] {
  return [...centers].sort((a, b) => a.name.localeCompare(b.name))
}

/** Status label for export. */
export function statusLabel(v: VerificationStatus): string {
  switch (v) {
    case 'verified':
      return 'Verified'
    case 'provisional':
      return 'Provisional'
    case 'unverified':
      return 'Unverified'
    default:
      return 'Unverified'
  }
}

/* ===================================================================== */
/* JSON export                                                           */
/* ===================================================================== */

export function exportCentresJSON(centers: ExamCenter[], fileName?: string): void {
  const exportable = centers.map(normaliseCenter).sort((a, b) => a.name.localeCompare(b.name))
  const grouped = groupByRegion(exportable)

  // Sort regions alphabetically
  const sortedRegions = Object.keys(grouped).sort((a, b) => a.localeCompare(b))
  const output: Record<string, Array<{
    name: string
    district: string
    region: string
    code: string
    verification_status: string
    lat: number
    lng: number
  }>> = {}

  for (const region of sortedRegions) {
    output[region] = grouped[region].map((c) => ({
      name: c.name,
      district: c.district,
      region: c.region,
      code: c.code || '',
      verification_status: c.verificationStatus,
      lat: c.lat,
      lng: c.lng,
    }))
  }

  downloadJSON(output, fileName || `waec-mos-centres-export-${new Date().toISOString().slice(0, 10)}.json`)
}

function downloadJSON(data: unknown, fileName: string): void {
  const json = JSON.stringify(data, null, 2)
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/* ===================================================================== */
/* Plain-text export                                                     */
/* ===================================================================== */

export function exportCentresTXT(centers: ExamCenter[], fileName?: string): void {
  const exportable = centers.map(normaliseCenter)
  const grouped = groupByRegion(exportable)
  const sortedRegions = Object.keys(grouped).sort((a, b) => a.localeCompare(b))

  const now = new Date()
  const timestamp = now.toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  })

  const lines: string[] = []
  lines.push('WAEC M.O.S — Examination Centres Master Register')
  lines.push(`Export date: ${timestamp}`)
  lines.push(`Total centres: ${exportable.length}`)
  lines.push('')

  for (const region of sortedRegions) {
    const regionCenters = sortCenters(grouped[region])
    lines.push(`=== ${region.toUpperCase()} (${regionCenters.length}) ===`)
    lines.push('')
    for (const c of regionCenters) {
      const code = c.code || '—'
      const lat = c.lat.toFixed(4)
      const lng = c.lng.toFixed(4)
      lines.push(`[${code}] | ${c.name} | ${c.district} | ${statusLabel(c.verificationStatus)} | ${lat}, ${lng}`)
    }
    lines.push('')
  }

  lines.push('End of report.')
  const text = lines.join('\n')
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName || `waec-mos-centres-export-${now.toISOString().slice(0, 10)}.txt`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}

/* ===================================================================== */
/* PDF export                                                            */
/* ===================================================================== */

export async function exportCentresPDF(centers: ExamCenter[], fileName?: string): Promise<void> {
  const jsPDFModule = await import('jspdf')
  const jsPDF = jsPDFModule.default
  const autoTableModule = await import('jspdf-autotable')
  const autoTable = autoTableModule.default || autoTableModule

  const exportable = centers.map(normaliseCenter)
  const sorted = sortCenters(exportable)

  const doc = new jsPDF('p', 'mm', 'a4')
  const pageWidth = doc.internal.pageSize.getWidth()
  const now = new Date()
  const timestamp = now.toLocaleString('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

  // Header
  doc.setFontSize(16)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(59, 87, 240) // #3b57f0
  doc.text('WAEC M.O.S — Examination Centres Master Register', 14, 15)

  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(148, 163, 184) // slate-400
  doc.text(`Export date: ${timestamp}   |   Total centres: ${sorted.length}`, 14, 24)

  // Table
  const tableData = sorted.map((c, i) => [
    i + 1,
    c.code || '—',
    c.name,
    c.district,
    c.region,
    c.lat === 0 && c.lng === 0 ? 'Needs Pin' : 'PIN Set',
    statusLabel(c.verificationStatus),
  ])

  autoTable(doc, {
    startY: 32,
    head: [['#', 'Index Code', 'Centre Name', 'District', 'Region', 'Pin Status', 'Verification']],
    body: tableData,
    theme: 'grid',
    headStyles: {
      fillColor: [59, 87, 240],
      textColor: [255, 255, 255],
      fontSize: 8,
      font: 'helvetica',
    },
    bodyStyles: {
      fontSize: 7.5,
      font: 'helvetica',
      textColor: [226, 232, 240],
      fillColor: [14, 17, 29],
      cellPadding: 3,
    },
    alternateRowStyles: {
      fillColor: [22, 27, 40],
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 22 },
      2: { cellWidth: 45 },
      3: { cellWidth: 30 },
      4: { cellWidth: 25 },
      5: { cellWidth: 22 },
      6: { cellWidth: 25 },
    },
    didDrawPage: (data: any) => {
      const pageNumber = doc.internal.getNumberOfPages()
      doc.setFontSize(7)
      doc.setFont('helvetica', 'normal')
      doc.setTextColor(148, 163, 184)
      doc.text(
        `Page ${data.pageNumber} of ${pageNumber}`,
        pageWidth - 20,
        doc.internal.pageSize.getHeight() - 8,
      )
      doc.text(
        'WAEC M.O.S — Examination Centres Master Register',
        14,
        doc.internal.pageSize.getHeight() - 8,
      )
    },
  })

  // Regional summary
  const grouped = groupByRegion(exportable)
  const sortedRegions = Object.keys(grouped).sort((a, b) => a.localeCompare(b))
  const finalY = (doc as any).lastAutoTable?.finalY || 40
  const summaryY = Math.min(finalY + 10, doc.internal.pageSize.getHeight() - 40)

  if (summaryY < doc.internal.pageSize.getHeight() - 30) {
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(59, 87, 240)
    doc.text('Regional Summary', 14, summaryY)

    doc.setFontSize(8)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(226, 232, 240)
    let offset = 0
    for (const region of sortedRegions) {
      const count = grouped[region].length
      offset += 1
      doc.text(`${region}: ${count} centre${count === 1 ? '' : 's'}`, 14 + offset * 0, summaryY + offset * 6)
    }
  }

  const pdfBlob = doc.output('blob')
  const url = URL.createObjectURL(pdfBlob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName || `waec-mos-centres-export-${now.toISOString().slice(0, 10)}.pdf`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
