# Client Hub operations workspace redesign

## Revised visual direction

The earlier redesign was rejected because it retained the old card and row composition. The revised portfolio uses a compact editorial masthead, a flat snapshot, one tabbed work surface, and a project directory with aligned rows and a separate card view. The project workspace replaces the repeated icon cards with an integrated project summary, prioritizes milestones and conversations, and groups secondary actions in a project menu. Audit, SLA, DLP, and chat use quieter ledgers and contextual navigation. Existing administrative access checks and mutations remain authoritative.

The portfolio and project console use one global navigation rail, compact project rows, source-labeled metrics, and a contextual channel selector inside Live Chat. Existing workspace sections, role checks, project actions, and channel deep links remain in place. The portfolio no longer renders synthetic sparklines or uses values from unrelated projects as a time series.

Client progress is the stored client-visible progress value; milestone completion is a separate count. A milestone without linked tasks no longer receives an invented 50% value. Active client seat counts exclude expired seats. Project health and update times come from the project record.

Portfolio sources are read in bounded pages and large ID filters are chunked. Query failures and incomplete reads return an error instead of presenting missing data as zero. A source exceeding 20,000 rows fails visibly; a transactional database aggregate or snapshot is required for consistent totals under concurrent mutations and efficient operation beyond this bound. Offset pagination cannot detect every equal-count concurrent change. Database workload and RLS integration testing are still required.

The initial audit entries are loaded for the same project displayed by the project selector. An initial audit failure is shown as an error with retry rather than an empty history. Channel navigation inside the project workspace supports section and channel URL state and browser history.

Authenticated browser verification requires a seeded isolated test database and admin credentials. The automated navigation test in `tests/e2e/hub-06-admin-workspace-navigation.spec.ts` must run in that environment before the redesign is treated as approval-ready. Review desktop, intermediate and mobile layouts, keyboard interaction, project switches, chat channel navigation, seat management, governance and audit actions.

Local test setup: Docker Supabase migration replay exposed a nested comment opener in the avatar migration; its comment was corrected. The local Storage image `public.ecr.aws/supabase/storage-api:v1.103.0` exits immediately because its `dist/start/server.js` is empty in the downloaded image. Storage tables are absent, so project migrations and database/RLS tests have not been completed in that environment. Seven pagination unit tests passed independently. A signed-in read-only smoke test against the existing environment covered the portfolio, project tabs, channel switching, and selected 375px layouts; it is not a substitute for isolated mutation and role tests.
