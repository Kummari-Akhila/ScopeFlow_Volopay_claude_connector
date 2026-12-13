const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { SSEServerTransport } = require('@modelcontextprotocol/sdk/server/sse.js');
const { z } = require('zod');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DATA_FILE = path.join(__dirname, 'data', 'proposals.json');
const activeSessions = new Set();

// Demo credentials for Volopay evaluators
const DEMO_USER = {
  username: process.env.DEMO_USERNAME || 'evaluator@volopay.co',
  password: process.env.DEMO_PASSWORD || 'VolopayDemo2026!',
  workspaceName: 'Apex Digital Studio'
};

function createVolopayDemoProposal() {
  const now = new Date();
  const validUntil = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return {
    id: 'prop-volopay-demo-001',
    slug: 'spend-controls-expense-workflow-demo',
    clientName: 'Northstar Finance (Demo)',
    clientEmail: '',
    projectTitle: 'Spend Controls & Expense Workflow Setup',
    executiveSummary: 'A sample B2B implementation engagement to configure spend policies, approval flows, and a finance handover for a growing team.',
    currency: 'INR',
    deliverables: [
      {
        id: 'volopay-del-1',
        title: 'Spend Policy & Approval Mapping',
        description: 'Document spending limits, approver roles, and exception workflows.',
        timeline: 'Week 1',
        amount: 15000
      },
      {
        id: 'volopay-del-2',
        title: 'Expense Workflow Configuration',
        description: 'Configure a sample employee expense and manager review workflow.',
        timeline: 'Week 2',
        amount: 22000
      },
      {
        id: 'volopay-del-3',
        title: 'Finance Handover & Reconciliation Guide',
        description: 'Prepare a handover checklist and reconciliation walkthrough for the finance team.',
        timeline: 'Week 3',
        amount: 8000
      }
    ],
    paymentTerms: '50% at kickoff, 50% after handover. Demo only; no payment is collected.',
    validUntil,
    status: 'published',
    approvedBy: null,
    approvedAt: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString()
  };
}

// Keep a repeatable, published sample available without overwriting existing proposals.
function initStorage() {
  if (!fs.existsSync(path.dirname(DATA_FILE))) {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify([createVolopayDemoProposal()], null, 2));
    return;
  }

  const proposals = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  if (!proposals.some(proposal => proposal.id === 'prop-volopay-demo-001')) {
    proposals.unshift(createVolopayDemoProposal());
    fs.writeFileSync(DATA_FILE, JSON.stringify(proposals, null, 2));
  }
}

function readProposals() {
  initStorage();
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

function writeProposals(proposals) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(proposals, null, 2));
}

function generateSlug(title) {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 40);
  return `${base || 'proposal'}-${Math.floor(1000 + Math.random() * 9000)}`;
}

function requireWorkspaceAuth(req, res, next) {
  const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token || !activeSessions.has(token)) {
    return res.status(401).json({ error: 'Please sign in to access the workspace.' });
  }
  next();
}

function validateProposal(data, partial) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return 'Request body must be an object.';
  }
  const requiredText = ['clientName', 'projectTitle'];
  for (const field of requiredText) {
    if ((!partial || data[field] !== undefined) &&
        (typeof data[field] !== 'string' || !data[field].trim())) {
      return `${field} must be a non-empty string.`;
    }
  }
  if (data.clientEmail !== undefined && typeof data.clientEmail !== 'string') {
    return 'clientEmail must be a string.';
  }
  if (data.currency !== undefined &&
      (typeof data.currency !== 'string' || !/^[A-Z]{3}$/.test(data.currency))) {
    return 'currency must be a 3-letter uppercase code.';
  }
  if (data.validUntil !== undefined &&
      (typeof data.validUntil !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data.validUntil) ||
       !isValidDate(data.validUntil))) {
    return 'validUntil must be a date in YYYY-MM-DD format.';
  }
  if (data.status !== undefined && !['draft', 'published'].includes(data.status)) {
    return 'status must be draft or published.';
  }
  if (!partial && data.deliverables === undefined) {
    return 'At least one deliverable is required.';
  }
  if (data.deliverables !== undefined) {
    if (!Array.isArray(data.deliverables) || data.deliverables.length === 0) {
      return 'At least one deliverable is required.';
    }
    for (const [index, item] of data.deliverables.entries()) {
      if (!item || typeof item !== 'object' || typeof item.title !== 'string' || !item.title.trim()) {
        return `Deliverable ${index + 1} must have a title.`;
      }
      if (!Number.isFinite(Number(item.amount)) || Number(item.amount) < 0) {
        return `Deliverable ${index + 1} must have a non-negative numeric amount.`;
      }
    }
  }
  return null;
}

function isValidDate(value) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

// ============================================================================
// REST API ENDPOINTS (Zero AI inside - Pure CRUD + Public Client Portal)
// ============================================================================

app.post('/api/login', (req, res) => {
  const { username, password } = req.body;
  if (username === DEMO_USER.username && password === DEMO_USER.password) {
    const token = crypto.randomBytes(32).toString('hex');
    activeSessions.add(token);
    return res.json({
      success: true,
      token,
      user: { username: DEMO_USER.username, workspaceName: DEMO_USER.workspaceName }
    });
  }
  return res.status(401).json({ success: false, message: 'Invalid credentials. Use the demo credentials shown on screen.' });
});

app.post('/api/logout', requireWorkspaceAuth, (req, res) => {
  const token = (req.get('authorization') || '').replace(/^Bearer\s+/i, '');
  activeSessions.delete(token);
  res.json({ success: true });
});

app.get('/api/proposals', requireWorkspaceAuth, (req, res) => {
  const proposals = readProposals();
  res.json(proposals);
});

app.get('/api/proposals/:id', requireWorkspaceAuth, (req, res) => {
  const proposals = readProposals();
  const proposal = proposals.find(p => p.id === req.params.id || p.slug === req.params.id);
  if (!proposal) return res.status(404).json({ error: 'Proposal not found' });
  res.json(proposal);
});

app.post('/api/proposals', requireWorkspaceAuth, (req, res) => {
  const proposals = readProposals();
  const body = req.body;
  const validationError = validateProposal(body, false);
  if (validationError) return res.status(400).json({ error: validationError });
  const newProposal = {
    id: `prop-${uuidv4().slice(0, 8)}`,
    slug: generateSlug(body.projectTitle || 'client-proposal'),
    clientName: body.clientName || 'Unnamed Client',
    clientEmail: body.clientEmail || '',
    projectTitle: body.projectTitle || 'New Project Scope',
    executiveSummary: body.executiveSummary || '',
    currency: body.currency || 'USD',
    deliverables: (body.deliverables || []).map((d, idx) => ({
      id: d.id || `del-${idx + 1}-${Date.now()}`,
      title: d.title || 'Deliverable',
      description: d.description || '',
      timeline: d.timeline || 'TBD',
      amount: Number(d.amount) || 0
    })),
    paymentTerms: body.paymentTerms || '50% upfront, 50% upon completion.',
    validUntil: body.validUntil || '2026-12-31',
    status: body.status || 'draft',
    approvedBy: null,
    approvedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  proposals.unshift(newProposal);
  writeProposals(proposals);
  res.status(201).json(newProposal);
});

app.put('/api/proposals/:id', requireWorkspaceAuth, (req, res) => {
  const proposals = readProposals();
  const index = proposals.findIndex(p => p.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: 'Proposal not found' });

  const existing = proposals[index];
  const body = req.body;
  if (existing.status === 'approved') {
    return res.status(409).json({ error: 'Approved proposals are locked to preserve the signed scope.' });
  }
  const validationError = validateProposal(body, true);
  if (validationError) return res.status(400).json({ error: validationError });

  proposals[index] = {
    ...existing,
    clientName: body.clientName !== undefined ? body.clientName : existing.clientName,
    clientEmail: body.clientEmail !== undefined ? body.clientEmail : existing.clientEmail,
    projectTitle: body.projectTitle !== undefined ? body.projectTitle : existing.projectTitle,
    executiveSummary: body.executiveSummary !== undefined ? body.executiveSummary : existing.executiveSummary,
    currency: body.currency !== undefined ? body.currency : existing.currency,
    deliverables: body.deliverables !== undefined
      ? body.deliverables.map((d, idx) => ({
          id: d.id || `del-${idx + 1}-${Date.now()}`,
          title: d.title,
          description: d.description || '',
          timeline: d.timeline || '',
          amount: Number(d.amount) || 0
        }))
      : existing.deliverables,
    paymentTerms: body.paymentTerms !== undefined ? body.paymentTerms : existing.paymentTerms,
    validUntil: body.validUntil !== undefined ? body.validUntil : existing.validUntil,
    status: body.status !== undefined ? body.status : existing.status,
    updatedAt: new Date().toISOString()
  };

  writeProposals(proposals);
  res.json(proposals[index]);
});

app.delete('/api/proposals/:id', requireWorkspaceAuth, (req, res) => {
  const proposals = readProposals();
  const existing = proposals.find(p => p.id === req.params.id);
  if (!existing) return res.status(404).json({ error: 'Proposal not found' });
  if (existing.status === 'approved') {
    return res.status(409).json({ error: 'Approved proposals cannot be deleted.' });
  }
  const filtered = proposals.filter(p => p.id !== req.params.id);
  writeProposals(filtered);
  res.json({ success: true });
});

app.get('/api/public/proposals/:slug', (req, res) => {
  const proposal = readProposals().find(p => p.slug === req.params.slug);
  if (!proposal || !['published', 'approved'].includes(proposal.status)) {
    return res.status(404).json({ error: 'Published proposal not found.' });
  }
  const { id, slug, clientName, projectTitle, executiveSummary, currency, deliverables,
    paymentTerms, validUntil, status, approvedBy, approvedAt } = proposal;
  res.json({ id, slug, clientName, projectTitle, executiveSummary, currency, deliverables,
    paymentTerms, validUntil, status, approvedBy, approvedAt });
});

// Public Client Sign-off Endpoint
app.post('/api/public/proposals/:slug/approve', (req, res) => {
  const proposals = readProposals();
  const index = proposals.findIndex(p => p.slug === req.params.slug);
  if (index === -1) return res.status(404).json({ error: 'Proposal not found' });
  if (proposals[index].status !== 'published') {
    return res.status(409).json({ error: 'Only published proposals can be approved.' });
  }
  if (proposals[index].validUntil &&
      new Date(`${proposals[index].validUntil}T23:59:59Z`) < new Date()) {
    return res.status(409).json({ error: 'This proposal has expired and cannot be approved.' });
  }

  const { signerName } = req.body;
  if (typeof signerName !== 'string' || !signerName.trim()) {
    return res.status(400).json({ error: 'Signer full name is required to approve.' });
  }
  if (signerName.trim().length > 120) {
    return res.status(400).json({ error: 'Signer full name must be 120 characters or fewer.' });
  }

  proposals[index].status = 'approved';
  proposals[index].approvedBy = signerName.trim();
  proposals[index].approvedAt = new Date().toISOString();
  proposals[index].updatedAt = new Date().toISOString();

  writeProposals(proposals);
  res.json(proposals[index]);
});

// ============================================================================
// MCP SERVER (Model Context Protocol - Connects Claude directly to ScopeFlow)
// ============================================================================

function buildMcpServer(baseUrl) {
  const mcpServer = new McpServer({
    name: 'ScopeFlow Proposal & Scoped Invoice Server',
    version: '1.0.0'
  });

  // Tool 1: Create a new client proposal / scoped quote from Claude
  mcpServer.tool(
    'create_proposal',
    'Create a new interactive client proposal & scoped quote inside ScopeFlow so the user can review, edit prices/terms, publish a live client URL, and collect client sign-off.',
    {
      clientName: z.string().describe('Name of the client or company receiving the proposal'),
      clientEmail: z.string().optional().describe('Client contact email address'),
      projectTitle: z.string().describe('Clear title of the project or engagement'),
      executiveSummary: z.string().describe('Concise overview of project goals, scope, and value'),
      currency: z.string().default('USD').describe('3-letter currency code such as USD, INR, EUR, GBP'),
      deliverables: z.array(
        z.object({
          title: z.string().describe('Milestone or deliverable name'),
          description: z.string().describe('What is included in this deliverable'),
          timeline: z.string().describe('Estimated duration or delivery week (e.g. Week 1-2)'),
          amount: z.number().describe('Numeric price for this line item')
        })
      ).describe('Structured list of priced deliverables/milestones'),
      paymentTerms: z.string().default('50% upfront upon approval, 50% upon completion.').describe('Payment schedule and terms'),
      validUntil: z.string().default('2026-12-31').describe('Proposal expiration date (YYYY-MM-DD)')
    },
    async ({ clientName, clientEmail, projectTitle, executiveSummary, currency, deliverables, paymentTerms, validUntil }) => {
      const proposals = readProposals();
      const validationError = validateProposal({
        clientName, clientEmail, projectTitle, executiveSummary, currency, deliverables, paymentTerms, validUntil
      }, false);
      if (validationError) {
        return { content: [{ type: 'text', text: `Could not create proposal: ${validationError}` }], isError: true };
      }
      const newProposal = {
        id: `prop-${uuidv4().slice(0, 8)}`,
        slug: generateSlug(projectTitle),
        clientName,
        clientEmail: clientEmail || '',
        projectTitle,
        executiveSummary,
        currency: currency || 'USD',
        deliverables: deliverables.map((d, idx) => ({
          id: `del-${idx + 1}-${Date.now()}`,
          title: d.title,
          description: d.description,
          timeline: d.timeline,
          amount: Number(d.amount) || 0
        })),
        paymentTerms: paymentTerms || '50% upfront upon approval, 50% upon completion.',
        validUntil: validUntil || '2026-12-31',
        status: 'draft',
        approvedBy: null,
        approvedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      proposals.unshift(newProposal);
      writeProposals(proposals);

      const total = newProposal.deliverables.reduce((sum, item) => sum + item.amount, 0);
      const editUrl = `${baseUrl}/?proposal=${newProposal.id}`;
      const clientUrl = `${baseUrl}/p/${newProposal.slug}`;

      return {
        content: [
          {
            type: 'text',
            text: `Proposal created in ScopeFlow!\n\n` +
                  `• Proposal ID: ${newProposal.id}\n` +
                  `• Client: ${newProposal.clientName}\n` +
                  `• Project: ${newProposal.projectTitle}\n` +
                  `• Total Value: ${newProposal.currency} ${total.toLocaleString()}\n` +
                  `• Status: ${newProposal.status.toUpperCase()}\n` +
                  `• Review & Edit in App: ${editUrl}\n` +
                  `• Client Page (available after publishing): ${clientUrl}`
          }
        ]
      };
    }
  );

  // Tool 2: List existing proposals
  mcpServer.tool(
    'list_proposals',
    'List all existing client proposals in ScopeFlow along with their IDs, statuses, total amounts, and links.',
    {},
    async () => {
      const proposals = readProposals();
      if (proposals.length === 0) {
        return { content: [{ type: 'text', text: 'No proposals found in ScopeFlow.' }] };
      }
      const summary = proposals.map(p => {
        const total = p.deliverables.reduce((s, d) => s + d.amount, 0);
        const clientLink = ['published', 'approved'].includes(p.status)
          ? `Client URL: ${baseUrl}/p/${p.slug}`
          : 'Client URL: not available until published';
        return `- [${p.id}] ${p.projectTitle} for ${p.clientName} | ${p.currency} ${total.toLocaleString()} | Status: ${p.status} | ${clientLink}`;
      }).join('\n');

      return {
        content: [{ type: 'text', text: `Existing ScopeFlow Proposals (${proposals.length}):\n\n${summary}` }]
      };
    }
  );

  // Tool 3: Update an existing proposal
  mcpServer.tool(
    'update_proposal',
    'Update an existing proposal in ScopeFlow (e.g., modify deliverables, adjust pricing, change status to published, or update summary).',
    {
      proposalId: z.string().describe('The ID of the proposal to update (e.g. prop-demo-101)'),
      projectTitle: z.string().optional(),
      executiveSummary: z.string().optional(),
      paymentTerms: z.string().optional(),
      deliverables: z.array(
        z.object({
          title: z.string(),
          description: z.string(),
          timeline: z.string(),
          amount: z.number()
        })
      ).optional().describe('Updated full list of deliverables')
    },
    async ({ proposalId, projectTitle, executiveSummary, paymentTerms, deliverables }) => {
      const proposals = readProposals();
      const idx = proposals.findIndex(p => p.id === proposalId);
      if (idx === -1) {
        return { content: [{ type: 'text', text: `Error: Proposal with ID ${proposalId} not found.` }] };
      }
      if (proposals[idx].status !== 'draft') {
        return { content: [{ type: 'text', text: 'Only drafts can be updated via MCP. Review and publish proposals from the ScopeFlow dashboard.' }], isError: true };
      }
      const validationError = validateProposal({
        projectTitle, executiveSummary, paymentTerms, deliverables
      }, true);
      if (validationError) {
        return { content: [{ type: 'text', text: `Could not update proposal: ${validationError}` }], isError: true };
      }

      if (projectTitle) proposals[idx].projectTitle = projectTitle;
      if (executiveSummary) proposals[idx].executiveSummary = executiveSummary;
      if (paymentTerms) proposals[idx].paymentTerms = paymentTerms;
      if (deliverables) {
        proposals[idx].deliverables = deliverables.map((d, i) => ({
          id: `del-${i + 1}-${Date.now()}`,
          title: d.title,
          description: d.description,
          timeline: d.timeline,
          amount: Number(d.amount) || 0
        }));
      }
      proposals[idx].updatedAt = new Date().toISOString();
      writeProposals(proposals);

      return {
        content: [
          {
            type: 'text',
            text: `Updated draft ${proposalId} (${proposals[idx].projectTitle}).\nReview and publish it in ScopeFlow: ${baseUrl}/?proposal=${proposalId}`
          }
        ]
      };
    }
  );

  return mcpServer;
}

// Streamable HTTP MCP Endpoint (Modern MCP Standard for Claude Web & Desktop Connectors)
app.all('/mcp', async (req, res) => {
  const protocol = req.headers['x-forwarded-proto'] || req.protocol;
  const host = req.headers['x-forwarded-host'] || req.get('host');
  const baseUrl = `${protocol}://${host}`;

  try {
    const server = buildMcpServer(baseUrl);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined
    });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('MCP Streamable HTTP error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'MCP transport error', details: err.message });
    }
  }
});

// Legacy SSE Transport Fallback (for older MCP clients / mcp-remote)
const sseTransports = {};
app.get('/sse', async (req, res) => {
  const protocol = req.headers['x-forwarded-proto'] || req.protocol;
  const host = req.headers['x-forwarded-host'] || req.get('host');
  const baseUrl = `${protocol}://${host}`;

  const transport = new SSEServerTransport('/messages', res);
  sseTransports[transport.sessionId] = transport;
  const server = buildMcpServer(baseUrl);

  res.on('close', () => {
    delete sseTransports[transport.sessionId];
    server.close();
  });

  await server.connect(transport);
});

app.post('/messages', async (req, res) => {
  const sessionId = req.query.sessionId;
  const transport = sseTransports[sessionId];
  if (!transport) {
    return res.status(400).send('Invalid or expired sessionId');
  }
  await transport.handlePostMessage(req, res, req.body);
});

// Public Client Portal Route
app.get('/p/:slug', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'client.html'));
});

// Health Check Endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    aiInside: false,
    aiProviderKeysConfigured: false,
    mcpEndpoint: '/mcp',
    tools: ['create_proposal', 'list_proposals', 'update_proposal']
  });
});

initStorage();

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`ScopeFlow running on http://localhost:${PORT}`);
    console.log(`MCP Endpoint ready at http://localhost:${PORT}/mcp`);
  });
}

module.exports = { app, readProposals, writeProposals };
