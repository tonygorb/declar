# Testing a Library update (Replaces)

The Library ships one release of each system (Primer is @primer/primitives 11.10.1), so a person can only Duplicate that one.
A Duplicate records the system and release in the repo's system file (`"library": { "id": "primer", "version": "11.10.1" }`).
Duplicating the same system at another release opens Replaces (sc-library-replaces, PRD D072 section 4) instead of a move-in.

To reach Replaces by hand, give a test repo a real Duplicate of Primer 11.0.0. The script runs the app's own Duplicate, themes
answer and Apply, with the 11.0.0 package from `tests/fixtures/packages`. It is a dev script: it is not in the npm package, the
app has no flag for it, and it refuses the real data folder (`~/.declar`) and a folder that already has a system. It needs no
network: it reads only the fixture. When something fails it says so in one sentence.

```bash
node scripts/library/seed-release.ts /path/to/test-data /path/to/new-repo
DECLAR_DATA_DIR=/path/to/test-data node server/cli.ts open --port 4374
```

Then open the repo, go to the Library and Duplicate Primer into it. The change is "Update Primer to 11.10.1": 37 tokens change,
201 are new, 1,250 are unchanged and 7 of the repo's own stay as they are.
