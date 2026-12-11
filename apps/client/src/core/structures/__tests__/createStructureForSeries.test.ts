import { beforeEach, describe, expect, it } from 'vitest';
import { useStructureStore } from '../../store/structureStore';
import { createStructureForSeries } from '../createStructureForSeries';

beforeEach(() => {
  useStructureStore.setState({ structureSets: [], activeStructureSetId: null, activeStructureId: null });
});

describe('createStructureForSeries @links:SRS-054 @links:SYS-004', () => {
  it('adds the structure with the type colour, makes it active and creates the set when there is none @testing:T2', () => {
    const result = createStructureForSeries('series-a', ' PTV ', 'PTV');
    expect(result.ok).toBe(true);
    const state = useStructureStore.getState();
    expect(state.structureSets).toHaveLength(1);
    expect(state.structureSets[0].referencedSeriesUID).toBe('series-a');
    const structure = state.structureSets[0].structures[0];
    expect(structure.name).toBe('PTV');
    expect(structure.type).toBe('PTV');
    expect(state.activeStructureId).toBe(structure.id);
    expect(state.activeStructureSetId).toBe(state.structureSets[0].id);
  });

  it('uses the set the series already has instead of creating a second @testing:T2', () => {
    createStructureForSeries('series-a', 'PTV', 'PTV');
    useStructureStore.getState().setActiveStructureSet(null);
    const result = createStructureForSeries('series-a', 'Heart', 'OAR');
    expect(result.ok).toBe(true);
    expect(useStructureStore.getState().structureSets).toHaveLength(1);
    expect(useStructureStore.getState().structureSets[0].structures).toHaveLength(2);
  });

  it('refuses an empty name and a name already in the set and adds nothing @testing:T3', () => {
    createStructureForSeries('series-a', 'PTV', 'PTV');
    expect(createStructureForSeries('series-a', '   ', 'PTV')).toEqual({ ok: false, reason: 'Enter a name for the structure.' });
    const duplicate = createStructureForSeries('series-a', ' ptv ', 'PTV');
    expect(duplicate.ok).toBe(false);
    expect(useStructureStore.getState().structureSets[0].structures).toHaveLength(1);
  });

  it('refuses when no image set is loaded @testing:T3', () => {
    expect(createStructureForSeries(null, 'PTV', 'PTV').ok).toBe(false);
    expect(useStructureStore.getState().structureSets).toHaveLength(0);
  });
});
