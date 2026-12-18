# Security Specification — THE LUMINARIES

## 1. Data Invariants
1. **Server-managed identity**: Username/password hashes and opaque session records are stored server-side. The browser receives only an HttpOnly, SameSite session cookie; passwords and bearer tokens are never exposed to client code.
2. **No direct database access**: The browser accesses application data only through the Express API. The API enforces authorization before each read or write; SQLite database files and credential records remain server-side.
3. **Least-privilege data access**: API permissions are derived from the current user profile and officer module permissions. Registration creates only a pending profile for the authenticated username. Private member data is restricted to that member and users with member-management permission.
4. **One-vote-per-member and atomicity**: A ballot can only be written for the current UID, for an active eligible poll with no existing ballot. The server derives the voter identity and option label from trusted records and increments the poll and tally in the same SQLite transaction.
5. **Immutable ledgers and audit trails**: Submitted ballots, `inventoryMovements`, and `activityLogs` cannot be updated or deleted once written. Inventory movements must correspond to an atomic stock update.
6. **Hierarchy protection**: Only the configured administrator can assign the principal role or change protected account credentials. Other users can mutate only the modules granted by their role.

Browser access is restricted to the same-origin server API. Server API authorization and input validation must also be tested for these adversarial cases: self-promotion, role escalation, unauthorized PII reads, forged or duplicate ballots, closed-poll voting, tally tampering, unauthorized financial writes, audit-log erasure, invalid document paths, and forged timestamps.
