# FrameDeck development roadmap

This is the proposed MVP sequence. Review each significant backend decision
with the user before implementation. Repository alignment is complete and the
local image lab is built; real-device image-processing validation is pending;
no service integration or product backend is implemented yet.

| Status | Step | AI work | User learning / joint work |
| --- | --- | --- | --- |
| [x] | Align repository and docs | Update instructions, architecture and stale API configuration; remove backend placeholder | Review browser → Route Handler → database/storage flow |
| [ ] | Validate browser image processing | Prototype built at `/image-lab`; automated Chrome checks passed | Test real photos on phones using [the checklist](image-lab.md); agree formats, dimensions and limits |
| [ ] | Design database | Draft migrations and generate types | Review relationships, constraints, Profile/Auth mapping and RLS |
| [ ] | Photographer authentication | Login UI and integration boilerplate | Understand verified identity, sessions and server credentials |
| [ ] | Projects and galleries | Forms, lists and UI states | Implement one CRUD flow together with ownership checks and RLS |
| [ ] | Upload pipeline | Processing utilities, progress and retries | Review signing, upload verification, metadata finalisation and cleanup |
| [ ] | Sharing and reviewer sessions | Sharing controls and name entry | Review token hashing, revocation, scope and session ownership |
| [ ] | Swipe proofing | Gestures, buttons and responsive feedback | Validate photo access and save one current selection per reviewer/photo |
| [ ] | Results and exports | Results UI, filtering and filename/CSV export | Define multiple-reviewer results and verify photographer access |
| [ ] | Test, deploy and validate | Regression automation and deployment preparation | Review permission tests, configure service accounts and test with photographers |

First functional milestone: a photographer signs in, creates a project and
gallery, and uploads one processed photo.

AI may own repetitive UI, formatting, documentation drafts and test automation.
The user stays involved in data design, authorisation, RLS, reviewer sessions,
upload lifecycle and selection logic. Explain those decisions before coding.

Google Drive, StorageConnection, original-file storage and mandatory reviewer
accounts are outside MVP scope. Avoid adding layers or dependencies without a
concrete need.
