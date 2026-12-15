# LSRE-MS: Internal Real Estate Management System

**Status:** Draft v0.1 for review
**Scope:** Internal tool for our Dubai brokerage: secondary (resale) sales and off-plan sales.
**Out of scope for now:** leasing, property management, holiday homes, owners associations.

> Dubai regulations, fees and thresholds change often. Every fee, rate and threshold in this
> document is a **configurable setting** in the system (see `fee_rules` in the schema), not a
> hard-coded value. Check current values with DLD/RERA guidance before go-live.

---

## 1. Goals

1. One place for every lead, client, listing, project and deal, owned by the company rather than by individual agents.
2. Track each deal from first contact to commission received, with the RERA paperwork at each step.
3. Know at any time what commission the company is owed (by developers, buyers, sellers, co-brokers) and what it owes agents.
4. Meet compliance by default: advertising permits, KYC/AML, VAT invoices, audit trail.
5. Protect the client database from leaving with departing agents.

## 2. Users and roles

| Role | Can do |
|---|---|
| **Admin** | Everything, including settings, fee rules, users and audit log |
| **Management** | View all data and reports; approve discounts, commission splits and payouts |
| **Sales manager** | Manage their team's leads and deals; reassign leads within the team; first-level approvals |
| **Agent** | Own leads, contacts, listings and deals assigned to them; cannot bulk-export |
| **Listing / admin coordinator** | Create and publish listings, manage permits and portal feeds |
| **Finance** | Invoices, payments received, commission and payout records, VAT |
| **Compliance officer** | KYC/AML reviews, screening, goAML reports; read-only on deals |
| **Marketing manager** | Marketing Center: all social conversations and leads, all posts and campaigns, approves posts (if allowed in Marketing settings), ad analytics |
| **Marketing agent** | Marketing Center: own and unassigned social conversations and leads, own posts and campaigns |

Rules:
- Login only through company single sign-on (Microsoft 365 or Google Workspace), or a one-time code sent to the work email when the company has neither. Deactivating the user in LSRE removes access at once.
- Agents can open their team's records but change only their own; sales managers open and change their team's records.
- Every agent record holds their **BRN** (RERA broker registration number) and its expiry. The company record holds the **ORN**. An agent with an expired BRN cannot be set as listing agent or deal agent.

## 3. Modules

### 3.1 Contacts and KYC
- Contact types: individual or company. One contact can be a buyer, seller, investor or developer representative at the same time.
- Identity documents: Emirates ID, passport, visa, trade licence, with number, issuing country, expiry and scanned copy. Expiry alerts at 30 days.
- Company contacts list their ultimate beneficial owners (UBOs) with ownership %.
- **KYC/AML check** per contact, required before a deal can move past offer stage:
  - Customer due diligence level: standard, simplified or enhanced
  - Sanctions and PEP (politically exposed person) screening result, with date and who ran it
  - Source of funds and source of wealth notes (required for enhanced due diligence)
  - Risk rating: low, medium, high. High risk requires compliance officer sign-off.
- Duplicate detection on phone, email and ID number.

### 3.2 Leads and activity
- Sources: Property Finder, Bayut, Dubizzle, website, Meta/Google ads, WhatsApp, walk-in, referral, developer event, existing client.
- Lead types: buyer (secondary), seller (secondary), off-plan buyer, investor.
- Requirements stored per lead: budget, areas/communities, property type, bedrooms, ready vs off-plan, cash vs mortgage, purpose (live in / invest / Golden Visa).
- **Assignment rules:** round-robin within a team, or by community/language. Each lead has one owner.
- **Pool reclaim:** a lead with no logged activity for N days (setting, default 3 for new leads, 14 for active) goes back to the team pool and the manager is notified.
- Activities: call, WhatsApp, email, meeting, viewing, note, task. WhatsApp messages logged through the WhatsApp Business API where possible.
- A lead converts into a deal; the lead keeps its history.

### 3.3 Secondary market: properties and listings
- **Property** record: community, building/project, unit number, DLD property number, title deed number, Makani number, type, bedrooms, size (sq ft), view, parking, freehold/leasehold, current status (vacant, owner-occupied, tenanted with lease end date).
- **Listing** record: property, seller, asking price, listing agent, exclusivity, and:
  - **Form A** (seller–broker agreement) reference, signed date, expiry. A listing cannot be published without a valid Form A.
  - **DLD advertising permit (Trakheesi)** number and expiry. A listing cannot be published to portals without a valid permit; the permit number and QR code appear on every published ad.
- Photos, floor plan, description in English and Arabic.
- Portal publishing to Property Finder, Bayut and Dubizzle through their official XML feeds/APIs; status per portal; auto-unpublish when Form A or permit expires or listing is sold.
- Price history kept on every change.

### 3.4 Off-plan: developers, projects and inventory
- **Developer** record: name, our agency registration with that developer (ID, agreement expiry), default commission rate, payment terms, contacts.
- **Project** record: developer, name, community, RERA project number, escrow account number and bank, launch date, expected handover date, construction status/%, brochures and price lists.
- **Unit inventory** per project: unit number, type, bedrooms, size, floor, view, price, status (available, on hold, reserved, booked, sold). Imported from developer price lists (Excel upload).
- **Payment plan templates** per project (for example 10% booking, 50% during construction, 40% on handover; or post-handover plans), each as a list of milestones with % and trigger (date, construction %, or handover).
- Project-specific commission and incentive rules (rate, extra spot incentive, eligibility threshold, valid dates).

### 3.5 Deals
One deal = one transaction. Two types share a common structure.

**Secondary deal stages**
1. Viewing / negotiating
2. Offer accepted
3. **Form B** (buyer–broker agreement) signed. Can be earlier.
4. **Form F (MOU)** signed by buyer and seller; security deposit cheque (customarily 10%) received and held
5. Mortgage pre-approval and valuation (if financed)
6. Developer **NOC** obtained (fees paid by seller, usually)
7. Mortgage clearance by seller's bank (if seller has a mortgage)
8. Transfer appointment at Real Estate Registration Trustee office; manager's cheques prepared
9. **Transferred**: new title deed issued
10. Closed – commission collected
- Exit: **Fallen through**, with reason (buyer default, seller default, finance refused, other) and what happens to the deposit.
- **Co-broker deals:** if the other side is another agency, record the agency, their ORN, agent BRN and the **Form I** (agent-to-agent agreement) with the commission split.

**Off-plan deal stages**
1. Interest / EOI (expression of interest; refundable EOI deposit for launches)
2. Unit reserved (on hold with developer)
3. Booking: booking form signed, booking payment made (customarily 5–20%) plus DLD registration fee
4. **SPA** (sales and purchase agreement) signed
5. **Oqood** registered with DLD
6. Commission eligible: buyer has paid the developer's threshold % (from developer/project rule)
7. Commission invoiced to developer
8. Closed – commission received
- Exit: **Cancelled**, with reason and refund status.

**Each deal stores:** type, stage, buyer(s), seller(s) or developer, property or project unit, agreed price, cash vs mortgage, deal agent(s), team, expected and actual close dates, all forms and documents, a stage checklist, and a full stage history (who moved it and when).

**Stage gates (enforced):**
- Cannot pass "Offer accepted" / "Unit reserved" without a completed KYC check on every buyer and seller.
- Cannot move to transfer/booking if any party's ID document has expired.
- Cannot close without commission records.

### 3.6 Payments tracked on deals
- Records of money moving in a deal, whether or not it passes through us: Form F deposit cheque, booking payment, off-plan instalments, DLD fees, NOC fees, trustee fees.
- Off-plan: installment schedule generated from the project's payment plan, with due date, amount, paid amount and paid date. Used to know when commission becomes eligible.
- Each payment records method: bank transfer, cheque, manager's cheque, card, **cash**, virtual asset. Cash or virtual asset payments at or above the AML threshold (setting; currently AED 55,000) automatically create an AML report task.
- Off-plan buyer money goes to the project escrow account. The system records it; **the company never holds it.**

### 3.7 Commissions and agent payouts
- Per deal, one or more **commission records**: who pays (buyer, seller, developer, co-broker agency), rate or fixed amount, VAT, status (expected → eligible → invoiced → received → written off).
- Defaults from fee rules: secondary 2% from buyer (configurable per deal); off-plan from developer/project rule.
- **Splits**: how received commission is shared between the company, deal agents, listing agent, lead source/referrer, team manager and co-broker. Split % defaults from agent tier; any change needs manager approval.
- **Agent payouts** only become payable after the company has received the commission. Payout batch approved by management, then marked paid by finance.
- Reports: commission pipeline (expected vs received), per agent, per team, per developer, aging of unpaid developer commissions.

### 3.8 Invoicing and VAT
*Not being built for now (decided in phase 2). Invoices stay in the accounting system; LSRE-MS records commission received.*
- Tax invoices meeting FTA (Federal Tax Authority) requirements: our TRN, client TRN if any, sequential number, date, VAT at 5% on commission.
- Invoice types: commission to developer, commission to buyer/seller, co-broker invoice.
- Credit notes for cancellations.
- Data model prepared for UAE e-invoicing (structured fields, not PDF-only).
- Sync invoices and payments to the accounting system (Zoho Books or Xero, to be confirmed). Accounting stays in that system.

### 3.9 Documents
- Stored against any record: contact, listing, project, deal.
- Types: Emirates ID, passport, visa, trade licence, title deed, Form A/B/F/I, booking form, SPA, Oqood certificate, NOC, MOU addenda, receipts, invoices, permit.
- Expiry dates on documents that have them, with alerts.
- **Sensitive** documents (IDs, passports) encrypted, visible only to the record owner, their manager, compliance and admin. Each view and download logged.

### 3.10 Approvals
Approval requests with requester, approver, status and comments for:
- Commission discount below the default rate
- Commission split changes
- Agent payout batches
- Reassigning a lead/deal between agents of different teams
- High-risk KYC clients
- Bulk export of contacts

### 3.11 Compliance and AML
- Per-contact KYC (3.1) and stage gates (3.5).
- Real estate activity reports (REAR) and suspicious transaction reports (STR) recorded with goAML reference, date and submitter. Submission itself happens in goAML.
- Records retained at least 5 years after the business relationship ends (setting); deletion blocked inside the retention period.
- Permit and Form A expiry dashboard for listings; BRN expiry for agents.

### 3.12 Dashboards and reports
- Agent: my leads due for follow-up, my viewings, my deals by stage, my expected commission.
- Manager: team pipeline, lead response time, leads reclaimed to pool, conversion by source.
- Management: revenue (received and expected), commission aging by developer, top projects, agent ranking.
- Compliance: KYC pending, high-risk clients, AML reports, expiring permits/BRNs/IDs.
- Finance: invoices outstanding, payouts due.

### 3.13 Audit and data protection
- Audit log of every create/update/delete with user, time, old and new values.
- Log of every export and every view of sensitive documents.
- Agents cannot bulk-export; exports require approval and are watermarked with the user's name.
- Personal data handled under the UAE Personal Data Protection Law (Federal Decree-Law 45/2021).

### 3.14 Marketing Center
- Social inbox, social leads, content planner, post composer, campaigns, ad analytics, approval center and
  marketing settings (see the README for what each page does).
- Social leads are kept apart from CRM leads until a qualified lead is handed to sales, which creates a CRM
  lead through the normal intake (duplicate client check, routing, owner).
- Posts and campaigns go through approval (posts: marketing manager, director or admin; campaigns and budget
  changes: director or admin). Every request and decision is kept in an audit trail.
- Meta (Instagram, Facebook, WhatsApp Business, Ads Manager) is **not connected**. All sending, publishing and
  ad activation go through mock providers that make no network calls; results are labelled "Simulated" and
  sample figures "Demonstration data". See INTEGRATIONS.md.

## 4. Integrations

| System | Purpose | Phase |
|---|---|---|
| Microsoft 365 / Google Workspace | Single sign-on | 1 |
| Property Finder, Bayut, Dubizzle | Publish listings (XML feeds); receive leads (webhook, CSV) | 2 |
| WhatsApp | Click-to-chat and logged summaries; Business API later | 2 |
| Zoho Books / Xero | Invoices and payments | Cancelled for now |
| DLD / Dubai REST APIs | Permit, title deed and Oqood lookups, where access is granted | 3 |
| Sanctions screening provider | Automated sanctions/PEP screening | Not planned: screened manually |
| Meta / Google lead ads | Lead capture | 2 |

## 5. Non-functional requirements
- **Languages:** English and Arabic, with full right-to-left layout from day one.
- **Currency:** AED everywhere; optional display in USD/EUR/GBP for overseas investors.
- **Hosting:** UAE cloud region (AWS me-central-1 or Azure UAE North).
- **Devices:** works well on mobile; agents work from phones.
- **Backups:** daily, kept 35 days; tested restore.
- **Dates:** stored in UTC, shown in Asia/Dubai.

## 6. Explicitly not in this system
- Card data storage (use the payment provider's tokens).
- Holding off-plan buyer funds (escrow only).
- Accounting ledger, payroll, HR (use existing tools).
- Mortgage advice or lending (referral to licensed brokers/banks only).
- Filtering or screening clients by nationality, religion or similar.
- Scraping portals or DLD websites.
- Leasing and property management (possible later phase).

## 7. Phases

**Phase 1 – MVP**
Users/roles/SSO, contacts + KYC, leads + activity + assignment, properties and listings with Form A and permit, developers/projects/inventory/payment plans, deals (both types) with stages and gates, commissions and splits, documents, audit log, basic dashboards, Arabic/English.

**Phase 2**
Portal feeds and lead import (webhook and CSV), WhatsApp click-to-chat and logging, payout batches, approvals for all listed cases, approved and watermarked contact exports, full reporting. Dropped from phase 2 by decision: invoices and accounting sync, automated sanctions screening (compliance screens manually), WhatsApp Business API. Integration details: [INTEGRATIONS.md](INTEGRATIONS.md).

**Phase 3**
Built: investor portal (clients see their deals, payment schedule and the documents staff share, signing in with a single-use email link), agent mobile app as an installable web app with a Today page, and analytics (monthly trends, funnel, time to close, closed value by source, developer commission forecast). Deferred: DLD integrations (Trakheesi permits, Ejari, Oqood, Dubai REST), until we have DLD API access.

Portal security rules:
- Only staff can create access, and only for a contact who is a buyer or seller on a deal. One active account per email address.
- Sign-in links are single-use, stored only as a hash, and expire (invite 72 hours, sign-in 20 minutes). Opening a link shows a "Sign in" button; only pressing it uses the link, so email scanners can't use it up. At most 3 links per client every 15 minutes. Asking for a link never reveals whether an address has access.
- Sessions last 30 days, end after 7 days without use, and end at once when access is revoked. The cookie is HTTP-only.
- A client sees only deals they are a buyer or seller on (not cancelled), only payments they make, and only documents marked "shared" that are not sensitive. The database refuses sharing a sensitive document. Each download is audited.

**Phase 4**
Built: go-live readiness (Docker deployment, scheduled jobs, nightly backups with a restore test, health check, security headers, error alerts, CSV import of contacts and listings; runbook in [GO-LIVE.md](GO-LIVE.md)) and staff notifications (in-app, email and Web Push, chosen per person and per kind, in English or Arabic). Not chosen: e-signature, marketing campaigns. Still deferred: DLD integrations.

Notification rules:
- Every notification is shown in the app. Email and push are optional per person and per kind; the defaults are push for leads, tasks and decisions, email and push for approvals waiting, and email for overdue payments and expiring IDs and permits.
- The same event never notifies the same person twice. Inactive users are never notified. Nobody is notified of their own action.
- Push and email carry a title and short text only, never ID numbers or documents. Opening one goes through sign-in and the normal permission checks.
- Push messages older than an hour are dropped instead of sent late. Notifications are kept for 90 days.

## 8. Open questions for the team
1. Accounting system: Zoho Books, Xero or other? (Invoicing is on hold.)
2. Agent commission structure: fixed tiers, or per-deal negotiation? Do listing agent and lead source get a share?
3. Do we hold Form F deposit cheques in our office, or does the seller's side hold them?
4. How many agents and teams, and is lead routing by community, language or round-robin?
5. Which portals and developer CRMs do we use today, and where does current data live (Excel, existing CRM)?
6. Which sanctions screening tool, if any, does compliance use now?
