import type { SliceOperation } from '../../core/contouring/sliceEdit';

interface Props {
  preview: { d: string; width: number; operation: SliceOperation } | null;
  circle: { cx: number; cy: number; r: number } | null;
  /** The structure's colour as an rgb() string. */
  color: string;
}

/** The brush circle at the pointer and the band a stroke sweeps: structure colour to add, erase outline to remove. */
export default function BrushStrokeLayer({ preview, circle, color }: Props) {
  return (
    <>
      {preview && preview.operation === 'add' && (
        <path
          data-testid="brush-stroke-preview"
          data-stroke-operation="add"
          d={preview.d}
          fill="none"
          stroke={color}
          strokeOpacity={0.4}
          strokeWidth={preview.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {preview && preview.operation === 'subtract' && (
        <g data-testid="brush-stroke-preview" data-stroke-operation="subtract">
          <path d={preview.d} fill="none" stroke="#e5e5e5" strokeWidth={preview.width + 2} strokeLinecap="round" strokeLinejoin="round" />
          <path d={preview.d} fill="none" stroke="#000" strokeOpacity={0.75} strokeWidth={preview.width} strokeLinecap="round" strokeLinejoin="round" />
        </g>
      )}
      {circle && (
        <circle
          data-testid="brush-circle"
          cx={circle.cx}
          cy={circle.cy}
          r={circle.r}
          fill="none"
          stroke="#e5e5e5"
          strokeWidth="1"
          strokeDasharray="3 2"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </>
  );
}
