# ADR 0004: Local-First Architecture with IndexedDB

## Status
Accepted

## Context
Requirements:
- Privacy-first: no mandatory accounts, no server-side PII
- Offline-capable: training works without internet
- Portable: user owns data, can export/import
- Fast: sub-100ms reads/writes for trial logging
- Extensible: schema evolution without migration pain

Options:
1. **localStorage** — Simple, synchronous, 5MB limit, blocks main thread
2. **IndexedDB** — Async, transactional, large storage (hundreds of MB), indexed queries
3. **OPFS (Origin Private File System)** — File-based, good for large audio assets, less query flexibility
4. **SQLite WASM (sql.js / wa-sqlite)** — Full SQL, larger bundle (~500KB), overkill

## Decision
**IndexedDB via `idb` wrapper (tiny, promise-based) with versioned schema.**

**Schema design:**
```typescript
// Version 1
interface Schema {
  user: {
    key: 'singleton';
    value: {
      id: string;           // UUID v4
      createdAt: number;
      calibrationProfiles: CalibrationProfile[];
      activeProfileId: string;
      goals: UserGoal[];
      preferences: Preferences;
    };
  };
  modules: {
    key: string;            // moduleId (e.g., "eq", "dynamics")
    value: ModuleProgress;
    indexes: ['domain', 'lastTrained'];
  };
  trials: {
    key: number;            // auto-increment
    value: Trial;
    indexes: ['moduleId', 'timestamp', 'difficulty'];
  };
  exerciseSeeds: {
    key: string;            // `${moduleId}:${difficulty}:${seed}`
    value: ExerciseInstance;
  };
}
```

**Export/Import:**
- JSON bundle: `{ version, exportedAt, user, modules, trials }`
- Selective export (date range, modules)
- Import merges by UUID, preserves newer data

**Sync readiness (future):**
- Each entity has `updatedAt`, `version` (optimistic locking)
- Conflict resolution: last-write-wins per entity
- Sync protocol can be added without schema change

## Consequences
**Positive:**
- Zero server cost for MVP
- Full offline support
- User data ownership
- Fast indexed queries for analytics
- Standard browser API, well-supported

**Negative:**
- No cross-device sync (by design for MVP)
- Schema migrations needed for version bumps
- Storage quota varies (prompt user if near limit)
- No server-side analytics

**Mitigation:**
- `idb` handles migrations via `upgrade` callback
- Monitor `navigator.storage.estimate()`
- Export feature = backup + portability
- Can add sync layer later without data loss