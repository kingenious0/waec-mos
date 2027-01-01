import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PgDialect } from 'drizzle-orm/pg-core'
import * as schema from '@/lib/db/schema'

const state = vi.hoisted(() => ({
  assigned: 'school-a', center: {} as Record<string, unknown>,
  latest: null as Record<string, unknown> | null,
  updates: [] as { table: unknown; where: any; values: any }[],
  inserts: [] as { table: unknown; values: any }[],
}))
vi.mock('@/lib/auth/guard', () => ({
  getServerUser: async () => ({ id: 'officer-a', name: 'Test Officer', role: 'FIELD_OFFICER' }),
  roleKind: () => 'officer',
}))
vi.mock('@/lib/field/officer-centre', () => ({
  resolveOfficerCentre: async () => ({ centerId: state.assigned, source: 'daily-plan' }),
}))
vi.mock('@/lib/field/groups', () => ({ loadOfficerGroup: async () => null }))
vi.mock('@/lib/db', () => ({
  isLiveDatabase: true,
  db: {
    select: () => {
      let rows: unknown[] = []
      const chain: any = {
        from(table: unknown) {
          rows = table === schema.examinationCenters ? [state.center] :
            table === schema.arrivalEvents && state.latest ? [state.latest] : []
          return chain
        },
        leftJoin: () => chain, where: () => chain, orderBy: () => chain, limit: () => chain,
        then: (resolve: any, reject: any) => Promise.resolve(rows).then(resolve, reject),
      }
      return chain
    },
    insert: (table: unknown) => ({ values: (values: unknown) => {
      state.inserts.push({ table, values })
      return { returning: async () => [{ id: 'photo-test' }], then: (resolve: any, reject: any) => Promise.resolve([]).then(resolve, reject) }
    }}),
    update: (table: unknown) => ({ set: (values: unknown) => ({ where: (where: any) => {
      state.updates.push({ table, where, values })
      return { returning: async () => [{ id: 'arrival-b' }] }
    }})}),
  },
}))
import { POST } from '@/app/api/field/inspections/route'
const photoDataUrl = 'data:image/jpeg;base64,' + Buffer.alloc(1200, 1).toString('base64')
const atA = { lat: 6, lng: -1, accuracyM: 20 }
const atB = { lat: 6.01, lng: -1, accuracyM: 20 }
const schoolA = { id:'school-a',name:'School A',code:'A',lat:'6',lng:'-1',radius:150,excluded:false }
const schoolB = { id:'school-b',name:'School B',code:'B',lat:'6.01',lng:'-1',radius:150,excluded:false }
async function visit(payload: Record<string, unknown>) {
  const response = await POST(new Request('http://localhost/api/field/inspections', {
    method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ ...payload, photoDataUrl }),
  }))
  expect(response.status).toBe(200)
  return (await response.json()).visit
}
beforeEach(() => {
  state.assigned = 'school-a'
  state.center = schoolA
  state.latest = {id:'arrival-a',centerId:'school-a',kind:'ARRIVAL',confirmedAt:null}
  state.updates.length = 0; state.inserts.length = 0
})
describe('inspection POST, isolated database facade', () => {
  it('confirms only the exact latest arrival for the selected current school', async () => {
    state.assigned = 'school-b'; state.center = schoolB
    state.latest = {id:'arrival-b',centerId:'school-b',kind:'ARRIVAL',confirmedAt:null}
    const result = await visit({centerId:'school-b', ...atB})
    expect(result).toMatchObject({needsReview:false, arrivalConfirmed:true, geofenceStatus:'INSIDE'})
    expect(state.updates).toHaveLength(1)
    const query = new PgDialect().sqlToQuery(state.updates[0].where)
    expect(query.params).toContain('arrival-b')
    expect(query.params).toContain('school-b')
    expect(query.params).toContain('officer-a')
    expect(query.params).not.toContain('arrival-a')
    expect(query.sql).toContain('"confirmed_at" is null')
  })
  it('creates a verified arrival for school B without clearing the existing A event', async () => {
    state.assigned = 'school-b'; state.center = schoolB
    const result = await visit({centerId:'school-b', ...atB})
    expect(result.arrivalConfirmed).toBe(true)
    expect(state.updates).toHaveLength(0)
    expect(state.inserts.find(i=>i.table===schema.arrivalEvents)?.values).toMatchObject({centerId:'school-b', officerId:'officer-a',kind:'ARRIVAL'})
  })
  it.each([
    ['outside', atB, 'OUTSIDE'],
    ['weak', {...atA,accuracyM:200}, 'WEAK_GPS'],
    ['no GPS', {lat:null,lng:null}, 'NO_GPS'],
  ])('retains %s evidence without confirming arrival', async (_name, gps, status) => {
    const result = await visit({centerId:'school-a', ...(gps as object)})
    expect(result).toMatchObject({needsReview:true, arrivalConfirmed:false, geofenceStatus:status})
    expect(state.updates).toHaveLength(0)
    expect(state.inserts.map(i=>i.table)).toEqual([schema.evidencePhotos,schema.inspectionVisits])
    expect(state.inserts[1].values).toMatchObject({geofenceStatus:status,photoId:'photo-test'})
  })
  it('retains an alternate school as a review visit; never clears original pending arrival', async () => {
    state.center = schoolB
    const result = await visit({centerId:'school-b', ...atB})
    expect(result).toMatchObject({needsReview:true,arrivalConfirmed:false,geofenceStatus:'OTHER_CENTRE'})
    expect(state.updates).toHaveLength(0)
    expect(state.inserts.map(i=>i.table)).toEqual([schema.evidencePhotos,schema.inspectionVisits])
  })
})
