export interface ReleaseEntry {
  version: string;
  date: string;
  changes: string[];
}

/** Released versions, newest first, with the changes a user can see (dates are the release tags'). */
export const RELEASE_NOTES: ReleaseEntry[] = [
  {
    version: '0.5.2',
    date: '2026-12-02',
    changes: [
      'No change to how the application behaves; the API is now tested in its Release build and the release records were corrected',
    ],
  },
  {
    version: '0.5.1',
    date: '2026-12-02',
    changes: [
      'Select tool: click a contour in a view to make its structure active',
    ],
  },
  {
    version: '0.5.0',
    date: '2026-12-01',
    changes: [
      'Release notes page with a link back to the workspace',
      'Maximizing a view no longer turns it grey',
      'Change Requests opens the GitHub new-issue form',
      'DHF Artifacts downloads the latest design history artifacts',
      'Contours cannot be edited in the QA stage',
      'The Approve stage and the auto-contouring feature were removed',
      'dcmjs upgraded to 0.52.0 for a security fix (GHSA-px68-xx5g-48q5)',
    ],
  },
];
