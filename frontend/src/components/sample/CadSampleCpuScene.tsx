"use client";

import * as React from "react";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Object3D } from "three";
import type { SampleDimensions, SampleMode, SampleOccurrence } from "./CadSample";
import { projectDemo } from "./CadSampleCpuProjection";
import { PINNED_MODELS } from "./cadSampleModels";

type Props = {
  mode: SampleMode; onReady: (dimensions: SampleDimensions) => void; scale: number;
  section: number | null; selected: SampleOccurrence | null; turn: number;
};

export default function CadSampleCpuScene({mode,onReady,scale,section,selected,turn}: Props) {
  const [model,setModel] = React.useState<Object3D | null>(null);
  const [failed,setFailed] = React.useState(false);
  React.useEffect(() => {
    let active = true;
    const loader = new GLTFLoader();
    void loader.loadAsync(PINNED_MODELS[mode]).then(
      (asset) => { if (active) setModel(asset.scene); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [mode]);

  const picture = React.useMemo(() => model ? projectDemo(model, {
    mode, turn, zoom: scale, section, selected,
  }) : null, [model,mode,turn,scale,section,selected]);
  React.useEffect(() => {
    if (picture) onReady(picture.dimensions);
  }, [picture,onReady]);
  if (failed) throw new Error("Demo geometry unavailable");
  if (!picture) return null;

  return (
    <svg role="img" aria-label="Delikli plakanın etkileşimli temel görünümü"
      className="h-full w-full bg-slate-50" viewBox={`0 0 ${picture.width} ${picture.height}`}>
      {picture.facets.map((facet,index) => (
        <polygon key={index} fill={facet.fill} stroke={facet.fill} strokeWidth="0.35"
          points={facet.points.map(([x,y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(" ")} />
      ))}
    </svg>
  );
}
