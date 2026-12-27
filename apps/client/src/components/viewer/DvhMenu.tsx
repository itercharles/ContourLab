import { useDoseStore } from '../../core/store/doseStore';
import { CHOICE, CHOSEN, MenuRow } from './ThreeDMenu';
import { MENU_ITEM } from './ViewportContextMenu';

/** The settings of the DVH view, part of its right-click menu: the plot has the whole view (SRS-062). */
export default function DvhMenu() {
  const referenceDoseGy = useDoseStore((s) => s.referenceDoseGy);
  const volumeUnit = useDoseStore((s) => s.volumeUnit);
  const dvhDoseUnit = useDoseStore((s) => s.dvhDoseUnit);
  const vdQueryGy = useDoseStore((s) => s.vdQueryGy);
  const store = useDoseStore.getState();
  const isPercent = dvhDoseUnit === 'percent' && referenceDoseGy !== null;
  return (
    <>
      <MenuRow name="Dose axis">
        <button type="button" aria-pressed={!isPercent} onClick={() => store.setDvhDoseUnit('Gy')} className={`${CHOICE} ${isPercent ? '' : CHOSEN}`}>Gy</button>
        <button
          type="button"
          aria-pressed={isPercent}
          disabled={referenceDoseGy === null}
          title={referenceDoseGy === null ? 'Set a reference dose in the dose panel' : undefined}
          onClick={() => store.setDvhDoseUnit('percent')}
          className={`${CHOICE} ${isPercent ? CHOSEN : ''}`}
        >
          % ref
        </button>
      </MenuRow>
      <MenuRow name="Volume axis">
        {([['percent', '%'], ['cc', 'cm³']] as const).map(([unit, label]) => (
          <button key={unit} type="button" aria-pressed={volumeUnit === unit} onClick={() => store.setVolumeUnit(unit)} className={`${CHOICE} ${volumeUnit === unit ? CHOSEN : ''}`}>{label}</button>
        ))}
      </MenuRow>
      {vdQueryGy !== null ? (
        <div className="border-t border-gray-700 py-1">
          <button type="button" onClick={() => store.setVdQueryGy(null)} className={MENU_ITEM}>Clear {vdQueryGy.toFixed(2)} Gy line</button>
        </div>
      ) : null}
    </>
  );
}
