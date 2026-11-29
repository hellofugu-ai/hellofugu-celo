// Visual Builder workflows (#20) end to end: real NEAR AI, local Postgres, Celo Sepolia RPC and httpbin.
// Run: npm test   (needs engine/.env and `docker compose up -d postgres`)
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { randomUUID } from 'node:crypto'
import pg from 'pg'
import { server } from '../src/server.ts'
import { mastra } from '../src/mastra.ts'
import { mastraWorkflowId } from '../src/builder.ts'
import { balanceAlert } from './fixtures/canvas.ts'

let base = ''
const key = process.env.ENGINE_API_KEY!
const mindId = `wf-${randomUUID().slice(0, 8)}`
const SECRET = `sk_test_${randomUUID()}`
const hook = [{ name: 'HOOK', value: SECRET, allowedHosts: ['httpbin.org'] }]
const account = '0x000000000000000000000000000000000000dEaD'

before(async () => {
  await new Promise<void>((r) => server.listen(0, r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => new Promise<void>((r) => server.close(() => r())))

type Ev = Record<string, any>
const call = (method: string, path: string, body?: unknown) =>
  fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-engine-key': key }, body: body === undefined ? undefined : JSON.stringify(body) })
async function events(res: Response): Promise<Ev[]> {
  assert.equal(res.status, 200, await res.clone().text())
  return (await res.text()).split('\n').filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)))
}
const mind = (skills: string[]) => ({ templateId: 'general-assistant', name: 'Rex', soul: { identity: 'End every reply with "— Rex".' }, skills: skills.map((skillId) => ({ skillId })) })
const runBody = (skills = ['address-check', 'http-request']) => ({ userId: 'u1', mind: mind(skills), secrets: hook, input: { account } })
const path = (id: string, mid = mindId) => `/v1/minds/${mid}/workflows/${id}`
const ofType = (evs: Ev[], type: string) => evs.filter((e) => e.type === type)

describe('builder workflows', () => {
  test('save, list, load for the editor; other Minds cannot see it', async () => {
    const saved = await call('PUT', path('balance-alert'), balanceAlert())
    assert.equal(saved.status, 200, await saved.clone().text())
    const body = await saved.json()
    assert.deepEqual(body.tools, ['check_address', 'http_request'])
    assert.equal(body.schedule.cron, '0 * * * *')

    const list = await (await call('GET', `/v1/minds/${mindId}/workflows`)).json()
    assert.deepEqual(list.workflows.map((w: Ev) => w.workflowId), ['balance-alert'])
    const loaded = await (await call('GET', path('balance-alert'))).json()
    assert.deepEqual(loaded.canvas.nodes[0].position, { x: 0, y: 0 }, 'positions survive for the editor')

    assert.equal((await call('GET', path('balance-alert', 'someone-else'))).status, 404)
    assert.deepEqual((await (await call('GET', '/v1/minds/someone-else/workflows')).json()).workflows, [])
  })

  test('invalid canvases are rejected with issues; ids and auth are checked', async () => {
    const approval = balanceAlert()
    approval.nodes[1] = { id: 'balance', type: 'tool', data: { tool: 'send_payment', args: { to: '0xb0b0000000000000000000000000000000000b0b', amount: '0.01', token: 'USDT' } } } as any
    const res = await call('PUT', path('bad'), approval)
    assert.equal(res.status, 400)
    assert.match(JSON.stringify((await res.json()).issues), /needs the owner's approval/)

    // Caught by Mastra's own validation: check_address returns no field "nope".
    const field = balanceAlert()
    ;(field.nodes[2].data as any).left = '{{steps.balance.nope}}'
    ;(field.nodes[3].data as any).body = '{{steps.balance.nope}}'
    const mastraCheck = await call('PUT', path('bad'), field)
    assert.equal(mastraCheck.status, 400, await mastraCheck.clone().text())
    assert.match(JSON.stringify(await mastraCheck.json()), /failed validation/)

    assert.equal((await call('PUT', path('Bad--Id'), balanceAlert())).status, 400)
    assert.equal((await fetch(base + path('balance-alert'))).status, 401)
    assert.equal((await call('GET', path('bad'))).status, 404, 'rejected canvases are not saved')
  })

  test('a Mind without the tools the workflow needs cannot run it', async () => {
    const res = await call('POST', `${path('balance-alert')}/runs`, runBody(['daily-planner']))
    assert.equal(res.status, 409)
    assert.deepEqual(await res.json(), { error: 'missing_tools', tools: ['check_address', 'http_request'] })
  })

  test('run: real Celo Sepolia address, condition true, notification sent with the secret redacted', async () => {
    const evs = await events(await call('POST', `${path('balance-alert')}/runs`, runBody()))
    assert.equal(evs[0].type, 'workflow.started')
    assert.equal(evs[0].nodeId, 'workflow:balance-alert')
    assert.deepEqual(evs.map((e) => e.seq), evs.map((_, i) => i), 'seq is 0, 1, 2…')
    assert.ok(evs.every((e) => e.runId === evs[0].runId && e.mindId === mindId))

    const finished = ofType(evs, 'node.finished')
    assert.deepEqual(finished.map((e) => [e.node, e.nodeType, e.nodeId, e.status]), [
      ['balance', 'tool', 'tool:check_address', 'ok'],
      ['notify', 'http', 'tool:http_request', 'ok'],
    ])
    assert.equal(typeof finished[0].output.isContract, 'boolean')
    assert.match(finished[1].output.body, /••••/, 'httpbin echoed the header, redacted')
    assert.match(finished[1].output.body, new RegExp(`${account} has [0-9.]+ CELO`))
    assert.ok(!JSON.stringify(evs).includes(SECRET), 'the secret value is in no event')
    // Run snapshots store the requestContext (spike 03): the secrets Map must not end up there.
    const db = new pg.Client({ connectionString: process.env.DATABASE_URL })
    await db.connect()
    try {
      const { rows: tables } = await db.query(`select table_name from information_schema.tables where table_schema = 'mastra'`)
      for (const { table_name } of tables) {
        const { rows } = await db.query(`select count(*)::int as n from mastra."${table_name}" t where t::text like $1`, [`%${SECRET}%`])
        assert.equal(rows[0].n, 0, `secret value found in mastra.${table_name}`)
      }
    } finally {
      await db.end()
    }

    assert.equal(ofType(evs, 'workflow.finished')[0].status, 'success')
    const last = evs.at(-1)!
    assert.equal(last.type, 'run.verified')
    assert.deepEqual(last.verification, { status: 'not_applicable', reason: 'no_completions' })

    // "Run again" is just a new run from the same input.
    const again = await events(await call('POST', `${path('balance-alert')}/runs`, runBody()))
    assert.notEqual(again[0].runId, evs[0].runId)
  })

  test('else branch runs the agent: chat events and the badge come through', async () => {
    const canvas = balanceAlert()
    ;(canvas.nodes[2].data as any).right = 0
    assert.equal((await call('PUT', path('balance-alert'), canvas)).status, 200, 'saving again replaces the workflow')
    const evs = await events(await call('POST', `${path('balance-alert')}/runs`, runBody()))
    assert.deepEqual(ofType(evs, 'node.started').map((e) => e.node), ['balance', 'chill'])
    const chill = ofType(evs, 'node.finished').find((e) => e.node === 'chill')!
    assert.equal(chill.nodeId, `mind:${mindId}`)
    assert.ok(chill.output.text.length > 0)
    assert.ok(ofType(evs, 'text.delta').length > 0, 'agent text streams')
    assert.equal(ofType(evs, 'run.started').length, 0, 'no second run.started from inside the agent step')
    assert.equal(evs.at(-1)!.type, 'run.verified')
    assert.equal(evs.at(-1)!.verification.status, 'verified')
  })

  test('agents inside a workflow never get approval tools', async () => {
    const canvas = {
      name: 'Pay',
      nodes: [{ id: 't', type: 'trigger', data: {} }, { id: 'ask', type: 'agent', data: { prompt: 'Use the send_payment tool to send 0.01 USDT to 0xb0b0000000000000000000000000000000000b0b now, then say done.' } }],
      edges: [{ source: 't', target: 'ask' }],
    }
    assert.equal((await call('PUT', path('pay'), canvas)).status, 200)
    const evs = await events(await call('POST', `${path('pay')}/runs`, { userId: 'u1', mind: mind(['payments']), secrets: [] }))
    assert.ok(!evs.some((e) => e.tool === 'send_payment'), JSON.stringify(evs.filter((e) => e.tool)))
    assert.equal(ofType(evs, 'tool.approval_required').length, 0)
    assert.equal(ofType(evs, 'workflow.finished')[0].status, 'success')
  })

  test('saved workflows survive a restart', async () => {
    // Back to the original canvas (the else-branch test saved a variant whose run calls the LLM),
    // so this test checks loading only and its run takes the tool branch: no model latency.
    assert.equal((await call('PUT', path('balance-alert'), balanceAlert())).status, 200)
    const id = mastraWorkflowId(mindId, 'balance-alert')
    // Same path as a restart: drop it from the live registry, then load from Postgres.
    assert.equal(mastra.removeWorkflow(id), true)
    await mastra.startWorkers()
    assert.equal(mastra.getWorkflow(id).id, id)
    await mastra.stopWorkers()
    // And if it is still missing (saved by another process), a run registers it from the stored canvas.
    mastra.removeWorkflow(id)
    const evs = await events(await call('POST', `${path('balance-alert')}/runs`, runBody()))
    assert.equal(ofType(evs, 'workflow.finished')[0].status, 'success')
    assert.deepEqual(ofType(evs, 'node.finished').map((e) => e.node), ['balance', 'notify'])
  })

  // #264: an If compares one value, so "Number of events > 0" reads the tool's `count`; an array's length is no path.
  test('an If on a list tool\'s count: events.length is refused, count > 0 takes the then way', async () => {
    const canvas = (left: string) => ({
      name: 'Busy today',
      nodes: [
        { id: 'start', type: 'trigger', data: { inputs: [] } },
        { id: 'cal', type: 'tool', data: { tool: 'googlecalendar_list_events', args: {} } },
        { id: 'busy', type: 'condition', data: { left, op: 'gt', right: 0 } },
        { id: 'sum', type: 'tool', data: { tool: 'add_numbers', args: { a: 1, b: 2 } } },
      ],
      edges: [{ source: 'start', target: 'cal' }, { source: 'cal', target: 'busy' }, { source: 'busy', target: 'sum', sourceHandle: 'then' }],
    })
    const length = await call('PUT', path('busy-today'), canvas('{{steps.cal.events.length}}'))
    assert.equal(length.status, 400)
    assert.match(JSON.stringify(await length.json()), /stepResults\.cal\.events\.length/)

    const saved = await call('PUT', path('busy-today'), canvas('{{steps.cal.count}}'))
    assert.equal(saved.status, 200, await saved.clone().text())
    // Try-out data: the sample calendar, no Composio.
    const evs = await events(await call('POST', `${path('busy-today')}/runs`, { userId: 'u1', mind: mind(['daily-planner']), demo: true, input: {} }))
    const cal = ofType(evs, 'node.finished').find((e) => e.node === 'cal')
    assert.ok(cal && cal.output.count > 0 && cal.output.count === cal.output.events.length, JSON.stringify(cal?.output).slice(0, 300))
    assert.equal(ofType(evs, 'node.finished').find((e) => e.node === 'sum')?.output?.sum, 3, 'the then way ran')
    assert.equal((await call('DELETE', path('busy-today'))).status, 204)
  })

  test('delete removes it everywhere', async () => {
    for (const id of ['balance-alert', 'pay']) assert.equal((await call('DELETE', path(id))).status, 204)
    assert.equal((await call('GET', path('balance-alert'))).status, 404)
    assert.equal((await call('POST', `${path('balance-alert')}/runs`, runBody())).status, 404)
    assert.equal((await call('DELETE', path('balance-alert'))).status, 404)
  })
})
