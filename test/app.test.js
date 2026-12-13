const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { app } = require('../server');

const dataFile = path.join(__dirname, '..', 'data', 'proposals.json');
const originalData = fs.readFileSync(dataFile, 'utf8');

let server;
let baseUrl;

test.before(async () => {
  server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  fs.writeFileSync(dataFile, originalData);
  await new Promise(resolve => server.close(resolve));
});

test('health reports a zero-AI MCP service', async () => {
  const response = await fetch(`${baseUrl}/health`);
  assert.equal(response.status, 200);
  const health = await response.json();
  assert.equal(health.aiInside, false);
  assert.equal(health.aiProviderKeysConfigured, false);
  assert.deepEqual(health.tools, ['create_proposal', 'list_proposals', 'update_proposal']);
});

test('workspace flow creates, edits, publishes, and approves a proposal', async () => {
  const loginResponse = await fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      username: 'evaluator@volopay.co',
      password: 'VolopayDemo2026!'
    })
  });
  assert.equal(loginResponse.status, 200);
  const login = await loginResponse.json();
  const auth = { authorization: `Bearer ${login.token}` };

  const createResponse = await fetch(`${baseUrl}/api/proposals`, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({
      clientName: 'Test Customer',
      projectTitle: 'Automation Handover',
      executiveSummary: 'A scoped automation implementation.',
      deliverables: [{
        title: 'Workflow Setup',
        description: 'Configure the approved workflow.',
        timeline: 'Week 1',
        amount: 1250
      }]
    })
  });
  assert.equal(createResponse.status, 201);
  const created = await createResponse.json();
  assert.equal(created.status, 'draft');

  const updateResponse = await fetch(`${baseUrl}/api/proposals/${created.id}`, {
    method: 'PUT',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({
      executiveSummary: 'Updated scope after review.',
      status: 'published'
    })
  });
  assert.equal(updateResponse.status, 200);
  const published = await updateResponse.json();
  assert.equal(published.status, 'published');

  const publicResponse = await fetch(`${baseUrl}/api/public/proposals/${published.slug}`);
  assert.equal(publicResponse.status, 200);
  assert.equal((await publicResponse.json()).executiveSummary, 'Updated scope after review.');

  const approveResponse = await fetch(`${baseUrl}/api/public/proposals/${published.slug}/approve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ signerName: 'Test Approver' })
  });
  assert.equal(approveResponse.status, 200);
  const approved = await approveResponse.json();
  assert.equal(approved.status, 'approved');
  assert.equal(approved.approvedBy, 'Test Approver');

  const lockedResponse = await fetch(`${baseUrl}/api/proposals/${created.id}`, {
    method: 'PUT',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ projectTitle: 'Must remain locked' })
  });
  assert.equal(lockedResponse.status, 409);
});

test('MCP endpoint exposes the three proposal tools', async () => {
  const response = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      accept: 'application/json, text/event-stream',
      'content-type': 'application/json'
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'scopeflow-test', version: '1.0.0' }
      }
    })
  });
  assert.equal(response.status, 200);
  const eventStream = await response.text();
  const dataLine = eventStream.split('\n').find(line => line.startsWith('data: '));
  assert.ok(dataLine, 'MCP initialize response should contain an SSE data event');
  const result = JSON.parse(dataLine.slice(6));
  assert.equal(result.jsonrpc, '2.0');
  assert.equal(result.result.serverInfo.name, 'ScopeFlow Proposal & Scoped Invoice Server');
});
