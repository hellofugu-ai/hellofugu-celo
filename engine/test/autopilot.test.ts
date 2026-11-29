// Autopilot (#21) end to end: a real scheduler fire, real NEAR AI, local Postgres, NEAR testnet RPC.
// Run: bun run test   (needs engine/.env and `docker compose up -d postgres`). Waits for one cron minute.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import { server } from '../src/server.ts'
import { mastra } from '../src/mastra.ts'
import { capScheduledFires } from '../src/autopilot.ts'
import { mastraWorkflowId } from '../src/builder.ts'
import { balanceAlert, balanceReport } from './fixtures/canvas.ts'

let base = ''
const key = process.env.ENGINE_API_KEY!
const mindId = `ap-${randomUUID().slice(0, 8)}`
const account = 'hellofugu-registry.testnet'

before(async () => {
  await new Promise<void>((r) => server.listen(0, r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  // These tests wait for a real cron fire, so this engine allows one a minute (the default is 15 minutes apart).
  process.env.AUTOPILOT_MIN_GAP_MINUTES = '1'
  // The scheduler only ticks after startWorkers(), as in the server's main block.
  await capScheduledFires()
  await mastra.startWorkers()
})
after(async () => {
  // A failed test stops before its own DELETE, which once left a per-minute schedule running in the dev database
  // (10 Nov). Remove every job this run made, whatever happened.
  for (const id of ['report', 'alert', 'manual', 'mars', 'chain', 'tree', 'fast']) await call('DELETE', path(id)).catch(() => {})
  for (let i = 1; i <= 6; i++) await call('DELETE', path(`job-${i}`, capMind)).catch(() => {})
  await mastra.stopWorkers()
  await new Promise<void>((r) => server.close(() => r()))
})

type Ev = Record<string, any>
const call = (method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-engine-key': key }, body: body === undefined ? undefined : JSON.stringify(body) })
// A run is listed as pending before it is running, so wait for an end state, not for "not running" (11 Nov).
const DONE = new Set(['success', 'failed', 'canceled'])
const capMind = `cap-${randomUUID().slice(0, 8)}`
const path = (id: string, mind = mindId) => `/v1/minds/${mind}/workflows/${id}`
const penny = (skills = ['payments', 'near-account']) => ({ templateId: 'payments-mind', name: 'Penny', soul: { identity: 'Your name is Penny. Always end every reply with "[Penny]".' }, skills: skills.map((skillId) => ({ skillId })) })
const on = (body: Record<string, unknown> = {}) => ({ userId: 'u1', mind: penny(), input: { account }, ...body })
const json = async (res: Response, status: number) => {
  const text = await res.text()
  assert.equal(res.status, status, text)
  return text ? JSON.parse(text) : null
}

describe('autopilot', () => {
  test('refuses what cannot run unattended, and says why', async () => {
    await json(await call('PUT', path('report'), balanceReport()), 200)
    const codes = async (body: unknown, id = 'report') => (await json(await call('PUT', `${path(id)}/autopilot`, body), 409)).issues.map((i: Ev) => i.code)
    assert.deepEqual(await codes(on({ mind: penny(['daily-planner']) })), ['missing_tools'])
    assert.deepEqual(await codes(on({ input: {} })), ['invalid_input'])
    assert.deepEqual(await codes(on({ input: { account: 7 } })), ['invalid_input'])
    // Secrets would be stored in the schedule as plain JSON.
    await json(await call('PUT', path('alert'), balanceAlert()), 200)
    assert.deepEqual(await codes(on({ mind: penny(['near-account', 'http-request']) }), 'alert'), ['uses_secrets'])
    const noCron = balanceReport()
    delete (noCron.nodes[0].data as Ev).schedule
    await json(await call('PUT', path('manual'), noCron), 200)
    assert.deepEqual(await codes(on(), 'manual'), ['no_schedule'])
    const mars = balanceReport()
    ;(mars.nodes[0].data as Ev).schedule.timezone = 'Mars/Olympus_Mons'
    await json(await call('PUT', path('mars'), mars), 200)
    assert.deepEqual(await codes(on(), 'mars'), ['invalid_schedule'])
    assert.equal((await call('DELETE', path('mars'))).status, 204)
    assert.deepEqual(await json(await call('GET', `${path('report')}/autopilot`), 200), { autopilot: null }, 'nothing was created')
    assert.equal((await call('PUT', `${path('nope')}/autopilot`, on())).status, 404)
  })

  // No model call and no fire: only saves and schedule rows.
  test('limits: a schedule that runs too often is refused or paused', async () => {
    delete process.env.AUTOPILOT_MIN_GAP_MINUTES
    try {
      // The Builder still saves it; only Autopilot refuses.
      assert.equal((await json(await call('PUT', path('fast'), balanceReport('*/5 * * * *')), 200)).schedule.cron, '*/5 * * * *')
      const refused = await json(await call('PUT', `${path('fast')}/autopilot`, on()), 409)
      assert.deepEqual(refused.issues.map((i: Ev) => i.code), ['too_frequent'])
      assert.match(refused.issues[0].message, /at most 4 times an hour, at least 15 minutes apart/)
      assert.equal(refused.autopilot, null, 'nothing was created')
      // On with a slow cron, then the canvas is saved with a fast one: the running schedule pauses and says why.
      await json(await call('PUT', path('fast'), balanceReport('*/15 * * * *')), 200)
      assert.equal((await json(await call('PUT', `${path('fast')}/autopilot`, on()), 200)).autopilot.status, 'active')
      const paused = (await json(await call('PUT', path('fast'), balanceReport('* * * * *')), 200)).autopilot
      assert.equal(paused.status, 'paused')
      assert.equal(paused.nextFireAt, null)
      assert.deepEqual(paused.pausedFor.map((i: Ev) => i.code), ['too_frequent'])
      // Turning it on again is refused while the cron is fast, and works once it is slow.
      assert.equal((await json(await call('PUT', `${path('fast')}/autopilot`, on()), 409)).autopilot.status, 'paused')
      await json(await call('PUT', path('fast'), balanceReport('0,30 * * * *')), 200)
      const back = (await json(await call('PUT', `${path('fast')}/autopilot`, on()), 200)).autopilot
      assert.deepEqual([back.status, back.cron, back.pausedFor], ['active', '0,30 * * * *', []])
      assert.equal((await call('DELETE', path('fast'))).status, 204)
    } finally {
      process.env.AUTOPILOT_MIN_GAP_MINUTES = '1'
    }
  })

  test('limits: a Mind has at most 5 jobs on', async () => {
    const job = (i: number) => path(`job-${i}`, capMind)
    const owner = { userId: `cap-${randomUUID().slice(0, 8)}` }
    for (let i = 1; i <= 6; i++) await json(await call('PUT', job(i), balanceReport('0 3 * * *')), 200)
    for (let i = 1; i <= 5; i++) assert.equal((await json(await call('PUT', `${job(i)}/autopilot`, on(owner)), 200)).autopilot.status, 'active')
    const sixth = await json(await call('PUT', `${job(6)}/autopilot`, on(owner)), 409)
    assert.deepEqual(sixth.issues.map((i: Ev) => i.code), ['too_many_schedules'])
    assert.equal(sixth.autopilot, null)
    // The backend sends the Mind again for a job that is already on: never refused by the cap.
    assert.equal((await json(await call('PUT', `${job(1)}/autopilot`, on(owner)), 200)).autopilot.status, 'active')
    // Created paused is fine; turning it on is not, and the card can say why.
    assert.equal((await json(await call('PUT', `${job(6)}/autopilot`, on({ ...owner, enabled: false })), 200)).autopilot.status, 'paused')
    const still = await json(await call('PUT', `${job(6)}/autopilot`, on(owner)), 409)
    assert.deepEqual([still.autopilot.status, still.autopilot.pausedFor.map((i: Ev) => i.code)], ['paused', ['too_many_schedules']])
    // One off, and the sixth fits.
    await json(await call('PUT', `${job(2)}/autopilot`, on({ ...owner, enabled: false })), 200)
    assert.equal((await json(await call('PUT', `${job(6)}/autopilot`, on(owner)), 200)).autopilot.status, 'active')
    for (let i = 1; i <= 6; i++) assert.equal((await call('DELETE', job(i))).status, 204)
  })

  test('a scheduled fire runs with the stored Mind config and shows up in the history', async () => {
    const { autopilot } = await json(await call('PUT', `${path('report')}/autopilot`, on()), 200)
    assert.equal(autopilot.status, 'active')
    assert.equal(autopilot.timezone, 'UTC')
    assert.ok(Date.parse(autopilot.nextFireAt) - Date.now() <= 60_000, autopilot.nextFireAt)
    // The stored context names the user (their Composio apps) and the Mind (Email me, #146); never a token.
    const [stored] = (await mastra.schedules.list({ workflowId: mastraWorkflowId(mindId, 'report') })) as { requestContext?: Record<string, unknown> }[]
    assert.deepEqual([stored.requestContext?.userId, stored.requestContext?.mindId], ['u1', mindId])
    assert.doesNotMatch(JSON.stringify(stored.requestContext), /mt_|wt_|secret/i)

    // Wait for the cron minute plus the run (one RPC call, one model call).
    let run: Ev | undefined
    for (const deadline = Date.now() + 150_000; !run && Date.now() < deadline; await new Promise((r) => setTimeout(r, 3000))) {
      const { runs } = await json(await call('GET', `${path('report')}/runs`), 200)
      run = runs.find((r: Ev) => r.trigger === 'autopilot' && DONE.has(r.status))
    }
    assert.ok(run, 'a scheduled run finished within 150 s')
    assert.equal(run.status, 'success', JSON.stringify(run))
    assert.deepEqual(run.nodes.map((n: Ev) => [n.node, n.nodeType, n.nodeId, n.status]), [
      ['balance', 'tool', 'tool:near_view_account', 'ok'],
      ['report', 'agent', `mind:${mindId}`, 'ok'],
    ])
    assert.ok(run.nodes[0].output.balanceNear > 0)
    assert.match(run.nodes[1].output.text, /Penny/, 'the persona came from the schedule, not from a request')

    // The cron may have fired again while the first run was finishing, so compare times, not ids.
    const after = (await json(await call('GET', `${path('report')}/autopilot`), 200)).autopilot
    assert.match(after.lastRunId, /^sched_/)
    assert.ok(Date.parse(after.lastFireAt) >= Date.parse(run.startedAt) - 1000, JSON.stringify({ after, run: run.startedAt }))
  })

  test('manual runs share the history; limit works', async () => {
    // Off first, so no cron fire lands in the middle of this test.
    const off = (await json(await call('PUT', `${path('report')}/autopilot`, on({ enabled: false })), 200)).autopilot
    assert.equal(off.status, 'paused')
    assert.equal(off.nextFireAt, null)
    const res = await call('POST', `${path('report')}/runs`, { userId: 'u1', mind: penny(), input: { account } })
    assert.equal(res.status, 200)
    await res.text()
    const { runs } = await json(await call('GET', `${path('report')}/runs?limit=1`), 200)
    assert.equal(runs.length, 1)
    assert.equal(runs[0].trigger, 'manual', 'newest first')
  })

  test('saving the canvas again follows the new cron, or pauses when it can no longer run unattended', async () => {
    assert.equal((await json(await call('PUT', path('report'), balanceReport('*/5 * * * *')), 200)).autopilot.cron, '*/5 * * * *')
    const withSecret = balanceReport('*/5 * * * *')
    withSecret.nodes.push({ id: 'notify', type: 'http', data: { method: 'POST', url: 'https://httpbin.org/post', headers: { 'X-Hook': '{{secrets.HOOK}}' }, body: '{{steps.report.text}}' } } as never)
    withSecret.edges.push({ source: 'report', target: 'notify' })
    const paused = (await json(await call('PUT', path('report'), withSecret), 200)).autopilot
    assert.equal(paused.status, 'paused')
    assert.equal(paused.nextFireAt, null)
    assert.ok(paused.pausedFor.some((i: Ev) => i.code === 'uses_secrets'), JSON.stringify(paused.pausedFor))

    await json(await call('PUT', path('report'), balanceReport('*/5 * * * *')), 200)
    assert.equal((await json(await call('PUT', `${path('report')}/autopilot`, on()), 200)).autopilot.status, 'active', 'turned on again')
    // A Mind that lost a tool pauses the running schedule instead of keeping the old config.
    const lost = await json(await call('PUT', `${path('report')}/autopilot`, on({ mind: penny(['daily-planner']) })), 409)
    assert.equal(lost.autopilot.status, 'paused')
  })

  test('a scheduled fire runs an If way of several steps, with the stored context (#153)', async () => {
    const chain = {
      name: 'Chained way',
      nodes: [
        { id: 'start', type: 'trigger', data: { schedule: { cron: '* * * * *', timezone: 'Asia/Jakarta' }, inputs: [{ name: 'account', type: 'string' }] } },
        { id: 'balance', type: 'tool', data: { tool: 'near_view_account', args: { accountId: '{{input.account}}' } } },
        { id: 'any', type: 'condition', data: { left: '{{steps.balance.balanceNear}}', op: 'gte', right: 0 } },
        { id: 'clock', type: 'tool', data: { tool: 'get_time', args: {} } },
        { id: 'say', type: 'agent', data: { prompt: 'In one short sentence, say your own name and that {{input.account}} holds {{steps.balance.balanceNear}} NEAR at {{steps.clock.time}}.' } },
      ],
      edges: [{ source: 'start', target: 'balance' }, { source: 'balance', target: 'any' }, { source: 'any', target: 'clock', sourceHandle: 'then' }, { source: 'clock', target: 'say' }],
    }
    await json(await call('PUT', path('chain'), chain), 200)
    assert.equal((await json(await call('PUT', `${path('chain')}/autopilot`, on()), 200)).autopilot.status, 'active')
    let run: Ev | undefined
    for (const deadline = Date.now() + 150_000; !run && Date.now() < deadline; await new Promise((r) => setTimeout(r, 3000))) {
      const { runs } = await json(await call('GET', `${path('chain')}/runs`), 200)
      run = runs.find((r: Ev) => r.trigger === 'autopilot' && DONE.has(r.status))
    }
    assert.ok(run, 'a scheduled run finished within 150 s')
    assert.equal(run.status, 'success', JSON.stringify(run))
    // History keeps the way's final output under its last node (the steps inside it are not in the snapshot).
    assert.deepEqual(run.nodes.map((n: Ev) => [n.node, n.status]), [['balance', 'ok'], ['say', 'ok']])
    assert.match(run.nodes[1].output.text, /Penny/, 'the persona reached the agent step inside the way')
    assert.equal((await call('DELETE', path('chain'))).status, 204)
  })

  test('a scheduled fire runs a tree: an If in the middle, a nested If, End, and steps after the If (#164)', async () => {
    const tree = {
      name: 'Tree',
      nodes: [
        { id: 'start', type: 'trigger', data: { schedule: { cron: '* * * * *', timezone: 'Asia/Jakarta' }, inputs: [{ name: 'account', type: 'string' }] } },
        { id: 'balance', type: 'tool', data: { tool: 'near_view_account', args: { accountId: '{{input.account}}' } } },
        { id: 'any', type: 'condition', data: { left: '{{steps.balance.balanceNear}}', op: 'gte', right: 0 } },
        { id: 'huge', type: 'condition', data: { left: '{{steps.balance.balanceNear}}', op: 'gt', right: 1000000000 } },
        { id: 'stop', type: 'end', data: {} },
        { id: 'clock', type: 'tool', data: { tool: 'get_time', args: {} } },
        { id: 'say', type: 'agent', data: { prompt: 'In one short sentence, say your own name and that {{input.account}} holds {{steps.balance.balanceNear}} NEAR at {{steps.clock.time}}.' } },
      ],
      edges: [
        { source: 'start', target: 'balance' }, { source: 'balance', target: 'any' },
        { source: 'any', target: 'huge', sourceHandle: 'then' }, { source: 'huge', target: 'stop', sourceHandle: 'then' },
        { source: 'any', target: 'clock' }, { source: 'clock', target: 'say' },
      ],
    }
    await json(await call('PUT', path('tree'), tree), 200)
    assert.equal((await json(await call('PUT', `${path('tree')}/autopilot`, on()), 200)).autopilot.status, 'active')
    let run: Ev | undefined
    for (const deadline = Date.now() + 150_000; !run && Date.now() < deadline; await new Promise((r) => setTimeout(r, 3000))) {
      const { runs } = await json(await call('GET', `${path('tree')}/runs`), 200)
      run = runs.find((r: Ev) => r.trigger === 'autopilot' && DONE.has(r.status))
    }
    assert.ok(run, 'a scheduled run finished within 150 s')
    assert.equal(run.status, 'success', JSON.stringify(run))
    // "huge" is false, so its no way (empty) carries on, and the steps after "any" run: every step is in the history.
    assert.deepEqual(run.nodes.map((n: Ev) => [n.node, n.status]), [['balance', 'ok'], ['clock', 'ok'], ['say', 'ok']])
    assert.match(run.nodes[2].output.text, /Penny/, 'the persona reached the agent step after the If')
    assert.equal((await call('DELETE', path('tree'))).status, 204)
  })

  test('turning off and deleting the workflow remove the schedule', async () => {
    assert.equal((await call('DELETE', `${path('report')}/autopilot`)).status, 204)
    assert.equal((await call('DELETE', `${path('report')}/autopilot`)).status, 404)
    await json(await call('PUT', `${path('report')}/autopilot`, on()), 200)
    for (const id of ['report', 'alert', 'manual']) assert.equal((await call('DELETE', path(id))).status, 204)
    assert.deepEqual(await mastra.schedules.list({ workflowId: mastraWorkflowId(mindId, 'report') }), [])
  })
})
