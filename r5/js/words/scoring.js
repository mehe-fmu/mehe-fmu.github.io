// Words that scoring.js writes (reasons, sources, the map's label). Same group as the Priorities page.
export default {
  priorities: {
    type: { rehab: 'Reconstruction and rehabilitation', furn: 'Furniture and equipment', ict: 'Computers and ICT', solar: 'Solar power', kfw3: 'KfW Phase III' },
    why: {
      approved: '{focal} rehabilitation approved ({ref})', noRef: 'no ref.',
      assigned: 'assigned to {who}', anEntity: 'an entity',
      tvet: 'Not a school (TVET)',
      beirut: 'Beirut is not an eligible governorate',
      ownConflict: 'Ownership conflict: recorded as rented here, but the KfW long list shows it as MEHE-owned',
      rented: 'Rented building',
      ownConfirm: 'Ownership to confirm (owned or donated required)',
      noPoverty: 'District poverty rate not available ({source})',
      lowPoverty: 'District poverty {pct}% (must be above 14%; {source})',
      notCrowded: 'Not overcrowded: {am} students for {cap} places ({pct}%)',
      noCapacity: 'Students or design capacity missing',
      otherFunding: 'Other funding: {list}',
      destroyed: 'Building destroyed: extension may not be feasible',
    },
    source: { table: 'Agreement table', ipc: 'IPC Phase 3+, {period}', projection: ' (projection)' },
    period: { ipc1: 'Oct–Nov 2024', ipc2: 'Dec 2024–Mar 2025', ipc3: 'Apr–Jun 2025', ipc4: 'Jul–Oct 2025', ipc5: 'Nov 2025–Mar 2026', ipc6: 'Apr–Jul 2026' },
    selection: { funded: '{type}: schools funded, budget {budget}', kfw: 'KfW Phase III, poverty from {source}' },
  },
};
