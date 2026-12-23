# Security Specification — KiraSekai Firestore Rules

## 1. Data Invariants
1. **Strict Private Ownership**: Every document under `/users/{userId}`, `/users/{userId}/messages/{messageId}`, and `/users/{userId}/memories/{memoryId}` is strictly private to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. **Identity Integrity**: On create, `uid` (on `UserProfile`) and `ownerId` (on `ChatMessage` and `MemoryItem`) must strictly equal `request.auth.uid`, and remain immutable on update.
3. **Closed Enumerations & Lengths**: Companion IDs (`aoi`, `haru`, `nori`), moods (`neutral`, `happy`, `shy`, `curious`, `thoughtful`, `teasing`), memory categories (`gusto`, `rutina`, `momento`, `persona`, `entorno`), roles, sources, and themes are strictly allowlisted. Every string enforces `size()` bounds matching `firebase-blueprint.json`.
4. **Temporal Integrity**: `createdAt` and `updatedAt` must equal `request.time` on creation; `updatedAt` must equal `request.time` on updates; `createdAt` is immutable.
5. **Path Variable Hardening**: Every single-document operation (`get`, `create`, `update`, `delete`) validates IDs with `isValidId()` (`^[a-zA-Z0-9_\\-]+$`, length `<= 128`).
6. **Zero Shadow Fields**: Create checks require exact `hasAll` + `hasOnly` key sets; update actions enforce `affectedKeys().hasOnly()`.
7. **Master Gate**: Subcollection access verifies parent ownership (`/users/$(userId)` exists or `request.auth.uid == userId`). On `create`/`update`/`delete`, parent existence is checked via `exists()` when appropriate.

## 2. The "Dirty Dozen" Attack Payloads (All Must Fail with PERMISSION_DENIED)
1. **Unauthenticated read of profile**: `GET /users/userA` with `auth = null`.
2. **Cross-user profile read**: `GET /users/userA` with `auth.uid = userB`.
3. **Unverified email write**: `CREATE /users/userA` with `email_verified = false`.
4. **Identity spoofing on profile create**: `CREATE /users/userA` with `uid: "userB"`.
5. **Shadow field injection**: `CREATE /users/userA` adding `isAdmin: true`.
6. **ID poisoning**: `CREATE /users/userA/memories/<150-char string>` or containing `/$!`.
7. **Oversized message payload**: `CREATE /users/userA/messages/m1` with `text` length `> 1200`.
8. **Invalid companion enum**: `UPDATE /users/userA` setting `activeCompanionId: "unknown"`.
9. **Spoofed timestamp**: `CREATE /users/userA/memories/m1` with client `createdAt` in 1999 instead of `request.time`.
10. **Immutable field mutation**: `UPDATE /users/userA` attempting to change `uid` or `createdAt`.
11. **Value poisoning on update**: `UPDATE /users/userA` setting `bondXp: "infinite"` or `bondXp: -500`.
12. **Cross-user list scraping**: `LIST /users/userA/memories` with `auth.uid = userB`.
