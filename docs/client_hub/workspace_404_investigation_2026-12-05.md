# Client Hub workspace 404 investigation

The project list links to `/admin/client-hub/{work_id}`, and the detail action queries the same `client_works.id`. The reported project ID is a valid UUID. The full detail project query returned one row against this workspace's configured database, including `can_see_full_team_names`; a missing column was therefore not reproduced there.

The local development route manifest includes the detail route. The reported screen uses the generic workspace 404, but the available browser session could not be accessed and the port 3003 process's working directory could not be verified. The specific cause of the reported 404 remains unconfirmed.

The detail action previously returned `NOT_FOUND` for both a failed database query and a successful query with no row. It now logs the query failure on the server and returns a sanitized internal error, reserving `NOT_FOUND` for an absent record. Existing role and project membership checks remain in place.

An authenticated Playwright regression covers navigation from each listed project and direct reload. Run it against the isolated seeded E2E database with the required admin credentials; test discovery alone does not verify the flow. To complete diagnosis, reproduce the original request in the user's authenticated session, confirm the running server's workspace and route selection, and inspect server logs for the failing request.
