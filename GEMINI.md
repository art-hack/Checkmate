# CheckMate Project Context

This file serves as the primary context for Gemini / Antigravity sessions. It summarizes the current state of the CheckMate PWA, technical architecture, MCP server integration, and remaining roadmap.

## 🏗️ Technical Architecture

- **Framework:** React 19 (TS) + Vite 8.
- **Styling:** Tailwind CSS v4 (CSS-first config) with custom theme:
  - `action-indigo`: `#4f46e5` (light) / `#818cf8` (dark)
  - `victory-green`: `#059669` (light) / `#34d399` (dark)
  - `strategy-black`: `#0f172a`
- **Backend:** Firebase (Firestore with `persistentLocalCache` + Google Auth with redirect fallback) **or** zero-network **Offline / Local-Only Mode** (`localStorageDb.ts`).
- **PWA:** Managed via `vite-plugin-pwa` with offline support and custom vector brand mark (`Logo.tsx`, `public/favicon.svg`).
- **AI / MCP Server:** Standalone `checkmate-mcp` npm package (`mcp-server/`) providing 15 read/write tools + `checkmate://board` resource over stdio, authenticated per-user via Firebase Auth refresh tokens and enforced by live Firestore security rules.

## 📋 Core Implementation Details

### Data Schema
- **Projects:** Owners of multiple checklists, supporting custom sidebar `order` and per-project `notes` scratchpad.
- **Checklists:** Side-by-side columns (parallel workflows), draggable, renameable, and moveable across projects.
- **Tasks:** Recursive objects supporting nested subtasks, `boardOrder` (independent Board manual ordering), `priority`, `dueDate`, timed `snoozedUntil` / `isWaiting` states, and attached `links`.
- **User Settings (`userSettings/{uid}`):** Synced global Board scratchpad (`globalNotes`), custom link prefixes (`customLinkPrefixes`, defaulting to `go/`), and auto-clear preferences.

### Smart Quick-Add & Rich Links
- Uses regex parser `^(.*?)\s*@([^@]+)$` with autocomplete and section routing (defaults to system `Inbox`).
- **Rich Links (`linkUtils.ts`):** Parses inline Markdown links `[Label](url)`, standard `http(s)` URLs, configurable custom shortlink prefixes (e.g., `go/`, `b/`), and separate attached link chips — with strict `http:`/`https:`/`mailto:` XSS scheme sanitization.

### Workflow, Board & Navigation
- **The Board:** Unified Up Next list with `Manual / Newest / Priority / Due` sorting, drag-and-drop + Up/Down/Send-to-End controls, nested subtask creation, collapsible **Snoozed & Waiting** section (with live 60s wake-up ticker), collapsible **Completed Tasks** viewer, and **Quick Scratchpad** drawer.
- **Project View:** Inline project rename, per-project Scratchpad drawer, quick Bulk Import into existing checklists, Mark All Done (checklist & project-wide), Move Checklist to another project, and readable Mission Accomplished section.
- **Sidebar:** Full-width project labels with floating hover action pill, dot-to-grip drag handle swap, drag-to-reorder active projects, resizable desktop width (`200px–440px`, persisted in `localStorage`, double-click to reset), and responsive mobile slide-over drawer.

### Storage Modes & Security
- **Cloud ↔ Local-Only Migration:** Users can start offline with zero sign-in, migrate Local → Cloud on Google Sign-In, or switch Cloud → Local-Only via a high-friction `MOVE TO LOCAL` type-to-confirm modal that saves locally first before wiping server documents.
- **Hardened Firestore Rules (`firestore.rules`):** Explicit `read`/`create`/`update`/`delete` rules, immutable `ownerId`, payload length validation, `userSettings/{userId}` owner access, and default-deny fallback.

## 🚀 Current Status

- ✅ Firebase Auth & Firestore Persistence with offline persistent local cache & `signInWithRedirect` mobile fallback.
- ✅ Hardened Firestore security rules deployed to `checkmate-list`.
- ✅ Offline / Local-Only Mode + bidirectional Cloud ↔ Local migration (with type-to-confirm server wipe).
- ✅ Custom CheckMate vector logo (`Logo.tsx`, `favicon.svg`) and `UserAvatar` with `referrerPolicy="no-referrer"` + initials fallback.
- ✅ Full mobile/phone responsive overhaul (top bar, slide-over drawer, `h-dvh`, touch-accessible menus, scroll-snap checklists, `TouchSensor`).
- ✅ Resizable desktop sidebar + full-width project labels with floating hover action pill + project rename & drag-to-reorder.
- ✅ Board Completed Tasks viewer, Manual sort (`boardOrder`), Move Up/Down/End, timed Snooze/Waiting section, and Board subtasks.
- ✅ Project & Global Scratchpad notes drawers with auto-save.
- ✅ Checklist Move-to-Project, Mark All Done, and Bulk Import into existing or new projects.
- ✅ Custom link prefixes (`go/`, etc.), Markdown links, separate URL attachments, and readable Done task contrast.
- ✅ File System Access API (`Save As`) JSON export with `<a download>` fallback.
- ✅ Published `checkmate-mcp@1.0.0` MCP server on npm + **Settings → AI & MCP Sync** config panel.
- ✅ Performance & stability upgrades: `useMemo` in `Dashboard`/`ProjectView`, chunked `writeBatch` operations, clean `handleAutoClear` ref effect, and 0 ESLint/TS warnings.

## 🛠️ Next Steps / Roadmap

### 🟡 Medium Priority (Enhancement)
1. **State Management:** Implement React Context or Zustand to reduce prop drilling from `App.tsx` down to `TaskItem.tsx`.
2. **Recursive Safety:** Add depth-limiting or virtualization to `TaskItem.tsx` for very deep subtask trees.

### 🔵 Low Priority (Analytics & Scale)
3. **Data Archiving:** Transition `onSnapshot` listeners to time-boxed or paginated queries for long-term data growth.
4. **Custom Subdomain Deployment:** Transition hosting from default `.web.app` to a dedicated subdomain.
5. **Project Stats:** Add detailed analytics (velocity tracking, completion trends).

---
*Last Updated: December 10, 2026*
