# الوثائق والاتصالات الإدارية — Document & Correspondence Management

Status: initial register, navigation, project monitoring tab and numbering/approval migrations committed. Both migrations applied to wathiq-staging only. SQL tests passed for optional/multiple links, duplicate links, tenant isolation, numbering, premature numbering and self approval rejection, approval by a distinct authorized actor, return and final numbering. Test transactions rolled back. Production remains unchanged; full repository ESLint failed on previous CI run; do not merge/deploy until release gates are satisfied.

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


## Wathiq Mail — approved follow-on application
- Separate email app, not a mail host. Start with Gmail and Microsoft 365 OAuth delegated access, then other providers using supported secure methods.
- Keep user/tenant mailbox ownership and provider-account binding distinct from document permissions. A company administrator does not automatically gain access to employee mail. Shared mailboxes require explicit provider and Wathiq delegation.
- Store refresh tokens encrypted server-side; no provider credentials or tokens in the browser or logs. Verify OAuth state, PKCE, callback allowlist, account binding, revocation, least-privilege consent, tenant isolation and provider policy compliance before release. Provider OAuth registration and approval may be required.
- Initial mailbox functions: read/search, folders/labels, compose/reply/forward with confirmed recipients and attachment handling; no automated external sending by default. Avoid HTML active content and remote image tracking; quarantine unscanned files.
- User explicitly selects a message to register as official correspondence; store the original MIME message and attachments as a controlled record with immutable hash and source metadata after scanning. Preserve provider message/thread IDs for deduplication, never expose another user's mailbox by linking a project. The official archived copy has its own retention policy and access controls independent of the live mailbox.
- Optional project/order links use the shared register's authorization and audit. Archiving does not automatically grant access to a private mailbox or copy the entire thread.
- Build only after completion of document storage, workflow and release gates. No email account has been connected and no email has been sent by this implementation.


## Private originals: staging verification
- Added private document-originals bucket, attachment metadata, restricted storage policies, reserved upload paths, immutable original paths (no authenticated overwrite/delete), SHA-256 verdict field and scanner-only verdict RPC.
- Applied the third migration to wathiq-staging only. SQL tests (rolled back) passed: private bucket configuration; authorized reservation; pending download denial; forged path denial; unsupported MIME rejection; cross-tenant metadata/object access denial; scanner-only permission; outgoing submission denied before a clean original exists.
- NOT a complete malware scanning service: real upload/download round trip, actual scanning and hash verification, withdrawal/retry handling for rejected or abandoned uploads, attachment UI, and file retention/legal hold remain release blockers. Do not enable production uploads or production migration until these are completed. Existing outgoing workflow now requires a verified original before submission, so the new workflow must be retested end-to-end with the scanner.
- Previous CI on af783350: UI release checks passed; TypeScript, finance and build passed; full ESLint failed (1,107 errors, 392 warnings across the repository). No bypass or production merge.


## Scanner deployment runbook
- The CI real-engine and local Auth/Storage lifecycle tests on 07b3414 passed; those synthetic results are not proof of a running hosted scanner.
- Deploy Dockerfile.scanner on a private, dedicated background-worker host with no public ingress. Allow sufficient RAM for ClamAV and signature updates. The worker polls every minute, refreshes official signatures and fails closed; its service credential is powerful and must be stored in the host's protected secret settings, never in Git, chat, logs, or browser environment variables.
- Set WATHIQ_SCANNER_PROJECT_REF, WATHIQ_SCANNER_SUPABASE_URL, and WATHIQ_SCANNER_SERVICE_ROLE_KEY directly in that host's protected settings. Use staging first. The production worker must be bound explicitly to the production project. Review processing region and applicable privacy obligations before transferring confidential files to a hosted worker.
- Verify the container build, signature updates and worker connectivity on staging; run a real synthetic upload/download/rejection through that host. Then review and apply production migrations in order: document_correspondence, document_workflow, document_originals. Enable NEXT_PUBLIC_WATHIQ_DOCUMENT_UPLOADS_ENABLED only after the production scanner is healthy and database protections verified; the public client flag is not an authorization control.
- Production enablement remains blocked until the host and credentials are configured, end-to-end hosted verification succeeds, and failed/abandoned attachments have a supported recovery path. Retention/legal hold and other incomplete capabilities must be clearly scoped before general availability.
