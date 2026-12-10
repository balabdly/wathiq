# الوثائق والاتصالات الإدارية — Document & Correspondence Management

Status: initial schema committed, not applied to any database. No release before passing staging tests.

## Approved behavior
- Independent application in Wathiq, bilingual metadata and compact tables.
- Legal register: category, issuer, original, versions, validity/renewal dates, configurable reminders.
- Incoming, outgoing and internal correspondence; channel is independent of direction (email, letter, portal, hand).
- Optional many-to-many links to real project IDs. No project required. Store one record; display its authorized references in project details. Link/unlink is audited. Project closure never erases records.
- Extend the typed reference model to operations orders, contracts, claims and cases; no unvalidated generic IDs.
- Original files in private storage; malware scanning/quarantine, SHA-256, version history, signed short-lived download authorization. Preserve original email and attachments, conversation and delivery evidence. Do not connect mailboxes or send email without explicit configured authority.
- Outgoing approval and final numbering allocated transactionally per tenant, configurable numbering and categories; issued content immutable, corrections are new records.
- Retention schedule, legal hold and authorized disposition. Do not silently delete records.
- Project correspondence tab: compact date/reference/direction/channel/subject/status table, search and filters, new correspondence prefilled with optional project; export only authorized records and original files.
- Access checks must use existing authenticated tenant membership and actual module/project permissions. Restricted records need distinct authority; project access alone never grants record access. Do not infer authorization from a client-selected tenant or project.
- Align functional design with ISO 15489, ISO 16175, ISO 23081, ISO 9001 documented information, ISO 27001 and Saudi applicable record retention/privacy rules; this is not certification.

## Implementation gates
1. Validate draft migration against staging schema and current employee/project access functions. Confirm link SELECT also enforces appropriate project authority and prevents disclosure of confidential project metadata. Verify project deletion behavior and index performance.
2. Test two tenants and users with no access, view, edit, restricted, and project-only permissions; forged tenant/project/actor inputs, cross-tenant links, concurrent duplicate requests and duplicate links, unlink history, and no direct record/event writes.
3. Integrate permission registry, proxy, navigation and UI; verify routes and project detail variants. Add workflow/numbering, private storage and original file integrity controls; test approval and non-mutability.
4. Run TypeScript, lint, build, functional and security tests; staging database migration and rollback/recovery rehearsal. No production deployment on the basis of this initial commit alone.
5. Verify no regression in finance, HR, project and operations workflows. No real email sends in automated tests.
