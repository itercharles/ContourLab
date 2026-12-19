import type { DicomWebRtdoseInstance } from '../../core/dicom/dicomWebClient';

const SUMMATION_WORDS: Record<string, string> = { PLAN: 'plan sum', BEAM: 'beam', FRACTION: 'fraction', SESSION: 'session', BRACHY: 'brachy', FRAC_SESSION: 'fraction session', MULTI_PLAN: 'multi-plan' };

/** A dose is named by its description, or by its type when the description is empty or only a UID (CR-084). */
export function doseName(instance: DicomWebRtdoseInstance): string {
  const description = instance.description.trim();
  if (description && !/^[\d.]+$/.test(description)) return description;
  const summation = SUMMATION_WORDS[instance.summationType] ?? (instance.summationType.toLowerCase() || 'summation not given');
  return `${instance.doseType ? instance.doseType.charAt(0) + instance.doseType.slice(1).toLowerCase() : 'Dose'} · ${summation}`;
}

