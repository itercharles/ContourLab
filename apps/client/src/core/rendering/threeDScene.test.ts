import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Structure, Volume } from '@contourlab/shared-types';

const mocks = vi.hoisted(() => {
  const camera = {
    setParallelProjection: vi.fn(),
    azimuth: vi.fn(),
    elevation: vi.fn(),
    orthogonalizeViewUp: vi.fn(),
    setPosition: vi.fn(),
    setFocalPoint: vi.fn(),
    setViewUp: vi.fn(),
    getViewUp: vi.fn(() => [0, 1, 0]),
    getViewPlaneNormal: vi.fn(() => [0, 0, 1]),
    onModified: vi.fn(() => ({ unsubscribe: vi.fn() })),
  };
  const renderer = {
    addActor: vi.fn(),
    removeActor: vi.fn(),
    getActiveCamera: vi.fn(() => camera),
    resetCamera: vi.fn(),
    computeVisiblePropBounds: vi.fn(() => [-10, 10, -10, 10, -10, 10]),
    resetCameraClippingRange: vi.fn(),
    delete: vi.fn(),
  };

  const renderWindow = {
    addRenderer: vi.fn(),
    addView: vi.fn(),
    render: vi.fn(),
    removeView: vi.fn(),
    delete: vi.fn(),
  };

  const openGLRenderWindow = {
    setContainer: vi.fn(),
    setSize: vi.fn(),
    delete: vi.fn(),
  };

  const interactor = {
    setView: vi.fn(),
    initialize: vi.fn(),
    bindEvents: vi.fn(),
    setInteractorStyle: vi.fn(),
    unbindEvents: vi.fn(),
    delete: vi.fn(),
  };

  const tracked = {
    actors: [] as Array<{ delete: ReturnType<typeof vi.fn> }>,
    images: [] as Array<{ delete: ReturnType<typeof vi.fn> }>,
    mappers: [] as Array<{ delete: ReturnType<typeof vi.fn> }>,
    marching: [] as Array<{ delete: ReturnType<typeof vi.fn> }>,
  };

  return {
    renderer,
    renderWindow,
    openGLRenderWindow,
    interactor,
    camera,
    interactorStyle: { delete: vi.fn() },
    tracked,
  };
});

vi.mock('./smoothSurface', () => ({ smoothSurface: vi.fn((surface) => ({ ...surface, delete: vi.fn() })) }));

vi.mock('@kitware/vtk.js/Rendering/Core/Actor', () => ({
  default: {
    newInstance: vi.fn(() => {
      const instance = {
        setMapper: vi.fn(),
        setVisibility: vi.fn(),
        getProperty: vi.fn(() => ({
          setColor: vi.fn(),
          setOpacity: vi.fn(),
          setInterpolationToPhong: vi.fn(),
        })),
        delete: vi.fn(),
      };
      mocks.tracked.actors.push(instance);
      return instance;
    }),
  },
}));

vi.mock('@kitware/vtk.js/Common/Core/DataArray', () => ({
  default: {
    newInstance: vi.fn((config) => ({ getName: () => config.name, ...config })),
  },
}));

vi.mock('@kitware/vtk.js/Common/DataModel/ImageData', () => ({
  default: {
    newInstance: vi.fn(() => {
      const instance = {
        setDimensions: vi.fn(),
        setSpacing: vi.fn(),
        setOrigin: vi.fn(),
        setDirection: vi.fn(),
        getPointData: vi.fn(() => ({
          setScalars: vi.fn(),
        })),
        delete: vi.fn(),
      };
      mocks.tracked.images.push(instance);
      return instance;
    }),
  },
}));

vi.mock('@kitware/vtk.js/Interaction/Style/InteractorStyleTrackballCamera', () => ({
  default: {
    newInstance: vi.fn(() => mocks.interactorStyle),
  },
}));

vi.mock('@kitware/vtk.js/Rendering/Core/Mapper', () => ({
  default: {
    newInstance: vi.fn(() => {
      const instance = {
        setInputConnection: vi.fn(),
        setInputData: vi.fn(),
        delete: vi.fn(),
      };
      mocks.tracked.mappers.push(instance);
      return instance;
    }),
  },
}));

vi.mock('@kitware/vtk.js/Rendering/OpenGL/RenderWindow', () => ({
  default: {
    newInstance: vi.fn(() => mocks.openGLRenderWindow),
  },
}));

vi.mock('@kitware/vtk.js/Rendering/Core/RenderWindow', () => ({
  default: {
    newInstance: vi.fn(() => mocks.renderWindow),
  },
}));

vi.mock('@kitware/vtk.js/Rendering/Core/RenderWindowInteractor', () => ({
  default: {
    newInstance: vi.fn(() => mocks.interactor),
  },
}));

vi.mock('@kitware/vtk.js/Rendering/Core/Renderer', () => ({
  default: {
    newInstance: vi.fn(() => mocks.renderer),
  },
}));

vi.mock('@kitware/vtk.js/Filters/General/ImageMarchingCubes', () => ({
  default: {
    newInstance: vi.fn(() => {
      const instance = {
        setInputData: vi.fn(),
        getOutputPort: vi.fn(() => ({})),
        getOutputData: vi.fn(() => ({})),
        delete: vi.fn(),
      };
      mocks.tracked.marching.push(instance);
      return instance;
    }),
  },
}));

import { makeTestGrid } from '../dose/testDoseGrid';
import { clipInFront, createThreeDScene, getDirectionSignedSpacing } from './threeDScene';

vi.mock('./threeDDose', () => ({
  isodoseSurface: vi.fn((_grid: unknown, levelGy: number) =>
    levelGy > 60 ? null : { points: new Float32Array(9), normals: new Float32Array(9), polys: Uint32Array.from([3, 0, 1, 2]) }
  ),
}));

const volume: Volume = {
  seriesUID: 'series-1',
  dimensions: [8, 8, 2],
  spacing: [1, 1, 2],
  origin: [0, 0, 0],
  directionCosines: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  pixelData: new Float32Array(8 * 8 * 2).fill(300),
  windowCenter: 40,
  windowWidth: 400,
};

const structure: Structure = {
  id: 'structure-1',
  name: 'PTV',
  type: 'PTV',
  color: [0, 0, 255],
  contours: [
    {
      referencedSOPInstanceUID: 'sop-1',
      slicePosition: 0,
      isClosed: true,
      points: new Float32Array([1, 1, 0, 4, 1, 0, 4, 4, 0, 1, 4, 0]),
    },
  ],
  isVisible: true,
  isLocked: false,
  volume_cc: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.tracked.actors.length = 0;
  mocks.tracked.images.length = 0;
  mocks.tracked.mappers.length = 0;
  mocks.tracked.marching.length = 0;
  mocks.camera.azimuth.mockClear();
  mocks.camera.elevation.mockClear();
  mocks.camera.orthogonalizeViewUp.mockClear();

  // Stub WebGL2 capability so the GPU pre-flight check in createThreeDScene
  // succeeds under jsdom. The scene's vtk pipeline is fully mocked above.
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 0x9246 }),
    getParameter: () => 'TestGPU NVIDIA',
  })) as unknown as typeof HTMLCanvasElement.prototype.getContext;
});

describe('threeDScene lifecycle', () => {
  it('keeps the current camera on subsequent scene refreshes @links:SRS-029 @testing:T4', async () => {
    const container = document.createElement('div');
    container.getBoundingClientRect = () =>
      ({ width: 320, height: 240 } as DOMRect);

    const scene = createThreeDScene(container);
    const snapshot = {
      volume,
      structures: [{ structure }],
    };

    await scene.renderSnapshot(snapshot);
    await scene.renderSnapshot(snapshot);

    expect(mocks.renderer.resetCamera).toHaveBeenCalledTimes(1);
  });

  it('returns the camera to its default direction, then frames the scene @links:SYS-014 @testing:T2', () => {
    const scene = createThreeDScene(document.createElement('div'));

    scene.resetCamera();

    const { camera, renderer } = mocks;
    expect(camera.setPosition).toHaveBeenCalledWith(0, -1, 0);
    expect(camera.setFocalPoint).toHaveBeenCalledWith(0, 0, 0);
    expect(camera.setViewUp).toHaveBeenCalledWith(0, 0, 1);
    const order = [camera.setPosition, camera.setFocalPoint, camera.setViewUp, renderer.resetCamera].map(
      (fn) => fn.mock.invocationCallOrder[0]
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(renderer.resetCamera).toHaveBeenCalledTimes(1);
  });

  it('sets the camera for a view direction before it frames the scene', () => {
    const scene = createThreeDScene(document.createElement('div'));

    scene.setViewDirection('A');

    const { camera, renderer } = mocks;
    expect(camera.setPosition).toHaveBeenCalledWith(0, -1, 0);
    expect(camera.setFocalPoint).toHaveBeenCalledWith(0, 0, 0);
    expect(camera.setViewUp).toHaveBeenCalledWith(0, 0, 1);
    const order = [camera.setPosition, camera.setFocalPoint, camera.setViewUp, renderer.resetCamera].map(
      (fn) => fn.mock.invocationCallOrder[0]
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(mocks.renderWindow.render).toHaveBeenCalled();
  });

  it('adds no actor to the scene until a snapshot is rendered', () => {
    createThreeDScene(document.createElement('div'));

    expect(mocks.renderer.addActor).not.toHaveBeenCalled();
  });

  it('disposes the previous vtk pipelines before replacing scene props @links:SRS-029 @testing:T3', async () => {
    const container = document.createElement('div');
    container.getBoundingClientRect = () =>
      ({ width: 320, height: 240 } as DOMRect);

    const scene = createThreeDScene(container);
    const snapshot = {
      volume,
      structures: [{ structure }],
    };

    await scene.renderSnapshot(snapshot);

    // CT actor is at index 0; structure actor is at index 1.
    const firstStructureActorDelete = mocks.tracked.actors[1].delete;
    const firstStructureImageDelete = mocks.tracked.images[1].delete;
    const firstStructureMapperDelete = mocks.tracked.mappers[1].delete;
    const firstStructureMarchingDelete = mocks.tracked.marching[1].delete;

    const changedSnapshot = {
      ...snapshot,
      structures: [
        {
          structure: {
            ...structure,
            contours: [
              ...structure.contours,
              {
                referencedSOPInstanceUID: 'sop-2',
                slicePosition: 1,
                isClosed: true,
                points: new Float32Array([1, 1, 1, 4, 1, 1, 4, 4, 1, 1, 4, 1]),
              },
            ],
          },
        },
      ],
    };

    await scene.renderSnapshot(changedSnapshot);

    expect(firstStructureActorDelete).toHaveBeenCalledTimes(1);
    expect(firstStructureImageDelete).toHaveBeenCalledTimes(1);
    expect(firstStructureMapperDelete).toHaveBeenCalledTimes(1);
    expect(firstStructureMarchingDelete).toHaveBeenCalledTimes(1);
  });

  it('reuses vtk pipelines for identical snapshots @links:SRS-029 @testing:T2', async () => {
    const container = document.createElement('div');
    container.getBoundingClientRect = () =>
      ({ width: 320, height: 240 } as DOMRect);

    const scene = createThreeDScene(container);
    const snapshot = {
      volume,
      structures: [{ structure }],
    };

    await scene.renderSnapshot(snapshot);
    const actorCountAfterFirstRender = mocks.tracked.actors.length;
    const imageCountAfterFirstRender = mocks.tracked.images.length;

    await scene.renderSnapshot(snapshot);

    expect(mocks.tracked.actors.length).toBe(actorCountAfterFirstRender);
    expect(mocks.tracked.images.length).toBe(imageCountAfterFirstRender);
  });

  it('builds the CT surface only once the voxels have loaded @links:SRS-028 @testing:T5', async () => {
    const container = document.createElement('div');
    container.getBoundingClientRect = () => ({ width: 320, height: 240 } as DOMRect);
    const scene = createThreeDScene(container);

    const unloaded = await scene.renderSnapshot({
      volume: { ...volume, pixelData: new Float32Array(0) },
      structures: [],
    });
    expect(unloaded.ctReady).toBe(false);
    expect(mocks.tracked.actors.length).toBe(0);

    const loaded = await scene.renderSnapshot({ volume, structures: [] });
    expect(loaded.ctReady).toBe(true);
    expect(mocks.tracked.actors.length).toBe(1);
  });

  const newScene = () => {
    const container = document.createElement('div');
    container.getBoundingClientRect = () => ({ width: 320, height: 240 } as DOMRect);
    return createThreeDScene(container);
  };

  it('frames the CT when there is no structure to frame @links:SRS-028 @testing:T5', async () => {
    const scene = newScene();
    await scene.renderSnapshot({ volume, structures: [] });
    expect(mocks.renderer.resetCamera).toHaveBeenCalledTimes(1);
    await scene.renderSnapshot({ volume, structures: [{ structure }] });
    expect(mocks.renderer.resetCamera).toHaveBeenCalledTimes(1);
  });

  it('frames the structures when the CT before them had no surface @links:SRS-028 @testing:T5', async () => {
    const scene = newScene();
    mocks.renderer.computeVisiblePropBounds.mockReturnValueOnce([1, -1, 1, -1, 1, -1]);
    await scene.renderSnapshot({ volume, structures: [] });
    expect(mocks.renderer.resetCamera).not.toHaveBeenCalled();
    await scene.renderSnapshot({ volume, structures: [{ structure }] });
    expect(mocks.renderer.resetCamera).toHaveBeenCalledTimes(1);
  });

  it('builds the bone surface when it is first shown and keeps one surface visible @links:SRS-028 @testing:T11', async () => {
    const scene = newScene();
    await scene.renderSnapshot({ volume, structures: [] });
    const [skin] = mocks.tracked.actors as unknown as { setVisibility: ReturnType<typeof vi.fn> }[];
    scene.setCTSurface('bone');
    const bone = mocks.tracked.actors[1] as unknown as { setVisibility: ReturnType<typeof vi.fn> };
    expect(skin.setVisibility).toHaveBeenLastCalledWith(false);
    expect(bone.setVisibility).toHaveBeenLastCalledWith(true);
    scene.setCTSurface('off');
    expect(bone.setVisibility).toHaveBeenLastCalledWith(false);
    scene.setCTSurface('bone');
    expect(mocks.tracked.actors).toHaveLength(2);

    // Without a series the surfaces of the last one go.
    await scene.renderSnapshot({ volume: null, structures: [] });
    expect(mocks.tracked.actors.every((actor) => actor.delete.mock.calls.length === 1)).toBe(true);
  });

  it('replaces the isodose surface and says when there is none @links:SRS-028 @testing:T10', () => {
    const scene = newScene();
    const grid = makeTestGrid();
    expect(scene.setIsodose({ grid, levelGy: 40, colour: [255, 0, 0] })).toBe(true);
    expect(scene.setIsodose({ grid, levelGy: 70, colour: [255, 0, 0] })).toBe(false);
    expect(mocks.tracked.actors).toHaveLength(1);
    expect(mocks.tracked.actors[0].delete).toHaveBeenCalledTimes(1);
  });

  it('cuts a beam off where it passes the viewer @links:SRS-066 @testing:T6', () => {
    expect(clipInFront([0, 0, 0], [0, 0, 10], 21, 11)).toEqual([[0, 0, 0], [0, 0, 10]]);
    expect(clipInFront([0, 0, 0], [0, 0, 10], -4, 6)).toEqual([[0, 0, 5], [0, 0, 10]]);
    expect(clipInFront([0, 0, 0], [0, 0, 10], 6, -4)).toEqual([[0, 0, 0], [0, 0, 5]]);
    expect(clipInFront([0, 0, 0], [0, 0, 10], -9, 0)).toBeNull();
  });

  it('rotates the camera explicitly when requested', () => {
    const container = document.createElement('div');
    container.getBoundingClientRect = () =>
      ({ width: 320, height: 240 } as DOMRect);

    const scene = createThreeDScene(container);
    scene.rotateCamera(15, -10);

    expect(mocks.camera.azimuth).toHaveBeenCalledWith(15);
    expect(mocks.camera.elevation).toHaveBeenCalledWith(-10);
    expect(mocks.camera.orthogonalizeViewUp).toHaveBeenCalledTimes(1);
    expect(mocks.renderer.resetCameraClippingRange).toHaveBeenCalledTimes(1);
    expect(mocks.renderWindow.render).toHaveBeenCalled();
  });

  // vtk.js's vtkImageMarchingCubes ignores the imageData direction matrix and
  // computes voxel positions as `origin + index * spacing`. For HFP / FFP /
  // FFS volumes the volume's K and/or J basis vectors point in -Z and -Y, so
  // unsigned spacing places every mesh on the wrong side of the origin and
  // each per-structure mask flips around its own origin — producing a
  // different per-structure offset relative to the CT mesh. Lock down the
  // signed-spacing fix that compensates for this.
  it('passes direction-signed spacing to vtk.js for FFP-style flipped volumes @links:SRS-029 @testing:T5', async () => {
    // FFP-style direction: K basis = -Z, J basis = -Y. With origin Z=2 and
    // spacing[2]=2 and dimZ=2, world Z range is [0, 2]. Place the contour at
    // Z=2 (top slice K=0) so worldToContinuousVoxel keeps it inside the
    // volume and the structure mask is non-empty.
    const hfpVolume: Volume = {
      ...volume,
      origin: [0, 6, 2],
      directionCosines: [1, 0, 0, 0, -1, 0, 0, 0, -1],
    };
    const hfpStructure: Structure = {
      ...structure,
      contours: [
        {
          referencedSOPInstanceUID: 'sop-1',
          slicePosition: 2,
          isClosed: true,
          points: new Float32Array([1, 1, 2, 4, 1, 2, 4, 4, 2, 1, 4, 2]),
        },
      ],
    };
    const container = document.createElement('div');
    container.getBoundingClientRect = () =>
      ({ width: 320, height: 240 } as DOMRect);

    const scene = createThreeDScene(container);
    await scene.renderSnapshot({ volume: hfpVolume, structures: [{ structure: hfpStructure }] });

    // First image is the CT actor's data, second is the structure mask. The
    // tracked mock array's element type only exposes `delete`; the rest of
    // the methods (setSpacing/setDirection/...) are added at newInstance
    // time, so cast through `unknown` to read them off.
    type ImageMock = {
      setSpacing: ReturnType<typeof vi.fn>;
      setDirection: ReturnType<typeof vi.fn>;
    };
    const ctImage = mocks.tracked.images[0] as unknown as ImageMock;
    const structureImage = mocks.tracked.images[1] as unknown as ImageMock;

    expect(ctImage.setSpacing).toHaveBeenCalledWith([
      1 * 4, // sx · 1, then ×stride (4) from downsampleVolume
      -1 * 4, // sy flipped (J basis = -Y)
      -2 * 4, // sz flipped (K basis = -Z)
    ]);
    // Identity direction so vtk.js's other code paths don't double-rotate the
    // signed-spacing geometry.
    const ctDirectionArg = ctImage.setDirection.mock.calls[0][0];
    expect(Array.from(ctDirectionArg as Float64Array)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);

    expect(structureImage.setSpacing).toHaveBeenCalledWith([1, -1, -2]);
  });
});

describe('threeDScene camera read-out', () => {
  afterEach(() => {
    mocks.camera.onModified.mockImplementation(() => ({ unsubscribe: vi.fn() }));
  });

  function makeScene() {
    const container = document.createElement('div');
    container.getBoundingClientRect = () => ({ width: 320, height: 240 } as DOMRect);
    return createThreeDScene(container);
  }

  it('reads the camera up and plane-normal directions', () => {
    const scene = makeScene();

    expect(scene.getCamera()).toEqual({ viewUp: [0, 1, 0], viewPlaneNormal: [0, 0, 1] });
  });

  it('returns null when the camera cannot be read', () => {
    mocks.camera.getViewUp.mockReturnValueOnce([Number.NaN, 1, 0]);
    const scene = makeScene();

    expect(scene.getCamera()).toBeNull();
  });

  it('calls the listener on camera changes and stops after unsubscribing or destroying the scene', () => {
    const subscriptions: Array<{ unsubscribe: ReturnType<typeof vi.fn> }> = [];
    mocks.camera.onModified.mockImplementation(() => {
      const subscription = { unsubscribe: vi.fn() };
      subscriptions.push(subscription);
      return subscription;
    });
    const scene = makeScene();
    const listener = vi.fn();

    const stop = scene.onCameraChange(listener);
    scene.onCameraChange(listener);
    expect(mocks.camera.onModified).toHaveBeenCalledWith(listener);

    stop();
    expect(subscriptions[0].unsubscribe).toHaveBeenCalledTimes(1);

    scene.destroy();
    expect(subscriptions[1].unsubscribe).toHaveBeenCalledTimes(1);
    expect(subscriptions[0].unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe('direction-signed spacing for the four patient positions', () => {
  type Triple = [number, number, number];
  const cross = (a: Triple, b: Triple): Triple => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];

  // ImageOrientationPatient (row, column) of each position; the slice direction is row x column.
  const positions: Array<{ name: string; row: Triple; column: Triple; diagonal: Triple }> = [
    { name: 'HFS', row: [1, 0, 0], column: [0, 1, 0], diagonal: [1, 1, 1] },
    { name: 'HFP', row: [-1, 0, 0], column: [0, -1, 0], diagonal: [-1, -1, 1] },
    { name: 'FFS', row: [-1, 0, 0], column: [0, 1, 0], diagonal: [-1, 1, -1] },
    { name: 'FFP', row: [1, 0, 0], column: [0, -1, 0], diagonal: [1, -1, -1] },
  ];

  it.each(positions)(
    '@links:SRS-045 @testing:T5 steps a voxel along the patient axes as the direction cosines say for $name',
    ({ row, column, diagonal }) => {
      const normal = cross(row, column);
      const cosines = [...row, ...column, ...normal];
      const spacing: Triple = [0.9, 1.1, 2.5];

      const signed = getDirectionSignedSpacing(spacing, cosines);

      // One voxel step along the row, column and slice index moves the position in LPS
      // (x toward the patient's left, y posterior, z superior) by these amounts.
      expect(signed).toEqual([row[0] * spacing[0], column[1] * spacing[1], normal[2] * spacing[2]]);
      expect(Math.sign(signed[0])).toBe(diagonal[0]);
      expect(Math.sign(signed[1])).toBe(diagonal[1]);
      expect(Math.sign(signed[2])).toBe(diagonal[2]);
    }
  );
});
