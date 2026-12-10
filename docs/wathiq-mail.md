# Wathiq Mail — initial read-only development milestone

Separate application /mail, permission mail_use. Each mailbox belongs to one authenticated tenant/employee, including when that employee is a company administrator. No mailbox impersonation or inherited access. The signed Wathiq session is verified server-side; current employee and tenant status and permission are looked up per request. Service-only tables deny direct browser access; no raw credentials in the client, no message body stored in Wathiq in this phase. The provider account is identified from the provider's own profile endpoint, never a user-supplied address.

## Configuration (not enabled by this branch)
- WATHIQ_MAIL_ORIGIN: exact HTTPS origin, no trailing slash. Separate OAuth clients, secrets and encryption keys for staging and production.
- WATHIQ_MAIL_ENCRYPTION_KEY: independent, 32-byte random key as 64 hex characters, stored only in the protected server environment. Plan secure key rotation before GA.
- WATHIQ_GOOGLE_CLIENT_ID, WATHIQ_GOOGLE_CLIENT_SECRET; register exact /api/mail/callback/google.
- WATHIQ_MICROSOFT_CLIENT_ID, WATHIQ_MICROSOFT_CLIENT_SECRET; register exact /api/mail/callback/microsoft as confidential web client. Use the appropriate account types and consent policies.
- Google delegated gmail.readonly, OpenID/email; Microsoft delegated User.Read, Mail.Read, offline_access. Provider registration and verification, including Google's restricted-scope review where required, are release gates. Never request mail credentials in chat or persist them in Git.
- Single-use hashed state with ten-minute expiry, PKCE S256 and authenticated encryption with owner-specific AAD. Provider URLs fixed; no tokens returned to browsers. Disconnect removes local credentials only; user should revoke provider grant separately.
- Initial inbox displays up to 20 current messages and plain-text previews. Search is local to displayed messages. No attachment access, full-message view, sending, archiving, background synchronization or external email actions.
- Before release: validate staging schema, concurrent OAuth state/replay and account isolation, provider scope/consent, refresh concurrency, disconnect and stale-session behavior, rate limiting, audit and key rotation, CSP/no caching, full integration with actual authorized test accounts. Verify that local disconnection and provider revocation cannot be raced by a refresh. Do not enable production until these gates pass.
- Future: read full text, folders and provider search/pagination; compose/send with explicit recipient confirmation and idempotency, replies, drafts, attachments through existing quarantine, opt-in official correspondence registration with immutable original MIME and project/work-order links.

No actual mailbox is connected, no email sent, and no production data changed.
