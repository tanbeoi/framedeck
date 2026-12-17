# Current object UML

[objects-uml.mmd](objects-uml.mmd) follows the [17 December brief](product-brief.md).
Render this Mermaid class diagram in a compatible viewer.

Project acts as root; folders recursively reference optional parents. Photos
have a project and optional folder. Parent/location/share targets must belong
to the same project. Cycles and cross-project moves are forbidden. A photo cannot
contain another photo. Views and bulk actions use immediate photos only.

InputFormat records JPEG/RAW and the Image Lab's PNG/WebP/HEIC inputs. Historical
unknown formats remain null. PREVIEW and THUMBNAIL are required for readiness;
ORIGINAL is optional and permitted only for JPEG input. Preserve JPEG original
bytes in the future upload flow; never upload RAW originals.

Photographer hiding is a separate Photo boolean, default false. Reviewer states
are UNREVIEWED, SELECTED and REJECTED, unique per reviewer/photo. Rejection by a
reviewer affects only their session. Legacy states are converted in a new
migration, with exact prior values kept privately; historical migrations remain.

Supabase Auth owns accounts; Profile.id references auth.users.id. A reviewer
record belongs to a share-link session, with a random token hash and expiry.
Folder links cover current descendants, project links cover all project locations.
All client access must recheck session/link validity, current scope and visibility,
including after moves. Asset signing and download endpoints are future work.

Folder deletion currently requires no children, photos or target links. Project
deletion refuses photo-containing projects; empty folder trees cascade. Permanent
photo/R2 cleanup is a separate future workflow. SQL tests are local; new migrations
are not applied to hosted Supabase by the agent. See [database setup](../supabase/README.md).
