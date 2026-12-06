# MeshPilot Security Specification & Payload-First Rules Verification

## 1. Data Invariants

1. **Operator Profile Isolation (`users/{userId}`)**:
   - Only an authenticated, email-verified user whose `request.auth.uid == userId` may read, create, or update their own profile.
   - Cross-user `get` and collection `list` queries are strictly denied (`allow list: if false;`) to isolate PII (`email`, `displayName`).
   - `uid` and `createdAt` are immutable after creation, and `createdAt == request.time` / `updatedAt == request.time` are enforced server-side.

2. **Scan History Ownership & Integrity (`scans/{scanId}`)**:
   - Every scan document must belong to `request.auth.uid` (`data.userId == request.auth.uid`).
   - `tool` must be one of the 8 supported MeshPilot diagnostic tools (`dns`, `status`, `redirect`, `brokenlink`, `openport`, `tls`, `ping`, `loadtime`).
   - `status` must be `'success'` or `'failed'`.
   - `results` must be a native Firestore `map` (never a serialized JSON string).
   - Updates are strictly limited to attaching `aiAnalysis` (e.g., Gemini security analysis) while preserving all core scan fields (`id`, `userId`, `tool`, `target`, `status`, `results`, `createdAt`) immutably.
   - `allow list` enforces `resource.data.userId == request.auth.uid`.

3. **Authorized Targets Registry (`authorizedTargets/{targetId}`)**:
   - Users may only manage targets they own (`userId == request.auth.uid`) and must explicitly set `attestation == true`.
   - `target` and `label` enforce strict length bounds (`<= 255` and `<= 120` chars).

4. **API Usage Metrics (`apiUsage/{userId}`)**:
   - Strictly scoped to `request.auth.uid == userId` with non-negative numeric counters and server timestamp enforcement (`updatedAt == request.time`).

## 2. Adversarial "Dirty Dozen" Payloads (Expected: `PERMISSION_DENIED`)

1. **Unauthenticated Scan Write**: `request.auth == null` attempting `create` on `/scans/scan_01`.
2. **Unverified Email Write**: `request.auth.token.email_verified == false` attempting `create` on `/scans/scan_01`.
3. **UID Spoofing on Scan Create**: Authenticated user A (`uid_a`) writing `/scans/scan_01` with `userId: "uid_b"`.
4. **Shadow Field Injection on Scan Create**: Writing `/scans/scan_01` with an extra undeclared field `isAdmin: true` (blocked by `keys().hasOnly(...)`).
5. **Invalid Scan Tool Enum**: Writing `/scans/scan_01` with `tool: "arbitrary_exec"`.
6. **Oversized Target String (Denial of Wallet)**: Writing `/scans/scan_01` with a 2,000-character `target` string (exceeds `512`).
7. **ID Poisoning**: Creating `/scans/../../../../etc/passwd` or a 500-char document ID (blocked by `isValidId()`).
8. **Client-Forged Timestamp**: Writing `createdAt` with a past/future client timestamp instead of `request.time`.
9. **Scan Result Tampering via Update**: Attempting to mutate `status` or `results` on an existing `/scans/scan_01` (update only allows `['aiAnalysis']`).
10. **Cross-User Scan List Scraping**: Authenticated user A running a collection `list` query on `/scans` without `where('userId', '==', uid_a)`.
11. **User PII Collection Scraping**: Any user attempting `list` on `/users` or `get` on `/users/other_uid`.
12. **Unattested Authorized Target**: Creating `/authorizedTargets/t_01` with `attestation: false`.

## 3. Subscription, Plan & Payment Isolation Invariants

5. **Pricing Plan Catalog (`pricingPlans/{planId}`)**:
   - Publicly readable only for `active == true` tiers; all administrative plan mutations require `isSuperAdmin()` (`admin` and `support_admin` are blocked).
6. **Subscription Records (`subscriptions/{subscriptionId}`)**:
   - Users may only read their own subscription records (`existing().userId == request.auth.uid`); customers cannot self-create, self-upgrade, extend, or mutate subscription `planId`, `status`, `source`, or `expiryDate` in Firestore (`allow create, update: if isAdminOrSuper()`).
   - Valid statuses are bounded to `['free', 'active', 'pending_payment', 'expired', 'cancelled', 'suspended', 'payment_failed', 'trial']` and sources to `['free_default', 'admin_assigned', 'payment']`.
7. **Payment Transactions (`paymentTransactions/{txId}`)**:
   - Client creates are unconditionally denied (`allow create: if false`); only verified backend Razorpay verification/webhook flows persist captures, and only `isSuperAdmin()` can append refund metadata.
8. **Customer Self-Upgrade Prevention (`users/{userId}`)**:
   - Customer updates are constrained via `affectedKeys().hasOnly(['email', 'displayName', 'photoURL', 'emailVerified', 'updatedAt'])`, blocking client writes to `planId` or `status`.

## 4. Subscription Adversarial Payloads (Expected: `PERMISSION_DENIED`)

13. **Customer Self-Upgrade on Subscription**: Authenticated customer creating or updating `/subscriptions/sub_01` with `planId: "plan_pro"`, `status: "active"`.
14. **Customer Profile Plan Spoofing**: Customer updating `/users/{uid}` with `planId: "plan_agency"`.
15. **Regular Admin Editing Global Plan**: Non-super `admin` attempting `set` or `update` on `/pricingPlans/plan_pro`.
16. **Fake Payment Fabrication**: Customer or Admin attempting `create` on `/paymentTransactions/tx_fake_01` with `status: "captured"`.

