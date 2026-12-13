# ScopeFlow — Claude-Connected Proposal & Scope Approval

**Volopay Product & Tech Assignment**

## 1. What is ScopeFlow?
ScopeFlow is a narrow B2B workflow for consultants and service firms: Claude turns discovery notes into a structured proposal, while ScopeFlow stores it, lets a human edit it, publishes a client URL, and records approval.

- Claude performs all writing and reasoning through the customer's own Claude plan.
- ScopeFlow performs no AI calls and requires no AI provider key.
- The app persists proposals, provides human review, publishes public links, and keeps an approval record after the chat ends.

## 2. Why it is useful

Claude can draft a proposal, but it cannot maintain a durable client portal, let a consultant edit and approve scope, expose a stable public link, or retain a timestamped sign-off. ScopeFlow owns those operational steps.

## 3. How to Run Locally & Deploy

### Local Run
```bash
npm install
npm start
# App runs on http://localhost:3000
# MCP endpoint runs on http://localhost:3000/mcp
```

Run the verification suite:

```bash
npm run build
npm test
```

### Render deployment
1. Push this folder to a GitHub repository.
2. In Render, choose **New → Blueprint** and connect the repository. Render reads [`render.yaml`](./render.yaml), which defines `npm install`, `npm start`, and `/health` as the health check.
3. After the deploy completes, open the generated `https://<your-service>.onrender.com` URL. The MCP URL is that same origin plus `/mcp`.
4. Sign in with the evaluator credentials below and test creating, editing, publishing, and approving a proposal.

The included demo is re-seeded if its data file is absent. Render's free web-service filesystem is ephemeral, so proposals created after startup may be lost on restart/redeploy; this MVP does not claim durable production storage. Free services may also sleep when idle, so open and test the URL before recording/submitting.

## 4. Connecting ScopeFlow to Claude (MCP)
### Claude Desktop on the same computer
1. Keep ScopeFlow running with `npm start`.
2. In the app, click **Connect Claude (MCP)** and use **Copy Desktop Config**. Merge the `scopeflow` entry into `%APPDATA%\Claude\claude_desktop_config.json` (preserve any other existing settings).
3. Restart Claude Desktop. In a new chat, open the tools menu and confirm ScopeFlow tools are listed.
4. Ask Claude to create a proposal, then return to ScopeFlow and click **Refresh**. The proposal should appear as a draft for review.

### Claude Web / custom connector
1. Deploy ScopeFlow to a public HTTPS host first. A `localhost` URL is reachable only from your own computer and cannot be used by Claude Web.
2. If your Claude account supports custom connectors, add `https://<your-deployed-domain>/mcp` there.
3. Confirm the connector/tools are visible in Claude before testing a prompt:
   > *"Create a ScopeFlow proposal for Razorpay Enterprise Onboarding. Client email: ops@razorpay.com. Include 3 milestones: API Sandbox Setup ($1,500, Week 1), Webhook Security Hardening ($2,000, Week 2), and UAT Go-Live Support ($1,000, Week 3). Save it as a draft so I can review pricing first."*
4. In ScopeFlow, select the draft, edit it, click **Save & Publish Live**, then open the client page. Draft client pages are intentionally unavailable until publishing.

The MCP server exposes exactly three tools:

- `create_proposal` — create a draft from Claude-structured data.
- `list_proposals` — list proposal IDs, status, values, and public links.
- `update_proposal` — revise a draft before human review.

## 5. Evaluator Login Credentials
- **Username:** `evaluator@volopay.co`
- **Password:** `VolopayDemo2026!`

## 6. MVP limits
- The evaluator account is a shared demo account. Replace it with per-customer accounts and managed secrets before a public commercial launch.
- Sessions and JSON-file data are local to one server process/instance; use a durable database and shared session storage for multi-instance deployment.
- The MCP endpoint is intentionally convenient for this assignment demo and does not yet authenticate individual Claude users. Do not put real customer proposals on a public deployment until MCP authorization and tenant isolation are added.
- The app collects a typed-name approval record, not a legally verified electronic signature.
- A live public URL is only available after deploying the service; local run instructions do not themselves publish it to the internet.
- The “Ready for invoicing” state is a workflow label only. ScopeFlow does not integrate with Volopay, issue invoices, or process payments in this assignment MVP.
- The sample proposal is fictional demo content. Remove or replace all demo/test proposals before sharing a real customer workspace.

## 7. Business model and pitch

- **Cost:** the app has no per-request AI cost. The customer pays Claude. Hosting and storage are the primary operating costs.
- **Charge:** a practical launch price is `$49/month` for one workspace, with `$149/month` for a team and higher plans for multi-tenant use.
- **First 100 customers:** targeted outreach to independent consultants and agencies, founder-led demos, and partner referrals from bookkeeping and agency communities.
- **Year 1:** validate the workflow with 100 paying teams and improve durable storage, billing, and team access.
- **Year 3:** become a proposal-to-approval operating layer for service businesses, with integrations for invoicing and CRM while keeping AI calls customer-funded.

These are hypotheses, not reported performance.

## 8. Video preparation
Keep the final recording below five minutes (aim for about 4:40 to leave a buffer). The assignment suggests roughly 45 seconds for founder/background, 30 seconds for strongest prior work, 1 minute for the customer/problem, 2 minutes for the live Claude-to-app demo, and 45 seconds for business economics.

- Use only personal background and project claims you can substantiate. Do not present example projects, security claims, customer counts, pricing, or revenue forecasts as facts unless they are yours and verifiable.
- Explain the unit economics honestly: ScopeFlow pays no per-request AI API charge in this model, but still has hosting, storage, support, and payment costs. Measure the actual hosting bill and label pricing/customer-growth targets as hypotheses until tested.
- For the demo, create a proposal in Claude, show it in ScopeFlow, edit a line item, publish it, open the client URL, and approve with a demo name. Explain that approval is recorded; actual invoice/payment execution is outside this MVP.
